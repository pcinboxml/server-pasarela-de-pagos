import { prisma } from "../../db/prismaClient";
import { TECHSMART_PROVIDER_ID } from "../../constants/techsmart.constants";
import { TechSmartPedidoTMMInput } from "../../interfaces/techsmart-pedido.interface";
import {
  generarPedidoTMM,
  facturarPedido,
  relacionarPedidoGuia,
  TechSmartWsError,
} from "../../config/techsmart.client";
import { buildPedidoTMMXml } from "./pedido-xml.builder";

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

  const xmlPedido = params.xmlPedido || buildPedidoFromInput(params.pedido);
  const folioPedido = await generarPedidoTMM(xmlPedido, params.sessionId);

  return { folioPedido, xmlPedido };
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

  const defaultCliente = process.env.CLIENT_WS_TECHSMART || "";
  const pedidoNormalizado: TechSmartPedidoTMMInput = {
    ...pedido,
    Emisor: {
      ...pedido.Emisor,
      CveCliente: pedido.Emisor.CveCliente || defaultCliente,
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
}) {
  const result = await relacionarPedidoGuia(
    {
      folioPedido: params.folioPedido,
      guiaPedido: params.guiaPedido,
      archivoPdfGuiaBase64: params.archivoPdfGuiaBase64,
      nombrePaqueteria: params.nombrePaqueteria,
    },
    params.sessionId,
  );

  return { result };
}

export async function consultarFacturaPedido(
  folioPedido: string,
  sessionId?: string,
) {
  const factura = await facturarPedido(folioPedido, sessionId);
  return { factura };
}
