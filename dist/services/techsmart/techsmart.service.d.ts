import { TechSmartPedidoTMMInput } from "../../interfaces/techsmart-pedido.interface";
import { TechSmartWsError } from "../../config/techsmart.client";
export { TechSmartWsError };
export declare class TechSmartValidationError extends Error {
    constructor(message: string);
}
type TechSmartProductRecord = {
    idProduct: bigint | number;
    idProductExt: string | null;
    name: string;
    providerId: bigint | number;
};
export declare function validateTechSmartProducts(idProducts: number[]): Promise<TechSmartProductRecord[]>;
export declare function crearPedido(params: {
    xmlPedido?: string;
    pedido?: TechSmartPedidoTMMInput;
    idProducts?: number[];
    sessionId?: string;
}): Promise<{
    folioPedido: string;
    xmlPedido: string;
}>;
export declare function vincularGuiaPedido(params: {
    folioPedido: string;
    guiaPedido: string;
    archivoPdfGuiaBase64: string;
    nombrePaqueteria: string;
    sessionId?: string;
}): Promise<{
    result: string;
}>;
export declare function consultarFacturaPedido(folioPedido: string, sessionId?: string): Promise<{
    factura: import("../../interfaces/techsmart.interface").TechSmartFacturaPedido;
}>;
//# sourceMappingURL=techsmart.service.d.ts.map