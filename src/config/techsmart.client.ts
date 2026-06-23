import axios, { AxiosError } from "axios";
import https from "https";
import {
  TECHSMART_SOAP_NAMESPACE,
  TECHSMART_WS_DEFAULT_URL,
  TECHSMART_WS_TIMEOUT_MS,
} from "../constants/techsmart.constants";
import {
  TechSmartDomicilioEntrega,
  TechSmartExistenciaProducto,
  TechSmartFacturaPedido,
  TechSmartWsResponse,
} from "../interfaces/techsmart.interface";
import {
  logTechSmartWs,
  sanitizeTechSmartLogParams,
} from "../utils/techsmart-logger.util";

export class TechSmartWsError extends Error {
  readonly code: string;

  constructor(message: string, code = "WS_ERROR") {
    super(message);
    this.name = "TechSmartWsError";
    this.code = code;
  }
}

export function isTechSmartWsConfigured(): boolean {
  const usuario = process.env.CLIENT_WS_TECHSMART || "";
  const password =
    process.env.PASSWORD_WSTECHSMART ||
    process.env.PASSWORD_WS_TECHSMART ||
    "";

  return Boolean(usuario && password);
}

function getCredentials() {
  const usuario = process.env.CLIENT_WS_TECHSMART || "";
  const password =
    process.env.PASSWORD_WSTECHSMART ||
    process.env.PASSWORD_WS_TECHSMART ||
    "";

  if (!usuario || !password) {
    throw new TechSmartWsError(
      "[techsmart] Faltan CLIENT_WS_TECHSMART y PASSWORD_WSTECHSMART en .env.local de server-pasarela-de-pagos (o define BASE_URL_API_PROVEEDOR)",
      "CONFIG_ERROR",
    );
  }

  return { usuario, password };
}

function getWsUrl(): string {
  return process.env.WS_TECHSMART_URL || TECHSMART_WS_DEFAULT_URL;
}

function getHttpsAgent() {
  const allowInsecure =
    process.env.NODE_ENV === "local" ||
    process.env.TECHSMART_WS_INSECURE_SSL === "true";

  if (!allowInsecure) return undefined;
  return new https.Agent({ rejectUnauthorized: false });
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function buildSoapEnvelope(
  method: string,
  params: Record<string, string>,
): string {
  const paramsXml = Object.entries(params)
    .map(
      ([key, value]) =>
        `<${key} xsi:type="xsd:string">${escapeXml(String(value))}</${key}>`,
    )
    .join("");

  return `<?xml version="1.0" encoding="UTF-8"?>
<SOAP-ENV:Envelope
  xmlns:SOAP-ENV="http://schemas.xmlsoap.org/soap/envelope/"
  xmlns:ns1="${TECHSMART_SOAP_NAMESPACE}"
  xmlns:xsd="http://www.w3.org/2001/XMLSchema"
  xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
  xmlns:SOAP-ENC="http://schemas.xmlsoap.org/soap/encoding/"
  SOAP-ENV:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/">
  <SOAP-ENV:Body>
    <ns1:${method}>
      ${paramsXml}
    </ns1:${method}>
  </SOAP-ENV:Body>
</SOAP-ENV:Envelope>`;
}

function mapAxiosError(error: unknown): never {
  if (axios.isAxiosError(error)) {
  
    const axiosError = error as AxiosError;
    const networkCodes = [
      "ETIMEDOUT",
      "ECONNREFUSED",
      "ENOTFOUND",
      "EHOSTUNREACH",
      "ECONNABORTED",
    ];

    if (networkCodes.includes(axiosError.code || "")) {
      throw new TechSmartWsError(
        "No se pudo conectar con el webservice de TechSmart (ambiente de pruebas). " +
          "Es posible que aún no tengas acceso autorizado o que tu IP no esté en la whitelist. " +
          "Contacta a TechSmart para confirmar tu alta.",
        "CONNECTION_ERROR",
      );
    }
  }

  throw error;
}

function decodeXmlEntities(value: string): string {
  return value
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

function detectNonSoapResponse(xml: string): void {
  const trimmed = xml.trim();
  if (!trimmed) {
    throw new TechSmartWsError(
      "El webservice TechSmart devolvió una respuesta vacía",
      "INVALID_RESPONSE",
    );
  }

  if (/^\s*<!doctype html/i.test(trimmed) || /^\s*<html/i.test(trimmed)) {
    throw new TechSmartWsError(
      "El webservice TechSmart devolvió HTML en lugar de SOAP. Verifica URL, credenciales e IP autorizada.",
      "INVALID_RESPONSE",
    );
  }
}

function extractReturnValue(xml: string): string {
  detectNonSoapResponse(xml);

  const bodyMatch = xml.match(
    /<(?:[\w-]+:)?Body\b[^>]*>([\s\S]*?)<\/(?:[\w-]+:)?Body>/i,
  );

  if (!bodyMatch?.[1]) {
    throw new TechSmartWsError(
      "Respuesta SOAP inválida del webservice TechSmart (no se encontró Body)",
      "INVALID_RESPONSE",
    );
  }

  const bodyContent = bodyMatch[1];
  const returnMatch = bodyContent.match(
    /<return\b[^>]*>([\s\S]*?)<\/return>/i,
  );

  if (returnMatch?.[1] !== undefined) {
    return decodeXmlEntities(returnMatch[1].trim());
  }

  const resultMatch =
    bodyContent.match(
      /<(?:[\w-]+:)?(\w+Response)\b[^>]*>([\s\S]*?)<\/(?:[\w-]+:)?\1>/i,
    ) ?? bodyContent.match(/<(\w+Response)\b[^>]*>([\s\S]*?)<\/\1>/i);

  if (resultMatch?.[2] !== undefined) {
    const inner = resultMatch[2].trim();
    const nestedReturn = inner.match(/<return\b[^>]*>([\s\S]*?)<\/return>/i);
    if (nestedReturn?.[1] !== undefined) {
      return decodeXmlEntities(nestedReturn[1].trim());
    }
    return decodeXmlEntities(inner);
  }

  throw new TechSmartWsError(
    "No se pudo interpretar la respuesta del webservice TechSmart",
    "INVALID_RESPONSE",
  );
}

function formatTechSmartWsMessage(msg: unknown): string {
  if (typeof msg === "string" && msg.trim()) {
    return msg.trim();
  }

  if (msg == null) {
    return "Error en la respuesta del webservice TechSmart";
  }

  if (typeof msg === "object") {
    try {
      return JSON.stringify(msg);
    } catch {
      return "Error en la respuesta del webservice TechSmart";
    }
  }

  return String(msg);
}

function parseWsJson<T>(rawReturn: string, method = "unknown"): T {
  logTechSmartWs("parsed", method, { rawReturn });

  try {
    const parsed = JSON.parse(rawReturn) as TechSmartWsResponse<T>;

    logTechSmartWs("parsed", method, { error: parsed.error, msg: parsed.msg });

    if (parsed.error !== "no") {
      throw new TechSmartWsError(
        formatTechSmartWsMessage(parsed.msg),
        "WS_BUSINESS_ERROR",
      );
    }

    return parsed.msg;
  } catch (error) {
    if (error instanceof TechSmartWsError) {
      throw error;
    }

    logTechSmartWs("error", method, {
      message: "No se pudo parsear JSON del WS",
      rawReturn,
      error,
    });

    throw new TechSmartWsError(
      "No se pudo parsear la respuesta JSON del webservice TechSmart",
      "INVALID_RESPONSE",
    );
  }
}

async function callSoapMethod(
  method: string,
  params: Record<string, string>,
): Promise<string> {
  const envelope = buildSoapEnvelope(method, params);

  logTechSmartWs("request", method, {
    url: getWsUrl(),
    params: sanitizeTechSmartLogParams(method, params),
  });

  try {
    const response = await axios.post(getWsUrl(), envelope, {
      headers: {
        "Content-Type": "text/xml; charset=utf-8",
        SOAPAction: `${TECHSMART_SOAP_NAMESPACE}#${method}`,
      },
      timeout: TECHSMART_WS_TIMEOUT_MS,
      responseType: "text",
      transformResponse: [(data) => data],
      validateStatus: (status) => status >= 200 && status < 600,
      httpsAgent: getHttpsAgent(),
    });

    logTechSmartWs("response", method, {
      httpStatus: response.status,
      soapPreview: String(response.data ?? "").slice(0, 500),
    });

    if (response.status >= 400) {
      throw new TechSmartWsError(
        `El webservice TechSmart respondió HTTP ${response.status}`,
        "HTTP_ERROR",
      );
    }

    const rawReturn = extractReturnValue(String(response.data ?? ""));
    logTechSmartWs("response", method, { rawReturn });
    return rawReturn;
  } catch (error) {
    if (error instanceof TechSmartWsError) {
      logTechSmartWs("error", method, {
        code: error.code,
        message: error.message,
      });
      throw error;
    }
    logTechSmartWs("error", method, error);
    mapAxiosError(error);
  }
}

async function createSession(): Promise<{ usuario: string; sessionId: string }> {
  const { usuario, password } = getCredentials();
  const rawReturn = await callSoapMethod("fnLogin", {
    vchUsuario: usuario,
    vchPassword: password,
  });
  const sessionId = parseWsJson<string>(rawReturn, "fnLogin");
  logTechSmartWs("parsed", "fnLogin", {
    sessionId: `${String(sessionId).slice(0, 8)}...`,
  });

  return { usuario, sessionId: String(sessionId) };
}

type CachedTechSmartSession = {
  usuario: string;
  sessionId: string;
  expiresAt: number;
};

let cachedSession: CachedTechSmartSession | null = null;
let sessionRefreshPromise: Promise<CachedTechSmartSession> | null = null;

function getSessionTtlMs(): number {
  const configured = Number(process.env.TECHSMART_SESSION_TTL_MS);
  if (Number.isFinite(configured) && configured > 0) {
    return configured;
  }
  return 25 * 60 * 1000;
}

function invalidateCachedSession(): void {
  cachedSession = null;
}

function isSessionExpiredError(error: unknown): boolean {
  if (!(error instanceof TechSmartWsError)) {
    return false;
  }

  if (error.code !== "WS_BUSINESS_ERROR") {
    return false;
  }

  const message = error.message.toLowerCase();
  return (
    message.includes("sesion") ||
    message.includes("sesión") ||
    message.includes("session") ||
    message.includes("expir") ||
    message.includes("venc") ||
    message.includes("invalid") ||
    message.includes("no autenticado") ||
    message.includes("autentic") ||
    message.includes("login")
  );
}

async function acquireSession(forceRefresh = false): Promise<CachedTechSmartSession> {
  const now = Date.now();
  const refreshBufferMs = 30_000;

  if (
    !forceRefresh &&
    cachedSession &&
    cachedSession.expiresAt > now + refreshBufferMs
  ) {
    logTechSmartWs("parsed", "session-cache", {
      action: "reuse",
      sessionId: `${cachedSession.sessionId.slice(0, 8)}...`,
      expiresInMs: cachedSession.expiresAt - now,
    });
    return cachedSession;
  }

  if (sessionRefreshPromise && !forceRefresh) {
    return sessionRefreshPromise;
  }

  sessionRefreshPromise = (async () => {
    try {
      const session = await createSession();
      cachedSession = {
        ...session,
        expiresAt: Date.now() + getSessionTtlMs(),
      };

      logTechSmartWs("parsed", "session-cache", {
        action: forceRefresh ? "refreshed" : "created",
        sessionId: `${cachedSession.sessionId.slice(0, 8)}...`,
        ttlMs: getSessionTtlMs(),
      });

      return cachedSession;
    } finally {
      sessionRefreshPromise = null;
    }
  })();

  return sessionRefreshPromise;
}

async function withSession<T>(
  callback: (usuario: string, sessionId: string) => Promise<T>,
  sessionId?: string,
): Promise<T> {
  const execute = async (forceRefresh: boolean) => {
    if (sessionId) {
      const { usuario } = getCredentials();
      return callback(usuario, sessionId);
    }

    const session = await acquireSession(forceRefresh);
    return callback(session.usuario, session.sessionId);
  };

  try {
    return await execute(false);
  } catch (error) {
    if (!sessionId && isSessionExpiredError(error)) {
      invalidateCachedSession();
      logTechSmartWs("error", "session-cache", {
        action: "retry-after-expired",
        message: error instanceof Error ? error.message : error,
      });
      return execute(true);
    }

    throw error;
  }
}

export async function loginTechSmart(): Promise<string> {
  const session = await acquireSession(false);
  return session.sessionId;
}

export async function getMisDomiciliosEntrega(sessionId?: string) {
  return withSession(async (usuario, idSesion) => {
    const rawReturn = await callSoapMethod("fnMisDomiciliosEntrega", {
      vchUsuario: usuario,
      vchIdSesion: idSesion,
    });

    return parseWsJson<TechSmartDomicilioEntrega[]>(rawReturn, "fnMisDomiciliosEntrega");
  }, sessionId);
}

export async function getExistenciaProducto(
  cveProdProv: string,
  sessionId?: string,
) {
  return withSession(async (usuario, idSesion) => {
    const rawReturn = await callSoapMethod("fnExistenciaProducto", {
      vchUsuario: usuario,
      vchIdSesion: idSesion,
      vchCveProdProv: cveProdProv,
    });

    return parseWsJson<TechSmartExistenciaProducto>(
      rawReturn,
      "fnExistenciaProducto",
    );
  }, sessionId);
}

export async function generarPedidoTMM(
  xmlPedido: string,
  sessionId?: string,
) {
  return withSession(async (usuario, idSesion) => {
    const rawReturn = await callSoapMethod("fnGeneraPedidoTMM", {
      vchUsuario: usuario,
      vchIdSesion: idSesion,
      vchXMLPedido: xmlPedido,
    });

    return parseWsJson<string>(rawReturn, "fnGeneraPedidoTMM");
  }, sessionId);
}

export async function relacionarPedidoGuia(
  params: {
    folioPedido: string;
    guiaPedido: string;
    archivoPdfGuiaBase64: string;
    nombrePaqueteria: string;
  },
  sessionId?: string,
) {
  return withSession(async (usuario, idSesion) => {
    const rawReturn = await callSoapMethod("fnRelacionaPedidoGuia", {
      vchUsuario: usuario,
      vchIdSesion: idSesion,
      vchFolioPedido: params.folioPedido,
      vchGuiaPedido: params.guiaPedido,
      binArchivoPdfGuia: params.archivoPdfGuiaBase64,
      nombrePaqueteria: params.nombrePaqueteria,
    });

    return parseWsJson<string>(rawReturn, "fnRelacionaPedidoGuia");
  }, sessionId);
}

export async function facturarPedido(
  folioPedido: string,
  sessionId?: string,
) {
  return withSession(async (usuario, idSesion) => {
    const rawReturn = await callSoapMethod("fnFacturaPedido", {
      Login: usuario,
      idSesion: idSesion,
      vchFolioPedido: folioPedido,
    });

    return parseWsJson<TechSmartFacturaPedido>(rawReturn, "fnFacturaPedido");
  }, sessionId);
}
