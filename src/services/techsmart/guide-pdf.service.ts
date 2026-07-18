import { PDFDocument, rgb } from "pdf-lib";

export async function generateShippingGuidePdfBase64(params: {
  trackingNumber: string;
  orderId: number;
  carrier: string;
  recipientName?: string;
  purchaseId?: string;
  invoiceId?: string;
}): Promise<string> {
  const pdfDoc = await PDFDocument.create();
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
      color: rgb(0, 0, 0),
    });
    y -= 20;
  }

  return await pdfDoc.saveAsBase64();
}



