import { and, eq } from 'drizzle-orm';
import { documentVersions } from '../database/schema/index.js';
import type { DocumentPdfUploadHistory } from './document-pdf.types.js';
import { createHash } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import {
  BadRequestException,
  Injectable,
  NotFoundException,
  PayloadTooLargeException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { CompanyContextAuthorization } from '../access/company-context-authorization.js';
import {
  requireIdempotencyKey,
  requireUuid,
} from '../access/access-command-validation.js';
import type { ActorContext } from '../access/access.types.js';
import { DatabaseContext } from '../database/database-context.js';
import { DocumentFamilyAccess } from './document-family-access.js';
import { DocumentReadBoundary } from './document-read-boundary.js';
import {
  documentPdfRefused,
  type DocumentPdfRefusalReason,
} from './document-pdf-refusal.js';
import { DocumentPdfStorage } from './document-pdf-storage.js';
import { DocumentVersionsService } from './document-versions.service.js';
import {
  MAXIMUM_DOCUMENT_PDF_BYTES,
  type ValidatedDocumentPdf,
} from './document-pdf.types.js';

/** The authenticated bounded-stream upload and exact-Version download seam. */
@Injectable()
export class DocumentContentService {
  constructor(
    private readonly database: DatabaseContext,
    private readonly authorization: CompanyContextAuthorization,
    private readonly boundary: DocumentReadBoundary,
    private readonly storage: DocumentPdfStorage,
    private readonly versions: DocumentVersionsService,
    private readonly familyAccess: DocumentFamilyAccess,
  ) {}

  async upload(
    actor: ActorContext,
    input: {
      documentId: unknown;
      versionId: unknown;
      query: unknown;
      key: string | undefined;
      request: IncomingMessage;
    },
  ) {
    const documentId = requireUuid(input.documentId);
    const versionId = requireUuid(input.versionId);
    const idempotencyKey = requireIdempotencyKey(input.key);
    const { expectedRevision, fileName } = uploadQuery(input.query);
    // Check current authority before allocating or consuming confidential bytes.
    await this.database.transaction(async () => {
      await this.authorization.requirePermissions(actor, {
        permissions: ['document.content.upload'],
        lock: true,
        prerequisites: [
          { permissions: ['document.read', 'document.reference.read'] },
          {
            permissions: ['client.read'],
            workspaceAlternative: 'client.manage',
          },
          { permissions: ['document.content.read'] },
          { permissions: ['document.version.manage'] },
        ],
      });
      const family = await this.boundary.lockFamilyForCommand(
        actor,
        documentId,
      );
      // The same family decision as the in-transaction recheck (#1176).
      if (family !== undefined)
        await this.familyAccess.requireFamilyAccess(actor, family, 'upload', {
          lock: true,
        });
    });
    if (input.request.headers['content-type'] !== 'application/pdf')
      throw documentPdfRefused('media_type_not_pdf');
    const length = input.request.headers['content-length'];
    if (
      length !== undefined &&
      (!/^\d+$/u.test(length) || Number(length) > MAXIMUM_DOCUMENT_PDF_BYTES)
    )
      throw tooLarge();
    const pdf = await readPdf(input.request, fileName);
    return this.versions.uploadContent(actor, {
      documentId,
      versionId,
      expectedRevision,
      idempotencyKey,
      pdf,
      expectedAssociation: null,
    });
  }

  /** Validated in-memory originals from an authenticated native orchestrator. */
  async uploadBytes(
    actor: ActorContext,
    input: {
      documentId: string;
      versionId: string;
      expectedRevision: number;
      fileName: string;
      key: string;
      bytes: Buffer;
      expectedAssociation: NonNullable<
        Parameters<
          DocumentVersionsService['uploadContent']
        >[1]['expectedAssociation']
      >;
    },
  ) {
    const query = uploadQuery({
      expectedRevision: String(input.expectedRevision),
      fileName: input.fileName,
    });
    return this.versions.uploadContent(actor, {
      documentId: requireUuid(input.documentId),
      versionId: requireUuid(input.versionId),
      expectedRevision: query.expectedRevision,
      idempotencyKey: requireIdempotencyKey(input.key),
      pdf: validatedPdf(input.bytes, query.fileName),
      expectedAssociation: input.expectedAssociation,
    });
  }

  async history(
    actor: ActorContext,
    input: { documentId: unknown; versionId: unknown; query: unknown },
  ): Promise<DocumentPdfUploadHistory> {
    const documentId = requireUuid(input.documentId);
    const versionId = requireUuid(input.versionId);
    const beforeRevision = historyQuery(input.query);
    return this.database.transaction(async () => {
      const companyId = (
        await this.authorization.requirePermissions(actor, {
          permissions: ['document.content.read'],
          lock: true,
          prerequisites: [
            { permissions: ['document.read', 'document.reference.read'] },
            {
              permissions: ['client.read'],
              workspaceAlternative: 'client.manage',
            },
          ],
        })
      ).companyId;
      const visible = await this.boundary.requireVisible(actor, documentId);
      await this.familyAccess.requireFamilyAccess(
        actor,
        visible.document.type,
        'content-read',
        { lock: false },
      );
      const [version] = await this.database.connection
        .select({ id: documentVersions.id })
        .from(documentVersions)
        .where(
          and(
            eq(documentVersions.workspaceId, actor.workspaceId),
            eq(documentVersions.companyId, companyId),
            eq(documentVersions.documentId, documentId),
            eq(documentVersions.id, versionId),
          ),
        );
      if (!version) throw new NotFoundException();
      return this.storage.history({
        scope: { workspaceId: actor.workspaceId, companyId, documentId },
        versionId,
        beforeRevision,
      });
    });
  }

  async download(
    actor: ActorContext,
    input: {
      documentId: unknown;
      versionId: unknown;
      representationId?: unknown;
    },
  ) {
    const documentId = requireUuid(input.documentId);
    const versionId = requireUuid(input.versionId);
    const representationId =
      input.representationId === undefined
        ? undefined
        : requireUuid(input.representationId);
    return this.database.transaction(() =>
      this.readVerifiedWithinTransaction(
        actor,
        {
          documentId,
          versionId,
          ...(representationId === undefined ? {} : { representationId }),
        },
        false,
      ),
    );
  }

  /** Caller owns a read-only transaction; validates the same immutable bytes and native rights. */
  async downloadWithinReadTransaction(
    actor: ActorContext,
    input: { documentId: string; versionId: string; representationId: string },
  ) {
    return this.readVerifiedWithinTransaction(actor, input, true);
  }

  private async readVerifiedWithinTransaction(
    actor: ActorContext,
    input: { documentId: string; versionId: string; representationId?: string },
    readOnly: boolean,
  ) {
    const { documentId, versionId, representationId } = input;
    const companyId = readOnly
      ? (
          await this.authorization.requirePermissions(actor, {
            permissions: ['document.content.read'],
            lock: false,
            prerequisites: [
              { permissions: ['document.read', 'document.reference.read'] },
              {
                permissions: ['client.read'],
                workspaceAlternative: 'client.manage',
              },
            ],
          })
        ).companyId
      : (
          await this.authorization.requirePermissions(actor, {
            permissions: ['document.content.read'],
            lock: true,
            prerequisites: [
              { permissions: ['document.read', 'document.reference.read'] },
              {
                permissions: ['client.read'],
                workspaceAlternative: 'client.manage',
              },
            ],
          })
        ).companyId;
    const visible = await this.boundary.requireVisible(actor, documentId);
    await this.familyAccess.requireFamilyAccess(
      actor,
      visible.document.type,
      'content-read',
      { lock: false },
    );
    const stored = await this.storage.read({
      scope: { workspaceId: actor.workspaceId, companyId, documentId },
      versionId,
      ...(representationId === undefined ? {} : { representationId }),
    });
    if (!stored) throw new NotFoundException();
    // A damaged adapter response is unavailable, never silently different bytes.
    if (
      !Buffer.isBuffer(stored.bytes) ||
      stored.bytes.length !== stored.size ||
      createHash('sha256').update(stored.bytes).digest('hex') !== stored.sha256
    )
      throw new ServiceUnavailableException(
        'The preserved Document PDF is unavailable.',
      );
    return stored;
  }
}

function uploadQuery(value: unknown): {
  expectedRevision: number;
  fileName: string;
} {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw documentPdfRefused('upload_request_malformed');
  const query = Object.fromEntries(Object.entries(value));
  const fileName = query.fileName;
  if (
    Object.keys(query).some(
      (key) => key !== 'expectedRevision' && key !== 'fileName',
    ) ||
    typeof query.expectedRevision !== 'string' ||
    !/^[1-9]\d{0,9}$/u.test(query.expectedRevision) ||
    typeof fileName !== 'string'
  )
    throw documentPdfRefused('upload_request_malformed');
  const expectedRevision = Number(query.expectedRevision);
  if (!Number.isSafeInteger(expectedRevision) || expectedRevision > 2147483646)
    throw documentPdfRefused('upload_request_malformed');
  const refusal = fileNameRefusal(fileName);
  if (refusal) throw documentPdfRefused(refusal);
  return { expectedRevision, fileName };
}

/** The first rule a file name breaks; the browser checks in the same order. */
function fileNameRefusal(
  fileName: string,
): DocumentPdfRefusalReason | undefined {
  if (fileName !== fileName.trim() || /[\p{Cc}\p{Cf}/\\]/u.test(fileName))
    return 'file_name_unsafe';
  if (fileName.length < 5 || !/\.pdf$/iu.test(fileName))
    return 'file_name_not_pdf';
  if (fileName.length > 120) return 'file_name_too_long';
  return undefined;
}

/** The slowest sustained upload that still delivers a PDF of the maximum size. */
const MINIMUM_UPLOAD_BYTES_PER_SECOND = 512 * 1024;
const UPLOAD_DEADLINE_MS =
  (MAXIMUM_DOCUMENT_PDF_BYTES / MINIMUM_UPLOAD_BYTES_PER_SECOND) * 1000;

function tooLarge(): PayloadTooLargeException {
  return new PayloadTooLargeException(
    `The Document PDF exceeds ${String(MAXIMUM_DOCUMENT_PDF_BYTES / 1024 ** 2)} MiB.`,
  );
}

async function readPdf(
  request: IncomingMessage,
  fileName: string,
): Promise<ValidatedDocumentPdf> {
  const chunks: Buffer[] = [];
  let size = 0;
  const timer = setTimeout(
    () => request.destroy(new Error('Questionnaire PDF stream expired.')),
    UPLOAD_DEADLINE_MS,
  );
  try {
    for await (const raw of request) {
      const value: unknown = raw;
      if (!Buffer.isBuffer(value))
        throw documentPdfRefused('transfer_incomplete');
      size += value.length;
      if (size > MAXIMUM_DOCUMENT_PDF_BYTES) throw tooLarge();
      chunks.push(value);
    }
  } catch (error: unknown) {
    if (error instanceof PayloadTooLargeException) throw error;
    // The stream ended early or expired: the bytes are not the whole file.
    throw documentPdfRefused('transfer_incomplete');
  } finally {
    clearTimeout(timer);
  }
  return validatedPdf(Buffer.concat(chunks), fileName);
}

function validatedPdf(bytes: Buffer, fileName: string): ValidatedDocumentPdf {
  const size = bytes.length;
  if (size > MAXIMUM_DOCUMENT_PDF_BYTES) throw tooLarge();
  if (size === 0) throw documentPdfRefused('file_empty');
  // A PDF line ends with a carriage return, a line feed or both (ISO 32000-1, 7.2.2).
  if (
    !/^%PDF-(?:1\.[0-7]|2\.0)[\r\n]/u.test(
      bytes.subarray(0, 12).toString('ascii'),
    )
  )
    throw documentPdfRefused('pdf_header_missing');
  if (!/%%EOF[\t\r\n ]*$/u.test(bytes.subarray(-1024).toString('ascii')))
    throw documentPdfRefused('pdf_end_missing');
  return {
    bytes,
    size,
    fileName,
    sha256: createHash('sha256').update(bytes).digest('hex'),
  };
}

function historyQuery(value: unknown): number | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new BadRequestException('Invalid PDF history cursor.');
  const query = Object.fromEntries(Object.entries(value));
  if (Object.keys(query).some((key) => key !== 'beforeRevision'))
    throw new BadRequestException('Invalid PDF history cursor.');
  if (query.beforeRevision === undefined) return undefined;
  if (
    typeof query.beforeRevision !== 'string' ||
    !/^[1-9]\d{0,9}$/u.test(query.beforeRevision)
  )
    throw new BadRequestException('Invalid PDF history cursor.');
  const revision = Number(query.beforeRevision);
  if (!Number.isSafeInteger(revision) || revision > 2147483647)
    throw new BadRequestException('Invalid PDF history cursor.');
  return revision;
}
