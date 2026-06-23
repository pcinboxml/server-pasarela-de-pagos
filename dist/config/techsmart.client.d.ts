import { TechSmartDomicilioEntrega, TechSmartExistenciaProducto, TechSmartFacturaPedido } from "../interfaces/techsmart.interface";
export declare class TechSmartWsError extends Error {
    readonly code: string;
    constructor(message: string, code?: string);
}
export declare function isTechSmartWsConfigured(): boolean;
export declare function loginTechSmart(): Promise<string>;
export declare function getMisDomiciliosEntrega(sessionId?: string): Promise<TechSmartDomicilioEntrega[]>;
export declare function getExistenciaProducto(cveProdProv: string, sessionId?: string): Promise<TechSmartExistenciaProducto>;
export declare function generarPedidoTMM(xmlPedido: string, sessionId?: string): Promise<string>;
export declare function relacionarPedidoGuia(params: {
    folioPedido: string;
    guiaPedido: string;
    archivoPdfGuiaBase64: string;
    nombrePaqueteria: string;
}, sessionId?: string): Promise<string>;
export declare function facturarPedido(folioPedido: string, sessionId?: string): Promise<TechSmartFacturaPedido>;
//# sourceMappingURL=techsmart.client.d.ts.map