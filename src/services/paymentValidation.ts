import { prisma } from "../db/prismaClient";
import {
  buildGroupShippingEligibility,
  type GroupShippingEligibility,
  validateAddressForShippingMethod,
} from "./shipping-eligibility.service";
import { getProviderLabel } from "@pcinbox/core";
import { isCarrierShippingProvider, isPcinboxProvider } from "../constants/shipping.constants";
import {
  isTechSmartGabineteProduct,
  splitProductsByTechSmartGabinete,
  sumInsuranceWithGabineteUnits,
} from "./techsmart-gabinete-shipping.util";

const TARIFAS_PAQUETE_EXPRESS = [
  { max: 5, price: 303 },
  { max: 10, price: 329 },
  { max: 15, price: 396 },
];

const ESTAFETA_SHIPPING_PRICE = 178.0;
const INSURANCE_RATE_PER_1000 = 17.4;

export type GroupBreakdown = {
  subtotal: number;
  shipping: number;
  insurance: number;
  configured: boolean;
};

export type OrderQuote = {
  productSubtotal: number;
  shippingTotal: number;
  insuranceTotal: number;
  grandTotal: number;
  groups: Record<string, GroupBreakdown>;
  eligibility?: Record<string, GroupShippingEligibility>;
};

export type DeliveryValidationIssue = {
  groupKey: string;
  label: string;
  code: "missing_group" | "missing_method" | "missing_address" | "stale_group";
  message: string;
};

export type DeliveryProductGroup = {
  groupKey: string;
  storeId: string;
  providerId: number;
  label: string;
  subtotal: number;
  products: any[];
};

function buildGroupLabel(group: {
  providerId: number;
  storeId: string;
  products: any[];
}): string {
  const provider = getProviderLabel(group.providerId);
  const storeLabel =
    group.storeId && group.storeId !== "null"
      ? `sucursal ${group.storeId}`
      : "sin sucursal asignada";
  const sampleName = group.products[0]?.name || "productos";
  return `${sampleName} (${provider}, ${storeLabel})`;
}

function mapDeliveryGroups(
  groups: Record<
    string,
    { storeId: string; providerId: number; products: any[]; subtotal: number }
  >,
): DeliveryProductGroup[] {
  return Object.entries(groups).map(([groupKey, group]) => ({
    groupKey,
    storeId: group.storeId,
    providerId: group.providerId,
    label: buildGroupLabel(group),
    subtotal: roundMoney(group.subtotal),
    products: group.products,
  }));
}

function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function buildGroupKey(storeId: unknown, providerId: unknown): string {
  const normalizedStoreId =
    storeId == null || storeId === "" || String(storeId) === "null"
      ? "null"
      : String(storeId);

  return `${normalizedStoreId}-${Number(providerId)}`;
}

function resolveIdAddress(value: unknown): number | null {
  if (value == null || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function shippingMethodNeedsAddress(method: string): boolean {
  return ["envioLeon", "paqueteexpress", "estafeta"].includes(method);
}

function toPlainNumber(value: unknown): number {
  if (value == null || value === "") return 0;
  if (typeof value === "bigint") return Number(value);
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function toPlainString(value: unknown): string {
  if (value == null) return "";
  if (typeof value === "bigint") return value.toString();
  return String(value);
}

/** Producto serializable para respuestas JSON (sin BigInt de Prisma). */
function serializeCheckoutLineProduct(
  dbProduct: Record<string, unknown>,
  item: { quantity: unknown; storeId?: unknown },
) {
  const storeId =
    item.storeId != null &&
    item.storeId !== "" &&
    String(item.storeId) !== "null"
      ? toPlainNumber(item.storeId)
      : undefined;

  return {
    idProduct: toPlainString(dbProduct.idProduct),
    idProductExt:
      dbProduct.idProductExt != null
        ? toPlainString(dbProduct.idProductExt)
        : null,
    name: dbProduct.name ?? "",
    description: dbProduct.description ?? "",
    price: toPlainString(dbProduct.price),
    providerId: toPlainString(dbProduct.providerId),
    categoryId:
      dbProduct.categoryId != null
        ? toPlainString(dbProduct.categoryId)
        : null,
    stock: toPlainNumber(dbProduct.stock),
    quantity: toPlainNumber(item.quantity) || 1,
    storeId,
    sku: dbProduct.sku ?? "",
    width: dbProduct.width != null ? toPlainNumber(dbProduct.width) : null,
    height: dbProduct.height != null ? toPlainNumber(dbProduct.height) : null,
    largo: dbProduct.largo != null ? toPlainNumber(dbProduct.largo) : null,
    imageUrl: dbProduct.imageUrl ?? null,
    licenseType: dbProduct.licenseType ?? null,
  };
}

function isInsuranceEnabled(purchaseOption: any): boolean {
  return (
    purchaseOption?.seguroEnvio === true ||
    purchaseOption?.wantsInsurance === "si"
  );
}

function calcPaqueteExpressShipping(products: any[]): number {
  let totalVolWeight = 0;
  for (const p of products) {
    const volWeight =
      (Number(p.largo || 0) * Number(p.width || 0) * Number(p.height || 0)) /
      5000;
    totalVolWeight += Number(volWeight.toFixed(2)) * Math.max(1, Number(p.quantity || 1));
  }

  const tarifa = TARIFAS_PAQUETE_EXPRESS.find((t) => totalVolWeight <= t.max);
  if (tarifa) {
    return tarifa.price;
  }
  if (totalVolWeight > 15) {
    return 396;
  }
  return 0;
}

async function calculateGroupShipping(
  group: { providerId: number; products: any[]; subtotal: number },
  purchaseOption: any,
  options?: { partial?: boolean },
): Promise<number> {
  const { shipping_method } = purchaseOption;
  const idAddress = resolveIdAddress(purchaseOption?.idAddress);

  if (
    !shipping_method ||
    shipping_method === "sucursal" ||
    shipping_method === "digital"
  ) {
    return 0;
  }

  if (
    (shipping_method === "paqueteexpress" || shipping_method === "estafeta") &&
    !isCarrierShippingProvider(group.providerId)
  ) {
    throw new Error(
      `${shipping_method} solo aplica a productos TechSmart o Dicotech`,
    );
  }

  if (shippingMethodNeedsAddress(shipping_method) && !idAddress) {
    if (options?.partial) {
      return 0;
    }
    throw new Error(
      `Se requiere dirección de entrega para el método ${shipping_method}`,
    );
  }

  await validateAddressForShippingMethod(
    shipping_method,
    idAddress,
    group,
  );

  if (shipping_method === "envioLeon" && idAddress) {
    const addr = await prisma.addresses.findFirst({
      where: { idAddress: Number(idAddress), active: 1 },
    });
    if (addr) {
      const zone = await prisma.shippingbyzone.findFirst({
        where: { name: addr.city || "", active: 1 },
      });
      if (zone) {
        return Number(zone.price);
      }
    }
    return 0;
  }

  if (shipping_method === "paqueteexpress") {
    const { gabineteUnits, otherProducts } = splitProductsByTechSmartGabinete(
      group.products,
    );

    let shipping = 0;
    for (const unit of gabineteUnits) {
      shipping += calcPaqueteExpressShipping([unit]);
    }
    if (otherProducts.length > 0) {
      shipping += calcPaqueteExpressShipping(otherProducts);
    }
    return shipping;
  }

  if (shipping_method === "estafeta") {
    const { gabineteUnits, otherProducts } = splitProductsByTechSmartGabinete(
      group.products,
    );
    let shipping = gabineteUnits.length * ESTAFETA_SHIPPING_PRICE;
    if (otherProducts.length > 0) {
      shipping += ESTAFETA_SHIPPING_PRICE;
    }
    return shipping;
  }

  return 0;
}

function calculateGroupInsurance(
  group: { providerId: number; products: any[]; subtotal: number },
  purchaseOption: any,
): number {
  if (
    isCarrierShippingProvider(group.providerId) &&
    isInsuranceEnabled(purchaseOption)
  ) {
    const { gabineteUnits, otherProducts } = splitProductsByTechSmartGabinete(
      group.products,
    );

    let insurance = sumInsuranceWithGabineteUnits(
      gabineteUnits,
      otherProducts,
      INSURANCE_RATE_PER_1000,
    );
    return insurance;
  }
  return 0;
}

export async function buildProductGroups(dataProduct: any[]) {
  const productIds = dataProduct.map((p) => Number(p.idProduct));
  const dbProducts = await prisma.products.findMany({
    where: {
      idProduct: { in: productIds },
      active: 1,
    },
  });

  const productMap = new Map<number, any>();
  for (const p of dbProducts) {
    productMap.set(Number(p.idProduct), p);
  }

  const groups: Record<
    string,
    { storeId: string; providerId: number; products: any[]; subtotal: number }
  > = {};

  for (const item of dataProduct) {
    const dbProduct = productMap.get(Number(item.idProduct));
    if (!dbProduct) {
      throw new Error(`Producto ${item.idProduct} no encontrado o inactivo`);
    }

    const storeId =
      item.storeId == null || item.storeId === "" || String(item.storeId) === "null"
        ? "null"
        : String(item.storeId);
    const providerId = Number(dbProduct.providerId);
    const groupKey = buildGroupKey(storeId, providerId);

    if (!groups[groupKey]) {
      groups[groupKey] = {
        storeId,
        providerId,
        products: [],
        subtotal: 0,
      };
    }

    const price = Number(dbProduct.price);
    const qty = Number(item.quantity);
    groups[groupKey].products.push(
      serializeCheckoutLineProduct(
        dbProduct as Record<string, unknown>,
        item,
      ),
    );
    groups[groupKey].subtotal += price * qty;
  }

  return groups;
}

/** Solo entradas de dataPurchase que corresponden a grupos del carrito actual (BD). */
export async function sanitizeDataPurchaseForProducts(
  dataProduct: any[],
  dataPurchase: Record<string, any> | undefined,
): Promise<Record<string, any>> {
  const groups = await buildProductGroups(dataProduct);
  const requiredKeys = new Set(Object.keys(groups));
  const purchase = dataPurchase || {};

  return Object.fromEntries(
    Object.entries(purchase).filter(([key]) => requiredKeys.has(key)),
  );
}

export async function getCheckoutProviderIdsFromProducts(
  dataProduct: any[],
): Promise<Set<number>> {
  const groups = await buildProductGroups(dataProduct);
  return new Set(Object.values(groups).map((group) => group.providerId));
}

export async function calculateShippingEligibility(dataProduct: any[]) {
  const groups = await buildProductGroups(dataProduct);
  const eligibility: Record<string, GroupShippingEligibility> = {};
  let productSubtotal = 0;

  for (const [groupKey, group] of Object.entries(groups)) {
    productSubtotal += group.subtotal;
    eligibility[groupKey] = buildGroupShippingEligibility(group);
  }

  return {
    productSubtotal: roundMoney(productSubtotal),
    eligibility,
    groups: mapDeliveryGroups(groups),
  };
}

export async function validateDeliveryConfiguration(
  dataProduct: any[],
  dataPurchase: Record<string, any> | undefined,
): Promise<{
  valid: boolean;
  groups: DeliveryProductGroup[];
  issues: DeliveryValidationIssue[];
}> {
  if (!Array.isArray(dataProduct) || dataProduct.length === 0) {
    return {
      valid: false,
      groups: [],
      issues: [
        {
          groupKey: "",
          label: "",
          code: "missing_group",
          message: "No hay productos para configurar entrega.",
        },
      ],
    };
  }

  const groupsMap = await buildProductGroups(dataProduct);
  const groups = mapDeliveryGroups(groupsMap);
  const issues: DeliveryValidationIssue[] = [];
  const purchase = dataPurchase || {};

  for (const group of groups) {
    const entry = purchase[group.groupKey];

    if (!entry?.shipping_method) {
      issues.push({
        groupKey: group.groupKey,
        label: group.label,
        code: "missing_method",
        message: `Debes elegir método de entrega para: ${group.label}`,
      });
      continue;
    }

    const method = String(entry.shipping_method);
    const needsAddress = shippingMethodNeedsAddress(method);

    if (needsAddress && !resolveIdAddress(entry.idAddress)) {
      issues.push({
        groupKey: group.groupKey,
        label: group.label,
        code: "missing_address",
        message: `Debes seleccionar dirección de entrega para: ${group.label}`,
      });
    }

    const rawGroup = groupsMap[group.groupKey];
    if (rawGroup) {
      const eligibility = buildGroupShippingEligibility(rawGroup);
      const methodEligibility =
        eligibility.methods[method as keyof typeof eligibility.methods];
      if (!methodEligibility?.available) {
        issues.push({
          groupKey: group.groupKey,
          label: group.label,
          code: "missing_method",
          message:
            methodEligibility?.reason ||
            `El método "${method}" no está disponible para: ${group.label}`,
        });
      }
    }
  }

  const requiredKeys = new Set(groups.map((group) => group.groupKey));
  for (const staleKey of Object.keys(purchase)) {
    if (!requiredKeys.has(staleKey)) {
      issues.push({
        groupKey: staleKey,
        label: staleKey,
        code: "stale_group",
        message:
          "Tu carrito cambió y hay opciones de entrega que ya no aplican. Configúralas de nuevo.",
      });
    }
  }

  return {
    valid: issues.length === 0,
    groups,
    issues,
  };
}

export async function calculateOrderQuote(
  _userId: number,
  dataProduct: any[],
  dataPurchase: any,
  options?: { partial?: boolean },
): Promise<OrderQuote> {
  if (!Array.isArray(dataProduct) || dataProduct.length === 0) {
    throw new Error("La lista de productos no puede estar vacía.");
  }

  const partial = options?.partial === true;
  const groups = await buildProductGroups(dataProduct);
  const eligibilityMap: Record<string, GroupShippingEligibility> = {};
  for (const [groupKey, group] of Object.entries(groups)) {
    eligibilityMap[groupKey] = buildGroupShippingEligibility(group);
  }

  let productSubtotal = 0;
  let shippingTotal = 0;
  let insuranceTotal = 0;
  const groupBreakdown: Record<string, GroupBreakdown> = {};

  for (const [groupKey, group] of Object.entries(groups)) {
    productSubtotal += group.subtotal;

    const purchaseOption = dataPurchase?.[groupKey];
    const shippingMethod = purchaseOption?.shipping_method;

    if (!shippingMethod) {
      if (partial) {
        groupBreakdown[groupKey] = {
          subtotal: roundMoney(group.subtotal),
          shipping: 0,
          insurance: 0,
          configured: false,
        };
        continue;
      }
      throw new Error(
        `Falta configurar el método de entrega para el grupo ${groupKey}`,
      );
    }

    if (!purchaseOption) {
      throw new Error(
        `Falta configurar opciones de entrega para el grupo ${groupKey}`,
      );
    }

    const resolvedAddress = resolveIdAddress(purchaseOption.idAddress);
    const needsAddress = shippingMethodNeedsAddress(String(shippingMethod));

    if (partial && needsAddress && !resolvedAddress) {
      groupBreakdown[groupKey] = {
        subtotal: roundMoney(group.subtotal),
        shipping: 0,
        insurance: 0,
        configured: false,
      };
      continue;
    }

    const shipping = await calculateGroupShipping(group, purchaseOption, {
      partial,
    });
    const insurance = calculateGroupInsurance(group, purchaseOption);

    shippingTotal += shipping;
    insuranceTotal += insurance;

    groupBreakdown[groupKey] = {
      subtotal: roundMoney(group.subtotal),
      shipping: roundMoney(shipping),
      insurance: roundMoney(insurance),
      configured: true,
    };
  }

  const grandTotal = productSubtotal + shippingTotal + insuranceTotal;

  return {
    productSubtotal: roundMoney(productSubtotal),
    shippingTotal: roundMoney(shippingTotal),
    insuranceTotal: roundMoney(insuranceTotal),
    grandTotal: roundMoney(grandTotal),
    groups: groupBreakdown,
    eligibility: eligibilityMap,
  };
}

export async function calculateOrderTotal(
  userId: number,
  dataProduct: any[],
  dataPurchase: any,
): Promise<{
  productSubtotal: number;
  shippingTotal: number;
  insuranceTotal: number;
  grandTotal: number;
}> {
  const quote = await calculateOrderQuote(userId, dataProduct, dataPurchase);
  return {
    productSubtotal: quote.productSubtotal,
    shippingTotal: quote.shippingTotal,
    insuranceTotal: quote.insuranceTotal,
    grandTotal: quote.grandTotal,
  };
}
