import { Express, NextFunction, Request, Response } from "express";
import { HttpRateLimiter } from "../utils/http-rate-limiter.util";
export declare const globalRateLimiter: HttpRateLimiter;
export declare const strictRateLimiter: HttpRateLimiter;
export declare const webhookRateLimiter: HttpRateLimiter;
export declare const internalRateLimiter: HttpRateLimiter;
export declare function applySecurityBaseline(app: Express): void;
export declare function securityHeadersMiddleware(_req: Request, res: Response, next: NextFunction): void;
export declare function blockMaliciousProbePaths(req: Request, res: Response, next: NextFunction): void;
export declare const webhookPathRateLimiter: (req: Request, res: Response, next: NextFunction) => void;
export declare const strictApiPathRateLimiter: (req: Request, res: Response, next: NextFunction) => void;
export declare const internalPathRateLimiter: (req: Request, res: Response, next: NextFunction) => void;
//# sourceMappingURL=security.middleware.d.ts.map