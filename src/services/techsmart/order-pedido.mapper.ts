import { TECHSMART_PROVIDER_ID } from "../../constants/techsmart.constants";
import { TechSmartPedidoTMMInput } from "../../interfaces/techsmart-pedido.interface";
import { TechSmartValidationError } from "./techsmart.service";

const IVA_RATE = 0.16;

type OrderSaleItem = {
  quantity: number | null;
  total: { toString(): string } | number | null;
  products: {
    idProduct: bigint | number;
    idProductExt: string | null;
    name: string;
    price: { toString(): string } | number;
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
  }[];
};

export type PcinboxOrderForTechSmart = {
  idOrder: bigint | number;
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

function roundMoney(value: number): string {
  return value.toFixed(2);
}

export function filterTechSmartSales(sales: OrderSaleItem[]) {
  return sales.filter(
    (sale) => Number(sale.products.providerId) === TECHSMART_PROVIDER_ID,
  );
}

export function mapShippingMethodToPaqueteria(
  shippingMethod?: string | null,
): string {
  switch (shippingMethod) {
    case "estafeta":
      return "ESTAFETA";
    case "dhl":
      return "DHL";
    case "paqueteexpress":
      return "PAQUETE EXPRESS";
    case "envioLeon":
      return "ENVIO LEON";
    default:
      return "OTRO";
  }
}

export function mapBranchToSucursal(
  branchName?: string | null,
  storeId?: number | null,
): string {
  const normalized = String(branchName || storeId || "").toUpperCase();

  if (normalized.includes("CDMX") || normalized.includes("MEX")) {
    return "CDMX";
  }

  return process.env.TECHSMART_CVE_SUCURSAL_DEFAULT || "GDL";
}

function resolveUnitPrice(sale: OrderSaleItem): number {
  if (sale.total && sale.quantity) {
    return Number(sale.total) / Number(sale.quantity);
  }

  return Number(sale.products.price);
}

function resolveAddress(order: PcinboxOrderForTechSmart): OrderAddress {
  const shipmentAddress = order.shipments.find((s) => s.addresses)?.addresses;
  const userAddress = order.users.addresses?.[0];

  return (
    shipmentAddress ||
    userAddress || {
      street: "",
      noExt: "",
      noInt: "",
      cologne: "",
      city: "",
      state: "",
      postalCode: "",
      phone1: "",
    }
  );
}

function resolveShipment(order: PcinboxOrderForTechSmart): OrderShipment {
  return (
    order.shipments.find((shipment) => shipment.addresses) ||
    order.shipments[0] || {
      trackingNumber: null,
      shipping_method: null,
      storeId: null,
      addresses: null,
    }
  );
}

export function buildPedidoFromPcinboxOrder(
  order: PcinboxOrderForTechSmart,
  options: BuildPedidoOptions = {},
): TechSmartPedidoTMMInput {
  const techSmartSales = filterTechSmartSales(order.sales);

  if (techSmartSales.length === 0) {
    throw new TechSmartValidationError(
      `La orden ${order.idOrder} no contiene productos del proveedor TechSmart (providerId ${TECHSMART_PROVIDER_ID})`,
    );
  }

  const missingExt = techSmartSales.filter((sale) => !sale.products.idProductExt);
  if (missingExt.length > 0) {
    throw new TechSmartValidationError(
      `Hay productos TechSmart sin idProductExt: ${missingExt.map((sale) => Number(sale.products.idProduct)).join(", ")}`,
    );
  }

  const productos = techSmartSales.map((sale) => {
    const unitPrice = resolveUnitPrice(sale);

    return {
      CodProducto: String(sale.products.idProductExt),
      Cantidad: Number(sale.quantity || 1),
      Precio: roundMoney(unitPrice),
    };
  });

  const subTotal = productos.reduce(
    (sum, item) => sum + Number(item.Precio) * Number(item.Cantidad),
    0,
  );
  const impuesto = subTotal * IVA_RATE;
  const total = subTotal + impuesto;

  const address = resolveAddress(order);
  const shipment = resolveShipment(order);
  const billing = order.users.billing?.[0];
  const contactName = `${order.users.name} ${order.users.lastname || ""}`.trim();

  return {
    CveSucursal: options.cveSucursal || mapBranchToSucursal(null, shipment.storeId),
    CveDireccionEnvio: options.cveDireccionEnvio || "0",
    CveVendedor: options.cveVendedor || process.env.TECHSMART_CVE_VENDEDOR || "010",
    NumOrdenCompra:
      options.numOrdenCompra || String(order.idOrder).padStart(16, "0"),
    SubTotalPedido: roundMoney(subTotal),
    Impuesto: roundMoney(impuesto),
    TotalPedido: roundMoney(total),
    Emisor: {
      RFC: billing?.rfc || process.env.TECHSMART_EMISOR_RFC || "RFC_PENDIENTE",
      CveCliente: process.env.CLIENT_WS_TECHSMART || "",
      RazonSocial:
        billing?.companyName ||
        process.env.TECHSMART_EMISOR_RAZON_SOCIAL ||
        "PCINBOX",
    },
    Productos: productos,
    InformacionEnvio: {
      TipoEntrega: "CLIENTE FINAL",
      PaqueteriaTMM: "OTRO",
      PaqueteriaCliente: "1",
      NombrePaqueteriaCliente:
        options.nombrePaqueteriaCliente ||
        mapShippingMethodToPaqueteria(shipment.shipping_method),
      DomicilioEnvio: address.street || "SIN CALLE",
      NumExterior: address.noExt || "S/N",
      NumInterior: address.noInt || "",
      Colonia: address.cologne || "SIN COLONIA",
      Telefono: address.phone1 || "0000000000",
      Ciudad: address.city || "SIN CIUDAD",
      Estado: address.state || "SIN ESTADO",
      NombreContacto: contactName || "CONTACTO PCINBOX",
      EntreCalles: "-",
      ComentariosAdicionales:
        options.comentariosAdicionales ||
        `Pedido PCInbox #${order.idOrder}`,
    },
    InformacionEmpaque: {
      TipoCinta: "Cinta TMM",
    },
  };
}
