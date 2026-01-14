import axios from "axios";
import dotenv from "dotenv";
import { MercadoPagoConfig } from "mercadopago";

dotenv.config({ path: ".env.prod" });

export const sdkMp = new MercadoPagoConfig({
  accessToken: process.env.MP_ACCESS_TOKEN || "",
});

export const clientMp = axios.create({
  baseURL: "https://api.mercadopago.com",
  headers: {
    Authorization: `Bearer ${process.env.MP_ACCESS_TOKEN || ""}`,
  },
});
