/**
 * Unit smoke — clasificación retryable de webhooks (espejo de webhookRetry.util.ts).
 * Run: npm run test:unit
 */
import assert from "node:assert/strict";
import test from "node:test";

class WebhookRetryableError extends Error {
  retryable = true;
  constructor(message) {
    super(message);
    this.name = "WebhookRetryableError";
  }
}

function isRetryableWebhookError(error) {
  if (!error) return false;
  if (error instanceof WebhookRetryableError) return true;
  if (error?.retryable === true) return true;

  const code = String(error?.code ?? error?.cause?.code ?? "").toUpperCase();
  if (
    [
      "ECONNRESET",
      "ECONNREFUSED",
      "ETIMEDOUT",
      "EAI_AGAIN",
      "ENOTFOUND",
      "EPIPE",
      "P1001",
      "P1002",
      "P1008",
      "P1017",
      "P2024",
    ].includes(code)
  ) {
    return true;
  }

  const message = String(error?.message ?? error?.msg ?? error).toLowerCase();
  return (
    message.includes("timeout") ||
    message.includes("timed out") ||
    message.includes("connection") ||
    message.includes("econnreset") ||
    message.includes("socket hang up") ||
    message.includes("too many connections") ||
    (message.includes("prisma") && message.includes("connect"))
  );
}

test("WebhookRetryableError es retryable", () => {
  assert.equal(isRetryableWebhookError(new WebhookRetryableError("db down")), true);
});

test("códigos de red/DB son retryable", () => {
  assert.equal(isRetryableWebhookError({ code: "ETIMEDOUT" }), true);
  assert.equal(isRetryableWebhookError({ code: "P1001" }), true);
  assert.equal(isRetryableWebhookError({ code: "P2024" }), true);
});

test("errores de negocio no son retryable", () => {
  assert.equal(isRetryableWebhookError(new Error("amount_mismatch")), false);
  assert.equal(isRetryableWebhookError({ code: "P2002" }), false);
  assert.equal(isRetryableWebhookError(null), false);
});
