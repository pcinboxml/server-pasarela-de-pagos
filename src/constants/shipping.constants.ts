export const PCINBOX_PROVIDER_ID = 1;
export const TECHSMART_PROVIDER_ID = 2;
export const DICOTECH_PROVIDER_ID = 3;

/** TechSmart y Dicotech: sucursal + Paquete Express + Estafeta */
export function isCarrierShippingProvider(providerId: number): boolean {
  const id = Number(providerId);
  return id === TECHSMART_PROVIDER_ID || id === DICOTECH_PROVIDER_ID;
}

/** PCInBOX: sucursal + envío personalizado (León/zona) */
export function isPcinboxProvider(providerId: number): boolean {
  return Number(providerId) === PCINBOX_PROVIDER_ID;
}
