import { prisma } from "../db/prismaClient";
import { sendCustomerEmailWithResend } from "../config/resend";
import { cacheSetNx } from "../infra/redis/cache.util";
import {
  buildDeliveryStatusHtml,
  deliveryStatusSubject,
  mapSaleToEmailProduct,
  shippingMethodLabel,
  type DeliveryEmailStatus,
  type DeliveryEmailShippingInfo,
} from "../templates/deliveryStatusEmail";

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
  return licenseType === "digital" || shippingMethod === "digital";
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
  source: "auto" | "admin" = "auto",
): string {
  if (source === "admin") {
    return `delivery-email:admin:order:${orderId}:${status}`;
  }
  if (status === "procesando" || status === "entregado" || status === "cancelado") {
    return `delivery-email:order:${orderId}:${status}`;
  }
  const shipmentPart =
    idShipment != null && Number.isFinite(Number(idShipment))
      ? Number(idShipment)
      : "all";
  return `delivery-email:order:${orderId}:shipment:${shipmentPart}:${status}`;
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

async function loadBranchName(storeId: unknown): Promise<string> {
  const numericId = Number(storeId);
  if (!Number.isFinite(numericId) || numericId <= 0) return "";

  const branch = await prisma.branches.findFirst({
    where: { idBranche: BigInt(numericId) },
    select: { name: true },
  });

  return String(branch?.name || "").trim();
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
  shipment: {
    shipping_method?: string | null;
    trackingNumber?: string | null;
    storeId?: number | null;
    addresses?: AddressLike;
  },
  recipientName: string,
): Promise<DeliveryEmailShippingInfo> {
  const method = String(shipment.shipping_method || "").trim();
  const carrier = shippingMethodLabel(method);
  const branchName =
    method === "sucursal" ? await loadBranchName(shipment.storeId) : "";

  const addressText = formatDeliveryAddress(shipment.addresses ?? null);
  const addressHtml = addressText
    ? addressText
        .split(" · ")
        .map((part) => part.trim())
        .filter(Boolean)
        .join("<br />")
    : "";

  return {
    carrier,
    recipientName,
    ...(branchName ? { destinationLabel: branchName } : {}),
    ...(shipment.trackingNumber
      ? { trackingNumber: shipment.trackingNumber }
      : {}),
    ...(addressHtml ? { addressHtml } : {}),
  };
}

/**
 * Punto de entrada para correos de estatus de entrega.
 * - `entregado`: solo cuando todos los productos de la orden están entregados.
 * - `enviado` / `disponible`: por bloque de envío (`idShipment`).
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

  if (source !== "admin" && status === "entregado") {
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
    params.idShipment,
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

  const shipmentFilterId =
    source === "admin"
      ? null
      : params.idShipment != null && Number.isFinite(Number(params.idShipment))
        ? Number(params.idShipment)
        : null;

  const salesForEmail =
    shipmentFilterId != null &&
    (status === "enviado" || status === "disponible")
      ? order.sales.filter(
          (sale) => Number(sale.shipmentId) === shipmentFilterId,
        )
      : order.sales;

  const products = salesForEmail.map((sale) =>
    mapSaleToEmailProduct({
      quantity: sale.quantity,
      total: sale.total,
      shipStatus: resolveLineShipStatus({
        licenseType: sale.products?.licenseType,
        shippingMethod: sale.shipments?.shipping_method,
        licenseDeliveredAt: sale.licenseDeliveredAt,
        saleShipStatus: sale.shipStatus,
        shipmentStatus: sale.shipments?.status,
      }),
      products: sale.products,
    }),
  );

  let shippingInfo: DeliveryEmailShippingInfo | undefined;
  if (status === "enviado" || status === "disponible") {
    const shipment =
      (shipmentFilterId != null
        ? order.shipments.find(
            (item) => Number(item.idShipment) === shipmentFilterId,
          )
        : order.shipments.find((item) => item.trackingNumber) ||
          order.shipments[0]) || salesForEmail[0]?.shipments;

    if (shipment) {
      shippingInfo = await buildShippingInfoForShipment(
        shipment,
        customerName,
      );
    }
  }

  const html = buildDeliveryStatusHtml({
    customerName,
    orderId,
    status,
    products,
    ...(shippingInfo ? { shippingInfo } : {}),
    ctaLabel:
      status === "entregado"
        ? "Ver mis compras"
        : status === "disponible"
          ? "Ver detalle del pedido"
          : "Rastrea tu pedido",
  });

  const textLines = [
    `Hola, ${customerName}.`,
    deliveryStatusSubject(status, orderId),
    "",
    ...products.map((product) => `- ${product.quantity}x ${product.name}`),
  ];

  if (shippingInfo?.trackingNumber) {
    textLines.push("", `Guía: ${shippingInfo.trackingNumber}`);
  }
  if (shippingInfo?.addressHtml) {
    textLines.push(
      "",
      `Dirección: ${shippingInfo.addressHtml.replace(/<br \/>/g, ", ")}`,
    );
  }

  const result = await sendCustomerEmailWithResend({
    to: email,
    subject: deliveryStatusSubject(status, orderId),
    text: textLines.join("\n"),
    html,
  });

  console.log(
    `[delivery-email] ${status} enviado a ${email} (orden ${orderId}, resendId=${result.id || "n/a"})`,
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
