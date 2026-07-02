import dotenv from "dotenv";
import fs from "fs";
import path from "path";

const cwd = process.cwd();

function loadEnvFile(fileName: string) {
  const filePath = path.resolve(cwd, fileName);
  if (!fs.existsSync(filePath)) return;

  dotenv.config({
    path: filePath,
    override: false,
  });
}

loadEnvFile(".env.local");
loadEnvFile(".env.prod");

export function getDatabaseHostLabel(): string {
  const url = process.env.DATABASE_URL?.trim() || "";
  if (!url) return "no configurada";
  const host = url.match(/@([^/:?]+)/)?.[1];
  return host || "desconocido";
}
