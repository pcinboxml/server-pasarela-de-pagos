"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const http_1 = __importDefault(require("http"));
const cors_1 = __importDefault(require("cors"));
const dotenv_1 = __importDefault(require("dotenv"));
const stripe_route_1 = __importDefault(require("./routes/stripe.route"));
const codeOxxo_route_1 = __importDefault(require("./routes/codeOxxo.route"));
const mercadopago_route_1 = __importDefault(require("./routes/mercadopago.route"));
const view_route_1 = __importDefault(require("./routes/view.route"));
const openpay_route_1 = __importDefault(require("./routes/openpay.route"));
const checkout_route_1 = __importDefault(require("./routes/checkout.route"));
const socket_io_1 = require("socket.io");
const socket_handler_1 = require("./socket/socket.handler");
const path_1 = __importDefault(require("path"));
const mercadopago_controller_1 = require("./controllers/mercadopago.controller");
const branches_service_1 = require("./services/branches.service");
const mercadopago_helpers_1 = require("./utils/mercadopago.helpers");
const envFile = process.env.NODE_ENV === "local" ? ".env.local" : ".env.prod";
dotenv_1.default.config({ path: envFile });
const app = (0, express_1.default)();
const server = http_1.default.createServer(app);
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
// ✅ SOLO UN app.use(cors()), antes de todo
app.use((0, cors_1.default)({
    origin: allowedOrigins,
    credentials: true,
    methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
}));
// ⚙️ Otros middlewares
app.use(express_1.default.urlencoded({ extended: true }));
app.use(express_1.default.json());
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
app.use("/api/v1/stripe", stripe_route_1.default);
app.use("/api/v1/codeOxxo", codeOxxo_route_1.default);
app.use("/api/v1/mercadopago", mercadopago_route_1.default);
app.use("/api/v1/views", view_route_1.default);
app.use("/api/v1/openpay", openpay_route_1.default);
app.use("/api/v1/checkout", checkout_route_1.default);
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
(0, branches_service_1.loadDicotechBranchesFromDb)().finally(() => {
    server.listen(process.env.PORT, () => {
        const mp = (0, mercadopago_helpers_1.getMercadoPagoRuntimeSummary)();
        console.log(`Server running in the port ${process.env.PORT} pasarela de pagos`);
        console.log(`[Mercado Pago] modo=${mp.sandbox ? "sandbox" : "producción"} testToken=${mp.testToken} checkoutTest=${(0, mercadopago_helpers_1.isMercadoPagoCheckoutTestMode)()} webhook=${mp.webhookUrl}`);
        if (process.env.NODE_ENV === "local" &&
            process.env.MP_CHECKOUT_TEST === "true" &&
            !process.env.MP_TEST_ACCESS_TOKEN?.trim()) {
            console.warn("[Mercado Pago] MP_CHECKOUT_TEST=true pero falta MP_TEST_ACCESS_TOKEN. Obtén APP_USR- de Producción del VENDEDOR DE PRUEBA (Tu integración → Cuentas de prueba). No uses TEST- ni la cuenta real de PCinBOX con comprador de prueba.");
        }
        else if (process.env.NODE_ENV === "local" &&
            !(0, mercadopago_helpers_1.isMercadoPagoCheckoutTestMode)() &&
            !(0, mercadopago_helpers_1.isMercadoPagoTestAccessToken)()) {
            console.warn("[Mercado Pago] Modo cuenta REAL (MP_ACCESS_TOKEN). Solo paga con Mercado Pago real. Para pruebas con comprador de prueba usa MP_CHECKOUT_TEST + APP_USR del vendedor de prueba.");
        }
        if ((0, mercadopago_helpers_1.isMercadoPagoTestAccessToken)()) {
            console.warn("[Mercado Pago] MP_ACCESS_TOKEN es TEST-. Checkout Pro requiere credenciales de Producción + usuarios de prueba.");
        }
    });
});
//# sourceMappingURL=server.js.map