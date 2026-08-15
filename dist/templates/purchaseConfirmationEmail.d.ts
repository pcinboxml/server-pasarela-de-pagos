/**
 * Plantilla HTML — confirmación de compra PCInbox (Resend)
 *
 * Se renderiza en Node con `buildPurchaseConfirmationHtml` y se envía
 * con `resend.emails.send({ html })`. Así soporta 1…N productos sin el
 * límite de ~2000 chars por variable de Resend Templates.
 *
 * Placeholders (relleno en runtime):
 * {{{NAME}}} {{{ORDER_ID}}} {{{PRODUCTS_COUNT}}} {{{PRODUCTS_ROWS}}}
 * {{{SHIPPING_BLOCK}}} {{{SUBTOTAL}}} {{{SHIPPING_TOTAL_ROW}}}
 * {{{GRAND_TOTAL}}} {{{PAY_METHOD}}} {{{YEAR}}}
 */
export declare const PURCHASE_CONFIRMATION_EMAIL_TEMPLATE = "<!DOCTYPE html>\n<html lang=\"es\">\n  <body style=\"margin:0;padding:0;font-family:Arial,Helvetica,sans-serif;background-color:#f4f4f4;\">\n    <table role=\"presentation\" width=\"100%\" cellpadding=\"0\" cellspacing=\"0\" border=\"0\" style=\"background-color:#f4f4f4;padding:30px 0;\">\n      <tr>\n        <td align=\"center\">\n          <table role=\"presentation\" width=\"600\" cellpadding=\"0\" cellspacing=\"0\" border=\"0\" style=\"width:100%;max-width:600px;background-color:#ffffff;border-collapse:collapse;border-radius:12px;overflow:hidden;\">\n            <tr>\n              <td bgcolor=\"#bb3d4b\" style=\"padding:20px;text-align:center;color:#ffffff;font-size:22px;font-weight:bold;\">\n                \u00A1Gracias por tu compra! \u2014 PCInbox\n              </td>\n            </tr>\n\n            <tr>\n              <td align=\"center\" style=\"padding:30px 20px 10px 20px;\">\n                <img\n                  alt=\"Logo PCInbox\"\n                  width=\"140\"\n                  height=\"140\"\n                  style=\"display:block;object-fit:contain;border:0;\"\n                  src=\"https://ik.imagekit.io/pcinboxkit/logos/logo.png?updatedAt=1759534318587\"\n                />\n              </td>\n            </tr>\n\n            <tr>\n              <td align=\"center\" style=\"padding:10px 30px 8px 30px;font-size:16px;color:#333333;\">\n                <h2 style=\"margin:0 0 12px 0;color:#222222;\">\u00A1Hola, {{{NAME}}}!</h2>\n                <p style=\"margin:0 0 10px 0;line-height:24px;color:#555555;\">\n                  Recibimos tu pago correctamente. Gracias por confiar en\n                  <b>PCInbox</b>. Aqu\u00ED tienes el resumen de tu pedido\n                  <b>#{{{ORDER_ID}}}</b>.\n                </p>\n                <p style=\"margin:0;line-height:22px;color:#777777;font-size:14px;\">\n                  M\u00E9todo de pago: <b>{{{PAY_METHOD}}}</b>\n                </p>\n              </td>\n            </tr>\n\n            <tr>\n              <td style=\"padding:18px 24px 8px 24px;\">\n                <table role=\"presentation\" width=\"100%\" cellpadding=\"0\" cellspacing=\"0\" border=\"0\" style=\"border-collapse:collapse;\">\n                  <tr>\n                    <td colspan=\"4\" style=\"padding:0 0 10px 0;font-size:15px;font-weight:bold;color:#222222;\">\n                      Productos ({{{PRODUCTS_COUNT}}})\n                    </td>\n                  </tr>\n                  <tr style=\"background-color:#f8f8f8;\">\n                    <td style=\"padding:10px 8px;font-size:12px;font-weight:bold;color:#666666;border-bottom:1px solid #ececec;width:64px;\">Img</td>\n                    <td style=\"padding:10px 8px;font-size:12px;font-weight:bold;color:#666666;border-bottom:1px solid #ececec;\">Producto</td>\n                    <td align=\"center\" style=\"padding:10px 8px;font-size:12px;font-weight:bold;color:#666666;border-bottom:1px solid #ececec;width:56px;\">Cant.</td>\n                    <td align=\"right\" style=\"padding:10px 8px;font-size:12px;font-weight:bold;color:#666666;border-bottom:1px solid #ececec;width:110px;\">Importe</td>\n                  </tr>\n                  {{{PRODUCTS_ROWS}}}\n                </table>\n              </td>\n            </tr>\n\n            {{{SHIPPING_BLOCK}}}\n\n            <tr>\n              <td style=\"padding:8px 24px 24px 24px;\">\n                <table role=\"presentation\" width=\"100%\" cellpadding=\"0\" cellspacing=\"0\" border=\"0\" style=\"border-collapse:collapse;background-color:#f8f8f8;border:1px solid #e6e6e6;border-radius:12px;\">\n                  <tr>\n                    <td style=\"padding:14px 16px;font-size:14px;color:#555555;\">Subtotal productos</td>\n                    <td align=\"right\" style=\"padding:14px 16px;font-size:14px;color:#333333;font-weight:bold;\">{{{SUBTOTAL}}}</td>\n                  </tr>\n                  {{{SHIPPING_TOTAL_ROW}}}\n                  <tr>\n                    <td style=\"padding:14px 16px;font-size:16px;color:#222222;font-weight:bold;border-top:1px solid #e6e6e6;\">Total pagado</td>\n                    <td align=\"right\" style=\"padding:14px 16px;font-size:18px;color:#bb3d4b;font-weight:bold;border-top:1px solid #e6e6e6;\">{{{GRAND_TOTAL}}}</td>\n                  </tr>\n                </table>\n              </td>\n            </tr>\n\n            <tr>\n              <td align=\"center\" style=\"padding:0 30px 28px 30px;font-size:13px;line-height:20px;color:#777777;\">\n                Si tienes dudas sobre tu pedido, responde este correo o cont\u00E1ctanos desde\n                <a href=\"https://www.pcinbox.com.mx\" style=\"color:#bb3d4b;text-decoration:none;\">pcinbox.com.mx</a>.\n              </td>\n            </tr>\n\n            <tr>\n              <td align=\"center\" style=\"padding-bottom:30px;\">\n                <a\n                  href=\"https://www.pcinbox.com.mx/historial-de-compras\"\n                  style=\"background-color:#bb3d4b;color:#ffffff;text-decoration:none;padding:14px 28px;border-radius:8px;display:inline-block;font-size:15px;font-weight:bold;\"\n                >\n                  Ver mis compras\n                </a>\n              </td>\n            </tr>\n\n            <tr>\n              <td align=\"center\" style=\"padding:20px;font-size:12px;color:#888888;border-top:1px solid #eeeeee;\">\n                \u00A9 {{{YEAR}}} PCinBOX Baj\u00EDo. Todos los derechos reservados.\n              </td>\n            </tr>\n          </table>\n        </td>\n      </tr>\n    </table>\n  </body>\n</html>";
export type PurchaseEmailProductRow = {
    name: string;
    quantity: number;
    unitPrice: number;
    lineTotal: number;
    imageUrl: string;
};
export type PurchaseEmailShippingRow = {
    label: string;
    shippingCost: number;
    insuranceCost: number;
    /** Dirección de entrega del bloque (si aplica). */
    addressText?: string;
};
export declare function formatMxn(amount: number): string;
export declare function resolveProductImageUrl(imageUrl: unknown): string;
export declare function shippingMethodLabel(method: string | null | undefined): string;
export declare function payMethodLabel(method: string | null | undefined): string;
export declare function buildPurchaseConfirmationHtml(params: {
    customerName: string;
    orderId: number | string;
    payMethod: string;
    products: PurchaseEmailProductRow[];
    shipments: PurchaseEmailShippingRow[];
    productsSubtotal: number;
    shippingTotal: number;
    grandTotal: number;
}): string;
//# sourceMappingURL=purchaseConfirmationEmail.d.ts.map