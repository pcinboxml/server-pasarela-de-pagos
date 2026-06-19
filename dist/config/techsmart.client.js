"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.TechSmartWsError = void 0;
exports.loginTechSmart = loginTechSmart;
exports.getMisDomiciliosEntrega = getMisDomiciliosEntrega;
exports.getExistenciaProducto = getExistenciaProducto;
exports.generarPedidoTMM = generarPedidoTMM;
exports.relacionarPedidoGuia = relacionarPedidoGuia;
exports.facturarPedido = facturarPedido;
const axios_1 = __importDefault(require("axios"));
const xml2js_1 = require("xml2js");
const techsmart_constants_1 = require("../constants/techsmart.constants");
class TechSmartWsError extends Error {
    code;
    constructor(message, code = "WS_ERROR") {
        super(message);
        this.name = "TechSmartWsError";
        this.code = code;
    }
}
exports.TechSmartWsError = TechSmartWsError;
function getCredentials() {
    const usuario = process.env.CLIENT_WS_TECHSMART || "";
    const password = process.env.PASSWORD_WSTECHSMART ||
        process.env.PASSWORD_WS_TECHSMART ||
        "";
    if (!usuario || !password) {
        throw new TechSmartWsError("Faltan las variables CLIENT_WS_TECHSMART y PASSWORD_WSTECHSMART", "CONFIG_ERROR");
    }
    return { usuario, password };
}
function getWsUrl() {
    return process.env.WS_TECHSMART_URL || techsmart_constants_1.TECHSMART_WS_DEFAULT_URL;
}
function escapeXml(value) {
    return value
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&apos;");
}
function buildSoapEnvelope(method, params) {
    const paramsXml = Object.entries(params)
        .map(([key, value]) => `<${key}>${escapeXml(String(value))}</${key}>`)
        .join("");
    return `<?xml version="1.0" encoding="utf-8"?>
<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/" xmlns:urn="${techsmart_constants_1.TECHSMART_SOAP_NAMESPACE}">
  <soap:Body>
    <urn:${method}>
      ${paramsXml}
    </urn:${method}>
  </soap:Body>
</soap:Envelope>`;
}
function mapAxiosError(error) {
    if (axios_1.default.isAxiosError(error)) {
        const axiosError = error;
        const networkCodes = [
            "ETIMEDOUT",
            "ECONNREFUSED",
            "ENOTFOUND",
            "EHOSTUNREACH",
            "ECONNABORTED",
        ];
        if (networkCodes.includes(axiosError.code || "")) {
            throw new TechSmartWsError("No se pudo conectar con el webservice de TechSmart (ambiente de pruebas). " +
                "Es posible que aún no tengas acceso autorizado o que tu IP no esté en la whitelist. " +
                "Contacta a TechSmart para confirmar tu alta.", "CONNECTION_ERROR");
        }
    }
    throw error;
}
async function extractReturnValue(xml) {
    const parsed = await (0, xml2js_1.parseStringPromise)(xml, {
        explicitArray: false,
        ignoreAttrs: true,
    });
    const body = parsed?.["soap:Envelope"]?.["soap:Body"] || parsed?.Envelope?.Body;
    if (!body || typeof body !== "object") {
        throw new TechSmartWsError("Respuesta SOAP inválida del webservice TechSmart", "INVALID_RESPONSE");
    }
    const responseKey = Object.keys(body).find((key) => key.endsWith("Response"));
    if (!responseKey) {
        throw new TechSmartWsError("No se encontró la respuesta del webservice TechSmart", "INVALID_RESPONSE");
    }
    const responseBody = body[responseKey];
    const rawReturn = responseBody?.return ??
        responseBody?.[`${responseKey.replace("Response", "")}Result`] ??
        Object.values(responseBody || {})[0];
    if (typeof rawReturn === "string") {
        return rawReturn;
    }
    if (rawReturn && typeof rawReturn === "object") {
        const nestedReturn = rawReturn.return;
        if (typeof nestedReturn === "string") {
            return nestedReturn;
        }
    }
    throw new TechSmartWsError("No se pudo interpretar la respuesta del webservice TechSmart", "INVALID_RESPONSE");
}
function parseWsJson(rawReturn) {
    try {
        const parsed = JSON.parse(rawReturn);
        if (parsed.error !== "no") {
            throw new TechSmartWsError(typeof parsed.msg === "string"
                ? parsed.msg
                : "Error en la respuesta del webservice TechSmart", "WS_BUSINESS_ERROR");
        }
        return parsed.msg;
    }
    catch (error) {
        if (error instanceof TechSmartWsError) {
            throw error;
        }
        throw new TechSmartWsError("No se pudo parsear la respuesta JSON del webservice TechSmart", "INVALID_RESPONSE");
    }
}
async function callSoapMethod(method, params) {
    const envelope = buildSoapEnvelope(method, params);
    try {
        const response = await axios_1.default.post(getWsUrl(), envelope, {
            headers: {
                "Content-Type": "text/xml; charset=utf-8",
                SOAPAction: `${techsmart_constants_1.TECHSMART_SOAP_NAMESPACE}#${method}`,
            },
            timeout: techsmart_constants_1.TECHSMART_WS_TIMEOUT_MS,
            responseType: "text",
            transformResponse: [(data) => data],
        });
        return extractReturnValue(response.data);
    }
    catch (error) {
        mapAxiosError(error);
    }
}
async function createSession() {
    const { usuario, password } = getCredentials();
    const rawReturn = await callSoapMethod("fnLogin", {
        vchUsuario: usuario,
        vchPassword: password,
    });
    const sessionId = parseWsJson(rawReturn);
    return { usuario, sessionId: String(sessionId) };
}
async function withSession(callback, sessionId) {
    if (sessionId) {
        const { usuario } = getCredentials();
        return callback(usuario, sessionId);
    }
    const session = await createSession();
    return callback(session.usuario, session.sessionId);
}
async function loginTechSmart() {
    const session = await createSession();
    return session.sessionId;
}
async function getMisDomiciliosEntrega(sessionId) {
    return withSession(async (usuario, idSesion) => {
        const rawReturn = await callSoapMethod("fnMisDomiciliosEntrega", {
            vchUsuario: usuario,
            vchIdSesion: idSesion,
        });
        return parseWsJson(rawReturn);
    }, sessionId);
}
async function getExistenciaProducto(cveProdProv, sessionId) {
    return withSession(async (usuario, idSesion) => {
        const rawReturn = await callSoapMethod("fnExistenciaProducto", {
            vchUsuario: usuario,
            vchIdSesion: idSesion,
            vchCveProdProv: cveProdProv,
        });
        return parseWsJson(rawReturn);
    }, sessionId);
}
async function generarPedidoTMM(xmlPedido, sessionId) {
    return withSession(async (usuario, idSesion) => {
        const rawReturn = await callSoapMethod("fnGeneraPedidoTMM", {
            vchUsuario: usuario,
            vchIdSesion: idSesion,
            vchXMLPedido: xmlPedido,
        });
        return parseWsJson(rawReturn);
    }, sessionId);
}
async function relacionarPedidoGuia(params, sessionId) {
    return withSession(async (usuario, idSesion) => {
        const rawReturn = await callSoapMethod("fnRelacionaPedidoGuia", {
            vchUsuario: usuario,
            vchIdSesion: idSesion,
            vchFolioPedido: params.folioPedido,
            vchGuiaPedido: params.guiaPedido,
            binArchivoPdfGuia: params.archivoPdfGuiaBase64,
            nombrePaqueteria: params.nombrePaqueteria,
        });
        return parseWsJson(rawReturn);
    }, sessionId);
}
async function facturarPedido(folioPedido, sessionId) {
    return withSession(async (usuario, idSesion) => {
        const rawReturn = await callSoapMethod("fnFacturaPedido", {
            Login: usuario,
            idSesion: idSesion,
            vchFolioPedido: folioPedido,
        });
        return parseWsJson(rawReturn);
    }, sessionId);
}
//# sourceMappingURL=techsmart.client.js.map