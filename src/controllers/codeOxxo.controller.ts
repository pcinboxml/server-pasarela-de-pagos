import { Request, Response } from "express";
import bwipJs from "bwip-js";

export const downloadCodeBar = async (req: Request, res: Response) => {
  try {
    const { valueBar } = req.params;

    if (!valueBar) {
      return res.status(400).json({
        ok: false,
        message: "No se pudo generar el código OXXO. Inténtalo de nuevo.",
      });
    }

    try {
      const png = await bwipJs.toBuffer({
        bcid: "code128",
        text: String(valueBar),
        scale: 4,
        height: 15,
        includetext: true,
        textxalign: "center",
        textsize: 13,
        backgroundcolor: "FFFFFF",
        paddingwidth: 12,
        paddingheight: 12,
        barcolor: "000000",
        textcolor: "333333",
      });

      res.setHeader("Content-Type", "image/png");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="barcode-${valueBar}.png"`
      );
      res.send(png);
    } catch (error: any) {
      return res.status(500).json({
        ok: false,
        message: "Error al generar el png del codigo de barras oxxo",
        error: error.message,
      });
    }
  } catch (error: any) {
    return res.status(500).json({
      ok: true,
      message: "Error interno del servidor",
      error: error.message,
    });
  }
};
