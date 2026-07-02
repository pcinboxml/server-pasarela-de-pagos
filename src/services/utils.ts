import dotenv from "dotenv";
import { v4 as uuidv4 } from "uuid";
import sgMail from "@sendgrid/mail";
import { customAlphabet } from "nanoid";

sgMail.setApiKey(process.env.KEY_SENDGRID || "");

dotenv.config({ path: ".env.prod" });
export function mapBrandToPaymentMethodId(brand: string): string | null {
  const map: Record<string, string> = {
    visa: "visa",
    mastercard: "master",
    master: "master",
    amex: "amex",
    naranja: "naranja",
    cabal: "cabal",
    // Puedes agregar más según tu base de datos
  };

  const key = brand.trim().toLowerCase();
  return map[key] || null;
}

export function parseBigInts(obj: any) {
  return JSON.parse(
    JSON.stringify(obj, (key, value) =>
      typeof value === "bigint" ? Number(value) : value,
    ),
  );
}

export const sendEmail = async (subject: string, text: string) => {
  const msg = {
    from: process.env.FROM_EMAIL || "",
    to: process.env.FROM_EMAIL || "",
    subject: subject,
    text: text,
  };

  try {
    const resMail = await sgMail.send(msg);

    return resMail;
  } catch (error: any) {
    throw error;
  }
};

export function calcularVolumen(product: any) {
  return product.width * product.height * product.length;
}

// Función que genera un número de guía a partir de UUID
export function generateNumberFromUUID(length = 10) {
  const uuid = uuidv4(); // ej: '3b12f1df-5232-4c75-b2e1-5f3a1c4d3f87'
  const numbersOnly = uuid.replace(/\D/g, ""); // elimina letras
  return numbersOnly.slice(0, length); // recortamos a la longitud deseada
}

export async function generateUniqueTrackingNumber(
  prismaClient: {
    shipments: {
      findFirst: (args: {
        where: { trackingNumber: string };
      }) => Promise<unknown>;
    };
  },
  length = 10,
): Promise<string> {
  for (let attempt = 0; attempt < 50; attempt++) {
    const candidate = generateNumberFromUUID(length);
    const existing = await prismaClient.shipments.findFirst({
      where: { trackingNumber: candidate },
    });
    if (!existing) {
      return candidate;
    }
  }

  throw new Error("No se pudo generar un número de guía único");
}

export const normalizeStoreId = (storeId: any): number | null => {
  if (storeId === null || storeId === "null" || storeId === undefined) {
    return null;
  }
  const n = Number(storeId);
  return isNaN(n) ? null : n;
};

export function resolveShipmentStoreId(
  item: { storeId?: unknown },
  newDataPurchase?: Array<{ storeId?: unknown }>,
): number | null {
  const findStoreId = newDataPurchase?.find(
    (ndp) =>
      normalizeStoreId(ndp?.storeId) === normalizeStoreId(item?.storeId),
  );
  return normalizeStoreId(findStoreId?.storeId ?? item?.storeId);
}

type SaleForStoreSync = {
  productId: bigint | number;
  shipmentId?: bigint | number | null;
  shipments?: { idShipment?: bigint | number; storeId?: number | null } | null;
};

export async function syncShipmentStoreIdsFromCart(
  tx: any,
  userId: bigint | number,
  sales: SaleForStoreSync[],
): Promise<Map<number, number | null>> {
  const storeIdByProduct = new Map<number, number | null>();

  const slcCart = await tx.carts.findFirst({
    where: { userId: BigInt(userId) },
  });
  if (!slcCart) return storeIdByProduct;

  const cartItems = await tx.cart_items.findMany({
    where: {
      carId: slcCart.idCart,
      productId: { in: sales.map((s) => Number(s.productId)) },
    },
  });

  for (const sale of sales) {
    const productId = Number(sale.productId);
    const cartStoreId = normalizeStoreId(
      cartItems.find((ci: { productId: bigint; storeId: number | null }) =>
        Number(ci.productId) === productId,
      )?.storeId,
    );
    storeIdByProduct.set(productId, cartStoreId);
    if (cartStoreId == null) continue;

    const shipmentId = sale.shipmentId
      ? Number(sale.shipmentId)
      : sale.shipments?.idShipment
        ? Number(sale.shipments.idShipment)
        : null;
    if (!shipmentId) continue;

    await tx.shipments.updateMany({
      where: { idShipment: shipmentId, storeId: null },
      data: { storeId: cartStoreId },
    });
  }

  return storeIdByProduct;
}

export async function decrementBranchStockForSales(
  tx: any,
  sales: Array<{
    productId: bigint | number;
    quantity: number | null;
    shipments?: { storeId?: number | null } | null;
  }>,
  storeIdByProduct?: Map<number, number | null>,
) {
  for (const sale of sales) {
    const storeId =
      sale.shipments?.storeId ??
      storeIdByProduct?.get(Number(sale.productId)) ??
      null;
    if (storeId == null) continue;

    await tx.product_stock.updateMany({
      where: {
        productId: Number(sale.productId),
        branchId: Number(storeId),
        stock: { gte: Number(sale.quantity) },
      },
      data: { stock: { decrement: Number(sale.quantity) } },
    });
  }
}
