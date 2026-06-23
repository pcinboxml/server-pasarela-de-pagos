import axios from "axios";
import {
  getExistenciaProducto,
  TechSmartWsError,
} from "../../config/techsmart.client";
import { resolveTechSmartDbStock } from "./techsmart-stock.util";
import { logTechSmartService } from "../../utils/techsmart-logger.util";

export type TechSmartExistenciaResult = {
  Existencia: string | number;
  Descripcion?: string;
  source?: "techsmart_ws" | "db_fallback";
};

function buildDbExistenciaResult(
  idProductExt: string,
  stock: number,
  label?: string,
): TechSmartExistenciaResult {
  return {
    Existencia: stock,
    Descripcion: label || idProductExt,
    source: "db_fallback",
  };
}

async function tryTechSmartDbStockFallback(
  idProductExt: string,
  options?: { idProduct?: number; storeId?: number | string | bigint | null },
): Promise<TechSmartExistenciaResult | null> {
  if (!options?.idProduct) {
    return null;
  }

  const dbStock = await resolveTechSmartDbStock(
    Number(options.idProduct),
    options.storeId ?? null,
  );

  if (dbStock == null) {
    return null;
  }

  console.warn(
    `[techsmart] Usando stock BD (${dbStock}) para ${idProductExt} (idProduct ${options.idProduct}).`,
  );

  return buildDbExistenciaResult(idProductExt, dbStock);
}

export function hasTechSmartWsCredentials(): boolean {
  const usuario = process.env.CLIENT_WS_TECHSMART || "";
  const password =
    process.env.PASSWORD_WSTECHSMART ||
    process.env.PASSWORD_WS_TECHSMART ||
    "";

  return Boolean(usuario && password);
}

function getProveedoresApiBase(): string {
  const configured =
    process.env.BASE_URL_API_PROVEEDOR ||
    process.env.API_URL_PROVEEDOR ||
    "";

  if (configured) {
    return configured.replace(/\/$/, "");
  }

  if (process.env.NODE_ENV === "local") {
    return "http://localhost:8001/api/v1";
  }

  return "";
}

export async function fetchTechSmartExistencia(
  idProductExt: string,
  options?: {
    idProduct?: number;
    authHeader?: string;
    storeId?: number | string | bigint | null;
  },
): Promise<TechSmartExistenciaResult> {
  logTechSmartService("fetchTechSmartExistencia", "in", {
    idProductExt,
    idProduct: options?.idProduct,
    storeId: options?.storeId,
  });

  if (process.env.NODE_ENV === "local" && options?.idProduct) {
    const localStock = await tryTechSmartDbStockFallback(idProductExt, options);
    if (localStock) {
      logTechSmartService("fetchTechSmartExistencia", "out", localStock);
      return localStock;
    }
  }

  if (hasTechSmartWsCredentials()) {
    try {
      const existencia = await getExistenciaProducto(idProductExt);
      const result = { ...existencia, source: "techsmart_ws" as const };
      logTechSmartService("fetchTechSmartExistencia", "out", result);
      return result;
    } catch (error) {
      const fallback = await tryTechSmartDbStockFallback(idProductExt, options);
      if (fallback) {
        logTechSmartService("fetchTechSmartExistencia", "out", fallback);
        return fallback;
      }
      logTechSmartService("fetchTechSmartExistencia", "error", error);
      throw error;
    }
  }

  const base = getProveedoresApiBase();
  const authHeader = options?.authHeader;

  if (!base || !authHeader) {
    const fallback = await tryTechSmartDbStockFallback(idProductExt, options);
    if (fallback) {
      return fallback;
    }

    throw new TechSmartWsError(
      "[techsmart] No configurado en pasarela. Agrega credenciales WS o BASE_URL_API_PROVEEDOR apuntando a server-proveedores.",
      "CONFIG_ERROR",
    );
  }

  try {
    const resp = await axios.post(
      `${base}/getExistenciaProductTechSmart`,
      {
        ...(options?.idProduct ? { idProduct: options.idProduct } : {}),
        idProductExt,
      },
      {
        headers: {
          Authorization: authHeader,
          "ngrok-skip-browser-warning": "true",
        },
        timeout: 20000,
      },
    );

    const payload = resp.data?.data;
    const existencia = payload?.existencia;
    const stock =
      payload?.stock ??
      existencia?.Existencia ??
      existencia?.existencia;

    if (stock == null) {
      throw new TechSmartWsError(
        "Respuesta inválida de existencia TechSmart (server-proveedores).",
        "INVALID_RESPONSE",
      );
    }

    const result: TechSmartExistenciaResult = {
      Existencia: stock,
      Descripcion:
        existencia?.Descripcion ??
        payload?.name ??
        idProductExt,
      source:
        payload?.source === "db_fallback" ? "db_fallback" : "techsmart_ws",
    };
    logTechSmartService("fetchTechSmartExistencia", "out", {
      ...result,
      via: "server-proveedores",
    });
    return result;
  } catch (error) {
    const fallback = await tryTechSmartDbStockFallback(idProductExt, options);
    if (fallback) {
      logTechSmartService("fetchTechSmartExistencia", "out", fallback);
      return fallback;
    }

    if (error instanceof TechSmartWsError) {
      logTechSmartService("fetchTechSmartExistencia", "error", error);
      throw error;
    }

    if (axios.isAxiosError(error)) {
      const status = error.response?.status;
      const apiMessage = (error.response?.data as { message?: string })?.message;
      const message =
        apiMessage ||
        (status
          ? `server-proveedores respondió HTTP ${status}`
          : error.message);

      throw new TechSmartWsError(
        `No se pudo consultar existencia TechSmart vía server-proveedores: ${message}`,
        status === 401 ? "AUTH_ERROR" : "HTTP_ERROR",
      );
    }

    throw error;
  }
}
