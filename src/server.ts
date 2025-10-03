import express from "express";
import http from "http";
import cors from "cors";
import dotenv from "dotenv";
import routesStripe from "./routes/stripe.route";
import routesCodeOxxo from "./routes/codeOxxo.route";
import { Server } from "socket.io";
import { setupSocket } from "./socket/socket.handler";
import { weebHook } from "./controllers/stripe.controller";

// 1. Dotenv y dependencias
dotenv.config({ path: ".env.prod" });

// 2. Inicialización de app y servidor
const app = express();
const server = http.createServer(app);

// 3. Socket.IO con CORS
const io = new Server(server, {
  cors: {
    origin: ["https://pcinbox-client.vercel.app", "http://localhost:3000"],
    credentials: true,
  },
});
app.set("socketio", io);
setupSocket(io);

// 4. Lista de orígenes permitidos
const allowedOrigins = [
  "http://localhost:3000",
  "https://pcinbox-client.netlify.app",
  "https://434170b7afe4.ngrok-free.app",
  "https://pcinbox-client-fgmohbbf2-alejandro-paredes-sotos-projects.vercel.app",
  "https://pcinbox-client.vercel.app",
];

// 5. CORS middleware
app.use(
  cors({
    origin: allowedOrigins,
    credentials: true,
    methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
  })
);

// 6. Webhook (usa `raw`, así que debe ir antes de express.json())
app.post(
  "/api/v1/stripe/webhookOxxo",
  express.raw({ type: "application/json" }),
  weebHook
);

// 7. Resto de middlewares
app.use(express.json());
app.use(express.urlencoded({ extended: false }));

// 8. Rutas
app.use("/api/v1/stripe", routesStripe);
app.use("/api/v1/codeOxxo", routesCodeOxxo);

// 9. Start server
server.listen(process.env.PORT, () => {
  console.log(
    `Server running in the port ${process.env.PORT} pasarela de pagos`
  );
});
