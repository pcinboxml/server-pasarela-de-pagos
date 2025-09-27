import { Request, Response } from "express";
import bwipJs from "bwip-js";

export const downloadCodeBar = async (req: Request, res: Response) => {
  try {
    const { valueBar } = req.params;

    if (!valueBar) {
      return res.status(400).json({
        ok: false,
        message: "Faltan campos por enviar",
      });
    }

    try {
      const png = await bwipJs.toBuffer({
        bcid: "code128", // Tipo de código
        text: String(valueBar), // Valor del código
        scale: 4, // Escala más grande para mejor definición
        height: 15, // Altura en milímetros (más alto = más estilizado)
        includetext: true, // Mostrar texto debajo del código
        textxalign: "center", // Centrar texto
        textsize: 13, // Tamaño del texto (por defecto es 10)
        backgroundcolor: "FFFFFF", // Fondo blanco puro
        paddingwidth: 12, // Añadir margen horizontal
        paddingheight: 12, // Añadir margen vertical
        barcolor: "000000", // Color de las barras (negro)
        textcolor: "333333", // Color de texto más suave que el negro puro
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
