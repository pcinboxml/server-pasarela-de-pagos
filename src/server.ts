import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import routesCard from "./routes/card.route";
import routesStripe from "./routes/stripe.route";

dotenv.config();

const server = express();

server.use(
  cors({
    origin: "http://localhost:3000",
  })
);
server.use(
  "/api/v1/stripe/webhookOxxo",
  express.raw({ type: "application/json" })
);

server.use(express.json());
server.use(express.urlencoded({ extended: false }));
server.use("/api/v1/card", routesCard);
server.use("/api/v1/stripe", routesStripe);

server.listen(process.env.SERVER_PORT, () => {
  console.log(
    `Server running in the port ${process.env.SERVER_PORT} pasarela de pagos`
  );
});
