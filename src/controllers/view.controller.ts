import { Request, Response } from "express";
import path from "path";
import fs from "fs";

export const estatusPay = async (req: Request, res: Response) => {
  // const { idOrder, date, totalAmount } = req.query;

  try {
    const pathHtml = path.resolve(__dirname, "../../src/views/estatusPay.ejs");

    if (!fs.existsSync(pathHtml)) {
      throw new Error(`No se encontró la plantilla en: ${pathHtml}`);
    }

    return res.render(pathHtml);
  } catch (error: any) {
    return res.status(500).json({
      ok: false,
      message: "Error interno de servidor",
      error: error.message,
    });
  }
};

export const successMP = async (req: Request, res: Response) => {
  try {
    const pathHtml = path.resolve(__dirname, "../../src/views/successMP.ejs");

    if (!fs.existsSync(pathHtml)) {
      throw new Error(`No se encontró la plantilla en: ${pathHtml}`);
    }

    return res.render(pathHtml);
  } catch (error: any) {
    return res.status(500).json({
      ok: false,
      message: "Error interno del servidor",
      error: error.message,
    });
  }
};

export const failedMP = async (req: Request, res: Response) => {
  try {
    const pathHtml = path.resolve(__dirname, "../../src/views/failedMP.ejs");

    if (!fs.existsSync(pathHtml)) {
      throw new Error(`No se encontró la plantilla en: ${pathHtml}`);
    }

    return res.render(pathHtml);
  } catch (error: any) {
    return res.status(500).json({
      ok: false,
      message: "Error interno del servidor",
      error: error.message,
    });
  }
};

export const pendingMP = async (req: Request, res: Response) => {
  try {
    const pathHtml = path.resolve(__dirname, "../../src/views/pendingMP.ejs");

    if (!fs.existsSync(pathHtml)) {
      throw new Error(`No se encontró la plantilla en: ${pathHtml}`);
    }

    return res.render(pathHtml);
  } catch (error: any) {
    return res.status(500).json({
      ok: false,
      message: "Error interno del servidor",
      error: error.message,
    });
  }
};
