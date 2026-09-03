import { Prisma, type shipments_status } from "@prisma/client";
import { prisma } from "../db/prismaClient";

type DbClient = Prisma.TransactionClient | typeof prisma;

type ApplyShipmentStatusSyncParams = {
  idShipment: number;
  idOrder: number;
  status: shipments_status;
  statusChangedAt?: Date;
  idSale?: number | null;
};

function buildApplyShipmentStatusSyncParams(params: {
  idShipment: number;
  idOrder: number;
  status: shipments_status;
  statusChangedAt?: Date | undefined;
  idSale?: number | null;
}): ApplyShipmentStatusSyncParams {
  const next: ApplyShipmentStatusSyncParams = {
    idShipment: params.idShipment,
    idOrder: params.idOrder,
    status: params.status,
  };

  if (params.statusChangedAt) {
    next.statusChangedAt = params.statusChangedAt;
  }
  if (params.idSale != null) {
    next.idSale = params.idSale;
  }

  return next;
}

const SHIPMENT_STATUSES = new Set<string>([
  "entregado",
  "cancelado",
  "enviado",
  "procesando",
  "disponible",
]);

/** Solo estos estatus guardan fecha (entrega / listo en sucursal / cancelación). */
const STATUSES_WITH_CHANGED_AT = new Set<shipments_status>([
  "entregado",
  "disponible",
  "cancelado",
]);

export function normalizeShipmentStatus(
  status: unknown,
): shipments_status | null {
  const value = String(status ?? "")
    .trim()
    .toLowerCase();
  if (!SHIPMENT_STATUSES.has(value)) return null;
  return value as shipments_status;
}

export function shouldPersistStatusChangedAt(
  status: shipments_status,
): boolean {
  return STATUSES_WITH_CHANGED_AT.has(status);
}

export type SyncedShipmentStatus = {
  idOrder: number;
  idShipment: number;
  idSale: number | null;
  status: shipments_status;
  statusChangedAt: Date | null;
  syncedSaleIds: number[];
};

function resolveStatusChangedAtValue(
  status: shipments_status,
  explicit?: Date | undefined,
): Date | null {
  if (!shouldPersistStatusChangedAt(status)) return null;
  return explicit ?? new Date();
}

async function applyShipmentStatusSync(
  db: DbClient,
  params: ApplyShipmentStatusSyncParams,
): Promise<SyncedShipmentStatus> {
  const { idShipment, idOrder, status, idSale = null } = params;
  const statusChangedAt = resolveStatusChangedAtValue(
    status,
    params.statusChangedAt,
  );

  await db.shipments.update({
    where: { idShipment },
    data: {
      status,
      statusChangedAt,
    },
  });

  await db.sales.updateMany({
    where: { shipmentId: idShipment },
    data: {
      shipStatus: status,
      statusChangedAt,
    },
  });

  const sales = await db.sales.findMany({
    where: { shipmentId: idShipment },
    select: { idSale: true },
  });

  return {
    idOrder,
    idShipment,
    idSale: idSale != null ? Number(idSale) : null,
    status,
    statusChangedAt,
    syncedSaleIds: sales.map((sale) => Number(sale.idSale)),
  };
}

/**
 * Sincroniza status (+ statusChangedAt solo si aplica) en shipments y sales del envío.
 */
export async function syncShipmentStatusBySaleId(params: {
  idSale: number;
  status: unknown;
  statusChangedAt?: Date | undefined;
}): Promise<SyncedShipmentStatus> {
  const status = normalizeShipmentStatus(params.status);
  if (!status) {
    throw Object.assign(new Error("Estatus de envío inválido"), {
      statusCode: 400,
    });
  }

  return prisma.$transaction(async (tx) => {
    const sale = await tx.sales.findFirst({
      where: { idSale: Number(params.idSale) },
      include: {
        order: { select: { idOrder: true, userId: true } },
        shipments: { select: { idShipment: true } },
      },
    });

    if (!sale) {
      throw Object.assign(
        new Error(`Venta #${params.idSale} no encontrada`),
        { statusCode: 404 },
      );
    }

    const shipmentIdNum = sale.shipmentId
      ? Number(sale.shipmentId)
      : sale.shipments?.idShipment
        ? Number(sale.shipments.idShipment)
        : null;

    if (!shipmentIdNum) {
      throw Object.assign(
        new Error(
          `La venta #${params.idSale} no tiene envío (shipmentId). No se puede sincronizar shipments.`,
        ),
        { statusCode: 400 },
      );
    }

    if (!sale.shipmentId) {
      await tx.sales.update({
        where: { idSale: Number(params.idSale) },
        data: { shipmentId: shipmentIdNum },
      });
    }

    return applyShipmentStatusSync(
      tx,
      buildApplyShipmentStatusSyncParams({
        idShipment: shipmentIdNum,
        idOrder: Number(sale.orderId),
        status,
        statusChangedAt: params.statusChangedAt,
        idSale: Number(sale.idSale),
      }),
    );
  });
}

export async function syncShipmentStatusByShipmentId(params: {
  idShipment: number;
  status: unknown;
  statusChangedAt?: Date | undefined;
}): Promise<SyncedShipmentStatus> {
  const status = normalizeShipmentStatus(params.status);
  if (!status) {
    throw Object.assign(new Error("Estatus de envío inválido"), {
      statusCode: 400,
    });
  }

  return prisma.$transaction(async (tx) => {
    const shipment = await tx.shipments.findFirst({
      where: { idShipment: Number(params.idShipment) },
      select: { idShipment: true, orderId: true },
    });

    if (!shipment) {
      throw Object.assign(
        new Error(`Shipment no encontrado ${params.idShipment}`),
        { statusCode: 400 },
      );
    }

    if (shipment.orderId == null) {
      throw Object.assign(
        new Error(`Shipment ${params.idShipment} sin orden asociada`),
        { statusCode: 400 },
      );
    }

    return applyShipmentStatusSync(
      tx,
      buildApplyShipmentStatusSyncParams({
        idShipment: Number(shipment.idShipment),
        idOrder: Number(shipment.orderId),
        status,
        statusChangedAt: params.statusChangedAt,
      }),
    );
  });
}

/**
 * Dentro de una transacción existente: alinea shipStatus de sales con el status del shipment.
 */
export async function syncSalesShipStatusForOrderShipments(
  tx: Prisma.TransactionClient,
  params: {
    orderId: number;
    status: shipments_status;
    statusChangedAt?: Date | undefined;
  },
) {
  const statusChangedAt = resolveStatusChangedAtValue(
    params.status,
    params.statusChangedAt,
  );

  await tx.shipments.updateMany({
    where: { orderId: Number(params.orderId) },
    data: {
      status: params.status,
      statusChangedAt,
    },
  });

  const shipments = await tx.shipments.findMany({
    where: { orderId: Number(params.orderId) },
    select: { idShipment: true },
  });

  const shipmentIds = shipments.map((item) => item.idShipment);
  if (shipmentIds.length === 0) return;

  await tx.sales.updateMany({
    where: {
      orderId: Number(params.orderId),
      shipmentId: { in: shipmentIds },
    },
    data: {
      shipStatus: params.status,
      statusChangedAt,
    },
  });
}
