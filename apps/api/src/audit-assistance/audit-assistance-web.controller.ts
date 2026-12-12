import type { IncomingMessage, ServerResponse } from 'node:http';
import { CaseAudio } from './case-audio.service.js';
import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Headers,
  HttpCode,
  Injectable,
  Param,
  Post,
  Query,
  Req,
  Res,
  StreamableFile,
  UseGuards,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import {
  ActorContextAdapter,
  requireActorContext,
  type ActorContextRequest,
} from '../access/actor-context.adapter.js';
import { deterministicIdentityMode } from '../access/verified-principal.adapter.js';
import { ClerkResourceIdentityAdapter } from '../identity/clerk-identity.adapter.js';
import { AuditDraftApplication } from './apply.service.js';
import { AuditImprovement } from './improvement.service.js';
import { AuditPieceProvenance } from './review-provenance.service.js';
import { AuditAssistanceReceipts } from './review-receipts.js';
import { AuditDraftReviews } from './review.service.js';
import { AuditRuleSuggestions } from './rule-suggestions.js';

/**
 * Whether the bearer token's payload names the agent audience, decoded without
 * verifying it. Only the gated test/demo identity mode relies on it: there no
 * token is cryptographically verified, so the claim is all a fixture can carry.
 */
export function presentsAgentAudience(
  authorization: string | undefined,
  audience: string | undefined,
): boolean {
  if (!audience?.trim() || !authorization) return false;
  const match = /^Bearer ([^\s.]+)\.([^\s.]+)\.([^\s]*)$/u.exec(authorization);
  const payload = match?.[2];
  if (payload === undefined) return false;
  let claims: unknown;
  try {
    claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  } catch {
    return false;
  }
  if (!claims || typeof claims !== 'object' || Array.isArray(claims))
    return false;
  const aud = new Map(Object.entries(claims)).get('aud');
  return (
    aud === audience ||
    (Array.isArray(aud) && aud.some((entry) => entry === audience))
  );
}

/**
 * A verified audit-agent session never reaches the human channel: it is
 * authenticated, on the wrong channel. Outside the test/demo identity mode the
 * decision rests on Identity's cryptographic verification only; a token that
 * does not verify passes to the ordinary web identity, which answers it with
 * its usual 401.
 */
@Injectable()
export class RefuseAuditAgentAudience implements CanActivate {
  constructor(private readonly identity: ClerkResourceIdentityAdapter) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<ActorContextRequest>();
    const agent = deterministicIdentityMode()
      ? presentsAgentAudience(
          request.header('authorization'),
          process.env.AUDIT_AGENT_TOKEN_AUDIENCE,
        )
      : await this.verifiesAsAgent(request);
    if (agent) throw new ForbiddenException();
    return true;
  }

  private verifiesAsAgent(request: ActorContextRequest): Promise<boolean> {
    // Any failure to verify, whatever its cause, is not a verified agent
    // session: the ordinary web identity then decides.
    return this.identity.verifyResourceIdentity(request, 'audit-agent').then(
      () => true,
      () => false,
    );
  }
}

/** The human channel of agent audit assistance (PRD §§9–10), for the ordinary web actor. */
@Controller('audit-assistance')
@UseGuards(RefuseAuditAgentAudience, ActorContextAdapter)
export class AuditAssistanceWebController {
  constructor(
    private readonly audio: CaseAudio,
    private readonly reviews: AuditDraftReviews,
    private readonly application: AuditDraftApplication,
    private readonly improvement: AuditImprovement,
    private readonly provenance: AuditPieceProvenance,
  ) {}

  @Get('cases/:caseId/audio')
  @Header('Cache-Control', 'private, no-store')
  caseAudio(
    @Req() request: ActorContextRequest,
    @Param('caseId') caseId: string,
  ) {
    return this.audio.inventory(requireActorContext(request), caseId);
  }
  @Post('cases/:caseId/audio')
  @Header('Cache-Control', 'private, no-store')
  uploadAudio(
    @Req() request: ActorContextRequest & IncomingMessage,
    @Param('caseId') caseId: string,
    @Headers('idempotency-key') key: string | undefined,
  ) {
    return this.audio.upload(
      requireActorContext(request),
      caseId,
      key,
      request,
    );
  }
  @Post('cases/:caseId/audio/inspections')
  @Header('Cache-Control', 'private, no-store')
  inspectAudio(
    @Req() request: ActorContextRequest,
    @Param('caseId') caseId: string,
    @Headers('idempotency-key') key: string | undefined,
    @Body() body: unknown,
  ) {
    return this.audio.inspect(requireActorContext(request), caseId, key, body);
  }
  @Post('cases/:caseId/audio/playback')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  async playAudio(
    @Req() request: ActorContextRequest,
    @Param('caseId') caseId: string,
    @Body() body: unknown,
    @Res({ passthrough: true }) response: ServerResponse,
  ) {
    const { bytes, original } = await this.audio.play(
      requireActorContext(request),
      caseId,
      body,
    );
    response.setHeader('X-Audio-Start-Ms', String(original.startMs));
    response.setHeader('X-Audio-End-Ms', String(original.endMs));
    return new StreamableFile(bytes, {
      type: 'audio/wav',
      length: bytes.length,
      disposition: 'attachment; filename="verified-interval.wav"',
    });
  }

  @Header('Cache-Control', 'private, no-store')
  @Get('cases/:caseId/pieces')
  casePieces(
    @Req() request: ActorContextRequest,
    @Param('caseId') caseId: string,
  ) {
    return this.provenance.casePieces(requireActorContext(request), caseId);
  }

  @Post('cases/:caseId/pieces/:pieceId/provenance')
  declareProvenance(
    @Req() request: ActorContextRequest,
    @Param('caseId') caseId: string,
    @Param('pieceId') pieceId: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: string | undefined,
  ) {
    return this.provenance.declare(requireActorContext(request), {
      caseId,
      pieceId,
      body,
      key,
    });
  }

  @Header('Cache-Control', 'private, no-store')
  @Get('cases/:caseId/drafts')
  caseDrafts(
    @Req() request: ActorContextRequest,
    @Param('caseId') caseId: string,
  ) {
    return this.reviews.caseDrafts(requireActorContext(request), caseId);
  }

  /** The authorized non-official review export; PDF remains the default. */
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  @Get('drafts/:draftId/export')
  async exportDraft(
    @Req() request: ActorContextRequest,
    @Param('draftId') draftId: string,
    @Query() query: unknown,
  ) {
    const exported = await this.reviews.exportDraft(
      requireActorContext(request),
      draftId,
      query,
    );
    const options = {
      type: exported.contentType,
      disposition: `attachment; filename="${exported.fileName}"`,
    };
    return exported.contentType === 'application/zip'
      ? new StreamableFile(exported.stream, {
          ...options,
          length: exported.length,
        })
      : new StreamableFile(exported.bytes, options);
  }

  /** The reviewed values of a draft for its native form, which a person submits (PRD §9). */
  @Header('Cache-Control', 'private, no-store')
  @Get('drafts/:draftId/prefill')
  prefill(
    @Req() request: ActorContextRequest,
    @Param('draftId') draftId: string,
  ) {
    return this.reviews.prefill(requireActorContext(request), draftId);
  }

  @Post('drafts/:draftId/reviews')
  review(
    @Req() request: ActorContextRequest,
    @Param('draftId') draftId: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: string | undefined,
  ) {
    return this.reviews.review(
      requireActorContext(request),
      draftId,
      body,
      key,
    );
  }

  @Post('drafts/:draftId/apply')
  apply(
    @Req() request: ActorContextRequest,
    @Param('draftId') draftId: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: string | undefined,
  ) {
    return this.application.apply(
      requireActorContext(request),
      draftId,
      body,
      key,
    );
  }

  @Header('Cache-Control', 'private, no-store')
  @Get('improvement/observations')
  observations(@Req() request: ActorContextRequest) {
    return this.improvement.observations(requireActorContext(request));
  }

  @Header('Cache-Control', 'private, no-store')
  @Get('improvement/rules')
  rules(@Req() request: ActorContextRequest) {
    return this.improvement.rules(requireActorContext(request));
  }

  @Post('improvement/rules')
  propose(
    @Req() request: ActorContextRequest,
    @Body() body: unknown,
    @Headers('idempotency-key') key: string | undefined,
  ) {
    return this.improvement.propose(requireActorContext(request), body, key);
  }

  @Post('improvement/rules/decisions')
  decide(
    @Req() request: ActorContextRequest,
    @Body() body: unknown,
    @Headers('idempotency-key') key: string | undefined,
  ) {
    return this.improvement.decide(requireActorContext(request), body, key);
  }
}

/** Providers of the human channel, for registration in the audit assistance module. */
export const AUDIT_ASSISTANCE_WEB_PROVIDERS = [
  CaseAudio,
  RefuseAuditAgentAudience,
  AuditAssistanceReceipts,
  AuditPieceProvenance,
  AuditRuleSuggestions,
  AuditDraftReviews,
  AuditDraftApplication,
  AuditImprovement,
];
