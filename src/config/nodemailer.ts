import * as nodemailer from "nodemailer";

const DEFAULT_ALERT_RECIPIENTS = [
  "alejandroparedessoto18@gmail.com",
  "pcinboxml@gmail.com",
];

function resolveAlertRecipients(): string[] {
  const fromEnv = String(process.env.OPERATIONAL_ALERT_RECIPIENTS || "")
    .split(",")
    .map((email) => email.trim())
    .filter(Boolean);

  return fromEnv.length > 0 ? fromEnv : DEFAULT_ALERT_RECIPIENTS;
}

function resolveSmtpUser(): string {
  return (
    process.env.SMTP_USER?.trim() ||
    process.env.FROM_EMAIL?.trim() ||
    "alejandroparedessoto18@gmail.com"
  );
}

function createTransporter() {
  const pass =
    process.env.SMTP_APP_PASSWORD?.trim() || process.env.SMTP_PASS?.trim();

  if (!pass) {
    return null;
  }

  return nodemailer.createTransport({
    host: process.env.SMTP_HOST?.trim() || "smtp.gmail.com",
    port: Number(process.env.SMTP_PORT || 587),
    secure: process.env.SMTP_SECURE === "true",
    auth: {
      user: resolveSmtpUser(),
      pass,
    },
    tls: {
      rejectUnauthorized: false,
    },
  });
}

export async function sendOperationalEmail(params: {
  subject: string;
  text: string;
  html?: string;
}): Promise<void> {
  const transporter = createTransporter();
  if (!transporter) {
    console.warn(
      "[nodemailer] SMTP_APP_PASSWORD no configurado; alerta no enviada:",
      params.subject,
    );
    return;
  }

  const from = resolveSmtpUser();
  await transporter.sendMail({
    from,
    to: resolveAlertRecipients(),
    subject: params.subject,
    text: params.text,
    html: params.html || `<pre>${escapeHtml(params.text)}</pre>`,
  });
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** @deprecated Usar sendOperationalEmail */
export const sendEmailMailer = async (body: string, subject: string) => {
  await sendOperationalEmail({
    subject,
    text: body,
    html: `<pre>${escapeHtml(body)}</pre>`,
  });
};
