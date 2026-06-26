export declare function sendOperationalEmail(params: {
    subject: string;
    text: string;
    html?: string;
}): Promise<void>;
/** @deprecated Usar sendOperationalEmail */
export declare const sendEmailMailer: (body: string, subject: string) => Promise<void>;
//# sourceMappingURL=nodemailer.d.ts.map