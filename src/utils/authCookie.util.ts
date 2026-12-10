/** Cookie httpOnly compartida (mismo nombre/Domain que pcinbox-server). */
export const AUTH_COOKIE_NAME = "pcinbox_auth";

function parseCookieHeader(
  cookieHeader?: string,
): Record<string, string | undefined> {
  const out: Record<string, string | undefined> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const raw = part.slice(idx + 1).trim();
    try {
      out[key] = decodeURIComponent(raw);
    } catch {
      out[key] = raw;
    }
  }
  return out;
}

/**
 * Los navegadores ya no deben autenticarse con Bearer (el JWT no debe vivir en JavaScript):
 * con REJECT_BROWSER_BEARER=true se ignora Authorization cuando la petición trae Origin
 * (solo los navegadores lo envían). Las llamadas servidor-a-servidor y el BFF no lo traen.
 */
function bearerAllowed(headers: { origin?: string | undefined }): boolean {
  if (String(process.env.REJECT_BROWSER_BEARER || "").toLowerCase() !== "true") return true;
  return !String(headers.origin || "").trim();
}

/** Bearer primero; si no, cookie `pcinbox_auth`. */
export function extractAuthToken(req: {
  headers: { authorization?: string | undefined; origin?: string | undefined; cookie?: string | undefined };
  cookies?: Record<string, string | undefined>;
}): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader?.startsWith("Bearer ") && bearerAllowed(req.headers)) {
    const bearer = authHeader.slice("Bearer ".length).trim();
    if (
      bearer &&
      bearer !== "null" &&
      bearer !== "undefined" &&
      bearer !== "false"
    ) {
      return bearer;
    }
  }

  const fromParsed = req.cookies?.[AUTH_COOKIE_NAME];
  const fromHeader = parseCookieHeader(req.headers.cookie)?.[AUTH_COOKIE_NAME];
  const fromCookie = fromParsed || fromHeader;
  if (
    fromCookie &&
    fromCookie !== "null" &&
    fromCookie !== "undefined" &&
    fromCookie !== "false"
  ) {
    return fromCookie;
  }

  return null;
}
