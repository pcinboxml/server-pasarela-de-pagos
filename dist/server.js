"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
require("./config/loadEnv");
const express_1 = __importDefault(require("express"));
const http_1 = __importDefault(require("http"));
const cors_1 = __importDefault(require("cors"));
const loadEnv_1 = require("./config/loadEnv");
const codeOxxo_route_1 = __importDefault(require("./routes/codeOxxo.route"));
const mercadopago_route_1 = __importDefault(require("./routes/mercadopago.route"));
const view_route_1 = __importDefault(require("./routes/view.route"));
const openpay_route_1 = __importDefault(require("./routes/openpay.route"));
const orders_route_1 = __importDefault(require("./routes/orders.route"));
const socket_io_1 = require("socket.io");
const socket_handler_1 = require("./socket/socket.handler");
const path_1 = __importDefault(require("path"));
const mercadopago_controller_1 = require("./controllers/mercadopago.controller");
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
    "https://certainly-slackness-treble.ngrok-free.dev",
    "http://2.25.81.247:8080",
    "http://2.25.81.247",
    "https://admin-qa.pcinbox.com.mx",
    "https://client-qa.pcinbox.com.mx",
    "https://admon.pcinbox.com.mx",
    "http://2.25.81.247:3004"
];
// ✅ SOLO UN app.use(cors()), antes de todo
app.use((0, cors_1.default)({
    origin: allowedOrigins,
    credentials: true,
    methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
}));
// Webhook MP antes de express.json() para body crudo o parseado consistente
app.post("/api/v1/mercadopago/webHookMP", express_1.default.raw({ type: "application/json" }), mercadopago_controller_1.webHookMP);
app.get("/api/v1/mercadopago/webHookMP", mercadopago_controller_1.webHookMP);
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
// 🚀 Rutas
app.use("/api/v1/codeOxxo", codeOxxo_route_1.default);
app.use("/api/v1/mercadopago", mercadopago_route_1.default);
app.use("/api/v1/views", view_route_1.default);
app.use("/api/v1/openpay", openpay_route_1.default);
app.use("/api/v1/orders", orders_route_1.default);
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
server.listen(process.env.PORT, () => {
    console.log(`Server running in the port ${process.env.PORT} pasarela de pagos`);
    console.log(`[pasarela] Base de datos: ${(0, loadEnv_1.getDatabaseHostLabel)()}`);
    // ⏰ Iniciar el CRON de reintento de proveedores
    // DESACTIVADO TEMPORALMENTE A PETICIÓN DEL USUARIO
    // startRetrySupplierOrdersCron();
});
//# sourceMappingURL=server.js.map