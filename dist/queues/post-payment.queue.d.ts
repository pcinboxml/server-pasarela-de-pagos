import { Queue } from "bullmq";
import { PostPaymentJobData } from "./post-payment.types";
export declare const POST_PAYMENT_QUEUE_NAME = "post-payment";
export declare function getPostPaymentQueue(): Queue<PostPaymentJobData, unknown, string> | null;
export declare function enqueuePostPaymentJob(data: PostPaymentJobData): Promise<boolean>;
export declare function closePostPaymentQueue(): Promise<void>;
//# sourceMappingURL=post-payment.queue.d.ts.map