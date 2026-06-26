/**
 * Smoke test local para deduplicación de webhooks.
 *
 * Uso:
 *   cd server-pasarela-de-pagos
 *   npx dotenv -e .env.local -- npx ts-node scripts/webhook-dedup.smoke.ts
 */
import {
  buildOpenPayWebhookEventId,
  registerWebhookEvent,
} from "../src/services/webhook-dedup.service";

async function main() {
  const sampleEvent = {
    type: "charge.succeeded",
    transaction: {
      id: `smoke-${Date.now()}`,
      order_id: "999999",
    },
  };

  const eventId = buildOpenPayWebhookEventId(sampleEvent);

  const first = await registerWebhookEvent({
    gateway: "openpay",
    eventId,
    orderId: 999999,
  });

  const second = await registerWebhookEvent({
    gateway: "openpay",
    eventId,
    orderId: 999999,
  });

  console.log("[smoke] first register:", first);
  console.log("[smoke] second register:", second);

  if (first !== "new" || second !== "duplicate") {
    console.error("[smoke] FAILED — se esperaba new + duplicate");
    process.exit(1);
  }

  console.log("[smoke] OK — deduplicación de webhooks funciona");
}

main().catch((error) => {
  console.error("[smoke] ERROR:", error);
  process.exit(1);
});
