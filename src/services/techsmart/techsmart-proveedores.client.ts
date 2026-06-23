import axios from "axios";
import jwt from "jsonwebtoken";
import { TechSmartWsError } from "../../config/techsmart.client";
import { logTechSmartService } from "../../utils/techsmart-logger.util";

export function getProveedoresApiBase(): string {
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

export function canDelegateTechSmartToProveedores(
  authUserId?: number | null,
): boolean {
  return (
    Boolean(getProveedoresApiBase()) &&
    authUserId != null &&
    Number.isFinite(Number(authUserId)) &&
    Number(authUserId) > 0
  );
}

export function buildProveedoresServiceAuthHeader(userId: number): string {
  const secret = process.env.KEY_JWT || "";
  if (!secret) {
    throw new TechSmartWsError(
      "[techsmart] KEY_JWT no configurado en server-pasarela-de-pagos",
      "CONFIG_ERROR",
    );
  }

  const token = jwt.sign({ idUser: Number(userId) }, secret, {
    expiresIn: "10m",
  });

  return `Bearer ${token}`;
}

export async function postTechSmartToProveedores<T>(
  path: string,
  body: Record<string, unknown>,
  authUserId: number,
): Promise<T> {
  const base = getProveedoresApiBase();
  if (!base) {
    throw new TechSmartWsError(
      "[techsmart] BASE_URL_API_PROVEEDOR no configurado",
      "CONFIG_ERROR",
    );
  }

  const url = `${base}${path.startsWith("/") ? path : `/${path}`}`;

  logTechSmartService("postTechSmartToProveedores", "in", {
    url,
    authUserId,
    bodyKeys: Object.keys(body),
  });

  try {
    const resp = await axios.post(url, body, {
      headers: {
        Authorization: buildProveedoresServiceAuthHeader(authUserId),
        "ngrok-skip-browser-warning": "true",
      },
      timeout: 90_000,
    });

    if (resp.data?.ok === false) {
      throw new TechSmartWsError(
        String(resp.data?.message || "Error en server-proveedores TechSmart"),
        "HTTP_ERROR",
      );
    }

    const data = resp.data?.data as T;
    logTechSmartService("postTechSmartToProveedores", "out", { url, ok: true });
    return data;
  } catch (error) {
    if (error instanceof TechSmartWsError) {
      throw error;
    }

    if (axios.isAxiosError(error)) {
      const status = error.response?.status;
      const apiMessage = (error.response?.data as { message?: string })?.message;
      throw new TechSmartWsError(
        apiMessage ||
          (status
            ? `server-proveedores respondió HTTP ${status}`
            : error.message),
        status === 401 ? "AUTH_ERROR" : "HTTP_ERROR",
      );
    }

    throw error;
  }
}
