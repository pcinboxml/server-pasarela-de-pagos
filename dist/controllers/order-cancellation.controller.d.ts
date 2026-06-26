import { Response } from "express";
import CustomRequestI from "../interface/customrequest.interface";
export declare const canCancelOrder: (req: CustomRequestI, res: Response) => Promise<Response<any, Record<string, any>>>;
export declare const cancelOrder: (req: CustomRequestI, res: Response) => Promise<Response<any, Record<string, any>>>;
//# sourceMappingURL=order-cancellation.controller.d.ts.map