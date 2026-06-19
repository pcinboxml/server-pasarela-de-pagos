export declare function processTechSmartOrderAfterPayment(idOrder: number): Promise<{
    idOrder: number;
    pedido: import("../../interfaces/techsmart-pedido.interface").TechSmartPedidoTMMInput;
    xmlPedido: string;
    idProducts: number[];
} | {
    idOrder: number;
    skipped: true;
    folioPedido: string;
    techsmartOrder: {
        idTechsmartOrder: number;
        idOrder: number;
        folioPedido: string | null;
        guiaPedido: string | null;
        nombrePaqueteria: string | null;
        folioFactura: string | null;
        fechaFactura: string | null;
        plazoFactura: string | null;
        status: string;
        wsError: string | null;
        createdAt: Date;
        updatedAt: Date;
    };
    xmlPedido?: never;
    pedido?: never;
    trackingAssignments?: never;
    factura?: never;
    guideLinks?: never;
} | {
    idOrder: number;
    folioPedido: string;
    xmlPedido: string;
    pedido: import("../../interfaces/techsmart-pedido.interface").TechSmartPedidoTMMInput;
    techsmartOrder: {
        idTechsmartOrder: number;
        idOrder: number;
        folioPedido: string | null;
        guiaPedido: string | null;
        nombrePaqueteria: string | null;
        folioFactura: string | null;
        fechaFactura: string | null;
        plazoFactura: string | null;
        status: string;
        wsError: string | null;
        createdAt: Date;
        updatedAt: Date;
    };
    trackingAssignments: {
        idShipment: number;
        trackingNumber: string;
        nombrePaqueteria: string;
    }[];
    factura: import("../../interfaces/techsmart.interface").TechSmartFacturaPedido;
    guideLinks: {
        idShipment: number;
        trackingNumber: string;
        nombrePaqueteria: string;
    }[];
    skipped?: never;
} | null>;
export declare function orderHasTechSmartProducts(sales: Array<{
    products?: {
        providerId?: bigint | number | null;
    } | null;
}>): boolean;
//# sourceMappingURL=process-order-after-payment.d.ts.map