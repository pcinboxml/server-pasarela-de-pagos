import {
  TECHSMART_PROVIDER_ID,
  TECHSMART_WEB_SERVICE_BRANCH_NAMES,
} from "../../constants/techsmart.constants";
import { prisma } from "../../db/prismaClient";
import { TechSmartWsError } from "../../config/techsmart.client";
import { generateUniqueTrackingNumber } from "../utils";
import { buildPedidoTMMXml } from "./pedido-xml.builder";
import { generateShippingGuidePdfBase64 } from "./guide-pdf.service";
import {
  buildPedidoFromPcinboxOrder,
  BuildPedidoOptions,
  mapShippingMethodToPaqueteria,
  PcinboxOrderForTechSmart,
  requiresCarrierGuideForShipment,
} from "./order-pedido.mapper";
import {
  consultarFacturaPedido,
  crearPedido,
  TechSmartValidationError,
  vincularGuiaPedido,
} from "./techsmart.service";
import { validateTechSmartStockForOrderSales } from "./stock-validation.service";
import { logTechSmartService } from "../../utils/techsmart-logger.util";

const TERMINAL_PEDIDO_STATUSES = new Set(["sent", "guide_linked", "invoiced"]);

type TechsmartOrderStatus =
  | "pending"
  | "sent"
  | "guide_linked"
  | "invoiced"
  | "failed";

async function loadOrderForTechSmart(idOrder: number) {
  const order = await prisma.order.findFirst({
    where: {
      idOrder: Number(idOrder),
      active: 1,
    },
    include: {
      users: {
        include: {
          addresses: true,
          billing: true,
        },
      },
      sales: {
        include: {
          products: true,
        },
      },
      shipments: {
        include: {
          addresses: true,
        },
      },
      techsmart_orders: true,
    },
  });

  if (!order) {
    throw new TechSmartValidationError(`Orden ${idOrder} no encontrada`);
  }

  return order;
}

async function orderHasTechSmartWebServiceItems(
  _order: Awaited<ReturnType<typeof loadOrderForTechSmart>>,
): Promise<boolean> {
  return TECHSMART_WEB_SERVICE_BRANCH_NAMES.length > 0;
}

async function upsertTechsmartOrderRecord(params: {
  idOrder: number;
  folioPedido?: string | null;
  xmlPedido?: string | null;
  guiaPedido?: string | null;
  nombrePaqueteria?: string | null;
  folioFactura?: string | null;
  fechaFactura?: string | null;
  plazoFactura?: string | null;
  status?: TechsmartOrderStatus;
  wsError?: string | null;
}) {
  return prisma.techsmart_orders.upsert({
    where: { idOrder: BigInt(params.idOrder) },
    create: {
      idOrder: BigInt(params.idOrder),
      folioPedido: params.folioPedido ?? null,
      xmlPedido: params.xmlPedido ?? null,
      guiaPedido: params.guiaPedido ?? null,
      nombrePaqueteria: params.nombrePaqueteria ?? null,
      folioFactura: params.folioFactura ?? null,
      fechaFactura: params.fechaFactura ?? null,
      plazoFactura: params.plazoFactura ?? null,
      status: params.status ?? "pending",
      wsError: params.wsError ?? null,
    },
    update: {
      ...(params.folioPedido !== undefined ? { folioPedido: params.folioPedido } : {}),
      ...(params.xmlPedido !== undefined ? { xmlPedido: params.xmlPedido } : {}),
      ...(params.guiaPedido !== undefined ? { guiaPedido: params.guiaPedido } : {}),
      ...(params.nombrePaqueteria !== undefined
        ? { nombrePaqueteria: params.nombrePaqueteria }
        : {}),
      ...(params.folioFactura !== undefined ? { folioFactura: params.folioFactura } : {}),
      ...(params.fechaFactura !== undefined ? { fechaFactura: params.fechaFactura } : {}),
      ...(params.plazoFactura !== undefined ? { plazoFactura: params.plazoFactura } : {}),
      ...(params.status !== undefined ? { status: params.status } : {}),
      ...(params.wsError !== undefined ? { wsError: params.wsError } : {}),
    },
  });
}

function serializeTechsmartOrder(record: {
  idTechsmartOrder: bigint;
  idOrder: bigint;
  folioPedido: string | null;
  guiaPedido: string | null;
  nombrePaqueteria: string | null;
  folioFactura: string | null;
  fechaFactura: string | null;
  plazoFactura: string | null;
  status: string;
  wsError: string | null;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    idTechsmartOrder: Number(record.idTechsmartOrder),
    idOrder: Number(record.idOrder),
    folioPedido: record.folioPedido,
    guiaPedido: record.guiaPedido,
    nombrePaqueteria: record.nombrePaqueteria,
    folioFactura: record.folioFactura,
    fechaFactura: record.fechaFactura,
    plazoFactura: record.plazoFactura,
    status: record.status,
    wsError: record.wsError,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

export async function previewPedidoFromOrder(
  idOrder: number,
  options: BuildPedidoOptions = {},
) {
  logTechSmartService("previewPedidoFromOrder", "in", { idOrder, options });
  const order = await loadOrderForTechSmart(idOrder);
  const pedido = buildPedidoFromPcinboxOrder(
    order as unknown as PcinboxOrderForTechSmart,
    options,
  );
  const xmlPedido = buildPedidoTMMXml(pedido);

  const result = {
    idOrder,
    pedido,
    xmlPedido,
    idProducts: order.sales
      .filter((sale) => Number(sale.products.providerId) === TECHSMART_PROVIDER_ID)
      .map((sale) => Number(sale.products.idProduct)),
  };
  logTechSmartService("previewPedidoFromOrder", "out", {
    idOrder,
    idProducts: result.idProducts,
    xmlLength: xmlPedido.length,
  });
  return result;
}

function shipmentNeedsTrackingNumber(shipment: {
  shipping_method: string | null;
}) {
  return requiresCarrierGuideForShipment(shipment.shipping_method);
}

export async function assignTrackingForTechSmartShipments(idOrder: number) {
  logTechSmartService("assignTrackingForTechSmartShipments", "in", { idOrder });
  const order = await loadOrderForTechSmart(idOrder);
  const shipmentsToTrack = order.shipments.filter(shipmentNeedsTrackingNumber);

  if (shipmentsToTrack.length === 0) {
    logTechSmartService("assignTrackingForTechSmartShipments", "out", {
      idOrder,
      assigned: [],
    });
    return [];
  }

  const assigned: Array<{
    idShipment: number;
    trackingNumber: string;
    nombrePaqueteria: string;
  }> = [];

  for (const shipment of shipmentsToTrack) {
    let trackingNumber = String(shipment.trackingNumber || "").trim();
    if (!trackingNumber) {
      trackingNumber = await generateUniqueTrackingNumber(prisma);
      await prisma.shipments.update({
        where: { idShipment: shipment.idShipment },
        data: { trackingNumber },
      });
    }

    const nombrePaqueteria = mapShippingMethodToPaqueteria(
      shipment.shipping_method,
    );

    assigned.push({
      idShipment: Number(shipment.idShipment),
      trackingNumber,
      nombrePaqueteria,
    });
  }

  if (assigned.length > 0) {
    await upsertTechsmartOrderRecord({
      idOrder,
      guiaPedido: assigned[0]!.trackingNumber,
      nombrePaqueteria: assigned[0]!.nombrePaqueteria,
    });
  }

  logTechSmartService("assignTrackingForTechSmartShipments", "out", {
    idOrder,
    assigned,
  });
  return assigned;
}

async function linkGuidesAndInvoice(params: {
  idOrder: number;
  folioPedido: string;
  sessionId?: string;
  authUserId: number;
  trackingAssignments: Array<{
    idShipment: number;
    trackingNumber: string;
    nombrePaqueteria: string;
  }>;
  recipientName: string;
}) {
  if (params.trackingAssignments.length === 0) {
    const { factura } = await consultarFacturaPedido(
      params.folioPedido,
      params.sessionId,
      params.authUserId,
    );

    const record = await upsertTechsmartOrderRecord({
      idOrder: params.idOrder,
      folioFactura: factura.FolioFactura,
      fechaFactura: factura.FechaFactura,
      plazoFactura: factura.PlazoFactura,
      status: "invoiced",
      wsError: null,
    });

    await prisma.sales.updateMany({
      where: { orderId: BigInt(params.idOrder) },
      data: { invoiceNumber: factura.FolioFactura },
    });

    return {
      factura,
      techsmartOrder: serializeTechsmartOrder(record),
      guideLinks: [],
    };
  }

  for (const assignment of params.trackingAssignments) {
    const pdfBase64 = await generateShippingGuidePdfBase64({
      trackingNumber: assignment.trackingNumber,
      orderId: params.idOrder,
      carrier: assignment.nombrePaqueteria,
      recipientName: params.recipientName,
    });

    await vincularGuiaPedido({
      folioPedido: params.folioPedido,
      guiaPedido: assignment.trackingNumber,
      archivoPdfGuiaBase64: pdfBase64,
      nombrePaqueteria: assignment.nombrePaqueteria,
      authUserId: params.authUserId,
      ...(params.sessionId ? { sessionId: params.sessionId } : {}),
    });
  }

  await upsertTechsmartOrderRecord({
    idOrder: params.idOrder,
    guiaPedido: params.trackingAssignments[0]!.trackingNumber,
    nombrePaqueteria: params.trackingAssignments[0]!.nombrePaqueteria,
    status: "guide_linked",
    wsError: null,
  });

  await prisma.shipments.updateMany({
    where: {
      orderId: BigInt(params.idOrder),
      idShipment: {
        in: params.trackingAssignments.map((item) => BigInt(item.idShipment)),
      },
    },
    data: {
      status: "enviado",
      lastUpdated: new Date(),
      statusChangedAt: new Date(),
    },
  });

  await prisma.sales.updateMany({
    where: {
      orderId: BigInt(params.idOrder),
      shipmentId: {
        in: params.trackingAssignments.map((item) => BigInt(item.idShipment)),
      },
    },
    data: { shipStatus: "enviado", statusChangedAt: new Date() },
  });

  const { factura } = await consultarFacturaPedido(
    params.folioPedido,
    params.sessionId,
    params.authUserId,
  );

  const record = await upsertTechsmartOrderRecord({
    idOrder: params.idOrder,
    folioFactura: factura.FolioFactura,
    fechaFactura: factura.FechaFactura,
    plazoFactura: factura.PlazoFactura,
    status: "invoiced",
    wsError: null,
  });

  await prisma.sales.updateMany({
    where: { orderId: BigInt(params.idOrder) },
    data: { invoiceNumber: factura.FolioFactura },
  });

  return {
    factura,
    techsmartOrder: serializeTechsmartOrder(record),
    guideLinks: params.trackingAssignments,
  };
}

export async function generarPedidoFromOrder(
  idOrder: number,
  options: BuildPedidoOptions & {
    sessionId?: string;
    sendToWs?: boolean;
    failSilently?: boolean;
    autoFulfill?: boolean;
  } = {},
) {
  logTechSmartService("generarPedidoFromOrder", "in", { idOrder, options });
  const order = await loadOrderForTechSmart(idOrder);
  const existingRecord = order.techsmart_orders;

  if (
    existingRecord?.status === "invoiced" &&
    existingRecord.folioPedido
  ) {
    return {
      idOrder,
      skipped: true as const,
      folioPedido: existingRecord.folioPedido,
      techsmartOrder: serializeTechsmartOrder(existingRecord),
    };
  }

  if (!(await orderHasTechSmartWebServiceItems(order))) {
    logTechSmartService("generarPedidoFromOrder", "out", {
      idOrder,
      skipped: true,
      reason: "TechSmart without webservice",
    });
    return {
      idOrder,
      skipped: true as const,
      reason: "local-techsmart",
    };
  }

  const preview = await previewPedidoFromOrder(idOrder, options);

  if (preview.idProducts.length === 0) {
    return null;
  }

  if (options.sendToWs === false) {
    return preview;
  }

  const sessionId = options.sessionId;
  const authUserId = Number(order.userId);
  let folioPedido = existingRecord?.folioPedido || null;

  try {
    if (!folioPedido || existingRecord?.status === "failed") {
      await validateTechSmartStockForOrderSales(order.sales);

      const result = await crearPedido({
        pedido: preview.pedido,
        idProducts: preview.idProducts,
        authUserId,
        ...(sessionId ? { sessionId } : {}),
      });

      folioPedido = String(result.folioPedido);

      await upsertTechsmartOrderRecord({
        idOrder,
        folioPedido,
        xmlPedido: result.xmlPedido,
        status: "sent",
        wsError: null,
      });

      await prisma.shipments.updateMany({
        where: { orderId: BigInt(idOrder) },
        data: {
          status: "procesando",
          lastUpdated: new Date(),
          statusChangedAt: new Date(),
        },
      });
    }

    const refreshedRecord = await loadOrderForTechSmart(idOrder);
    const techsmartOrder = refreshedRecord.techsmart_orders
      ? serializeTechsmartOrder(refreshedRecord.techsmart_orders)
      : null;

    if (!options.autoFulfill) {
      const result = {
        idOrder,
        folioPedido,
        xmlPedido: existingRecord?.xmlPedido || preview.xmlPedido,
        pedido: preview.pedido,
        techsmartOrder,
        pendingAdminSteps: ["linkGuide", "invoice"] as const,
      };
      logTechSmartService("generarPedidoFromOrder", "out", result);
      return result;
    }

    const trackingAssignments = await assignTrackingForTechSmartShipments(idOrder);
    const recipientName =
      `${order.users.name} ${order.users.lastname || ""}`.trim() || "CONTACTO PCINBOX";

    const fulfillment = await linkGuidesAndInvoice({
      idOrder,
      folioPedido: String(folioPedido),
      authUserId,
      ...(sessionId ? { sessionId } : {}),
      trackingAssignments,
      recipientName,
    });

    const result = {
      idOrder,
      folioPedido,
      xmlPedido: existingRecord?.xmlPedido || preview.xmlPedido,
      pedido: preview.pedido,
      techsmartOrder: fulfillment.techsmartOrder,
      trackingAssignments,
      factura: fulfillment.factura,
      guideLinks: fulfillment.guideLinks,
    };
    logTechSmartService("generarPedidoFromOrder", "out", result);
    return result;
  } catch (error) {
    const message =
      error instanceof TechSmartWsError
        ? error.message
        : error instanceof Error
          ? error.message
          : "Error al completar pedido TechSmart";

    logTechSmartService("generarPedidoFromOrder", "error", {
      idOrder,
      folioPedido,
      message,
    });

    await upsertTechsmartOrderRecord({
      idOrder,
      folioPedido,
      status: folioPedido ? "sent" : "failed",
      wsError: message,
    });

    if (options.failSilently) {
      return {
        idOrder,
        ok: false as const,
        folioPedido,
        error: message,
      };
    }

    throw error;
  }
}

export async function getTechsmartOrderStatus(idOrder: number) {
  logTechSmartService("getTechsmartOrderStatus", "in", { idOrder });
  const order = await loadOrderForTechSmart(idOrder);

  const result = {
    idOrder,
    shipment: order.shipments[0]
      ? {
          idShipment: Number(order.shipments[0].idShipment),
          trackingNumber: order.shipments[0].trackingNumber,
          shipping_method: order.shipments[0].shipping_method,
          status: order.shipments[0].status,
        }
      : null,
    techsmartOrder: order.techsmart_orders
      ? serializeTechsmartOrder(order.techsmart_orders)
      : null,
    techSmartProducts: order.sales
      .filter((sale) => Number(sale.products.providerId) === TECHSMART_PROVIDER_ID)
      .map((sale) => ({
        idProduct: Number(sale.products.idProduct),
        idProductExt: sale.products.idProductExt,
        name: sale.products.name,
        quantity: sale.quantity,
      })),
  };
  logTechSmartService("getTechsmartOrderStatus", "out", result);
  return result;
}
