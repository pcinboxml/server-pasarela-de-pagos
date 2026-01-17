import dotenv from "dotenv";

import sgMail from "@sendgrid/mail";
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
