import { TECHSMART_PROVIDER_ID } from "../../constants/techsmart.constants";
import { logTechSmartService } from "../../utils/techsmart-logger.util";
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
    case "paqueteexpress":
      return "PAQUETE EXPRESS";
    case "envioLeon":
      return "ENVIO LEON";
    default:
      return "OTRO";
  }
}

/** Valores permitidos en XSD c_Paqueteria (PaqueteriaTMM). */
export function mapShippingMethodToPaqueteriaTMM(
  shippingMethod?: string | null,
): string {
  switch (String(shippingMethod || "").toLowerCase()) {
    case "estafeta":
      return "ESTAFETA_TARIMA";
    case "paqueteexpress":
      return "PAQUETEEXPRESS";
    default:
      return "OTRO";
  }
}

export function resolveFormaDeEntrega(
  shippingMethod?: string | null,
): "MOSTRADOR" | "DOMICILIO_ZMG" | "PAQUETERIA" {
  const method = String(shippingMethod || "").toLowerCase();
  if (method === "sucursal") return "MOSTRADOR";
  if (method === "envioleon") return "DOMICILIO_ZMG";
  return "PAQUETERIA";
}

export function isPcinboxLocalDelivery(
  shippingMethod?: string | null,
): boolean {
  return String(shippingMethod || "").toLowerCase() === "envioleon";
}

function ensureRequiredAddressField(value?: string | null, fallback = "-"): string {
  const normalized = String(value || "").trim();
  return normalized || fallback;
}

export function isPcinboxSucursalPickup(
  shippingMethod?: string | null,
): boolean {
  return String(shippingMethod || "").toLowerCase() === "sucursal";
}

/** @deprecated Usar isPcinboxSucursalPickup */
export function isSucursalShippingMethod(
  shippingMethod?: string | null,
): boolean {
  return isPcinboxSucursalPickup(shippingMethod);
}

export const TECHSMART_CARRIER_GUIDE_METHODS = [
  "estafeta",
  "paqueteexpress",
] as const;

/** Guía de paquetería solo aplica a envío a domicilio por carrier, no a recoger en PCInbox. */
export function requiresCarrierGuideForShipment(
  shippingMethod?: string | null,
): boolean {
  const method = String(shippingMethod || "").toLowerCase();
  return (TECHSMART_CARRIER_GUIDE_METHODS as readonly string[]).includes(
    method,
  );
}

export function resolvePcinboxSucursalDeliveryAddress(): OrderAddress {
  return {
    street:
      process.env.PCINBOX_SUCURSAL_CALLE ||
      "Blvd. Juan Alonso de Torres Pte.",
    noExt: process.env.PCINBOX_SUCURSAL_NUM_EXT || "1917",
    noInt: process.env.PCINBOX_SUCURSAL_NUM_INT || "Local 1",
    cologne: process.env.PCINBOX_SUCURSAL_COLONIA || "Unión Comunitaria",
    city: process.env.PCINBOX_SUCURSAL_CIUDAD || "León",
    state: process.env.PCINBOX_SUCURSAL_ESTADO || "Guanajuato",
    postalCode: process.env.PCINBOX_SUCURSAL_CP || "37239",
    phone1: process.env.PCINBOX_SUCURSAL_TELEFONO || "0000000000",
  };
}

export function mapBranchToSucursal(
  branchName?: string | null,
  storeId?: number | null,
): string {
  /** Almacén TechSmart (GDL/CDMX), no la sucursal PCInbox donde recoge el cliente. */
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
  const isPcinboxSucursal = isPcinboxSucursalPickup(shipment.shipping_method);
  const isLocalDelivery = isPcinboxLocalDelivery(shipment.shipping_method);
  const usesClientCarrier = !isPcinboxSucursal && !isLocalDelivery;
  const deliveryAddress = isPcinboxSucursal
    ? resolvePcinboxSucursalDeliveryAddress()
    : address;

  logTechSmartService("buildPedidoFromPcinboxOrder", "in", {
    idOrder: order.idOrder,
    techSmartSales: techSmartSales.length,
    shippingMethod: shipment.shipping_method,
    isPcinboxSucursal,
    cveSucursalTechSmart: options.cveSucursal || mapBranchToSucursal(null, shipment.storeId),
    options,
  });

  const pedido: TechSmartPedidoTMMInput = {
    CveSucursal: options.cveSucursal || mapBranchToSucursal(null, shipment.storeId),
    CveDireccionEnvio:
      options.cveDireccionEnvio ||
      process.env.TECHSMART_CVE_DIRECCION_ENVIO ||
      "0",
    CveVendedor: options.cveVendedor || process.env.TECHSMART_CVE_VENDEDOR || "010",
    FormaDeEntrega: resolveFormaDeEntrega(shipment.shipping_method),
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
      PaqueteriaTMM: mapShippingMethodToPaqueteriaTMM(shipment.shipping_method),
      PaqueteriaCliente: usesClientCarrier ? "1" : "0",
      NombrePaqueteriaCliente: usesClientCarrier
        ? options.nombrePaqueteriaCliente ||
          mapShippingMethodToPaqueteria(shipment.shipping_method)
        : "-",
      DomicilioEnvio: ensureRequiredAddressField(deliveryAddress.street, "SIN CALLE"),
      NumExterior: ensureRequiredAddressField(deliveryAddress.noExt, "S/N"),
      NumInterior: ensureRequiredAddressField(deliveryAddress.noInt, "-"),
      Colonia: ensureRequiredAddressField(deliveryAddress.cologne, "SIN COLONIA"),
      Telefono: ensureRequiredAddressField(deliveryAddress.phone1, "0000000000"),
      Ciudad: ensureRequiredAddressField(deliveryAddress.city, "SIN CIUDAD"),
      Estado: ensureRequiredAddressField(deliveryAddress.state, "SIN ESTADO"),
      NombreContacto: ensureRequiredAddressField(contactName, "CONTACTO PCINBOX"),
      EntreCalles: "-",
      ComentariosAdicionales:
        options.comentariosAdicionales ||
        (isPcinboxSucursal
          ? `Recoger en sucursal PCInbox - Pedido PCInbox #${order.idOrder}`
          : isLocalDelivery
            ? `Envío local León/ZMG - Pedido PCInbox #${order.idOrder}`
            : `Pedido PCInbox #${order.idOrder}`),
    },
    InformacionEmpaque: {
      TipoCinta: "Cinta TMM",
    },
  };

  logTechSmartService("buildPedidoFromPcinboxOrder", "out", {
    idOrder: order.idOrder,
    CveSucursal: pedido.CveSucursal,
    FormaDeEntrega: pedido.FormaDeEntrega,
    productos: pedido.Productos,
    TotalPedido: pedido.TotalPedido,
  });

  return pedido;
}
