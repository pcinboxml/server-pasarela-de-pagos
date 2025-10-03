"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.downloadCodeBar = void 0;
const bwip_js_1 = __importDefault(require("bwip-js"));
const downloadCodeBar = async (req, res) => {
    try {
        const { valueBar } = req.params;
        if (!valueBar) {
            return res.status(400).json({
                ok: false,
                message: "Faltan campos por enviar",
            });
        }
        try {
            const png = await bwip_js_1.default.toBuffer({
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
            res.setHeader("Content-Disposition", `attachment; filename="barcode-${valueBar}.png"`);
            res.send(png);
        }
        catch (error) {
            return res.status(500).json({
                ok: false,
                message: "Error al generar el png del codigo de barras oxxo",
                error: error.message,
            });
        }
    }
    catch (error) {
        return res.status(500).json({
            ok: true,
            message: "Error interno del servidor",
            error: error.message,
        });
    }
};
exports.downloadCodeBar = downloadCodeBar;
//# sourceMappingURL=codeOxxo.controller.js.map