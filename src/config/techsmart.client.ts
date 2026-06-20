import axios, { AxiosError } from "axios";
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

export class TechSmartWsError extends Error {
  readonly code: string;

  constructor(message: string, code = "WS_ERROR") {
    super(message);
    this.name = "TechSmartWsError";
    this.code = code;
  }
}

function getCredentials() {
  const usuario = process.env.CLIENT_WS_TECHSMART || "";
  const password =
    process.env.PASSWORD_WSTECHSMART ||
    process.env.PASSWORD_WS_TECHSMART ||
    "";

  if (!usuario || !password) {
    throw new TechSmartWsError(
      "Faltan las variables CLIENT_WS_TECHSMART y PASSWORD_WSTECHSMART",
      "CONFIG_ERROR",
    );
  }

  return { usuario, password };
}

function getWsUrl(): string {
  return process.env.WS_TECHSMART_URL || TECHSMART_WS_DEFAULT_URL;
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
    .map(([key, value]) => `<${key}>${escapeXml(String(value))}</${key}>`)
    .join("");

  return `<?xml version="1.0" encoding="utf-8"?>
<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/" xmlns:urn="${TECHSMART_SOAP_NAMESPACE}">
  <soap:Body>
    <urn:${method}>
      ${paramsXml}
    </urn:${method}>
  </soap:Body>
</soap:Envelope>`;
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

function extractReturnValue(xml: string): string {
  const bodyMatch = xml.match(
    /<(?:[\w]+:)?Body\b[^>]*>([\s\S]*?)<\/(?:[\w]+:)?Body>/i,
  );

  if (!bodyMatch?.[1]) {
    throw new TechSmartWsError(
      "Respuesta SOAP inválida del webservice TechSmart",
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
      /<(?:[\w]+:)?(\w+Result)\b[^>]*>([\s\S]*?)<\/[\w]+:\1>/i,
    ) ?? bodyContent.match(/<(\w+Result)\b[^>]*>([\s\S]*?)<\/\1>/i);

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

function parseWsJson<T>(rawReturn: string): T {
  try {
    const parsed = JSON.parse(rawReturn) as TechSmartWsResponse<T>;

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

  try {
    const response = await axios.post(getWsUrl(), envelope, {
      headers: {
        "Content-Type": "text/xml; charset=utf-8",
        SOAPAction: `${TECHSMART_SOAP_NAMESPACE}#${method}`,
      },
      timeout: TECHSMART_WS_TIMEOUT_MS,
      responseType: "text",
      transformResponse: [(data) => data],
    });

    return extractReturnValue(response.data);
  } catch (error) {
    mapAxiosError(error);
  }
}

async function createSession(): Promise<{ usuario: string; sessionId: string }> {
  const { usuario, password } = getCredentials();
  const rawReturn = await callSoapMethod("fnLogin", {
    vchUsuario: usuario,
    vchPassword: password,
  });
  const sessionId = parseWsJson<string>(rawReturn);

  return { usuario, sessionId: String(sessionId) };
}

async function withSession<T>(
  callback: (usuario: string, sessionId: string) => Promise<T>,
  sessionId?: string,
): Promise<T> {
  if (sessionId) {
    const { usuario } = getCredentials();
    return callback(usuario, sessionId);
  }

  const session = await createSession();
  return callback(session.usuario, session.sessionId);
}

export async function loginTechSmart(): Promise<string> {
  const session = await createSession();
  return session.sessionId;
}

export async function getMisDomiciliosEntrega(sessionId?: string) {
  return withSession(async (usuario, idSesion) => {
    const rawReturn = await callSoapMethod("fnMisDomiciliosEntrega", {
      vchUsuario: usuario,
      vchIdSesion: idSesion,
    });

    return parseWsJson<TechSmartDomicilioEntrega[]>(rawReturn);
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

    return parseWsJson<TechSmartExistenciaProducto>(rawReturn);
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

    return parseWsJson<string>(rawReturn);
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

    return parseWsJson<string>(rawReturn);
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

    return parseWsJson<TechSmartFacturaPedido>(rawReturn);
  }, sessionId);
}
