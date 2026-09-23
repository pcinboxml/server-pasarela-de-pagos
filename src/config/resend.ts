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

export type SendCustomerEmailResult = {
  sent: true;
  id: string | null;
  to: string;
  from: string;
};

export type CustomerEmailAttachment = {
  filename: string;
  /** Contenido en base64 (sin prefijo data:). */
  contentBase64: string;
  contentType?: string;
};

/**
 * Correo transaccional al comprador vía Resend.
 * Requiere RESEND_API_KEY. From por defecto: admon@pcinbox.com.mx
 * Lanza error si no se pudo enviar (API key ausente o fallo de Resend).
 */
export async function sendCustomerEmailWithResend(params: {
  to: string;
  subject: string;
  text: string;
  html: string;
  attachments?: CustomerEmailAttachment[];
}): Promise<SendCustomerEmailResult> {
  const to = String(params.to || "").trim();
  if (!to) {
    throw new Error("[resend] sendCustomerEmail sin destinatario");
  }

  const resend = getResendClient();
  if (!resend) {
    throw new Error(
      "[resend] RESEND_API_KEY no configurado; correo no enviado",
    );
  }

  const from = resolveFromAddress();
  const attachments = (params.attachments || [])
    .map((item) => {
      const filename = String(item.filename || "").trim();
      const content = String(item.contentBase64 || "").trim();
      if (!filename || !content) return null;
      return {
        filename,
        content,
        contentType: item.contentType || "application/pdf",
      };
    })
    .filter(Boolean) as Array<{
    filename: string;
    content: string;
    contentType: string;
  }>;

  const { data, error } = await resend.emails.send({
    from,
    to: [to],
    subject: params.subject,
    text: params.text,
    html: params.html,
    ...(attachments.length ? { attachments } : {}),
  });

  if (error) {
    throw new Error(
      `[resend] Error enviando correo: ${error.message || JSON.stringify(error)}`,
    );
  }

  const id = data?.id ?? null;
  console.log(
    `[resend] Email enviado id=${id || "n/a"} to=${to} from=${from} attachments=${attachments.length}`,
  );

  return { sent: true, id, to, from };
}
