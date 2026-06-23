import {
  DICOTECH_CREATE_PURCHASE_RATE_PER_HOUR,
  DICOTECH_DEFAULT_RATE_PER_MINUTE,
  DICOTECH_GET_PRODUCT_RATE_PER_MINUTE,
  DICOTECH_GET_PRODUCT_SHEET_RATE_PER_MINUTE,
  DICOTECH_GET_PURCHASE_RATE_PER_MINUTE,
  DICOTECH_SET_TRACKING_RATE_PER_HOUR,
} from "../constants/dicotech.constants";

export type DicotechRateLimitOperation =
  | "get-product"
  | "get-product-sheet"
  | "create-purchase"
  | "get-purchase"
  | "set-tracking"
  | "default";

const RATE_LIMITS: Record<
  DicotechRateLimitOperation,
  { maxRequests: number; windowMs: number }
> = {
  "get-product": {
    maxRequests: DICOTECH_GET_PRODUCT_RATE_PER_MINUTE,
    windowMs: 60_000,
  },
  "get-product-sheet": {
    maxRequests: DICOTECH_GET_PRODUCT_SHEET_RATE_PER_MINUTE,
    windowMs: 60_000,
  },
  "create-purchase": {
    maxRequests: DICOTECH_CREATE_PURCHASE_RATE_PER_HOUR,
    windowMs: 3_600_000,
  },
  "get-purchase": {
    maxRequests: DICOTECH_GET_PURCHASE_RATE_PER_MINUTE,
    windowMs: 60_000,
  },
  "set-tracking": {
    maxRequests: DICOTECH_SET_TRACKING_RATE_PER_HOUR,
    windowMs: 3_600_000,
  },
  default: {
    maxRequests: DICOTECH_DEFAULT_RATE_PER_MINUTE,
    windowMs: 60_000,
  },
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

class SlidingWindowRateLimiter {
  private readonly timestamps: number[] = [];
  private tail: Promise<void> = Promise.resolve();

  constructor(
    private readonly maxRequests: number,
    private readonly windowMs: number,
  ) {}

  async acquire(): Promise<void> {
    this.tail = this.tail.then(async () => {
      if (process.env.DICOTECH_RATE_LIMIT_ENABLED === "false") {
        return;
      }

      while (true) {
        const now = Date.now();
        while (
          this.timestamps.length > 0 &&
          now - this.timestamps[0]! >= this.windowMs
        ) {
          this.timestamps.shift();
        }

        if (this.timestamps.length < this.maxRequests) {
          this.timestamps.push(now);
          return;
        }

        const oldest = this.timestamps[0]!;
        const waitMs = Math.max(this.windowMs - (now - oldest) + 25, 50);
        await sleep(waitMs);
      }
    });

    await this.tail;
  }
}

const limiters = new Map<DicotechRateLimitOperation, SlidingWindowRateLimiter>();

function getLimiter(operation: DicotechRateLimitOperation): SlidingWindowRateLimiter {
  let limiter = limiters.get(operation);
  if (!limiter) {
    const config = RATE_LIMITS[operation];
    limiter = new SlidingWindowRateLimiter(
      config.maxRequests,
      config.windowMs,
    );
    limiters.set(operation, limiter);
  }
  return limiter;
}

export function resolveDicotechRateLimitOperation(
  path: string,
  explicitOperation?: string,
): DicotechRateLimitOperation {
  const normalized = (explicitOperation ?? path).toLowerCase();

  if (normalized.includes("get-product-sheet")) {
    return "get-product-sheet";
  }
  if (normalized.includes("get-product")) {
    return "get-product";
  }
  if (normalized.includes("create-purchase")) {
    return "create-purchase";
  }
  if (normalized.includes("get-purchase")) {
    return "get-purchase";
  }
  if (normalized.includes("set-tracking")) {
    return "set-tracking";
  }

  return "default";
}

/** Espera turno según guía Zegucom (Jun 2026) antes de llamar a la API. */
export async function acquireDicotechRateLimitSlot(
  path: string,
  explicitOperation?: string,
): Promise<DicotechRateLimitOperation> {
  const operation = resolveDicotechRateLimitOperation(path, explicitOperation);
  await getLimiter(operation).acquire();
  return operation;
}

/** Para pruebas: reinicia contadores en memoria. */
export function resetDicotechRateLimitersForTests(): void {
  limiters.clear();
}
