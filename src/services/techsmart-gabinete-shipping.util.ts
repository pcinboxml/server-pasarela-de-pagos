import { TECHSMART_PROVIDER_ID } from "@pcinbox/core";

type ProductLike = {
  name?: string | null;
  sku?: string | null;
  description?: string | null;
  providerId?: number | string | null;
  quantity?: number | string | null;
  categoryName?: string | null;
  largo?: number | string | null;
  width?: number | string | null;
  height?: number | string | null;
};

export function isTechSmartGabineteProduct(product: ProductLike): boolean {
  if (Number(product.providerId) !== TECHSMART_PROVIDER_ID) {
    return false;
  }

  const categoryName = String(product.categoryName || "").toLowerCase();
  if (categoryName.includes("gabinete")) {
    return true;
  }

  const haystack = `${product.name || ""} ${product.sku || ""} ${product.description || ""}`.toLowerCase();
  return haystack.includes("gabinete");
}

export function splitProductsByTechSmartGabinete<T extends ProductLike>(
  products: T[],
): { gabineteUnits: T[]; otherProducts: T[] } {
  const gabineteUnits: T[] = [];
  const otherProducts: T[] = [];

  for (const product of products) {
    if (!isTechSmartGabineteProduct(product)) {
      otherProducts.push(product);
      continue;
    }

    const quantity = Math.max(1, Number(product.quantity || 1));
    for (let unitIndex = 0; unitIndex < quantity; unitIndex += 1) {
      gabineteUnits.push({ ...product, quantity: 1 });
    }
  }

  return { gabineteUnits, otherProducts };
}

export function sumInsuranceForProducts(
  products: ReadonlyArray<{ price?: number | string; quantity?: number | string }>,
  ratePer1000: number,
): number {
  const subtotal = products.reduce(
    (sum, product) =>
      sum + Number(product.price || 0) * Math.max(1, Number(product.quantity || 1)),
    0,
  );

  if (subtotal < 1) {
    return 0;
  }

  return Math.ceil(subtotal / 1000) * ratePer1000;
}

/** Seguro: cada gabinete TechSmart por unidad; el resto del grupo en un solo bloque. */
export function sumInsuranceWithGabineteUnits(
  gabineteUnits: ReadonlyArray<{ price?: number | string; quantity?: number | string }>,
  otherProducts: ReadonlyArray<{ price?: number | string; quantity?: number | string }>,
  ratePer1000: number,
): number {
  let insurance = 0;

  for (const unit of gabineteUnits) {
    insurance += sumInsuranceForProducts([unit], ratePer1000);
  }

  if (otherProducts.length > 0) {
    insurance += sumInsuranceForProducts(otherProducts, ratePer1000);
  }

  return insurance;
}

function calcVolumetricWeightKg(products: ProductLike[]): number {
  let totalVolWeight = 0;

  for (const product of products) {
    const volWeight =
      (Number(product.largo || 0) *
        Number(product.width || 0) *
        Number(product.height || 0)) /
      5000;
    totalVolWeight +=
      Number(volWeight.toFixed(2)) * Math.max(1, Number(product.quantity || 1));
  }

  return totalVolWeight;
}

function eachShipmentWithinKgLimit(
  products: ProductLike[],
  maxKg: number,
): boolean {
  const { gabineteUnits, otherProducts } =
    splitProductsByTechSmartGabinete(products);

  const shipments: ProductLike[][] = gabineteUnits.map((unit) => [unit]);
  if (otherProducts.length > 0) {
    shipments.push(otherProducts);
  }

  if (shipments.length === 0) {
    return false;
  }

  return shipments.every((shipment) => calcVolumetricWeightKg(shipment) <= maxKg);
}

export function isPaqueteExpressAvailableForGroup(
  products: ProductLike[],
): boolean {
  return eachShipmentWithinKgLimit(products, 15);
}

export function isEstafetaAvailableForGroup(products: ProductLike[]): boolean {
  return eachShipmentWithinKgLimit(products, 5);
}

export function isCarrierMethodAvailableForProducts(
  products: ProductLike[],
  method: string,
): boolean {
  if (method === "estafeta") {
    return isEstafetaAvailableForGroup(products);
  }
  if (method === "paqueteexpress") {
    return isPaqueteExpressAvailableForGroup(products);
  }
  return true;
}
