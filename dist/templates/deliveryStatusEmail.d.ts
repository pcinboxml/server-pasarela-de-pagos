import { formatMxn, shippingMethodLabel } from "./purchaseConfirmationEmail";
export type DeliveryEmailStatus = "procesando" | "disponible" | "enviado" | "entregado" | "cancelado";
export type DeliveryEmailProductRow = {
    name: string;
    quantity: number;
    imageUrl: string;
    /** Importe pagado por la línea (sales.total). */
    lineTotal?: number;
    /** Estatus de envío del producto. */
    shipStatusLabel?: string;
    /** Texto opcional bajo el nombre (guía, sucursal, etc.). */
    meta?: string;
};
export type DeliveryEmailShippingInfo = {
    carrier?: string;
    /** Clave del método (paqueteexpress, estafeta, envioLeon, …). */
    shippingMethod?: string | null;
    recipientName?: string;
    destinationLabel?: string;
    addressHtml?: string;
    trackingNumber?: string;
    shippingCost?: number;
    insuranceCost?: number;
    /** URL de Google Maps (pickup en sucursal). */
    carrierMapsUrl?: string;
};
/** Un bloque = un envío (shipment) con sus productos y datos. */
export type DeliveryEmailShipmentBlock = {
    title: string;
    products: DeliveryEmailProductRow[];
    shippingInfo?: DeliveryEmailShippingInfo;
};
export declare function deliveryStatusBannerTitle(status: DeliveryEmailStatus): string;
export declare function deliveryStatusHeadline(status: DeliveryEmailStatus): string;
export declare function deliveryStatusLabel(status: DeliveryEmailStatus): string;
export declare function deliveryStatusSubject(status: DeliveryEmailStatus, orderId: number | string): string;
export declare function buildDeliveryStatusHtml(params: {
    customerName: string;
    orderId: number | string;
    status: DeliveryEmailStatus;
    introHtml?: string;
    cancelReason?: string | null;
    /** @deprecated Preferir `shipmentBlocks` para evitar mezclar envíos. */
    products?: DeliveryEmailProductRow[];
    /** @deprecated Preferir `shipmentBlocks`. */
    shippingInfo?: DeliveryEmailShippingInfo;
    /** Bloques por envío: productos + dirección + costos de ese shipment. */
    shipmentBlocks?: DeliveryEmailShipmentBlock[];
    ctaHref?: string;
    ctaLabel?: string;
    /** Si la orden también tiene licencias digitales (correo aparte). */
    hasDigitalLicenses?: boolean;
}): string;
export declare function mapSaleToEmailProduct(sale: {
    quantity?: number | null;
    total?: unknown;
    shipStatus?: string | null;
    products?: {
        name?: string | null;
        image_url?: unknown;
    } | null;
    meta?: string;
}): DeliveryEmailProductRow;
export { shippingMethodLabel, formatMxn };
//# sourceMappingURL=deliveryStatusEmail.d.ts.map