export declare function sanitizeDicotechLogPayload(data: unknown): unknown;
export declare function logDicotechApi(phase: "request" | "response" | "error", operation: string, payload: unknown): void;
export declare function logDicotechService(fn: string, phase: "in" | "out" | "error", data: unknown): void;
//# sourceMappingURL=dicotech-logger.util.d.ts.map