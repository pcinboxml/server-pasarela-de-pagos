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
const socket_io_1 = require("socket.io");
const socket_handler_1 = require("./socket/socket.handler");
const stripe_controller_1 = require("./controllers/stripe.controller");
dotenv_1.default.config({ path: ".env.prod" });
const app = (0, express_1.default)();
const server = http_1.default.createServer(app);
const allowedOrigins = [
    "http://localhost:3000",
    "https://pcinbox-client.netlify.app",
    "https://434170b7afe4.ngrok-free.app",
    "https://pcinbox-client-fgmohbbf2-alejandro-paredes-sotos-projects.vercel.app",
    "https://pcinbox-client.vercel.app",
];
// ✅ SOLO UN app.use(cors()), antes de todo
app.use((0, cors_1.default)({
    origin: allowedOrigins,
    credentials: true,
    methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
}));
// ⚠️ express.raw() para Stripe webhook (antes de express.json)
app.post("/api/v1/stripe/webhookOxxo", express_1.default.raw({ type: "application/json" }), stripe_controller_1.weebHook);
// ⚙️ Otros middlewares
app.use(express_1.default.urlencoded({ extended: false }));
app.use(express_1.default.json());
// 🧠 Socket.IO
const io = new socket_io_1.Server(server, {
    cors: {
        origin: allowedOrigins,
        credentials: true,
    },
});
app.set("socketio", io);
(0, socket_handler_1.setupSocket)(io);
// 🚀 Rutas
app.use("/api/v1/stripe", stripe_route_1.default);
app.use("/api/v1/codeOxxo", codeOxxo_route_1.default);
// 🔊 Start server
server.listen(process.env.PORT, () => {
    console.log(`Server running in the port ${process.env.PORT} pasarela de pagos`);
});
//# sourceMappingURL=server.js.map