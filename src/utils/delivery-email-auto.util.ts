/** Envío automático de correos de estatus (webhook, TechSmart, updateStatusShip). */
export function isDeliveryEmailAutoEnabled(): boolean {
  return process.env.DELIVERY_EMAIL_AUTO_ENABLED === "true";
}
