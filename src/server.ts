import express from "express";
import http from "http";
import cors from "cors";
import dotenv from "dotenv";
import routesStripe from "./routes/stripe.route";
import routesCodeOxxo from "./routes/codeOxxo.route";
import routesMp from "./routes/mercadopago.route";
import { Server } from "socket.io";
import { setupSocket } from "./socket/socket.handler";
import { weebHook } from "./controllers/stripe.controller";

dotenv.config();

const app = express();
const server = http.createServer(app);

const io = new Server(server, {
  cors: {
    origin: ["https://pcinbox-client.vercel.app", "http://localhost:3000"],
  },
});
app.set("socketio", io);

setupSocket(io);

app.use(
  cors({
    origin: "http://localhost:3000",
  })
);
app.post(
  "/api/v1/stripe/webhookOxxo",
  express.raw({ type: "application/json" }),
  weebHook
);

app.use(express.json());
app.use(express.urlencoded({ extended: false }));
app.use("/api/v1/stripe", routesStripe);
app.use("/api/v1/codeOxxo", routesCodeOxxo);
app.use("/api/v1/mp", routesMp);

server.listen(process.env.SERVER_PORT, () => {
  console.log(
    `Server running in the port ${process.env.SERVER_PORT} pasarela de pagos`
  );
});
