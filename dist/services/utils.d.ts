import sgMail from "@sendgrid/mail";
export declare function mapBrandToPaymentMethodId(brand: string): string | null;
export declare function parseBigInts(obj: any): any;
export declare const sendEmail: (subject: string, text: string) => Promise<[sgMail.ClientResponse, {}]>;
//# sourceMappingURL=utils.d.ts.map