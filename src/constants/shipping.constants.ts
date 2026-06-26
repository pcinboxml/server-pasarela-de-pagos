import {
  DICOTECH_PROVIDER_ID,
  PCINBOX_PROVIDER_ID,
  TECHSMART_PROVIDER_ID,
} from "@pcinbox/core";

export {
  PCINBOX_PROVIDER_ID,
  TECHSMART_PROVIDER_ID,
  DICOTECH_PROVIDER_ID,
};

/** TechSmart y Dicotech: sucursal + Paquete Express + Estafeta */
export function isCarrierShippingProvider(providerId: number): boolean {
  const id = Number(providerId);
  return id === TECHSMART_PROVIDER_ID || id === DICOTECH_PROVIDER_ID;
}

/** PCInBOX: sucursal + envío personalizado (León/zona) */
export function isPcinboxProvider(providerId: number): boolean {
  return Number(providerId) === PCINBOX_PROVIDER_ID;
}
