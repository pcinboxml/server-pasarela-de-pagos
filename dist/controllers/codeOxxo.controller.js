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
                message: "No se pudo generar el código OXXO. Inténtalo de nuevo.",
            });
        }
        try {
            const png = await bwip_js_1.default.toBuffer({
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