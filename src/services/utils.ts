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
