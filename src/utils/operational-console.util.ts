import {
  notifyOperationalAlertFireAndForget,
  OperationalAlertLevel,
} from "./operational-alert.util";

let hooksInstalled = false;

function formatConsoleArgs(args: unknown[]): {
  message: string;
  details?: unknown;
} {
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

function shouldSkipConsoleAlert(args: unknown[]): boolean {
  const first = String(args[0] ?? "");
  return (
    first.startsWith("[nodemailer]") ||
    first.startsWith("[operational-alert]")
  );
}
function notifyFromConsole(
  level: OperationalAlertLevel,
  serviceName: string,
  args: unknown[],
): void {
  const { message, details } = formatConsoleArgs(args);
  notifyOperationalAlertFireAndForget({
    level,
    context: serviceName,
    message,
    details,
  });
}

export function installOperationalConsoleHooks(serviceName: string): void {
  if (hooksInstalled) {
    return;
  }

  hooksInstalled = true;

  const originalWarn = console.warn.bind(console);
  const originalError = console.error.bind(console);

  console.warn = (...args: unknown[]) => {
    originalWarn(...args);
    if (!shouldSkipConsoleAlert(args)) {
      notifyFromConsole("warning", serviceName, args);
    }
  };

  console.error = (...args: unknown[]) => {
    originalError(...args);
    if (!shouldSkipConsoleAlert(args)) {
      notifyFromConsole("error", serviceName, args);
    }
  };
}

export function installProcessOperationalAlertHandlers(
  serviceName: string,
): void {
  process.on("uncaughtException", (error) => {
    notifyOperationalAlertFireAndForget({
      level: "error",
      context: serviceName,
      message: "uncaughtException",
      details: error,
      dedupeKey: `uncaughtException:${error.message}`,
    });
  });

  process.on("unhandledRejection", (reason) => {
    notifyOperationalAlertFireAndForget({
      level: "error",
      context: serviceName,
      message: "unhandledRejection",
      details: reason,
      dedupeKey: `unhandledRejection:${String(reason).slice(0, 120)}`,
    });
  });
}
