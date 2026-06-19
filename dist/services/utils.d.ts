import sgMail from "@sendgrid/mail";
export declare function mapBrandToPaymentMethodId(brand: string): string | null;
export declare function parseBigInts(obj: any): any;
export declare const sendEmail: (subject: string, text: string) => Promise<[sgMail.ClientResponse, {}]>;
export declare function calcularVolumen(product: any): number;
export declare function generateNumberFromUUID(length?: number): string;
export declare function generateUniqueTrackingNumber(prismaClient: {
    shipments: {
        findFirst: (args: {
            where: {
                trackingNumber: string;
            };
        }) => Promise<unknown>;
    };
}, length?: number): Promise<string>;
export declare const normalizeStoreId: (storeId: any) => number | null;
//# sourceMappingURL=utils.d.ts.map