export interface TechSmartWsResponse<T = unknown> {
    error: "no" | "si" | string;
    msg: T;
}
export interface TechSmartExistenciaProducto {
    CveProductoTMM: string;
    CodFabricante: string;
    Descripcion: string;
    Moneda: string;
    Marca: string;
    Precio: string | number;
    Existencia: string | number;
}
export interface TechSmartDomicilioEntrega {
    idDir: string;
    DomicilioDescripcion: string;
    calleEntrega: string;
    NumExt: string;
    NumInt: string;
    Colonia: string;
    CP: string;
    Ciudad: string;
    Estado: string;
}
export interface TechSmartFacturaPedido {
    FolioFactura: string;
    FechaFactura: string;
    PlazoFactura: string;
}
//# sourceMappingURL=techsmart.interface.d.ts.map