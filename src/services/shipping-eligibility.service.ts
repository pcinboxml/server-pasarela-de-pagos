import { prisma } from "../db/prismaClient";
import {
  isCarrierShippingProvider,
  isPcinboxProvider,
} from "../constants/shipping.constants";
import {
  isEstafetaAvailableForGroup,
  isPaqueteExpressAvailableForGroup,
} from "./techsmart-gabinete-shipping.util";

export const LEON_MIN_ORDER_AMOUNT = 1000;

export const LEON_DELIVERY_CITIES = [
  "León de los Aldama",
  "Irapuato",
  "Silao",
  "Guanajuato",
  "San Felipe",
  "Dolores Hgo. Cuna de la Indep. Nal.",
  "San miguel de Allende",
  "Salamanca",
  "San Francisco del Rincón",
  "Purísima del Rincón",
  "Pénjamo",
  "Cuerámaro",
  "Abasolo",
];

const TARIFAS_PAQUETE_EXPRESS = [
  { max: 5, price: 303 },
  { max: 10, price: 329 },
  { max: 15, price: 396 },
];

const ESTAFETA_SHIPPING_PRICE = 178;
const VOLUMETRIC_FACTOR = 5000;
const MAX_PE_VOLUMETRIC_KG = 15;
const MAX_ESTAFETA_VOLUMETRIC_KG = 5;

export type ShippingMethodEligibility = {
  available: boolean;
  estimatedCost?: number | null;
  exceeded?: boolean;
  volumetricKg?: number;
  minOrder?: number;
  reason?: string;
};

function isDigitalLicenseProduct(product: {
  licenseType?: string | null;
}): boolean {
  const licenseType = String(product?.licenseType || "").toLowerCase();
  return (
    licenseType === "windows" ||
    licenseType === "antivirus" ||
    licenseType === "office"
  );
}

export type GroupShippingEligibility = {
  providerId: number;
  storeId: string;
  subtotal: number;
  volumetricKg: number;
  methods: {
    sucursal: ShippingMethodEligibility;
    envioLeon: ShippingMethodEligibility;
    paqueteexpress: ShippingMethodEligibility;
    estafeta: ShippingMethodEligibility;
    digital: ShippingMethodEligibility;
  };
  insuranceAvailable: boolean;
};

function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function normalizeCity(city: string | null | undefined): string {
  return String(city || "")
    .trim()
    .toLowerCase();
}

export function isLeonDeliveryCity(city: string | null | undefined): boolean {
  const normalized = normalizeCity(city);
  return LEON_DELIVERY_CITIES.some(
    (name) => normalizeCity(name) === normalized,
  );
}

export function computeVolumetricKg(
  products: Array<{
    largo?: number | null;
    width?: number | null;
    height?: number | null;
    quantity: number;
  }>,
): number {
  let total = 0;
  for (const product of products) {
    const unitVol =
      (Number(product.largo || 0) *
        Number(product.width || 0) *
        Number(product.height || 0)) /
      VOLUMETRIC_FACTOR;
    total += Number(unitVol.toFixed(2)) * Number(product.quantity || 1);
  }
  return roundMoney(total);
}

export function buildGroupShippingEligibility(group: {
  storeId: string;
  providerId: number;
  subtotal: number;
  products: Array<{
    name?: string | null;
    sku?: string | null;
    description?: string | null;
    providerId?: number | null;
    licenseType?: string | null;
    largo?: number | null;
    width?: number | null;
    height?: number | null;
    quantity: number;
  }>;
}): GroupShippingEligibility {
  const volumetricKg = computeVolumetricKg(group.products);
  const allDigital =
    group.products.length > 0 &&
    group.products.every(isDigitalLicenseProduct);
  const carrierShipping = isCarrierShippingProvider(group.providerId);
  const peAvailable =
    !allDigital &&
    carrierShipping &&
    isPaqueteExpressAvailableForGroup(group.products);
  const estafetaAvailable =
    !allDigital &&
    carrierShipping &&
    isEstafetaAvailableForGroup(group.products);

  const peTarifa = peAvailable
    ? TARIFAS_PAQUETE_EXPRESS.find((t) => volumetricKg <= t.max) ??
      TARIFAS_PAQUETE_EXPRESS[0]
    : null;

  return {
    providerId: group.providerId,
    storeId: group.storeId,
    subtotal: roundMoney(group.subtotal),
    volumetricKg,
    methods: {
      sucursal: {
        available: !allDigital,
        estimatedCost: 0,
        ...(allDigital
          ? { reason: "Este grupo es de licencias digitales" }
          : {}),
      },
      envioLeon: {
        available:
          !allDigital &&
          isPcinboxProvider(group.providerId) &&
          group.subtotal >= LEON_MIN_ORDER_AMOUNT,
        minOrder: LEON_MIN_ORDER_AMOUNT,
        estimatedCost: null,
        ...(allDigital
          ? { reason: "Este grupo es de licencias digitales" }
          : isPcinboxProvider(group.providerId) &&
              group.subtotal < LEON_MIN_ORDER_AMOUNT
            ? {
                reason: `Monto mínimo $${LEON_MIN_ORDER_AMOUNT} para envío PCinBOX`,
              }
            : {}),
      },
      paqueteexpress: {
        available: peAvailable,
        exceeded: !peAvailable,
        volumetricKg,
        estimatedCost: peTarifa?.price ?? null,
        ...(!peAvailable
          ? {
              reason: allDigital
                ? "Este grupo es de licencias digitales"
                : "Algún paquete excede el límite de Paquete Express (15 kg por guía)",
            }
          : {}),
      },
      estafeta: {
        available: estafetaAvailable,
        exceeded: !estafetaAvailable,
        volumetricKg,
        estimatedCost: estafetaAvailable ? ESTAFETA_SHIPPING_PRICE : null,
        ...(!estafetaAvailable
          ? {
              reason: allDigital
                ? "Este grupo es de licencias digitales"
                : "Algún paquete excede el límite de Estafeta (5 kg por guía)",
            }
          : {}),
      },
      digital: {
        available: allDigital,
        estimatedCost: 0,
        ...(!allDigital
          ? {
              reason:
                "Solo aplica cuando todos los productos del grupo son licencias digitales",
            }
          : {}),
      },
    },
    insuranceAvailable: !allDigital && carrierShipping && peAvailable,
  };
}

function resolveIdAddress(value: unknown): number | null {
  if (value == null || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function shippingMethodNeedsAddress(method: string): boolean {
  return ["envioLeon", "paqueteexpress", "estafeta"].includes(method);
}

export async function validateAddressForShippingMethod(
  shippingMethod: string,
  idAddress: number | null | undefined,
  group: { providerId: number; subtotal: number },
): Promise<void> {
  if (
    !shippingMethod ||
    shippingMethod === "sucursal" ||
    shippingMethod === "digital"
  ) {
    return;
  }

  if (shippingMethodNeedsAddress(shippingMethod) && !resolveIdAddress(idAddress)) {
    throw new Error(
      `Se requiere dirección de entrega para el método ${shippingMethod}`,
    );
  }

  const addressId = resolveIdAddress(idAddress);

  if (shippingMethod === "envioLeon") {
    if (!isPcinboxProvider(group.providerId)) {
      throw new Error("Envío personalizado PCinBOX no aplica a este grupo de productos");
    }
    if (group.subtotal < LEON_MIN_ORDER_AMOUNT) {
      throw new Error(
        `El monto mínimo para envío PCinBOX es $${LEON_MIN_ORDER_AMOUNT}`,
      );
    }
    const addr = await prisma.addresses.findFirst({
      where: { idAddress: Number(addressId), active: 1 },
    });
    if (!addr) {
      throw new Error("Dirección de entrega no válida");
    }
    if (!isLeonDeliveryCity(addr.city)) {
      throw new Error(
        "La dirección seleccionada no está en la zona de envío PCinBOX",
      );
    }
  }
}

export { TARIFAS_PAQUETE_EXPRESS, ESTAFETA_SHIPPING_PRICE };
