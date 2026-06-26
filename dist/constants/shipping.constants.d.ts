import { DICOTECH_PROVIDER_ID, PCINBOX_PROVIDER_ID, TECHSMART_PROVIDER_ID } from "@pcinbox/core";
export { PCINBOX_PROVIDER_ID, TECHSMART_PROVIDER_ID, DICOTECH_PROVIDER_ID, };
/** TechSmart y Dicotech: sucursal + Paquete Express + Estafeta */
export declare function isCarrierShippingProvider(providerId: number): boolean;
/** PCInBOX: sucursal + envío personalizado (León/zona) */
export declare function isPcinboxProvider(providerId: number): boolean;
//# sourceMappingURL=shipping.constants.d.ts.map