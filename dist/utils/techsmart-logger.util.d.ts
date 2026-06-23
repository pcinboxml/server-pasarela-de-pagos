export declare function sanitizeTechSmartLogParams(method: string, params: Record<string, string>): Record<string, string>;
export declare function logTechSmartWs(phase: "request" | "response" | "parsed" | "error", method: string, payload: unknown): void;
export declare function logTechSmartService(fn: string, phase: "in" | "out" | "error", data: unknown): void;
//# sourceMappingURL=techsmart-logger.util.d.ts.map