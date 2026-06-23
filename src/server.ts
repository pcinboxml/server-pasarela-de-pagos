import express from "express";
import http from "http";
import cors from "cors";
import dotenv from "dotenv";
import routesStripe from "./routes/stripe.route";
import routesCodeOxxo from "./routes/codeOxxo.route";
import routesMercadoPago from "./routes/mercadopago.route";
import routesViews from "./routes/view.route";
import routesOpenPay from "./routes/openpay.route";
import routesCheckout from "./routes/checkout.route";
import routesOperationalAlert from "./routes/operational-alert.route";
import { Server } from "socket.io";
import { setupSocket } from "./socket/socket.handler";
import { weebHook } from "./controllers/stripe.controller";
import path from "path";
import { webHookMP } from "./controllers/mercadopago.controller";
import { sendEmailMailer } from "./config/nodemailer";
import { loadDicotechBranchesFromDb } from "./services/branches.service";
import {
  getMercadoPagoRuntimeSummary,
  isMercadoPagoCheckoutTestMode,
  isMercadoPagoTestAccessToken,
} from "./utils/mercadopago.helpers";
import {
  installOperationalConsoleHooks,
  installProcessOperationalAlertHandlers,
} from "./utils/operational-console.util";
import {
  applySecurityBaseline,
  blockMaliciousProbePaths,
  globalRateLimiter,
  internalPathRateLimiter,
  securityHeadersMiddleware,
  strictApiPathRateLimiter,
  webhookPathRateLimiter,
} from "./middleware/security.middleware";

const envFile =
  process.env.NODE_ENV === "local" ? ".env.local" : ".env.prod";
dotenv.config({ path: envFile });

installOperationalConsoleHooks("server-pasarela-de-pagos");
installProcessOperationalAlertHandlers("server-pasarela-de-pagos");

const app = express();
const server = http.createServer(app);

applySecurityBaseline(app);

const allowedOrigins = [
  "http://localhost:3000",
  "http://localhost:3001",
  "https://pcinbox-client.netlify.app",
  "https://434170b7afe4.ngrok-free.app",
  "https://pcinbox-client-fgmohbbf2-alejandro-paredes-sotos-projects.vercel.app",
  "https://pcinbox-client.vercel.app",
  "https://www.pcinbox.com.mx",
  "https://pcinbox-admin.vercel.app",
  "https://22c0209a8f30.ngrok-free.app",
  "http://192.168.0.107:3000",
  "https://colt-fierce-eugena.ngrok-free.dev",
  "https://interpervasive-unbotanical-kinsley.ngrok-free.dev",
  "https://bd26-177-245-224-110.ngrok-free.app",
  "https://certainly-slackness-treble.ngrok-free.dev",
];

app.use(securityHeadersMiddleware);
app.use(blockMaliciousProbePaths);
app.use(globalRateLimiter.middleware);
app.use(webhookPathRateLimiter);
app.use(strictApiPathRateLimiter);
app.use(internalPathRateLimiter);

// ✅ SOLO UN app.use(cors()), antes de todo
app.use(
  cors({
    origin: allowedOrigins,
    credentials: true,
    methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
  }),
);

// ⚙️ Otros middlewares
app.use(express.urlencoded({ extended: true, limit: "2mb" }));
app.use(express.json({ limit: "2mb" }));

app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "views"));

// 🧠 Socket.IO
const io = new Server(server, {
  cors: {
    origin: allowedOrigins,
    credentials: true,
  },
  pingInterval: 25000,
  pingTimeout: 60000,
});
app.set("socketio", io);
setupSocket(io);

app.post(
  "/api/v1/mercadopago/webHookMP",
  webHookMP,
);
app.get("/api/v1/mercadopago/webHookMP", webHookMP);

// 🚀 Rutas
app.use("/api/v1/stripe", routesStripe);
app.use("/api/v1/codeOxxo", routesCodeOxxo);
app.use("/api/v1/mercadopago", routesMercadoPago);
app.use("/api/v1/views", routesViews);
app.use("/api/v1/openpay", routesOpenPay);
app.use("/api/v1/checkout", routesCheckout);
app.use("/api/v1", routesOperationalAlert);

// app.post("/api/v1/testNodeMailer", async (req, res) => {
//   try {
//     await sendEmailMailer("Intento de envio de correo", "prueba");

//     return res.status(200).json({
//       ok: true,
//       message: "Correo gratis enviado.",
//     });
//   } catch (error: any) {
//     console.log(error);
//     return res.status(500).json({
//       ok: false,
//       message: "Error " + error.message,
//     });
//   }
// });

// 🔊 Start server
loadDicotechBranchesFromDb().finally(() => {
  server.listen(process.env.PORT, () => {
    const mp = getMercadoPagoRuntimeSummary();
    console.log(
      `Server running in the port ${process.env.PORT} pasarela de pagos`,
    );
    console.log(
      `[Mercado Pago] modo=${mp.sandbox ? "sandbox" : "producción"} testToken=${mp.testToken} checkoutTest=${isMercadoPagoCheckoutTestMode()} webhook=${mp.webhookUrl}`,
    );
    if (
      process.env.NODE_ENV === "local" &&
      process.env.MP_CHECKOUT_TEST === "true" &&
      !process.env.MP_TEST_ACCESS_TOKEN?.trim()
    ) {
      console.warn(
        "[Mercado Pago] MP_CHECKOUT_TEST=true pero falta MP_TEST_ACCESS_TOKEN. Obtén APP_USR- de Producción del VENDEDOR DE PRUEBA (Tu integración → Cuentas de prueba). No uses TEST- ni la cuenta real de PCinBOX con comprador de prueba.",
      );
    } else if (
      process.env.NODE_ENV === "local" &&
      !isMercadoPagoCheckoutTestMode() &&
      !isMercadoPagoTestAccessToken()
    ) {
      console.warn(
        "[Mercado Pago] Modo cuenta REAL (MP_ACCESS_TOKEN). Solo paga con Mercado Pago real. Para pruebas con comprador de prueba usa MP_CHECKOUT_TEST + APP_USR del vendedor de prueba.",
      );
    }
    if (isMercadoPagoTestAccessToken()) {
      console.warn(
        "[Mercado Pago] MP_ACCESS_TOKEN es TEST-. Checkout Pro requiere credenciales de Producción + usuarios de prueba.",
      );
    }
  });
});
