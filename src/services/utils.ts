export function mapBrandToPaymentMethodId(brand: string): string | null {
  const map: Record<string, string> = {
    visa: "visa",
    mastercard: "master",
    master: "master",
    amex: "amex",
    naranja: "naranja",
    cabal: "cabal",
    // Puedes agregar más según tu base de datos
  };

  const key = brand.trim().toLowerCase();
  return map[key] || null;
}

export function parseBigInts(obj: any) {
  return JSON.parse(
    JSON.stringify(obj, (key, value) =>
      typeof value === "bigint" ? Number(value) : value
    )
  );
}
