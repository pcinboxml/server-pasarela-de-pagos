export type SendCustomerEmailResult = {
    sent: true;
    id: string | null;
    to: string;
    from: string;
};
/**
 * Correo transaccional al comprador vía Resend.
 * Requiere RESEND_API_KEY. From por defecto: admon@pcinbox.com.mx
 * Lanza error si no se pudo enviar (API key ausente o fallo de Resend).
 */
export declare function sendCustomerEmailWithResend(params: {
    to: string;
    subject: string;
    text: string;
    html: string;
}): Promise<SendCustomerEmailResult>;
//# sourceMappingURL=resend.d.ts.map