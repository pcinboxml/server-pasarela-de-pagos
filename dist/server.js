"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const http_1 = __importDefault(require("http"));
const cors_1 = __importDefault(require("cors"));
const dotenv_1 = __importDefault(require("dotenv"));
const checkout_route_1 = __importDefault(require("./routes/checkout.route"));
const operational_alert_route_1 = __importDefault(require("./routes/operational-alert.route"));
const orders_route_1 = __importDefault(require("./routes/orders.route"));
const codeOxxo_route_1 = __importDefault(require("./routes/codeOxxo.route"));
const mercadopago_route_1 = __importDefault(require("./routes/mercadopago.route"));
const view_route_1 = __importDefault(require("./routes/view.route"));
const openpay_route_1 = __importDefault(require("./routes/openpay.route"));
const socket_io_1 = require("socket.io");
const socket_handler_1 = require("./socket/socket.handler");
const path_1 = __importDefault(require("path"));
const mercadopago_controller_1 = require("./controllers/mercadopago.controller");
const branches_service_1 = require("./services/branches.service");
const mercadopago_helpers_1 = require("./utils/mercadopago.helpers");
const operational_console_util_1 = require("./utils/operational-console.util");
const security_middleware_1 = require("./middleware/security.middleware");
const redis_1 = require("./config/redis");
const post_payment_worker_1 = require("./workers/post-payment.worker");
const post_payment_queue_1 = require("./queues/post-payment.queue");
const redis_2 = require("./config/redis");
const envFile = process.env.NODE_ENV === "local" ? ".env.local" : ".env.prod";
dotenv_1.default.config({ path: envFile });
(0, operational_console_util_1.installOperationalConsoleHooks)("server-pasarela-de-pagos");
(0, operational_console_util_1.installProcessOperationalAlertHandlers)("server-pasarela-de-pagos");
const app = (0, express_1.default)();
const server = http_1.default.createServer(app);
(0, security_middleware_1.applySecurityBaseline)(app);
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
app.use(security_middleware_1.securityHeadersMiddleware);
app.use(security_middleware_1.blockMaliciousProbePaths);
app.use(security_middleware_1.globalRateLimiter.middleware);
app.use(security_middleware_1.webhookPathRateLimiter);
app.use(security_middleware_1.strictApiPathRateLimiter);
app.use(security_middleware_1.internalPathRateLimiter);
// ✅ SOLO UN app.use(cors()), antes de todo
app.use((0, cors_1.default)({
    origin: allowedOrigins,
    credentials: true,
    methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
}));
// ⚙️ Otros middlewares
app.use(express_1.default.urlencoded({ extended: true, limit: "2mb" }));
app.use(express_1.default.json({ limit: "2mb" }));
app.set("view engine", "ejs");
app.set("views", path_1.default.join(__dirname, "views"));
// 🧠 Socket.IO
const io = new socket_io_1.Server(server, {
    cors: {
        origin: allowedOrigins,
        credentials: true,
    },
    pingInterval: 25000,
    pingTimeout: 60000,
});
app.set("socketio", io);
(0, socket_handler_1.setupSocket)(io);
app.post("/api/v1/mercadopago/webHookMP", mercadopago_controller_1.webHookMP);
app.get("/api/v1/mercadopago/webHookMP", mercadopago_controller_1.webHookMP);
// 🚀 Rutas
app.use("/api/v1/codeOxxo", codeOxxo_route_1.default);
app.use("/api/v1/mercadopago", mercadopago_route_1.default);
app.use("/api/v1/views", view_route_1.default);
app.use("/api/v1/openpay", openpay_route_1.default);
app.use("/api/v1/checkout", checkout_route_1.default);
app.use("/api/v1/orders", orders_route_1.default);
app.use("/api/v1", operational_alert_route_1.default);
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
(0, branches_service_1.loadDicotechBranchesFromDb)().finally(async () => {
    if ((0, redis_1.isQueueEnabled)()) {
        try {
            await (0, post_payment_worker_1.startPostPaymentWorker)();
        }
        catch (error) {
            console.error("[worker][post-payment] No se pudo iniciar el worker:", error instanceof Error ? error.message : error);
        }
    }
    else {
        console.log("[queue] Colas desactivadas (QUEUE_ENABLED=false o sin REDIS_URL). Post-pago sync.");
    }
    server.listen(process.env.PORT, () => {
        const mp = (0, mercadopago_helpers_1.getMercadoPagoRuntimeSummary)();
        console.log(`Server running in the port ${process.env.PORT} pasarela de pagos`);
        console.log(`[Mercado Pago] credential=${mp.credentialKind} checkoutTest=${mp.checkoutTest} sandbox=${mp.sandbox} webhook=${mp.webhookUrl}`);
        if (!mp.hasToken) {
            console.warn("[Mercado Pago] Falta MP_ACCESS_TOKEN en el entorno activo.");
        }
        if (mp.legacyTestPrefix) {
            console.warn("[Mercado Pago] Token con prefijo TEST- (obsoleto para Checkout Pro). Usa APP_USR- del vendedor de prueba.");
        }
    });
});
async function shutdownQueues(reason) {
    console.log(`[shutdown] ${reason}`);
    await (0, post_payment_worker_1.stopPostPaymentWorker)();
    await (0, post_payment_queue_1.closePostPaymentQueue)();
    await (0, redis_2.closeRedisConnection)();
}
process.on("SIGINT", () => {
    void shutdownQueues("SIGINT recibido").finally(() => process.exit(0));
});
process.on("SIGTERM", () => {
    void shutdownQueues("SIGTERM recibido").finally(() => process.exit(0));
});
//# sourceMappingURL=server.js.map