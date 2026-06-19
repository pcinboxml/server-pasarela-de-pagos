function escapePdfText(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

function buildMinimalPdf(lines: string[]): Buffer {
  const contentLines = ["BT", "/F1 12 Tf", "50 780 Td"];
  for (const line of lines) {
    contentLines.push(`(${escapePdfText(line)}) Tj`, "0 -20 Td");
  }
  contentLines.push("ET");
  const stream = contentLines.join("\n");

  const objects = [
    "1 0 obj<< /Type /Catalog /Pages 2 0 R >>endobj",
    "2 0 obj<< /Type /Pages /Kids [3 0 R] /Count 1 >>endobj",
    "3 0 obj<< /Type /Page /Parent 2 0 R /MediaBox [0 0 420 595] /Contents 4 0 R /Resources<< /Font<< /F1 5 0 R >> >> >>endobj",
    `4 0 obj<< /Length ${Buffer.byteLength(stream, "utf8")} >>stream\n${stream}\nendstream endobj`,
    "5 0 obj<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>endobj",
  ];

  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [0];

  for (const object of objects) {
    offsets.push(Buffer.byteLength(pdf, "utf8"));
    pdf += `${object}\n`;
  }

  const xrefOffset = Buffer.byteLength(pdf, "utf8");
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += "0000000000 65535 f \n";
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;

  return Buffer.from(pdf, "utf8");
}

export function generateShippingGuidePdfBase64(params: {
  trackingNumber: string;
  orderId: number;
  carrier: string;
  recipientName?: string;
}): string {
  const lines = [
    "PCINBOX - Guia de envio",
    `Orden: ${params.orderId}`,
    `Paqueteria: ${params.carrier}`,
    `Numero de guia: ${params.trackingNumber}`,
  ];

  if (params.recipientName) {
    lines.push(`Destinatario: ${params.recipientName}`);
  }

  return buildMinimalPdf(lines).toString("base64");
}
