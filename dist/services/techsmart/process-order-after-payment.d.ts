export declare function processTechSmartOrderAfterPayment(idOrder: number): Promise<{
    ok: true;
    result: {
        idOrder: number;
        pedido: import("../../interfaces/techsmart-pedido.interface").TechSmartPedidoTMMInput;
        xmlPedido: string;
        idProducts: number[];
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
        factura: Record<string, string> | import("../../interfaces/techsmart.interface").TechSmartFacturaPedido;
        guideLinks: {
            idShipment: number;
            trackingNumber: string;
            nombrePaqueteria: string;
        }[];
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
        ok?: never;
        error?: never;
    } | {
        idOrder: number;
        ok: false;
        folioPedido: string | null;
        error: string;
        skipped?: never;
        techsmartOrder?: never;
    } | null;
    idOrder?: never;
    error?: never;
} | {
    ok: false;
    idOrder: number;
    error: string;
    result?: never;
}>;
export declare function orderHasTechSmartProducts(sales: Array<{
    products?: {
        providerId?: bigint | number | null;
    } | null;
}>): boolean;
//# sourceMappingURL=process-order-after-payment.d.ts.map