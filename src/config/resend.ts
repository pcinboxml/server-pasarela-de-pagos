import { Resend } from "resend";

let client: Resend | null = null;

function getResendClient(): Resend | null {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  if (!apiKey) return null;
  if (!client) client = new Resend(apiKey);
  return client;
}

const DEFAULT_FROM = "admon@pcinbox.com.mx";

function resolveFromAddress(): string {
  // Solo RESEND_FROM puede sobreescribir; no usar FROM_EMAIL (puede ser otro buzón).
  const from = process.env.RESEND_FROM?.trim() || DEFAULT_FROM;
  if (from.includes("<")) return from;
  return `PCinBOX <${from}>`;
}

/**
 * Correo transaccional al comprador vía Resend.
 * Requiere RESEND_API_KEY. From por defecto: admon@pcinbox.com.mx
 */
export async function sendCustomerEmailWithResend(params: {
  to: string;
  subject: string;
  text: string;
  html: string;
}): Promise<void> {
  const to = String(params.to || "").trim();
  if (!to) {
    console.warn("[resend] sendCustomerEmail sin destinatario");
    return;
  }

  const resend = getResendClient();
  if (!resend) {
    console.warn(
      "[resend] RESEND_API_KEY no configurado; correo no enviado:",
      params.subject,
    );
    return;
  }

  const from = resolveFromAddress();

  const { data, error } = await resend.emails.send({
    from,
    to: [to],
    subject: params.subject,
    text: params.text,
    html: params.html,
  });

  if (error) {
    throw new Error(
      `[resend] Error enviando correo: ${error.message || JSON.stringify(error)}`,
    );
  }

  console.log(`[resend] Email enviado id=${data?.id || "n/a"} to=${to}`);
}
