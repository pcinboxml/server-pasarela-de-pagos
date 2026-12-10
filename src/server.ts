import "./config/loadEnv";
import "./config/validateKeyJwt";
import { filterAllowedOrigins } from "./utils/corsOrigins.util";
import express from "express";
import http from "http";
import cors from "cors";
import { getDatabaseHostLabel } from "./config/loadEnv";
import routesCodeOxxo from "./routes/codeOxxo.route";
import routesMercadoPago from "./routes/mercadopago.route";
import routesViews from "./routes/view.route";
import routesOpenPay from "./routes/openpay.route";
import routesOrders from "./routes/orders.route";
import routesInternal from "./routes/internal.route";
import { Server } from "socket.io";
import { setupSocket } from "./socket/socket.handler";
import path from "path";
import { webHookMP } from "./controllers/mercadopago.controller";
import { sendEmailMailer } from "./config/nodemailer";
import { startRetrySupplierOrdersCron } from "./cron/retry-supplier-orders.cron";
import { startPosLinkStatusCron, stopPosLinkStatusCron } from "./cron/pos-link-status.cron";
import { closeRedisClient, redisPing } from "./infra/redis/redis.client";
import {
  attachSocketRedisAdapter,
  closeSocketRedisAdapter,
} from "./infra/redis/socket-io.adapter";
import { startPostPaymentWorker } from "./workers/post-payment.worker";
import { startPosNotifyWorker } from "./workers/pos-notify.worker";
import { startDeliveryEmailDebounceWorker } from "./workers/delivery-email-debounce.worker";
import {
  applySecurityBaseline,
  blockMaliciousProbePaths,
  globalRateLimiter,
  webhookPathRateLimiter,
} from "./middleware/security.middleware";

const app = express();
const server = http.createServer(app);

applySecurityBaseline(app);
app.use(blockMaliciousProbePaths);
app.use(globalRateLimiter.middleware);
app.use(webhookPathRateLimiter);

const allowedOrigins = filterAllowedOrigins([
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
  "https://certainly-slackness-treble.ngrok-free.dev",
  "http://2.25.81.247:8080",
  "http://2.25.81.247",
  "https://admin-qa.pcinbox.com.mx",
  "https://client-qa.pcinbox.com.mx",
  "https://admon.pcinbox.com.mx",
  "http://2.25.81.247:3004"

]);

// ✅ SOLO UN app.use(cors()), antes de todo
app.use(
  cors({
    origin: allowedOrigins,
    credentials: true,
    methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
  }),
);

// Webhook MP antes de express.json() para body crudo o parseado consistente
app.post(
  "/api/v1/mercadopago/webHookMP",
  express.raw({ type: "application/json" }),
  webHookMP,
);
app.get("/api/v1/mercadopago/webHookMP", webHookMP);

// ⚙️ Otros middlewares
app.use(express.urlencoded({ extended: true }));
app.use(express.json());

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

// 🚀 Rutas
app.use("/api/v1/codeOxxo", routesCodeOxxo);
app.use("/api/v1/mercadopago", routesMercadoPago);
app.use("/api/v1/views", routesViews);
app.use("/api/v1/openpay", routesOpenPay);
app.use("/api/v1/orders", routesOrders);
app.use("/api/v1", routesInternal);

app.get("/api/v1/health/redis", async (_req, res) => {
  const ok = await redisPing();
  res.status(ok ? 200 : 503).json({ ok, redis: ok ? "up" : "down" });
});

const startServer = async () => {
  const redisOk = await redisPing();
  console.log(
    `[pasarela] Redis: ${redisOk ? "conectado" : "no disponible (colas/sync en memoria)"}`,
  );

  if (!redisOk && process.env.NODE_ENV === "production") {
    console.error(
      "[pasarela] ATENCIÓN: sin Redis en producción. Los candados de cobro y los límites de consulta solo valen por proceso " +
        "(no con varias instancias) y los avisos al POS se reintentan solo en memoria (se pierden si el proceso se reinicia). " +
        "Configura REDIS_URL.",
    );
    if (process.env.REQUIRE_REDIS === "true") {
      console.error("[pasarela] REQUIRE_REDIS=true: se detiene el arranque.");
      process.exit(1);
    }
  }

  await attachSocketRedisAdapter(io, "pasarela");

  server.listen(process.env.PORT, () => {
    console.log(
      `Server running in the port ${process.env.PORT} pasarela de pagos`,
    );
    console.log(`[pasarela] Base de datos: ${getDatabaseHostLabel()}`);
  });

  await startPostPaymentWorker();
  await startDeliveryEmailDebounceWorker();
  await startPosNotifyWorker();
  startPosLinkStatusCron();

  // ⏰ Iniciar el CRON de reintento de proveedores
  // DESACTIVADO TEMPORALMENTE A PETICIÓN DEL USUARIO
  // startRetrySupplierOrdersCron();
};

process.on("SIGTERM", () => {
  stopPosLinkStatusCron();
  void closeSocketRedisAdapter();
  void closeRedisClient();
});
process.on("SIGINT", () => {
  stopPosLinkStatusCron();
  void closeSocketRedisAdapter();
  void closeRedisClient();
});

void startServer().catch((error) => {
  console.error("No fue posible iniciar server-pasarela-de-pagos", error);
  process.exit(1);
});
