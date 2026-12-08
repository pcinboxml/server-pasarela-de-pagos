/**
 * Diagnóstico de credenciales de Mercado Pago (no imprime las llaves ni cobra nada).
 * Uso:  node scripts/mpCheckCredentials.js            -> lee MP_PUBLIC_KEY / MP_ACCESS_TOKEN de .env.local
 *       MP_PUBLIC_KEY=... MP_ACCESS_TOKEN=... node scripts/mpCheckCredentials.js
 *       node scripts/mpCheckCredentials.js --pay   -> además intenta un pago de $10 con tarjeta de prueba
 *                                                    (solo si la cuenta es de prueba; nunca cobra dinero real)
 */
const fs = require("fs");
const path = require("path");

const env = { ...process.env };
for (const f of [".env.local", ".env"]) {
  const file = path.join(__dirname, "..", f);
  if (!fs.existsSync(file)) continue;
  for (const l of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = l.match(/^([A-Z_]+)=(.*)$/);
    if (m && !process.env[m[1]] && env[m[1]] === undefined) env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}
const tok = env.MP_ACCESS_TOKEN || "";
const pk = env.MP_PUBLIC_KEY || "";
if (!tok || !pk) { console.error("Falta MP_ACCESS_TOKEN o MP_PUBLIC_KEY"); process.exit(1); }

(async () => {
  const parts = tok.split("-");
  console.log("Access token → app:", parts[1], "| usuario:", parts[4]);
  const me = await (await fetch("https://api.mercadopago.com/users/me", { headers: { Authorization: "Bearer " + tok } })).json();
  const isTestUser = (me.tags || []).includes("test_user");
  const tokIsTest = tok.startsWith("TEST-");
  console.log("Cuenta del access token:", me.nickname, isTestUser ? "(USUARIO DE PRUEBA)" : "(cuenta real)", "| credenciales:", tokIsTest ? "TEST (sandbox, no cobra dinero real)" : "PRODUCCIÓN");

  const r = await fetch("https://api.mercadopago.com/v1/card_tokens?public_key=" + pk, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ card_number: "5474925432670366", security_code: "123", expiration_month: 11, expiration_year: 2030, cardholder: { name: "APRO" } }),
  });
  const c = await r.json();
  if (!r.ok) { console.log("Public key: INVÁLIDA →", c.message); return; }
  console.log("Public key → live_mode:", c.live_mode);
  console.log("");
  const tokIsProd = tok.startsWith("APP_USR-");
  const pkIsTest = pk.startsWith("TEST-");
  if (tokIsTest && pkIsTest && !c.live_mode) {
    console.log("✔ Credenciales TEST (sandbox) coherentes: no cobran dinero real. Usa tarjetas y comprador de prueba.");
  } else if (tokIsProd && pkIsTest) {
    console.log("⚠ MEZCLA: el access token es de PRODUCCIÓN (APP_USR-) y la public key es de PRUEBA (TEST-).");
    console.log("  Usa la public key de PRODUCCIÓN (APP_USR-) de la MISMA aplicación/cuenta.");
  } else if (isTestUser && c.live_mode) {
    console.log("✔ Credenciales de producción de un usuario de prueba: es lo correcto para esa cuenta.");
  } else if (!isTestUser && !c.live_mode) {
    console.log("⚠ El access token es de una cuenta real pero la public key es de PRUEBA.");
  } else if (isTestUser && !c.live_mode) {
    console.log("✔ Ambas son de prueba: combinación coherente. Paga con tarjeta de prueba y comprador de prueba.");
  } else {
    console.log("✔ Ambas son de producción: combinación coherente (cobros reales).");
  }

  if (process.argv.includes("--pay")) {
    if (!isTestUser && !tokIsTest) { console.log(""); console.log("--pay solo se permite con credenciales TEST o usuarios de prueba (nunca cobra dinero real)."); return; }
    const tk = await (await fetch("https://api.mercadopago.com/v1/card_tokens?public_key=" + pk, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ card_number: "5474925432670366", security_code: "123", expiration_month: 11, expiration_year: 2030, cardholder: { name: "APRO", identification: { type: "RFC", number: "XAXX010101000" } } }),
    })).json();
    const pr = await fetch("https://api.mercadopago.com/v1/payments", {
      method: "POST",
      headers: { Authorization: "Bearer " + tok, "Content-Type": "application/json", "X-Idempotency-Key": "diag-" + Date.now() },
      body: JSON.stringify({ transaction_amount: 10, token: tk.id, description: "diagnostico credenciales", installments: 1, payment_method_id: "master", payer: { email: env.MP_TEST_PAYER_EMAIL || "test_user_123456@testuser.com" }, binary_mode: true }),
    });
    const pj = await pr.json();
    console.log("");
    console.log("Pago de prueba →", pr.status, pj.status || "", pj.status_detail || "", pj.message || "", (pj.cause || []).map((x) => x.code + ":" + x.description).join(","));
    console.log(pr.ok ? "✔ Estas credenciales SÍ pueden cobrar con tarjeta de prueba." : "✖ El pago de prueba falló: revisa el mensaje de arriba (mezcla de llaves, correo del comprador de prueba, etc.).");
  }
})();
