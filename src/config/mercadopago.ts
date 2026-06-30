import axios from "axios";
import dotenv from "dotenv";
import { MercadoPagoConfig } from "mercadopago";

dotenv.config({
  path:
    process.env.NODE_ENV === "local" ||
    !process.env.NODE_ENV ||
    process.env.NODE_ENV === "development"
      ? ".env.local"
      : ".env.prod",
});

export const sdkMp = new MercadoPagoConfig({
  accessToken: process.env.MP_ACCESS_TOKEN || "",
});

export const clientMp = axios.create({
  baseURL: "https://api.mercadopago.com",
  headers: {
    Authorization: `Bearer ${process.env.MP_ACCESS_TOKEN || ""}`,
  },
});
