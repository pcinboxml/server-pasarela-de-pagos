"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.querySalesWithStatus = exports.querySales = void 0;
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
const querySalesWithStatus = (idUser) => {
    const query = `
SELECT
sh.idShipment,
  o.idOrder,
  o.userId,
  COUNT(s.idSale) AS totalSales,
  SUM(s.total) AS totalAmount,
  o.pay_method,
  p.idProduct,
  p.name,
  p.description,
  p.price,
  p.image_url,
  s.quantity,
  o.createdAt,
  s.status,
  o.stripePaymentIntentId,
  sh.status AS statusEnvio,
  o.paidAtOxxo,
  a.street as street,
  a.noExt as noExt,
   a.noInt,
  a.cologne,
  a.city,
   a.state,
  a.country,
  o.shipping_method
FROM
  pcinbox_db.order o
INNER JOIN
  pcinbox_db.sales s ON o.idOrder = s.orderId
INNER JOIN
  pcinbox_db.products p ON s.productId = p.idProduct
INNER JOIN
  pcinbox_db.shipments sh ON o.idOrder = sh.orderId
  
  LEFT JOIN pcinbox_db.addresses a ON sh.addressId = a.idAddress 

WHERE
  o.userId = ${Number(idUser)}

GROUP BY
sh.idShipment,
  o.idOrder, 
  o.userId, 
  o.pay_method, 
  p.idProduct, 
  p.name, 
  p.description, 
  p.price, 
  p.image_url, 
  s.quantity, 
  s.status, 
  o.createdAt, 
  o.stripePaymentIntentId, 
  sh.status,
  o.paidAtOxxo,
  o.shipping_method
ORDER BY
  o.idOrder DESC;
`;
    return query;
};
exports.querySalesWithStatus = querySalesWithStatus;
//# sourceMappingURL=sales.query.js.map