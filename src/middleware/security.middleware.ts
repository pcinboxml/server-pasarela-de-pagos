import { Express, NextFunction, Request, Response } from "express";
import {
  createPathPrefixRateLimiter,
  HttpRateLimiter,
  resolveClientIp,
} from "../utils/http-rate-limiter.util";

const PROBE_PATTERNS = [
  "/.env",
  "/.git",
  "/wp-admin",
  "/wp-login",
  "/phpmyadmin",
  "/xmlrpc.php",
  "/vendor/phpunit",
  "/actuator",
  "/.aws",
  "/cgi-bin",
  "/shell",
];

export const globalRateLimiter = new HttpRateLimiter(
  Number(process.env.RATE_LIMIT_GLOBAL_MAX || 200),
  Number(process.env.RATE_LIMIT_GLOBAL_WINDOW_MS || 60_000),
  "global",
);

export const strictRateLimiter = new HttpRateLimiter(
  Number(process.env.RATE_LIMIT_STRICT_MAX || 40),
  Number(process.env.RATE_LIMIT_STRICT_WINDOW_MS || 60_000),
  "strict",
);

export const webhookRateLimiter = new HttpRateLimiter(
  Number(process.env.RATE_LIMIT_WEBHOOK_MAX || 300),
  Number(process.env.RATE_LIMIT_WEBHOOK_WINDOW_MS || 60_000),
  "webhook",
);

export const internalRateLimiter = new HttpRateLimiter(
  Number(process.env.RATE_LIMIT_INTERNAL_MAX || 60),
  Number(process.env.RATE_LIMIT_INTERNAL_WINDOW_MS || 60_000),
  "internal",
);

export function applySecurityBaseline(app: Express): void {
  app.set("trust proxy", process.env.TRUST_PROXY === "false" ? false : 1);
  app.disable("x-powered-by");
}

export function securityHeadersMiddleware(
  _req: Request,
  res: Response,
  next: NextFunction,
): void {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("X-DNS-Prefetch-Control", "off");
  res.setHeader(
    "Permissions-Policy",
    "camera=(), microphone=(), geolocation=()",
  );
  res.removeHeader("X-Powered-By");
  next();
}

export function blockMaliciousProbePaths(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const path = req.path.toLowerCase();

  if (path.includes("..")) {
    console.warn(
      `[security] Path traversal bloqueado: ${req.method} ${req.path} IP=${resolveClientIp(req)}`,
    );
    res.status(404).json({ ok: false, message: "Not found" });
    return;
  }

  if (PROBE_PATTERNS.some((pattern) => path.includes(pattern))) {
    console.warn(
      `[security] Probe bloqueado: ${req.method} ${req.path} IP=${resolveClientIp(req)}`,
    );
    res.status(404).json({ ok: false, message: "Not found" });
    return;
  }

  next();
}

export const webhookPathRateLimiter = createPathPrefixRateLimiter(
  [
    "/api/v1/mercadopago/webhookmp",
    "/api/v1/openpay/webhookopenpay",
    "/api/v1/openpay/WebhookOpenPay",
  ],
  webhookRateLimiter,
);

export const strictApiPathRateLimiter = createPathPrefixRateLimiter(
  [
    "/api/v1/checkout",
    "/api/v1/openpay/generatelinkopenpay",
    "/api/v1/openpay/retrypaymentopenpay",
    "/api/v1/mercadopago/preferencepago",
    "/api/v1/orders/cancelorder",
    "/api/v1/orders/cancancelorder",
    "/api/v1/orders/admin/cancelorder",
    "/api/v1/orders/admin/cancancelorder",
    "/api/v1/orders/admin/retrydicotechpostpayment",
    "/api/v1/orders/admin/senddeliverystatusemail",
  ],
  strictRateLimiter,
);

export const internalPathRateLimiter = createPathPrefixRateLimiter(
  ["/api/v1/internal/"],
  internalRateLimiter,
);
