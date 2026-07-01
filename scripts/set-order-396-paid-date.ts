import { PrismaClient } from "@prisma/client";

const ORDER_ID = 396;
const HOURS_AGO = 25;

const prisma = new PrismaClient();

async function main() {
  const before = await prisma.order.findUnique({
    where: { idOrder: ORDER_ID },
    select: { idOrder: true, status: true, updatedAt: true },
  });

  if (!before) {
    throw new Error(`Orden ${ORDER_ID} no encontrada`);
  }

  const simulatedPaidAt = new Date(Date.now() - HOURS_AGO * 60 * 60 * 1000);

  await prisma.order.update({
    where: { idOrder: ORDER_ID },
    data: { updatedAt: simulatedPaidAt },
  });

  const after = await prisma.order.findUnique({
    where: { idOrder: ORDER_ID },
    select: { idOrder: true, status: true, updatedAt: true },
  });

  console.log("Orden", ORDER_ID);
  console.log("status:", after?.status);
  console.log("updatedAt anterior:", before.updatedAt?.toISOString() ?? null);
  console.log("updatedAt nuevo:", after?.updatedAt?.toISOString() ?? null);
  console.log(
    `Simulación: pago hace ${HOURS_AGO} horas (cancelación debe bloquearse).`,
  );
}

main()
  .catch((error) => {
    console.error(error);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
