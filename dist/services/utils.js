"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.mapBrandToPaymentMethodId = mapBrandToPaymentMethodId;
function mapBrandToPaymentMethodId(brand) {
    const map = {
        visa: "visa",
        mastercard: "master",
        master: "master",
        amex: "amex",
        naranja: "naranja",
        cabal: "cabal",
        // Puedes agregar más según tu base de datos
    };
    const key = brand.trim().toLowerCase();
    return map[key] || null;
}
//# sourceMappingURL=utils.js.map