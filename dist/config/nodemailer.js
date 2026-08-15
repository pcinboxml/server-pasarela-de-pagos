"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.sendEmailMailer = void 0;
exports.sendOperationalEmail = sendOperationalEmail;
const nodemailer = __importStar(require("nodemailer"));
const DEFAULT_ALERT_RECIPIENTS = [
    "alejandroparedessoto18@gmail.com",
    "pcinboxml@gmail.com",
];
function resolveAlertRecipients() {
    const fromEnv = String(process.env.OPERATIONAL_ALERT_RECIPIENTS || "")
        .split(",")
        .map((email) => email.trim())
        .filter(Boolean);
    return fromEnv.length > 0 ? fromEnv : DEFAULT_ALERT_RECIPIENTS;
}
function resolveSmtpUser() {
    return (process.env.SMTP_USER?.trim() ||
        process.env.FROM_EMAIL?.trim() ||
        "alejandroparedessoto18@gmail.com");
}
function createTransporter() {
    const pass = process.env.SMTP_APP_PASSWORD?.trim() || process.env.SMTP_PASS?.trim();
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
async function sendOperationalEmail(params) {
    const transporter = createTransporter();
    if (!transporter) {
        console.warn("[nodemailer] SMTP_APP_PASSWORD no configurado; alerta no enviada:", params.subject);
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
function escapeHtml(value) {
    return value
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
}
/** @deprecated Usar sendOperationalEmail */
const sendEmailMailer = async (body, subject) => {
    await sendOperationalEmail({
        subject,
        text: body,
        html: `<pre>${escapeHtml(body)}</pre>`,
    });
};
exports.sendEmailMailer = sendEmailMailer;
//# sourceMappingURL=nodemailer.js.map