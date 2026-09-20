import { type SignOptions, type VerifyOptions, type VerifyResult } from './service-auth';
export interface ServiceRequest {
    method: string;
    /** Exact origin-form request target, including the query string. */
    target: string;
    /** Exact UTF-8 request body; omitted means empty. */
    body?: string;
}
export type SignServiceRequestOptions = SignOptions & {
    audience: string;
};
export type VerifyServiceRequestOptions = Omit<VerifyOptions, 'payload'> & {
    audience: string;
};
/** Binds the existing HMAC envelope to its destination and HTTP operation. */
export declare function signServiceRequest(request: ServiceRequest, options: SignServiceRequestOptions): string;
/** Signatures expire, but are not single-use. Mutation handlers need idempotency. */
export declare function verifyServiceRequest(header: string, request: ServiceRequest, options: VerifyServiceRequestOptions): VerifyResult;
/** Per-request signing hook for JSON/UTF-8 HTTP clients such as event-catalog. */
export declare function createServiceRequestHeaders(options: SignServiceRequestOptions): (request: {
    url: string;
    method: string;
    body: string;
}) => Record<string, string>;
//# sourceMappingURL=http-service-auth.d.ts.map