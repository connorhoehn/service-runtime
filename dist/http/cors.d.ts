import type { IncomingMessage, ServerResponse } from 'http';
export interface CorsOptions {
    /**
     * Allowed origins. Pass `['*']` to allow all. Per-request reflect-origin is
     * used when the request Origin is in the list.
     */
    origins: string[];
    /** Whether to reflect `Access-Control-Allow-Credentials: true`. Default false. */
    credentials?: boolean;
    /** HTTP methods to advertise in the CORS headers. Default: GET, POST, PUT, DELETE, OPTIONS */
    methods?: string[];
    /** Headers to advertise in `Access-Control-Allow-Headers`. Default: Content-Type, Authorization */
    headers?: string[];
    /** Max preflight cache seconds. Default: 86400 (1 day). */
    maxAge?: number;
}
type RawHandler = (req: IncomingMessage, res: ServerResponse) => void | Promise<void>;
/**
 * Wrap a raw-http handler with CORS headers.
 */
export declare function createCorsMiddleware(opts: CorsOptions): (handler: RawHandler) => RawHandler;
export {};
//# sourceMappingURL=cors.d.ts.map