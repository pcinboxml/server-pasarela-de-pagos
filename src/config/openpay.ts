import dotev from "dotenv";
import axios from "axios";

dotev.config({ path: ".env.prod" });

const ApiOpenPay = axios.create({
  baseURL: "https://sandbox-api.openpay.mx/v1",
  auth: {
    username: process.env.PRIVATE_KEY_OPENPAY || "",
    password: "", // obligatorio dejarlo vacío
  },
  headers: {
    "Content-Type": "application/json",
  },
});

export default ApiOpenPay;
