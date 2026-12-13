import {
  readCommercialPdfResponse,
  type CommercialPdfTarget,
} from '../commercial-pdf/commercial-pdf-response';
import type { BrowserIdentity } from '../access-composition';
import { PROJECT_ZIP_MEBIBYTES } from '../project/project-pdf-bundle-limits';
import { selectedWorkspaceId } from '../access/workspace-selection';

export type ApiResult<T> =
  | { status: 'ok'; value: T }
  | {
      status: 'conflict';
      reason: 'possibleDuplicateReviewRequired';
      duplicateReviewReference: string;
    }
  | { status: 'conflict'; reason: 'clientLegalEntityCapacityExceeded' }
  | {
      status: 'unauthorized' | 'forbidden' | 'notFound' | 'conflict' | 'error';
      reason?: undefined;
      /**
       * A conflict, payload-too-large or service-unavailable machine code,
       * when stated.
       */
      code?: string;
      /**
       * A conflict's unparsed list of unmet conditions, when the server
       * states one; its owner parses it.
       */
      failures?: unknown;
      /**
       * The unparsed records a conflict names, such as the Discrepancies a
       * certification gate refused for; its owner parses them.
       */
      discrepancies?: unknown;
    }
  | {
      status: 'validation';
      message?: string;
      code?: string;
      /** The machine-readable cause a refusal states under its code, if any. */
      reason?: string;
    };

/** The machine-readable code of a conflict other than a duplicate review. */
export function conflictCode(result: ApiResult<unknown>): string | undefined {
  return result.status === 'conflict' && result.reason === undefined
    ? result.code
    : undefined;
}

/** The unparsed unmet conditions a conflict states, if any. */
export function conflictFailures(result: ApiResult<unknown>): unknown {
  return result.status === 'conflict' && result.reason === undefined
    ? result.failures
    : undefined;
}

/** The unparsed records a conflict names, if any. */
export function conflictDiscrepancies(result: ApiResult<unknown>): unknown {
  return result.status === 'conflict' && result.reason === undefined
    ? result.discrepancies
    : undefined;
}

export interface ApiRequest {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  headers?: Record<string, string>;
  body?: string | Blob;
  companyContextId?: string;
  signal?: AbortSignal;
  cache?: 'no-store';
}

export interface AuthenticatedApiClient {
  downloadCommercialPdf(
    path: string,
    target: CommercialPdfTarget,
    request?: Pick<ApiRequest, 'companyContextId' | 'signal'>,
  ): Promise<
    | ApiResult<{ blob: Blob; filename: string }>
    | {
        status: 'malformed' | 'unsupported' | 'stale' | 'limit' | 'unavailable';
      }
  >;
  request(path: string, request?: ApiRequest): Promise<ApiResult<unknown>>;
  downloadSelection(
    path: string,
    body: string,
    request?: Pick<ApiRequest, 'companyContextId' | 'signal'>,
  ): Promise<ApiResult<Blob> | { status: 'tooLarge' }>;
  download(
    path: string,
    request?: Pick<
      ApiRequest,
      'headers' | 'companyContextId' | 'signal' | 'cache'
    > & { maximumBytes?: number; jsonBody?: string },
  ): Promise<ApiResult<Blob>>;
}

export async function createAuthenticatedApiClient(
  identity: BrowserIdentity,
): Promise<AuthenticatedApiClient> {
  const token = identity.requestHeaders ? null : await identity.getToken();
  const identityHeaders =
    identity.requestHeaders ??
    (token ? { Authorization: `Bearer ${token}` } : undefined);

  function authenticatedFetch(
    path: string,
    request: ApiRequest,
  ): Promise<Response> {
    const headers = requestHeaders(
      identityHeaders,
      request.headers,
      request.companyContextId,
    );
    return fetch(`${import.meta.env.VITE_API_URL ?? '/api'}${path}`, {
      method: request.method,
      credentials: 'include',
      headers,
      body: request.body,
      signal: request.signal,
      cache: request.cache,
    });
  }

  return {
    async downloadCommercialPdf(path, target, request = {}) {
      const response = await authenticatedFetch(path, {
        ...request,
        method: 'GET',
      });
      const rejection = accessFailure(response);
      if (rejection) return rejection;
      if (response.status === 422) {
        const code = codeFrom(await optionalJson(response));
        return {
          status:
            code === 'PDF_CONTENT_LIMIT'
              ? 'limit'
              : code === 'PDF_SOURCE_UNSUPPORTED'
                ? 'unavailable'
                : 'unsupported',
        };
      }
      if (response.status === 409) return { status: 'stale' };
      if (response.status !== 200) return { status: 'error' };
      return readCommercialPdfResponse(response, target);
    },
    async request(
      path: string,
      request: ApiRequest = {},
    ): Promise<ApiResult<unknown>> {
      try {
        const response = await authenticatedFetch(path, request);
        if (request.cache === 'no-store' && request.signal?.aborted)
          return { status: 'error' };
        const rejection = accessFailure(response);
        if (rejection) return rejection;
        if (response.status === 409) {
          const body = await optionalJson(response);
          if (isPossibleDuplicateConflict(body)) {
            return {
              status: 'conflict',
              reason: 'possibleDuplicateReviewRequired',
              duplicateReviewReference: body.duplicate_review_reference,
            };
          }
          if (
            isRecord(body) &&
            body.code === 'client_legal_entity_capacity_exceeded'
          )
            return {
              status: 'conflict',
              reason: 'clientLegalEntityCapacityExceeded',
            };
          const code = codeFrom(body);
          const failures = isRecord(body) ? body.failures : undefined;
          const discrepancies = isRecord(body) ? body.discrepancies : undefined;
          return {
            status: 'conflict',
            ...(code === undefined ? {} : { code }),
            ...(failures === undefined ? {} : { failures }),
            ...(discrepancies === undefined ? {} : { discrepancies }),
          };
        }
        if (response.status === 400) {
          const body = await optionalJson(response);
          const code = codeFrom(body);
          const reason =
            isRecord(body) && typeof body.reason === 'string'
              ? body.reason
              : undefined;
          return {
            status: 'validation',
            message: messageFrom(body),
            ...(code === undefined ? {} : { code }),
            ...(reason === undefined ? {} : { reason }),
          };
        }
        if (response.status === 413 || response.status === 503) {
          const code = codeFrom(await optionalJson(response));
          return code === undefined
            ? { status: 'error' }
            : { status: 'error', code };
        }
        if (!response.ok) return { status: 'error' };
        return {
          status: 'ok',
          value: await response.json(),
        };
      } catch (error: unknown) {
        if (error instanceof DOMException && error.name === 'AbortError')
          throw error;
        return { status: 'error' };
      }
    },
    async downloadSelection(path, body, request = {}) {
      const response = await authenticatedFetch(path, {
        ...request,
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body,
      });
      const rejection = accessFailure(response);
      if (rejection) return rejection;
      if (response.status === 409) return { status: 'conflict' };
      if (response.status === 413) return { status: 'tooLarge' };
      if (
        response.status !== 200 ||
        response.headers.get('content-type') !== 'application/zip'
      )
        return { status: 'error' };
      const maximumBytes = PROJECT_ZIP_MEBIBYTES * 1024 ** 2;
      const declaredLength = response.headers.get('content-length');
      if (
        declaredLength !== null &&
        (!/^[0-9]+$/u.test(declaredLength) ||
          Number(declaredLength) > maximumBytes)
      ) {
        await response.body?.cancel();
        return { status: 'error' };
      }
      const blob = await boundedDownload(
        response,
        maximumBytes,
        request.signal,
      );
      if (
        !blob ||
        blob.size < 4 ||
        (declaredLength !== null && Number(declaredLength) !== blob.size)
      )
        return { status: 'error' };
      const signature = new Uint8Array(await blob.slice(0, 4).arrayBuffer());
      if (
        signature[0] !== 80 ||
        signature[1] !== 75 ||
        signature[2] !== 3 ||
        signature[3] !== 4
      )
        return { status: 'error' };
      return { status: 'ok', value: blob };
    },
    async download(path, request = {}) {
      try {
        const { jsonBody, ...options } = request;
        const response = await authenticatedFetch(path, {
          ...options,
          ...(jsonBody === undefined
            ? { method: 'GET' }
            : {
                method: 'POST',
                headers: {
                  ...options.headers,
                  'content-type': 'application/json',
                },
                body: jsonBody,
              }),
        });
        const rejection = accessFailure(response);
        if (rejection) return rejection;
        if (!response.ok) return { status: 'error' };
        if (request.maximumBytes !== undefined) {
          const blob = await boundedDownload(
            response,
            request.maximumBytes,
            request.signal,
          );
          return blob ? { status: 'ok', value: blob } : { status: 'error' };
        }
        return { status: 'ok', value: await response.blob() };
      } catch (error: unknown) {
        if (error instanceof DOMException && error.name === 'AbortError')
          throw error;
        return { status: 'error' };
      }
    },
  };
}

/** Optional native-content bound; existing download callers keep their contract. */
async function boundedDownload(
  response: Response,
  maximum: number,
  signal?: AbortSignal,
): Promise<Blob | undefined> {
  if (!Number.isSafeInteger(maximum) || maximum < 1 || !response.body)
    return undefined;
  if (signal?.aborted) {
    await response.body.cancel();
    return undefined;
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  try {
    for (;;) {
      const next = await reader.read();
      if (signal?.aborted) {
        await reader.cancel();
        return undefined;
      }
      if (next.done)
        return new Blob(chunks, {
          type: response.headers.get('content-type') ?? '',
        });
      size += next.value.byteLength;
      if (size > maximum) {
        await reader.cancel();
        return undefined;
      }
      chunks.push(new Uint8Array(next.value));
    }
  } finally {
    reader.releaseLock();
  }
}

function accessFailure(
  response: Response,
): { status: 'unauthorized' | 'forbidden' | 'notFound' } | undefined {
  if (response.status === 401) return { status: 'unauthorized' };
  if (response.status === 403) return { status: 'forbidden' };
  if (response.status === 404) return { status: 'notFound' };
  return undefined;
}

function requestHeaders(
  identityHeaders: Record<string, string> | undefined,
  requestSpecificHeaders: Record<string, string> | undefined,
  companyContextId: string | undefined,
): Record<string, string> | undefined {
  const workspaceId = selectedWorkspaceId();
  if (
    !identityHeaders &&
    !requestSpecificHeaders &&
    !companyContextId &&
    !workspaceId
  )
    return undefined;
  return {
    ...identityHeaders,
    ...(workspaceId ? { 'x-workspace-context-id': workspaceId } : {}),
    ...requestSpecificHeaders,
    ...(companyContextId
      ? { 'x-company-context-id': companyContextId }
      : undefined),
  };
}

async function optionalJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return undefined;
  }
}

function messageFrom(value: unknown): string | undefined {
  return isRecord(value) && typeof value.message === 'string'
    ? value.message
    : undefined;
}

function codeFrom(value: unknown): string | undefined {
  return isRecord(value) && typeof value.code === 'string'
    ? value.code
    : undefined;
}

function isPossibleDuplicateConflict(value: unknown): value is {
  code: 'possible_duplicate_review_required';
  duplicate_review_reference: string;
} {
  return (
    isRecord(value) &&
    value.code === 'possible_duplicate_review_required' &&
    typeof value.duplicate_review_reference === 'string' &&
    value.duplicate_review_reference.length > 0
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
