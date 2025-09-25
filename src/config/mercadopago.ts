import axios from "axios";
import dotenvFlow from "dotenv-flow";

dotenvFlow.config();

const clientMp = axios.create({
  baseURL: "https://api.mercadopago.com",
  headers: {
    Authorization: `Bearer ${process.env.MERCADOPAGO_ACCESS_TOKEN || ""}`,
  },
});

export default clientMp;
