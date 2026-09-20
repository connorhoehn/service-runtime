import { SERVICE_AUTH_HEADER, signEnvelope, verifyEnvelope, type SignOptions, type VerifyOptions, type VerifyResult } from './service-auth';

export interface ServiceRequest {
  method: string;
  /** Exact origin-form request target, including the query string. */
  target: string;
  /** Exact UTF-8 request body; omitted means empty. */
  body?: string;
}

export type SignServiceRequestOptions = SignOptions & { audience: string };
export type VerifyServiceRequestOptions = Omit<VerifyOptions, 'payload'> & { audience: string };

function payload(request: ServiceRequest, audience: string): object {
  if (!audience.trim()) throw new Error('Service request audience is required');
  if (!/^[A-Za-z]+$/.test(request.method)) throw new Error('Invalid HTTP method');
  if (!request.target.startsWith('/') || /[\s#]/.test(request.target)) {
    throw new Error('Service request target must be an exact origin-form path and query');
  }
  return { protocol: 'service-http-v1', audience, method: request.method.toUpperCase(),
    target: request.target, body: request.body ?? '' };
}

/** Binds the existing HMAC envelope to its destination and HTTP operation. */
export function signServiceRequest(request: ServiceRequest, options: SignServiceRequestOptions): string {
  return signEnvelope(payload(request, options.audience), options);
}

/** Signatures expire, but are not single-use. Mutation handlers need idempotency. */
export function verifyServiceRequest(header: string, request: ServiceRequest, options: VerifyServiceRequestOptions): VerifyResult {
  return verifyEnvelope(header, { ttlSec: 60, toleranceSec: 10, ...options,
    payload: payload(request, options.audience) });
}

/** Per-request signing hook for JSON/UTF-8 HTTP clients such as event-catalog. */
export function createServiceRequestHeaders(options: SignServiceRequestOptions):
  (request: { url: string; method: string; body: string }) => Record<string, string> {
  // Validate configuration at construction, before the first asynchronous poll.
  signServiceRequest({ method: 'GET', target: '/' }, options);
  return request => {
    const url = new URL(request.url);
    if (!['http:', 'https:'].includes(url.protocol) || url.hash || url.username || url.password) {
      throw new Error('Service request requires an HTTP URL without credentials or fragment');
    }
    return { [SERVICE_AUTH_HEADER]: signServiceRequest({ method: request.method,
      target: url.pathname + url.search, body: request.body }, options) };
  };
}
