import axios from "axios";
import "../config/loadEnv";
import { MercadoPagoConfig } from "mercadopago";

export const sdkMp = new MercadoPagoConfig({
  accessToken: process.env.MP_ACCESS_TOKEN || "",
});

export const clientMp = axios.create({
  baseURL: "https://api.mercadopago.com",
  headers: {
    Authorization: `Bearer ${process.env.MP_ACCESS_TOKEN || ""}`,
  },
});
