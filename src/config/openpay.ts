import "../config/loadEnv";
import axios from "axios";

const ApiOpenPay = axios.create({
  baseURL: process.env.BASE_URL_OPENPAY || "",
  timeout: 25000,
  auth: {
    username: process.env.PRIVATE_KEY_OPENPAY || "",
    password: "", // obligatorio dejarlo vacío
  },
  headers: {
    "Content-Type": "application/json",
  },
});

export default ApiOpenPay;
