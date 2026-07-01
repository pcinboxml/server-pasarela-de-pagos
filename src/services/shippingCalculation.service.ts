import { prisma } from "../db/prismaClient";

export const ESTAFETA_FIXED_COST = 178.0;

export const PAQUETE_EXPRESS_TARIFAS = [
  { max: 5, price: 303 },
  { max: 10, price: 329 },
  { max: 15, price: 396 },
] as const;

const VOLUMETRIC_FACTOR = 5000;

export type ShippingProductInput = {
  idProduct?: string | number;
  price?: string | number;
  quantity?: string | number;
  providerId?: string | number;
  width?: number | string | null;
  height?: number | string | null;
  largo?: number | string | null;
  storeId?: number | string | null;
};

export type DeliverySelectionInput = {
  shipping_method: string;
  idAddress?: number | null;
  wantsInsurance?: "si" | "no" | string | null;
  costoEnvioProductByZone?: number | null;
  costoSeguroEnvio?: number | null;
};

export function calcInsuranceCost(subtotal: number): number {
  if (subtotal < 1) return 0;
  const bloque = Math.ceil(subtotal / 1000);
  return Math.round(bloque * 17.4 * 100) / 100;
}

export function calcVolumetricShipping(volumenCm3: number) {
  const pesoVolumetrico = Math.ceil(Number(volumenCm3) / VOLUMETRIC_FACTOR);
  const tarifa = PAQUETE_EXPRESS_TARIFAS.find((t) => pesoVolumetrico <= t.max);
  return {
    tarifa: tarifa ?? null,
    pesoVolumetrico,
    excede: !tarifa,
    price: tarifa?.price ?? 0,
  };
}

export function sumProductVolume(products: ShippingProductInput[]): number {
  return products.reduce((total, item) => {
    const w = Number(item.width) || 0;
    const h = Number(item.height) || 0;
    const l = Number(item.largo) || 0;
    const qty = Number(item.quantity) || 1;
    return total + w * h * l * qty;
  }, 0);
}

export function sumProviderSubtotal(
  products: ShippingProductInput[],
  providerId: number,
): number {
  const total = products
    .filter((item) => Number(item.providerId) === providerId)
    .reduce(
      (sum, item) =>
        sum + Number(item.price || 0) * (Number(item.quantity) || 1),
      0,
    );
  return Math.round((total + Number.EPSILON) * 100) / 100;
}

export function sumGroupSubtotal(products: ShippingProductInput[]): number {
  const total = products.reduce(
    (sum, item) =>
      sum + Number(item.price || 0) * (Number(item.quantity) || 1),
    0,
  );
  return Math.round((total + Number.EPSILON) * 100) / 100;
}

export async function getZoneShippingCost(
  idAddress: number | null | undefined,
): Promise<number> {
  if (!idAddress) return 0;
  const slcAddress = await prisma.addresses.findFirst({
    where: { idAddress: Number(idAddress), active: 1 },
  });
  if (!slcAddress?.city) return 0;
  const findZone = await prisma.shippingbyzone.findFirst({
    where: { name: slcAddress.city },
  });
  return findZone?.price ? Number(findZone.price) : 0;
}

export async function calculateGroupCosts(
  products: ShippingProductInput[],
  selection: DeliverySelectionInput,
) {
  const method = selection.shipping_method;
  let shippingCost = 0;
  let insuranceCost = 0;

  if (method === "sucursal") {
    return { shippingCost: 0, insuranceCost: 0, totalExtra: 0 };
  }
  if (method === "estafeta") {
    shippingCost = ESTAFETA_FIXED_COST;
  } else if (method === "envioLeon") {
    shippingCost = await getZoneShippingCost(selection.idAddress);
  } else if (method === "paqueteexpress") {
    const volume = sumProductVolume(products);
    const volumetric = calcVolumetricShipping(volume);
    shippingCost = volumetric.excede ? 0 : volumetric.price;
  }

  if (
    (method === "paqueteexpress" || method === "estafeta") &&
    selection.wantsInsurance === "si"
  ) {
    insuranceCost = calcInsuranceCost(sumGroupSubtotal(products));
  }

  shippingCost = Math.round(shippingCost * 100) / 100;
  insuranceCost = Math.round(insuranceCost * 100) / 100;

  return {
    shippingCost,
    insuranceCost,
    totalExtra: Math.round((shippingCost + insuranceCost) * 100) / 100,
  };
}

function groupProducts(products: ShippingProductInput[]) {
  const groups: Record<string, ShippingProductInput[]> = {};
  for (const product of products) {
    const key = `${product.storeId ?? "null"}-${product.providerId ?? "null"}`;
    if (!groups[key]) groups[key] = [];
    groups[key].push(product);
  }
  return groups;
}

export async function validatePaymentAmount(
  amount: number,
  dataProduct: ShippingProductInput[],
  dataPurchase: Record<string, DeliverySelectionInput>,
): Promise<{
  ok: boolean;
  message?: string;
  expectedAmount?: number;
  shippingExtras?: number;
  subtotal?: number;
}> {
  if (!dataProduct?.length || !dataPurchase) {
    return { ok: false, message: "Datos de compra incompletos" };
  }

  const numericAmount = Number(amount);
  if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
    return { ok: false, message: "Monto inválido" };
  }

  for (const product of dataProduct) {
    const dbProduct = await prisma.products.findFirst({
      where: { idProduct: BigInt(product.idProduct!) },
      select: { price: true },
    });
    if (!dbProduct) {
      return { ok: false, message: `Producto ${product.idProduct} inválido` };
    }
    const clientPrice = Math.round(Number(product.price) * 100) / 100;
    const dbPrice = Math.round(Number(dbProduct.price) * 100) / 100;
    if (clientPrice !== dbPrice) {
      return { ok: false, message: "Precio de producto no coincide con el servidor" };
    }
  }

  const grouped = groupProducts(dataProduct);
  let extras = 0;

  for (const [groupKey, products] of Object.entries(grouped)) {
    const selection = dataPurchase[groupKey] as DeliverySelectionInput | undefined;

    if (!selection?.shipping_method) {
      return { ok: false, message: "Opciones de entrega incompletas" };
    }

    let wantsInsurance = selection.wantsInsurance ?? "no";

    const costs = await calculateGroupCosts(products, {
      shipping_method: selection.shipping_method,
      idAddress: selection.idAddress ?? null,
      wantsInsurance,
    });

    extras += costs.totalExtra;
  }

  const subtotal = dataProduct.reduce(
    (sum, item) =>
      sum + Number(item.price || 0) * (Number(item.quantity) || 1),
    0,
  );

  const expectedAmount = Math.round((subtotal + extras) * 100) / 100;
  const roundedAmount = Math.round(numericAmount * 100) / 100;

  if (Math.abs(expectedAmount - roundedAmount) > 0.02) {
    return {
      ok: false,
      message: "El monto total no coincide con el cálculo del servidor",
      expectedAmount,
      shippingExtras: extras,
      subtotal,
    };
  }

  return { ok: true, expectedAmount, shippingExtras: extras, subtotal };
}
