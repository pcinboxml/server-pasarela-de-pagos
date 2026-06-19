export interface TechSmartPedidoEmisor {
    RFC: string;
    CveCliente: string;
    RazonSocial: string;
}
export interface TechSmartPedidoProducto {
    /** Clave del producto = idProductExt en tu BD */
    CodProducto: string;
    Cantidad: number | string;
    Precio: number | string;
}
export interface TechSmartPedidoInformacionEnvio {
    EnviarDocumentacion?: string;
    TipoEntrega?: string;
    PaqueteriaTMM?: string;
    PaqueteriaCliente?: string;
    NombrePaqueteriaCliente?: string;
    DomicilioEnvio: string;
    NumExterior: string;
    NumInterior?: string;
    Colonia: string;
    Telefono: string;
    Ciudad: string;
    Estado: string;
    NombreContacto: string;
    EntreCalles?: string;
    ComentariosAdicionales?: string;
}
export interface TechSmartPedidoInformacionEmpaque {
    TipoCinta?: string;
}
export interface TechSmartPedidoTMMInput {
    Version?: string;
    FechaPedido?: string;
    CveSucursal: string;
    /** 0 = domicilio fiscal del cliente */
    CveDireccionEnvio?: string;
    CveVendedor?: string;
    Moneda?: string;
    UsoCFDi?: string;
    FormaDePago?: string;
    FormaDePagoSAT?: string;
    MetodoDePago?: string;
    FormaDeEntrega?: string;
    NumOrdenCompra: string;
    SubTotalPedido: number | string;
    Impuesto: number | string;
    TotalPedido: number | string;
    Emisor: TechSmartPedidoEmisor;
    Productos: TechSmartPedidoProducto[];
    InformacionEnvio: TechSmartPedidoInformacionEnvio;
    InformacionEmpaque?: TechSmartPedidoInformacionEmpaque;
}
//# sourceMappingURL=techsmart-pedido.interface.d.ts.map