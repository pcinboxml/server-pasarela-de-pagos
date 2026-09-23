import { BuildPedidoOptions } from "./order-pedido.mapper";
export declare function previewPedidoFromOrder(idOrder: number, options?: BuildPedidoOptions): Promise<{
    idOrder: number;
    pedido: import("../../interfaces/techsmart-pedido.interface").TechSmartPedidoTMMInput;
    xmlPedido: string;
    idProducts: number[];
}>;
export declare function assignTrackingForTechSmartShipments(idOrder: number): Promise<{
    idShipment: number;
    trackingNumber: string;
    nombrePaqueteria: string;
}[]>;
export declare function generarPedidoFromOrder(idOrder: number, options?: BuildPedidoOptions & {
    sessionId?: string;
    sendToWs?: boolean;
    failSilently?: boolean;
    autoFulfill?: boolean;
}): Promise<{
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
    } | null;
    pendingAdminSteps: readonly ["linkGuide", "invoice"];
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
    reason?: never;
    ok?: never;
    error?: never;
} | {
    idOrder: number;
    skipped: true;
    reason: string;
    folioPedido?: never;
    techsmartOrder?: never;
    ok?: never;
    error?: never;
} | {
    idOrder: number;
    ok: false;
    folioPedido: string | null;
    error: string;
    skipped?: never;
    techsmartOrder?: never;
    reason?: never;
} | null>;
export declare function getTechsmartOrderStatus(idOrder: number): Promise<{
    idOrder: number;
    shipment: {
        idShipment: number;
        trackingNumber: string | null;
        shipping_method: import("@prisma/client").$Enums.shipments_shipping_method | null;
        status: import("@prisma/client").$Enums.shipments_status | null;
    } | null;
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
    } | null;
    techSmartProducts: {
        idProduct: number;
        idProductExt: string | null;
        name: string;
        quantity: number | null;
    }[];
}>;
//# sourceMappingURL=techsmart-order.service.d.ts.map