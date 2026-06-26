"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.installOperationalConsoleHooks = installOperationalConsoleHooks;
exports.installProcessOperationalAlertHandlers = installProcessOperationalAlertHandlers;
const operational_alert_util_1 = require("./operational-alert.util");
let hooksInstalled = false;
function formatConsoleArgs(args) {
    if (args.length === 0) {
        return { message: "Sin mensaje" };
    }
    const [first, ...rest] = args;
    if (typeof first === "string") {
        return {
            message: first,
            details: rest.length > 0 ? rest : undefined,
        };
    }
    if (first instanceof Error) {
        return {
            message: first.message,
            details: first,
        };
    }
    return {
        message: String(first),
        details: rest.length > 0 ? rest : first,
    };
}
function shouldSkipConsoleAlert(args) {
    const first = String(args[0] ?? "");
    return (first.startsWith("[nodemailer]") ||
        first.startsWith("[operational-alert]"));
}
function notifyFromConsole(level, serviceName, args) {
    const { message, details } = formatConsoleArgs(args);
    (0, operational_alert_util_1.notifyOperationalAlertFireAndForget)({
        level,
        context: serviceName,
        message,
        details,
    });
}
function installOperationalConsoleHooks(serviceName) {
    if (hooksInstalled) {
        return;
    }
    hooksInstalled = true;
    const originalWarn = console.warn.bind(console);
    const originalError = console.error.bind(console);
    console.warn = (...args) => {
        originalWarn(...args);
        if (!shouldSkipConsoleAlert(args)) {
            notifyFromConsole("warning", serviceName, args);
        }
    };
    console.error = (...args) => {
        originalError(...args);
        if (!shouldSkipConsoleAlert(args)) {
            notifyFromConsole("error", serviceName, args);
        }
    };
}
function installProcessOperationalAlertHandlers(serviceName) {
    process.on("uncaughtException", (error) => {
        (0, operational_alert_util_1.notifyOperationalAlertFireAndForget)({
            level: "error",
            context: serviceName,
            message: "uncaughtException",
            details: error,
            dedupeKey: `uncaughtException:${error.message}`,
        });
    });
    process.on("unhandledRejection", (reason) => {
        (0, operational_alert_util_1.notifyOperationalAlertFireAndForget)({
            level: "error",
            context: serviceName,
            message: "unhandledRejection",
            details: reason,
            dedupeKey: `unhandledRejection:${String(reason).slice(0, 120)}`,
        });
    });
}
//# sourceMappingURL=operational-console.util.js.map