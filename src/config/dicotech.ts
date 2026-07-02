import axios, { AxiosProxyConfig } from "axios";
import dotenv from "dotenv";

const envFile =
  process.env.NODE_ENV === "local" ? ".env.local" : ".env.prod";
dotenv.config({ path: envFile });

/**
 * IP de salida fija para whitelist Zegucom.
 * En Heroku (IPs dinámicas) usa QuotaGuard Static o Fixie:
 *   DICOTECH_HTTPS_PROXY / QUOTAGUARDSTATIC_URL / FIXIE_URL
 * En local: registra tu IP pública (curl ifconfig.me) en contactoapidp@zegucom.com.mx
 */
function resolveDicotechProxy(): AxiosProxyConfig | false | undefined {
  const proxyUrl =
    process.env.DICOTECH_HTTPS_PROXY ||
    process.env.QUOTAGUARDSTATIC_URL ||
    process.env.FIXIE_URL;

  if (!proxyUrl) {
    return undefined;
  }

  try {
    const url = new URL(proxyUrl);
    const port =
      url.port !== ""
        ? Number(url.port)
        : url.protocol === "https:"
          ? 443
          : 1080;

    const config: AxiosProxyConfig = {
      host: url.hostname,
      port,
    };

    if (url.username) {
      config.auth = {
        username: decodeURIComponent(url.username),
        password: decodeURIComponent(url.password),
      };
    }

    return config;
  } catch {
    console.warn(
      "[dicotech] Proxy inválido en DICOTECH_HTTPS_PROXY / QUOTAGUARDSTATIC_URL",
    );
    return undefined;
  }
}

const dicotechProxy = resolveDicotechProxy();

/**
 * API Dicotech/Zegucom — DESHABILITADA TEMPORALMENTE.
 * Descomentar el bloque inferior para reactivar el cliente HTTP.
 */
/*
export const clientDico = axios.create({
  baseURL: process.env?.BASE_URL_API_DICOTECH || "",
  headers: {
    "Content-Type": "application/json",
  },
  ...(dicotechProxy !== undefined ? { proxy: dicotechProxy } : {}),
  timeout: Number(process.env.DICOTECH_HTTP_TIMEOUT_MS || 30_000),
});

clientDico.interceptors.request.use((config) => {
  if (config.data) {
    config.data = {
      headers: {
        auth: {
          user_key: Number(process.env.CLAVE_DICOTECH),
          password: process.env.PASSWORD_DICOTECH,
        },
      },
      request: config.data,
    };
  }
  return config;
});
*/

export const clientDico = null as unknown as ReturnType<typeof axios.create>;

export { getDicotechBranches } from "../services/branches.service";
