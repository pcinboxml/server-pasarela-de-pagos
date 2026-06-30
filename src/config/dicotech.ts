import axios from "axios";
import dotenv from "dotenv";

dotenv.config({ path: ".env.prod" });

/**
 * API Dicotech/Zegucom — DESHABILITADA TEMPORALMENTE.
 * Descomentar el bloque inferior para reactivar el cliente HTTP.
 */
/*
export const clientDico = axios.create({
  baseURL: process.env?.BASE_URL_API_DICOTECH || "",
  headers: {
    "Content-Type": "application/json",
  },
});

clientDico.interceptors.request.use((config) => {
  if (config.data) {
    config.data = {
      headers: {
        auth: {
          user_key: Number(process.env.CLAVE_DICOTECH),
          password: process.env.PASSWORD_DICOTECH,
        },
      },
      request: config.data,
    };
  }
  return config;
});
*/

export const clientDico = null as unknown as ReturnType<typeof axios.create>;

export const BRANCHES_DICO: { id: number; name: string }[] = [
  { id: 4, name: "Arboledas" },
  { id: 1, name: "dicotech" },
  { id: 3, name: "Zacatecas" },
  { id: 16, name: "gdl" },
  { id: 26, name: "dicoags2" },
  { id: 7, name: "leon" },
  { id: 22, name: "talentland" },
  { id: 35, name: "pn" },
  { id: 34, name: "santafe" },
  { id: 30, name: "leon2" },
];
