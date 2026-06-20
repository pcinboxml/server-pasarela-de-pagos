import axios from "axios";
import dotenv from "dotenv";
import { MercadoPagoConfig } from "mercadopago";
import { getMercadoPagoAccessToken } from "../utils/mercadopago.helpers";

const envFile =
  process.env.NODE_ENV === "local" ? ".env.local" : ".env.prod";
dotenv.config({ path: envFile });

const accessToken = getMercadoPagoAccessToken();

export const sdkMp = new MercadoPagoConfig({
  accessToken,
});

export const clientMp = axios.create({
  baseURL: "https://api.mercadopago.com",
  headers: {
    Authorization: `Bearer ${accessToken}`,
  },
});
