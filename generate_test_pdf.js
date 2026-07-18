const { generateShippingGuidePdfBase64 } = require("./dist/services/techsmart/guide-pdf.service");

async function run() {
  const pdfBase64 = await generateShippingGuidePdfBase64({
    trackingNumber: "318843351526",
    orderId: 421,
    carrier: "Paquete Express",
    purchaseId: "3990561",
    invoiceId: "LE72188"
  });

  console.log("\n--- BASE64 PDF ---");
  console.log(pdfBase64);
  console.log("------------------\n");
}

run().catch(console.error);
