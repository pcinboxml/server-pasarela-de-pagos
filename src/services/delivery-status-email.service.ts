import { prisma } from "../db/prismaClient";
import {
  sendCustomerEmailWithResend,
  type CustomerEmailAttachment,
} from "../config/resend";
import { cacheSetNx } from "../infra/redis/cache.util";
import { escapeHtml } from "../templates/emailTheme";
import {
  buildDeliveryStatusHtml,
  deliveryStatusSubject,
  formatMxn,
  mapSaleToEmailProduct,
  shippingMethodLabel,
  type DeliveryEmailShipmentBlock,
  type DeliveryEmailShippingInfo,
  type DeliveryEmailStatus,
} from "../templates/deliveryStatusEmail";
import {
  isPickupShippingMethod,
  PCINBOX_LEON_MAPS_URL,
} from "../templates/purchaseConfirmationEmail";
import { generateShippingGuidePdfBase64 } from "./techsmart/guide-pdf.service";
import {
  buildCourierTrackingUrl,
  isCourierShippingMethod,
  resolveTrackingNumber,
} from "../utils/courier-shipping.util";

const DEDUP_TTL_SEC = 60 * 60 * 24 * 30;
const memoryDedup = new Map<string, number>();

type AddressLike = {
  street?: string | null;
  noExt?: string | null;
  noInt?: string | null;
  cologne?: string | null;
  city?: string | null;
  state?: string | null;
  country?: string | null;
  postalCode?: string | null;
  phone1?: string | null;
  phone2?: string | null;
} | null;

type ShipmentLike = {
  idShipment?: bigint | number | null;
  shipping_method?: string | null;
  trackingNumber?: string | null;
  storeId?: number | null;
  shippingCost?: unknown;
  insuranceCost?: unknown;
  status?: string | null;
  addresses?: AddressLike;
};

export type NotifyDeliveryStatusParams = {
  orderId: number;
  status: string;
  idShipment?: number | null;
  idSale?: number | null;
  /** `admin` = envío manual desde pcinbox_admin (toda la orden). */
  source?: "auto" | "admin";
  /** Omite deduplicación (reenvío manual). */
  force?: boolean;
};

function normalizeStatus(raw: string): DeliveryEmailStatus | null {
  const value = String(raw || "")
    .trim()
    .toLowerCase();
  if (
    value === "procesando" ||
    value === "disponible" ||
    value === "enviado" ||
    value === "entregado" ||
    value === "cancelado"
  ) {
    return value;
  }
  return null;
}

function isDigitalLicenseProduct(params: {
  licenseType?: string | null | undefined;
  shippingMethod?: string | null | undefined;
}): boolean {
  const licenseType = String(params.licenseType || "").trim().toLowerCase();
  const shippingMethod = String(params.shippingMethod || "").trim().toLowerCase();
  return (
    licenseType === "digital" ||
    licenseType === "windows" ||
    licenseType === "antivirus" ||
    licenseType === "office" ||
    shippingMethod === "digital"
  );
}

function isDigitalSale(sale: {
  products?: { licenseType?: string | null } | null;
  shipments?: { shipping_method?: string | null } | null;
}): boolean {
  return isDigitalLicenseProduct({
    licenseType: sale.products?.licenseType,
    shippingMethod: sale.shipments?.shipping_method,
  });
}

function resolveLineShipStatus(params: {
  licenseType?: string | null | undefined;
  shippingMethod?: string | null | undefined;
  licenseDeliveredAt?: Date | string | null | undefined;
  saleShipStatus?: string | null | undefined;
  shipmentStatus?: string | null | undefined;
}): string {
  if (
    isDigitalLicenseProduct({
      licenseType: params.licenseType,
      shippingMethod: params.shippingMethod,
    }) &&
    params.licenseDeliveredAt
  ) {
    return "entregado";
  }

  const lineStatus = String(params.saleShipStatus ?? "").trim().toLowerCase();
  if (lineStatus) return lineStatus;

  return String(params.shipmentStatus ?? "").trim().toLowerCase();
}

function formatDeliveryAddress(address: AddressLike): string {
  if (!address) return "";

  const streetLine = [
    address.street?.trim(),
    address.noExt?.trim() ? `#${address.noExt.trim()}` : "",
    address.noInt?.trim() ? `Int. ${address.noInt.trim()}` : "",
  ]
    .filter(Boolean)
    .join(" ");

  const localityLine = [
    address.cologne?.trim(),
    address.city?.trim(),
    address.state?.trim(),
    address.postalCode?.trim() ? `C.P. ${address.postalCode.trim()}` : "",
  ]
    .filter(Boolean)
    .join(", ");

  const phones = [address.phone1, address.phone2]
    .map((value) => String(value || "").trim())
    .filter(Boolean)
    .join(" / ");

  return [streetLine, localityLine, address.country?.trim(), phones]
    .filter(Boolean)
    .join(" · ");
}

function buildDedupeKey(
  status: DeliveryEmailStatus,
  orderId: number,
  idShipment?: number | null,
  idSale?: number | null,
  source: "auto" | "admin" = "auto",
): string {
  if (source === "admin") {
    return `delivery-email:admin:order:${orderId}:${status}`;
  }
  if (idSale != null && Number.isFinite(Number(idSale))) {
    return `delivery-email:order:${orderId}:sale:${Number(idSale)}:${status}`;
  }
  if (idShipment != null && Number.isFinite(Number(idShipment))) {
    return `delivery-email:order:${orderId}:shipment:${Number(idShipment)}:${status}`;
  }
  return `delivery-email:order:${orderId}:${status}`;
}

async function shouldSendEmail(dedupeKey: string): Promise<boolean> {
  const redisResult = await cacheSetNx(dedupeKey, "1", DEDUP_TTL_SEC);
  if (redisResult === true) return true;
  if (redisResult === false) return false;

  const now = Date.now();
  const lastSent = memoryDedup.get(dedupeKey);
  if (lastSent && now - lastSent < DEDUP_TTL_SEC * 1000) {
    return false;
  }
  memoryDedup.set(dedupeKey, now);
  return true;
}

async function isOrderFullyDelivered(orderId: number): Promise<boolean> {
  const order = await prisma.order.findFirst({
    where: { idOrder: BigInt(orderId) },
    include: {
      sales: {
        include: {
          products: { select: { licenseType: true } },
          shipments: { select: { status: true, shipping_method: true } },
        },
      },
    },
  });

  if (!order?.sales?.length) return false;

  return order.sales.every((sale) => {
    const status = resolveLineShipStatus({
      licenseType: sale.products?.licenseType,
      shippingMethod: sale.shipments?.shipping_method,
      licenseDeliveredAt: sale.licenseDeliveredAt,
      saleShipStatus: sale.shipStatus,
      shipmentStatus: sale.shipments?.status,
    });
    return status === "entregado";
  });
}

async function buildShippingInfoForShipment(
  shipment: ShipmentLike,
  recipientName: string,
): Promise<DeliveryEmailShippingInfo> {
  const method = String(shipment.shipping_method || "").trim();
  const carrier = shippingMethodLabel(method);
  const isPickup = isPickupShippingMethod(method);
  const isCourier = isCourierShippingMethod(method);

  const addressText = formatDeliveryAddress(shipment.addresses ?? null);
  const addressHtml =
    !isPickup && addressText
      ? addressText
          .split(" · ")
          .map((part) => escapeHtml(part.trim()))
          .filter(Boolean)
          .join("<br />")
      : "";

  const shippingCost = Math.max(0, Number(shipment.shippingCost) || 0);
  const insuranceCost = Math.max(0, Number(shipment.insuranceCost) || 0);
  const trackingNumber = isCourier
    ? resolveTrackingNumber(shipment.trackingNumber)
    : "";

  return {
    carrier,
    shippingMethod: method || null,
    recipientName,
    ...(trackingNumber ? { trackingNumber } : {}),
    ...(addressHtml ? { addressHtml } : {}),
    ...(shippingCost > 0 ? { shippingCost } : {}),
    ...(insuranceCost > 0 ? { insuranceCost } : {}),
    ...(isPickup ? { carrierMapsUrl: PCINBOX_LEON_MAPS_URL } : {}),
  };
}

function moneyOrZero(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function resolveShipmentForSale(
  sale: { shipmentId?: bigint | number | null; shipments?: ShipmentLike | null },
  orderShipments: ShipmentLike[],
): ShipmentLike | null {
  if (sale.shipments) return sale.shipments;
  if (sale.shipmentId != null) {
    const found = orderShipments.find(
      (item) => Number(item.idShipment) === Number(sale.shipmentId),
    );
    if (found) return found;
  }
  return orderShipments[0] ?? null;
}

/**
 * Punto de entrada para correos de estatus de entrega.
 * - Con `idSale` / `idShipment`: correo acotado a ese producto/envío.
 * - Sin scope (debounce automático): un correo de la orden con productos en ese estatus.
 * - `entregado` sin scope: solo cuando toda la orden física está entregada.
 */
export async function notifyDeliveryStatusEmail(
  params: NotifyDeliveryStatusParams,
): Promise<void> {
  const orderId = Number(params.orderId);
  const status = normalizeStatus(params.status);
  const source = params.source === "admin" ? "admin" : "auto";
  if (!Number.isFinite(orderId) || orderId <= 0 || !status) {
    if (source === "admin") {
      throw new Error("idOrder o status inválido");
    }
    return;
  }

  const saleFilterId =
    params.idSale != null && Number.isFinite(Number(params.idSale))
      ? Number(params.idSale)
      : null;
  const shipmentFilterId =
    params.idShipment != null && Number.isFinite(Number(params.idShipment))
      ? Number(params.idShipment)
      : null;
  const isScoped = saleFilterId != null || shipmentFilterId != null;

  if (source !== "admin" && status === "entregado" && !isScoped) {
    const fullyDelivered = await isOrderFullyDelivered(orderId);
    if (!fullyDelivered) {
      console.log(
        `[delivery-email] Orden ${orderId}: entregado parcial; se espera completar todos los productos`,
      );
      return;
    }
  }

  const dedupeKey = buildDedupeKey(
    status,
    orderId,
    shipmentFilterId,
    saleFilterId,
    source,
  );
  if (!params.force) {
    const canSend = await shouldSendEmail(dedupeKey);
    if (!canSend) {
      if (source === "admin") {
        throw new Error(
          "Este correo ya se envió recientemente. Marca reenvío forzado si deseas enviarlo de nuevo.",
        );
      }
      console.log(`[delivery-email] Dedupe skip ${dedupeKey}`);
      return;
    }
  }

  const order = await prisma.order.findFirst({
    where: { idOrder: BigInt(orderId) },
    include: {
      users: {
        select: {
          email: true,
          name: true,
          lastname: true,
        },
      },
      sales: {
        include: {
          products: {
            select: {
              name: true,
              image_url: true,
              licenseType: true,
            },
          },
          shipments: {
            include: {
              addresses: true,
            },
          },
        },
      },
      shipments: {
        include: {
          addresses: true,
        },
      },
    },
  });

  if (!order) {
    const message = `Orden ${orderId} no encontrada`;
    if (source === "admin") throw new Error(message);
    console.warn(`[delivery-email] ${message}`);
    return;
  }

  const email = String(order.users?.email || "").trim();
  if (!email) {
    const message = `Orden ${orderId} sin email de usuario`;
    if (source === "admin") throw new Error(message);
    console.warn(`[delivery-email] ${message}`);
    return;
  }

  const customerName =
    [order.users?.name, order.users?.lastname].filter(Boolean).join(" ").trim() ||
    "cliente";

  const physicalSales = order.sales.filter((sale) => !isDigitalSale(sale));
  const digitalSalesCount = order.sales.length - physicalSales.length;

  if (!physicalSales.length) {
    const message =
      "Esta orden solo incluye licencias digitales; usa el correo de claves de activación.";
    if (source === "admin") throw new Error(message);
    console.log(`[delivery-email] Orden ${orderId}: ${message}`);
    return;
  }

  const techsmartGuides = await prisma.techsmart_guides.findMany({
    where: { idOrder: BigInt(orderId) },
    select: {
      idSale: true,
      guiaPedido: true,
      internalGuideNumber: true,
      nombrePaqueteria: true,
    },
  });
  const guideBySaleId = new Map<number, (typeof techsmartGuides)[number]>();
  for (const guide of techsmartGuides) {
    guideBySaleId.set(Number(guide.idSale), guide);
  }

  let salesForEmail = physicalSales;

  if (source !== "admin") {
    if (saleFilterId != null) {
      salesForEmail = physicalSales.filter(
        (sale) => Number(sale.idSale) === saleFilterId,
      );
    } else if (shipmentFilterId != null) {
      const orderShipments = order.shipments as ShipmentLike[];
      const siblingIds = [...orderShipments]
        .map((item) => Number(item.idShipment))
        .filter((id) => Number.isFinite(id))
        .sort((a, b) => a - b);
      const isPrimary =
        siblingIds.length > 0 && siblingIds[0] === shipmentFilterId;

      salesForEmail = physicalSales.filter((sale) => {
        if (Number(sale.shipmentId) === shipmentFilterId) return true;
        if (isPrimary && sale.shipmentId == null) return true;
        const linked = resolveShipmentForSale(sale, orderShipments);
        return Number(linked?.idShipment) === shipmentFilterId;
      });
    } else {
      // Correo consolidado de la orden: solo líneas que ya están en ese estatus.
      // (entregado sin scope ya validó orden completa arriba.)
      salesForEmail = physicalSales.filter((sale) => {
        const lineStatus = resolveLineShipStatus({
          licenseType: sale.products?.licenseType,
          shippingMethod: sale.shipments?.shipping_method,
          licenseDeliveredAt: sale.licenseDeliveredAt,
          saleShipStatus: sale.shipStatus,
          shipmentStatus: sale.shipments?.status,
        });
        return lineStatus === status;
      });
    }
  }

  if (!salesForEmail.length) {
    const message = "No hay productos físicos para este correo de estatus.";
    if (source === "admin") throw new Error(message);
    console.log(`[delivery-email] Orden ${orderId}: ${message}`);
    return;
  }

  // Agrupar por shipment para que dirección/costos no se mezclen entre bloques.
  const groups = new Map<
    string,
    {
      idShipment: number | null;
      shipment: ShipmentLike | null;
      sales: typeof salesForEmail;
    }
  >();

  for (const sale of salesForEmail) {
    const shipment = resolveShipmentForSale(sale, order.shipments);
    const idShipment =
      shipment?.idShipment != null
        ? Number(shipment.idShipment)
        : sale.shipmentId != null
          ? Number(sale.shipmentId)
          : null;
    const key =
      idShipment != null && Number.isFinite(idShipment)
        ? `shipment-${idShipment}`
        : "orphan";

    const existing = groups.get(key);
    if (existing) {
      existing.sales.push(sale);
      if (!existing.shipment && shipment) existing.shipment = shipment;
      continue;
    }
    groups.set(key, {
      idShipment,
      shipment,
      sales: [sale],
    });
  }

  const groupList = [...groups.values()].sort((a, b) => {
    const aId = a.idShipment ?? Number.MAX_SAFE_INTEGER;
    const bId = b.idShipment ?? Number.MAX_SAFE_INTEGER;
    return aId - bId;
  });

  const shipmentBlocks: DeliveryEmailShipmentBlock[] = [];
  const guideAttachments = new Map<string, CustomerEmailAttachment>();
  let courierTrackingUrl: string | null = null;

  for (let index = 0; index < groupList.length; index += 1) {
    const group = groupList[index];
    if (!group) continue;

    const methodRaw =
      group.shipment?.shipping_method ||
      group.sales[0]?.shipments?.shipping_method;
    const isCourier = isCourierShippingMethod(methodRaw);

    const saleGuideCandidates = group.sales.map((sale) => {
      const guide = guideBySaleId.get(Number(sale.idSale));
      return resolveTrackingNumber(
        guide?.guiaPedido,
        guide?.internalGuideNumber,
      );
    });

    const blockTracking = isCourier
      ? resolveTrackingNumber(
          group.shipment?.trackingNumber,
          ...saleGuideCandidates,
        )
      : "";

    if (!courierTrackingUrl && blockTracking) {
      courierTrackingUrl = buildCourierTrackingUrl(methodRaw, blockTracking);
    }

    const products = group.sales.map((sale) => {
      const guide = guideBySaleId.get(Number(sale.idSale));
      const saleTracking = isCourier
        ? resolveTrackingNumber(
            guide?.guiaPedido,
            guide?.internalGuideNumber,
            group.shipment?.trackingNumber,
          )
        : "";

      return mapSaleToEmailProduct({
        quantity: sale.quantity,
        total: sale.total,
        shipStatus: resolveLineShipStatus({
          licenseType: sale.products?.licenseType,
          shippingMethod:
            sale.shipments?.shipping_method ?? group.shipment?.shipping_method,
          licenseDeliveredAt: sale.licenseDeliveredAt,
          saleShipStatus: sale.shipStatus,
          shipmentStatus:
            (sale.shipments as ShipmentLike | null | undefined)?.status ??
            group.shipment?.status ??
            undefined,
        }),
        products: sale.products,
        ...(saleTracking ? { meta: `Guía: ${saleTracking}` } : {}),
      });
    });

    const methodLabel = shippingMethodLabel(methodRaw);
    const title =
      group.idShipment != null
        ? groupList.length > 1
          ? `Envío #${group.idShipment} · ${methodLabel}`
          : methodLabel
        : groupList.length > 1
          ? `Envío ${index + 1} · ${methodLabel}`
          : methodLabel;

    let shippingInfo: DeliveryEmailShippingInfo | undefined;
    if (group.shipment) {
      shippingInfo = await buildShippingInfoForShipment(
        {
          ...group.shipment,
          // Solo paquetería (Estafeta / Paquete Express) lleva guía.
          trackingNumber: blockTracking || null,
          shippingCost: moneyOrZero(group.shipment.shippingCost),
          insuranceCost: moneyOrZero(group.shipment.insuranceCost),
        },
        customerName,
      );
    } else if (blockTracking) {
      shippingInfo = {
        carrier: methodLabel,
        shippingMethod: methodRaw || null,
        recipientName: customerName,
        trackingNumber: blockTracking,
      };
    }

    if (blockTracking && !guideAttachments.has(blockTracking)) {
      try {
        const pdfBase64 = await generateShippingGuidePdfBase64({
          trackingNumber: blockTracking,
          orderId,
          carrier: methodLabel,
          recipientName: customerName,
        });
        guideAttachments.set(blockTracking, {
          filename: `guia-${blockTracking}.pdf`,
          contentBase64: pdfBase64,
          contentType: "application/pdf",
        });
      } catch (error) {
        console.warn(
          `[delivery-email] No se pudo generar PDF guía ${blockTracking}:`,
          error instanceof Error ? error.message : error,
        );
      }
    }

    shipmentBlocks.push({
      title,
      products,
      ...(shippingInfo ? { shippingInfo } : {}),
    });
  }

  const useCourierCta =
    status === "enviado" && Boolean(courierTrackingUrl);

  const orderCancelReason =
    status === "cancelado"
      ? String(order.cancelReason || "").trim() || null
      : null;

  const html = buildDeliveryStatusHtml({
    customerName,
    orderId,
    status,
    shipmentBlocks,
    hasDigitalLicenses: digitalSalesCount > 0,
    ...(orderCancelReason ? { cancelReason: orderCancelReason } : {}),
    ctaLabel: useCourierCta
      ? "Rastrear tu orden"
      : status === "entregado"
        ? "Ver mis compras"
        : status === "disponible"
          ? "Ver detalle de la orden"
          : status === "cancelado"
            ? "Ver mis compras"
            : "Rastrear tu orden",
    ...(useCourierCta && courierTrackingUrl
      ? { ctaHref: courierTrackingUrl }
      : {}),
  });

  const textLines = [
    `Hola, ${customerName}.`,
    deliveryStatusSubject(status, orderId),
    "",
  ];

  if (orderCancelReason) {
    textLines.push(`Motivo de la cancelación: ${orderCancelReason}`, "");
  }

  for (const block of shipmentBlocks) {
    textLines.push(block.title);
    for (const product of block.products) {
      textLines.push(`- ${product.quantity}x ${product.name}`);
    }
    if (block.shippingInfo?.trackingNumber) {
      textLines.push(`Guía: ${block.shippingInfo.trackingNumber}`);
    }
    if (block.shippingInfo?.addressHtml) {
      textLines.push(
        `Dirección: ${block.shippingInfo.addressHtml.replace(/<br \/>/g, ", ")}`,
      );
    }
    if (
      block.shippingInfo?.shippingCost != null &&
      block.shippingInfo.shippingCost > 0
    ) {
      textLines.push(
        `Costo de envío: ${formatMxn(block.shippingInfo.shippingCost)}`,
      );
    }
    if (
      block.shippingInfo?.insuranceCost != null &&
      block.shippingInfo.insuranceCost > 0
    ) {
      textLines.push(
        `Seguro: ${formatMxn(block.shippingInfo.insuranceCost)}`,
      );
    }
    textLines.push("");
  }

  if (useCourierCta && courierTrackingUrl) {
    textLines.push(`Rastrear tu orden: ${courierTrackingUrl}`);
    textLines.push("");
  }

  const result = await sendCustomerEmailWithResend({
    to: email,
    subject: deliveryStatusSubject(status, orderId),
    text: textLines.join("\n"),
    html,
    attachments: [...guideAttachments.values()],
  });

  console.log(
    `[delivery-email] ${status} enviado a ${email} (orden ${orderId}, bloques=${shipmentBlocks.length}, sale=${saleFilterId ?? "n/a"}, shipment=${shipmentFilterId ?? "n/a"}, guias=${guideAttachments.size}, resendId=${result.id || "n/a"})`,
  );
}

export function notifyDeliveryStatusEmailFireAndForget(
  params: NotifyDeliveryStatusParams,
): void {
  void notifyDeliveryStatusEmail(params).catch((error) => {
    console.error(
      `[delivery-email] Error orden ${params.orderId} status ${params.status}:`,
      error instanceof Error ? error.message : error,
    );
  });
}
