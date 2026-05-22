import type { Request, Response, NextFunction } from 'express';
import type { CorsOptions } from './cors';
export type { CorsOptions };
/**
 * Returns an Express CORS middleware that mirrors the behavior of
 * `createCorsMiddleware` from the raw-http module.
 *
 * - Injects `Access-Control-Allow-Origin` (and optionally `Credentials`)
 *   on every response whose `Origin` header is in the allow-list.
 * - Responds `204 No Content` to preflight `OPTIONS` requests without
 *   calling `next()`.
 * - Passes all other requests to `next()`.
 */
export declare function createCorsMiddlewareExpress(opts: CorsOptions): (req: Request, res: Response, next: NextFunction) => void;
//# sourceMappingURL=express-cors.d.ts.map