export type OperationalAlertLevel = "error" | "warning";
export type OperationalAlertParams = {
    level: OperationalAlertLevel;
    context: string;
    message: string;
    details?: unknown;
    dedupeKey?: string;
};
export declare function notifyOperationalAlert(params: OperationalAlertParams): Promise<void>;
export declare function notifyOperationalAlertFireAndForget(params: OperationalAlertParams): void;
//# sourceMappingURL=operational-alert.util.d.ts.map