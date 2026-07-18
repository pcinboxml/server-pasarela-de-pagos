"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.generateShippingGuidePdfBase64 = generateShippingGuidePdfBase64;
const pdf_lib_1 = require("pdf-lib");
async function generateShippingGuidePdfBase64(params) {
    const pdfDoc = await pdf_lib_1.PDFDocument.create();
    const page = pdfDoc.addPage([420, 595]);
    const { height } = page.getSize();
    const fontSize = 12;
    let y = height - 50;
    const lines = [
        "PCINBOX - Guia de envio",
        `Orden: ${params.orderId}`,
        `Paqueteria: ${params.carrier}`,
        `Numero de guia: ${params.trackingNumber}`,
    ];
    if (params.purchaseId) {
        lines.push(`Purchase ID: ${params.purchaseId}`);
    }
    if (params.invoiceId) {
        lines.push(`Invoice ID: ${params.invoiceId}`);
    }
    if (params.recipientName) {
        lines.push(`Destinatario: ${params.recipientName}`);
    }
    for (const line of lines) {
        page.drawText(line, {
            x: 50,
            y,
            size: fontSize,
            color: (0, pdf_lib_1.rgb)(0, 0, 0),
        });
        y -= 20;
    }
    return await pdfDoc.saveAsBase64();
}
//# sourceMappingURL=guide-pdf.service.js.map