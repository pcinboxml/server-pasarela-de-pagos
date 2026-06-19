"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.processTechSmartOrderAfterPayment = processTechSmartOrderAfterPayment;
exports.orderHasTechSmartProducts = orderHasTechSmartProducts;
const techsmart_constants_1 = require("../../constants/techsmart.constants");
const techsmart_order_service_1 = require("./techsmart-order.service");
async function processTechSmartOrderAfterPayment(idOrder) {
    return (0, techsmart_order_service_1.generarPedidoFromOrder)(Number(idOrder));
}
function orderHasTechSmartProducts(sales) {
    return sales.some((sale) => Number(sale.products?.providerId) === techsmart_constants_1.TECHSMART_PROVIDER_ID);
}
//# sourceMappingURL=process-order-after-payment.js.map