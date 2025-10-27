"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.querySales = void 0;
const querySales = (params) => {
    return `
     SELECT
        o.idOrder,
        o.userId,
        COUNT(s.idSale) AS totalSales,
        SUM(s.total) AS totalAmount,
        o.pay_method,
        p.name,
        p.description,
        p.price,
        p.image_url,
        s.quantity,
        o.createdAt,
        s.status,
         o.stripePaymentIntentId
      FROM
        pcinbox_db.order o
      INNER JOIN
        pcinbox_db.sales s ON o.idOrder = s.orderId
        INNER JOIN pcinbox_db.products p ON s.productId = p.idProduct
      WHERE
        o.userId = ${Number(params.idUser)}
    GROUP BY
    o.idOrder, o.userId, o.pay_method, p.price, p.image_url, o.createdAt, p.description, p.name, s.quantity, s.status, o.stripePaymentIntentId
      ORDER BY
        o.idOrder DESC;
    
    `;
};
exports.querySales = querySales;
//# sourceMappingURL=sales.query.js.map