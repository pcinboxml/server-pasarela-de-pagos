import { prisma } from "../../db/prismaClient";
import { TECHSMART_PROVIDER_ID } from "../../constants/techsmart.constants";
import { TechSmartPedidoTMMInput } from "../../interfaces/techsmart-pedido.interface";
import {
  generarPedidoTMM,
  facturarPedido,
  relacionarPedidoGuia,
  TechSmartWsError,
  isTechSmartWsConfigured,
} from "../../config/techsmart.client";
import { buildPedidoTMMXml } from "./pedido-xml.builder";
import { logTechSmartService } from "../../utils/techsmart-logger.util";
import {
  canDelegateTechSmartToProveedores,
  postTechSmartToProveedores,
} from "./techsmart-proveedores.client";

export { TechSmartWsError };

export class TechSmartValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TechSmartValidationError";
  }
}

type TechSmartProductRecord = {
  idProduct: bigint | number;
  idProductExt: string | null;
  name: string;
  providerId: bigint | number;
};

export async function validateTechSmartProducts(
  idProducts: number[],
): Promise<TechSmartProductRecord[]> {
  if (!Array.isArray(idProducts) || idProducts.length === 0) {
    throw new TechSmartValidationError(
      "Debes enviar al menos un idProduct de TechSmart",
    );
  }

  const products = await prisma.products.findMany({
    where: {
      idProduct: { in: idProducts.map(Number) },
      providerId: TECHSMART_PROVIDER_ID,
      active: 1,
    },
    select: {
      idProduct: true,
      idProductExt: true,
      name: true,
      providerId: true,
    },
  });

  const foundIds = new Set(
    products.map((p: TechSmartProductRecord) => Number(p.idProduct)),
  );
  const missingIds = idProducts.filter((id) => !foundIds.has(Number(id)));

  if (missingIds.length > 0) {
    throw new TechSmartValidationError(
      `Los siguientes productos no pertenecen a TechSmart (providerId 2) o no existen: ${missingIds.join(", ")}`,
    );
  }

  const withoutExt = products.filter((p: TechSmartProductRecord) => !p.idProductExt);
  if (withoutExt.length > 0) {
    throw new TechSmartValidationError(
      `Los productos ${withoutExt.map((p: TechSmartProductRecord) => Number(p.idProduct)).join(", ")} no tienen idProductExt`,
    );
  }

  return products;
}

export async function crearPedido(params: {
  xmlPedido?: string;
  pedido?: TechSmartPedidoTMMInput;
  idProducts?: number[];
  sessionId?: string;
  authUserId?: number;
}) {
  if (params.idProducts?.length) {
    const products = await validateTechSmartProducts(params.idProducts);
    const allowedCodes = new Set(
      products.map((p) => String(p.idProductExt)),
    );

    const pedidoProductos =
      params.pedido?.Productos ||
      extractProductosFromXml(params.xmlPedido || "");

    for (const item of pedidoProductos) {
      if (!allowedCodes.has(String(item.CodProducto))) {
        throw new TechSmartValidationError(
          `El CodProducto "${item.CodProducto}" no pertenece a los idProducts TechSmart enviados`,
        );
      }
    }
  }

  const willDelegate = canDelegateTechSmartToProveedores(params.authUserId);

  logTechSmartService("crearPedido", "in", {
    idProducts: params.idProducts,
    delegate: willDelegate,
  });

  if (willDelegate) {
    if (!params.pedido) {
      throw new TechSmartValidationError(
        "Debes enviar el objeto pedido para delegar a server-proveedores",
      );
    }

    const data = await postTechSmartToProveedores<{
      folioPedido: string;
      xmlPedido?: string;
    }>(
      "/generarPedidoTechSmart",
      {
        pedido: params.pedido,
        ...(params.idProducts?.length ? { idProducts: params.idProducts } : {}),
        ...(params.sessionId ? { sessionId: params.sessionId } : {}),
      },
      Number(params.authUserId),
    );

    const result = {
      folioPedido: String(data.folioPedido),
      xmlPedido: data.xmlPedido ?? "",
    };
    logTechSmartService("crearPedido", "out", { ...result, via: "server-proveedores" });
    return result;
  }

  const xmlPedido = params.xmlPedido || buildPedidoFromInput(params.pedido);

  if (!isTechSmartWsConfigured()) {
    throw new TechSmartWsError(
      "[techsmart] Sin credenciales WS ni delegación a server-proveedores (authUserId requerido)",
      "CONFIG_ERROR",
    );
  }

  const folioPedido = await generarPedidoTMM(xmlPedido, params.sessionId);
  logTechSmartService("crearPedido", "out", { folioPedido });

  return { folioPedido, xmlPedido };
}

function resolveTechSmartCveCliente(): string {
  const cveCliente = (process.env.CLIENT_WS_TECHSMART || "").trim();
  if (!cveCliente) {
    throw new TechSmartValidationError(
      "Falta CLIENT_WS_TECHSMART (CveCliente). Configúralo en server-pasarela-de-pagos o usa delegación a server-proveedores.",
    );
  }
  return cveCliente;
}

function buildPedidoFromInput(pedido?: TechSmartPedidoTMMInput): string {
  if (!pedido) {
    throw new TechSmartValidationError(
      "Debes enviar xmlPedido o el objeto pedido en el body",
    );
  }

  if (!pedido.Productos?.length) {
    throw new TechSmartValidationError(
      "El pedido debe incluir al menos un producto TechSmart",
    );
  }

  const defaultCliente = resolveTechSmartCveCliente();
  const pedidoNormalizado: TechSmartPedidoTMMInput = {
    ...pedido,
    Emisor: {
      ...pedido.Emisor,
      CveCliente: pedido.Emisor.CveCliente?.trim() || defaultCliente,
    },
  };

  return buildPedidoTMMXml(pedidoNormalizado);
}

function extractProductosFromXml(xmlPedido: string) {
  const matches = [...xmlPedido.matchAll(/CodProducto="([^"]+)"/g)];
  return matches.map((match) => ({ CodProducto: match[1] || "" }));
}

export async function vincularGuiaPedido(params: {
  folioPedido: string;
  guiaPedido: string;
  archivoPdfGuiaBase64: string;
  nombrePaqueteria: string;
  sessionId?: string;
  authUserId?: number;
}) {
  logTechSmartService("vincularGuiaPedido", "in", {
    folioPedido: params.folioPedido,
    guiaPedido: params.guiaPedido,
    nombrePaqueteria: params.nombrePaqueteria,
    pdfLength: params.archivoPdfGuiaBase64.length,
  });

  if (canDelegateTechSmartToProveedores(params.authUserId)) {
    const data = await postTechSmartToProveedores<{ result: string }>(
      "/relacionarGuiaPedidoTechSmart",
      {
        folioPedido: params.folioPedido,
        guiaPedido: params.guiaPedido,
        archivoPdfGuiaBase64: params.archivoPdfGuiaBase64,
        nombrePaqueteria: params.nombrePaqueteria,
        ...(params.sessionId ? { sessionId: params.sessionId } : {}),
      },
      Number(params.authUserId),
    );
    logTechSmartService("vincularGuiaPedido", "out", {
      result: data.result,
      via: "server-proveedores",
    });
    return { result: data.result };
  }

  const result = await relacionarPedidoGuia(
    {
      folioPedido: params.folioPedido,
      guiaPedido: params.guiaPedido,
      archivoPdfGuiaBase64: params.archivoPdfGuiaBase64,
      nombrePaqueteria: params.nombrePaqueteria,
    },
    params.sessionId,
  );
  logTechSmartService("vincularGuiaPedido", "out", { result });

  return { result };
}

export async function consultarFacturaPedido(
  folioPedido: string,
  sessionId?: string,
  authUserId?: number,
) {
  logTechSmartService("consultarFacturaPedido", "in", { folioPedido });

  if (canDelegateTechSmartToProveedores(authUserId)) {
    const data = await postTechSmartToProveedores<{ factura: Record<string, string> }>(
      "/facturarPedidoTechSmart",
      {
        folioPedido,
        ...(sessionId ? { sessionId } : {}),
      },
      Number(authUserId),
    );
    logTechSmartService("consultarFacturaPedido", "out", {
      factura: data.factura,
      via: "server-proveedores",
    });
    return { factura: data.factura };
  }

  const factura = await facturarPedido(folioPedido, sessionId);
  logTechSmartService("consultarFacturaPedido", "out", { factura });
  return { factura };
}
