import axios, { AxiosResponse } from "axios";
import { clientDico } from "../../config/dicotech";
import {
  DICOTECH_CREATE_PURCHASE_MAX_ITEMS,
  DICOTECH_GET_PRODUCT_BATCH_SIZE,
  DICOTECH_RATE_LIMIT_MAX_RETRIES,
} from "../../constants/dicotech.constants";
import {
  logDicotechApi,
  sanitizeDicotechLogPayload,
} from "../../utils/dicotech-logger.util";
import { acquireDicotechRateLimitSlot } from "../../utils/dicotech-rate-limiter.util";

export class DicotechApiError extends Error {
  readonly responseCode?: number;
  readonly httpStatus?: number;
  readonly retryAfterSeconds?: number;

  constructor(
    message: string,
    options?: {
      responseCode?: number;
      httpStatus?: number;
      retryAfterSeconds?: number;
    },
  ) {
    super(message);
    this.name = "DicotechApiError";
    if (options?.responseCode !== undefined) {
      this.responseCode = options.responseCode;
    }
    if (options?.httpStatus !== undefined) {
      this.httpStatus = options.httpStatus;
    }
    if (options?.retryAfterSeconds !== undefined) {
      this.retryAfterSeconds = options.retryAfterSeconds;
    }
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseRetryAfterSeconds(
  headers: AxiosResponse["headers"] | undefined,
): number | undefined {
  const raw = headers?.["retry-after"] ?? headers?.["Retry-After"];
  if (raw == null) return undefined;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

/** Mensaje claro según guía Zegucom (IP whitelist, credenciales, rate limit). */
export function formatDicotechHttpError(error: unknown): string {
  if (error instanceof DicotechApiError) {
    return error.message;
  }

  if (axios.isAxiosError(error)) {
    const status = error.response?.status;
    const payload = error.response?.data?.response;
    const responseCode = Number(payload?.response_code);

    if (responseCode === 214) {
      const retryAfter = parseRetryAfterSeconds(error.response?.headers);
      return `Dicotech: límite de peticiones superado (214).${
        retryAfter ? ` Reintenta en ${retryAfter}s.` : ""
      }`;
    }

    if (responseCode === 207) {
      return `Dicotech: máximo ${DICOTECH_GET_PRODUCT_BATCH_SIZE} productos por consulta (207).`;
    }

    if (status === 403) {
      return (
        "Dicotech rechazó la solicitud (403). Lo más habitual es que la IP de salida no esté autorizada " +
        "(whitelist). Solicita el alta en contactoapidp@zegucom.com.mx con tu clave de cliente. " +
        "También verifica CLAVE_DICOTECH y PASSWORD_DICOTECH."
      );
    }

    if (payload?.message) {
      return String(payload.message);
    }

    if (status) {
      return `Error al consultar Dicotech (HTTP ${status}).`;
    }
  }

  if (error instanceof Error) {
    return error.message;
  }

  return "Error al consultar Dicotech.";
}

function assertBatchSize(
  items: unknown[] | undefined,
  operation: string,
  maxItems: number = DICOTECH_GET_PRODUCT_BATCH_SIZE,
): void {
  if (items && items.length > maxItems) {
    throw new DicotechApiError(
      `Dicotech ${operation}: máximo ${maxItems} ítems por petición (207).`,
      { responseCode: 207 },
    );
  }
}

/**
 * POST a /services/* con reintentos si Zegucom responde 214 (rate limit) o Retry-After.
 */
export async function postDicotechService<T = unknown>(
  path: string,
  requestBody: Record<string, unknown>,
  options?: { maxRetries?: number; operation?: string },
): Promise<T> {
  const maxRetries = options?.maxRetries ?? DICOTECH_RATE_LIMIT_MAX_RETRIES;
  const operation = options?.operation ?? path;

  if (path.includes("get-product") || path.includes("get-product-sheet")) {
    const items = requestBody.items;
    if (Array.isArray(items)) {
      assertBatchSize(items, operation);
    }
  }

  if (path.includes("create-purchase")) {
    const order = requestBody.order as { items?: unknown[] } | undefined;
    if (Array.isArray(order?.items)) {
      assertBatchSize(
        order.items,
        operation,
        DICOTECH_CREATE_PURCHASE_MAX_ITEMS,
      );
    }
  }

  let lastError: unknown;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const rateLimitOp = await acquireDicotechRateLimitSlot(path, operation);

      logDicotechApi("request", operation, {
        path,
        attempt: attempt + 1,
        rateLimitOp,
        body: sanitizeDicotechLogPayload(requestBody),
      });

      const response = await clientDico.post<T>(path, requestBody);
      console.log(`[Dicotech API] Response for ${path}:`, JSON.stringify(response.data, null, 2));
      const payload = (response.data as { response?: Record<string, unknown> })
        ?.response;

      logDicotechApi("response", operation, {
        path,
        httpStatus: response.status,
        responseCode: payload?.response_code,
        result: payload?.result,
        data: sanitizeDicotechLogPayload(response.data),
      });

      if (payload?.response_code === 214 || payload?.result === false) {
        const code = Number(payload.response_code);
        if (code === 214) {
          const retryAfter =
            parseRetryAfterSeconds(response.headers) ?? 5;
          if (attempt < maxRetries) {
            await sleep(retryAfter * 1000);
            continue;
          }
          throw new DicotechApiError(
            String(
              payload.message ||
                "Rate limit exceeded. Please slow down your requests.",
            ),
            { responseCode: 214, retryAfterSeconds: retryAfter },
          );
        }

        if (code === 207) {
          throw new DicotechApiError(String(payload.message), {
            responseCode: 207,
          });
        }
      }

      return response.data;
    } catch (error) {
      lastError = error;

      logDicotechApi("error", operation, {
        path,
        attempt: attempt + 1,
        error:
          error instanceof Error
            ? error.message
            : sanitizeDicotechLogPayload(error),
      });

      if (error instanceof DicotechApiError) {
        if (
          error.responseCode === 214 &&
          attempt < maxRetries &&
          error.retryAfterSeconds
        ) {
          await sleep(error.retryAfterSeconds * 1000);
          continue;
        }
        throw error;
      }

      if (axios.isAxiosError(error)) {
        const payload = error.response?.data?.response;
        const code = Number(payload?.response_code);

        if (code === 214 && attempt < maxRetries) {
          const retryAfter =
            parseRetryAfterSeconds(error.response?.headers) ?? 5;
          await sleep(retryAfter * 1000);
          continue;
        }
      }

      throw new DicotechApiError(formatDicotechHttpError(error), buildDicotechErrorOptions(error));
    }
  }

  throw new DicotechApiError(formatDicotechHttpError(lastError));
}

function buildDicotechErrorOptions(error: unknown): {
  responseCode?: number;
  httpStatus?: number;
  retryAfterSeconds?: number;
} | undefined {
  if (!axios.isAxiosError(error)) {
    return undefined;
  }

  const options: {
    responseCode?: number;
    httpStatus?: number;
    retryAfterSeconds?: number;
  } = {};

  if (error.response?.status !== undefined) {
    options.httpStatus = error.response.status;
  }

  const responseCode = Number(error.response?.data?.response?.response_code);
  if (Number.isFinite(responseCode)) {
    options.responseCode = responseCode;
  }

  const retryAfterSeconds = parseRetryAfterSeconds(error.response?.headers);
  if (retryAfterSeconds !== undefined) {
    options.retryAfterSeconds = retryAfterSeconds;
  }

  return Object.keys(options).length > 0 ? options : undefined;
}

/** Consulta existencia en lotes de hasta 50 (guía Zegucom). */
export async function postDicotechGetProductBatched(
  items: Array<{ code: string; store: number }>,
  extra?: Record<string, unknown>,
): Promise<Array<{ code: string; store: number; row: unknown }>> {
  const results: Array<{ code: string; store: number; row: unknown }> = [];

  for (let i = 0; i < items.length; i += DICOTECH_GET_PRODUCT_BATCH_SIZE) {
    const batch = items.slice(i, i + DICOTECH_GET_PRODUCT_BATCH_SIZE);
    const data = await postDicotechService<{ response?: Record<string, unknown> }>(
      "/services/get-product",
      {
        ignore_message: true,
        items: batch,
        ...extra,
      },
      { operation: "get-product" },
    );

    const payload = data?.response;
    if (!payload?.result) {
      const responseCode = Number(payload?.response_code);
      throw new DicotechApiError(
        String(payload?.message || "No se pudo consultar existencia Dicotech."),
        Number.isFinite(responseCode) ? { responseCode } : undefined,
      );
    }

    const rows = Array.isArray(payload.data) ? payload.data : [payload.data];

    for (let index = 0; index < rows.length; index++) {
      const requestItem = batch[index];
      if (!requestItem) continue;
      results.push({
        code: requestItem.code,
        store: requestItem.store,
        row: rows[index],
      });
    }
  }

  return results;
}
