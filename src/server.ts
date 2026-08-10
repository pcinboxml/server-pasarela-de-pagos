import "./config/loadEnv";
import express from "express";
import http from "http";
import cors from "cors";
import { getDatabaseHostLabel } from "./config/loadEnv";
import routesCodeOxxo from "./routes/codeOxxo.route";
import routesMercadoPago from "./routes/mercadopago.route";
import routesViews from "./routes/view.route";
import routesOpenPay from "./routes/openpay.route";
import routesOrders from "./routes/orders.route";
import { Server } from "socket.io";
import { setupSocket } from "./socket/socket.handler";
import path from "path";
import { webHookMP } from "./controllers/mercadopago.controller";
import { sendEmailMailer } from "./config/nodemailer";
import { startRetrySupplierOrdersCron } from "./cron/retry-supplier-orders.cron";

const app = express();
const server = http.createServer(app);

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
  console.log(
    `Server running in the port ${process.env.PORT} pasarela de pagos`,
  );
  console.log(`[pasarela] Base de datos: ${getDatabaseHostLabel()}`);

  // ⏰ Iniciar el CRON de reintento de proveedores
  // DESACTIVADO TEMPORALMENTE A PETICIÓN DEL USUARIO
  // startRetrySupplierOrdersCron();
});
