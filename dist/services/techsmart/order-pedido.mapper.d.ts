import { TechSmartPedidoTMMInput } from "../../interfaces/techsmart-pedido.interface";
type OrderSaleItem = {
    quantity: number | null;
    total: {
        toString(): string;
    } | number | null;
    products: {
        idProduct: bigint | number;
        idProductExt: string | null;
        name: string;
        price: {
            toString(): string;
        } | number;
        providerId: bigint | number;
    };
};
type OrderAddress = {
    street: string | null;
    noExt: string | null;
    noInt: string | null;
    cologne: string | null;
    city: string | null;
    state: string | null;
    postalCode: string | null;
    phone1: string | null;
};
type OrderShipment = {
    trackingNumber: string | null;
    shipping_method: string | null;
    storeId: number | null;
    addresses: OrderAddress | null;
};
type OrderUser = {
    name: string;
    lastname: string | null;
    addresses: OrderAddress[];
    billing: {
        companyName: string | null;
        rfc: string | null;
        cfdi: string | null;
    }[];
};
export type PcinboxOrderForTechSmart = {
    idOrder: bigint | number;
    requiredFactura?: number | null;
    sales: OrderSaleItem[];
    shipments: OrderShipment[];
    users: OrderUser;
};
export type BuildPedidoOptions = {
    cveSucursal?: string;
    cveDireccionEnvio?: string;
    cveVendedor?: string;
    numOrdenCompra?: string;
    nombrePaqueteriaCliente?: string;
    comentariosAdicionales?: string;
};
export declare function filterTechSmartSales(sales: OrderSaleItem[]): OrderSaleItem[];
export declare function mapShippingMethodToPaqueteria(shippingMethod?: string | null): string;
/** Valores permitidos en XSD c_Paqueteria (PaqueteriaTMM). */
export declare function mapShippingMethodToPaqueteriaTMM(shippingMethod?: string | null): string;
export declare function resolveFormaDeEntrega(shippingMethod?: string | null): "MOSTRADOR" | "DOMICILIO_ZMG" | "PAQUETERIA";
export declare function isPcinboxLocalDelivery(shippingMethod?: string | null): boolean;
export declare function isPcinboxSucursalPickup(shippingMethod?: string | null): boolean;
/** @deprecated Usar isPcinboxSucursalPickup */
export declare function isSucursalShippingMethod(shippingMethod?: string | null): boolean;
export declare const TECHSMART_CARRIER_GUIDE_METHODS: readonly ["estafeta", "paqueteexpress"];
/** Guía de paquetería solo aplica a envío a domicilio por carrier, no a recoger en PCInbox. */
export declare function requiresCarrierGuideForShipment(shippingMethod?: string | null): boolean;
export declare function resolvePcinboxSucursalDeliveryAddress(): OrderAddress;
export declare function mapBranchToSucursal(branchName?: string | null, storeId?: number | null): string;
export declare function buildPedidoFromPcinboxOrder(order: PcinboxOrderForTechSmart, options?: BuildPedidoOptions): TechSmartPedidoTMMInput;
export {};
//# sourceMappingURL=order-pedido.mapper.d.ts.map