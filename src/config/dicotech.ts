import axios from "axios";
import dotenv from "dotenv";

dotenv.config({ path: ".env.prod" });

const clientDico = axios.create({
  baseURL: process.env?.BASE_URL_API_DICOTECH || "",
  headers: {
    "Content-Type": "application/json",
  },
});

clientDico.interceptors.request.use(
  (config) => {
    if (config.data) {
      config.data = {
        headers: {
          auth: {
            user_key: process.env.CLAVE_DICOTECH || "",
            password: process.env.PASSWORD_DICOTECH || "",
          },
          ...config.data.headers,
        },
        ...config.data.request,
      };
    }
    return config;
  },
  (error) => {
    return Promise.reject(error);
  },
);

export default clientDico;
