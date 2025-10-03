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
dotenv_1.default.config();
const app = (0, express_1.default)();
const server = http_1.default.createServer(app);
const io = new socket_io_1.Server(server, {
    cors: {
        origin: ["https://pcinbox-client.vercel.app", "http://localhost:3000"],
    },
});
app.set("socketio", io);
(0, socket_handler_1.setupSocket)(io);
app.use((0, cors_1.default)({
    origin: "http://localhost:3000",
}));
app.post("/api/v1/stripe/webhookOxxo", express_1.default.raw({ type: "application/json" }), stripe_controller_1.weebHook);
app.use(express_1.default.json());
app.use(express_1.default.urlencoded({ extended: false }));
app.use("/api/v1/stripe", stripe_route_1.default);
app.use("/api/v1/codeOxxo", codeOxxo_route_1.default);
server.listen(process.env.SERVER_PORT, () => {
    console.log(`Server running in the port ${process.env.SERVER_PORT} pasarela de pagos`);
});
//# sourceMappingURL=server.js.map