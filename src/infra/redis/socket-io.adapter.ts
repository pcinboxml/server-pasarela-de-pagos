import type { Server } from "socket.io";
import { createAdapter } from "@socket.io/redis-adapter";
import Redis from "ioredis";

let pubClient: Redis | null = null;
let subClient: Redis | null = null;

/**
 * Conecta el Redis Adapter de Socket.IO para que io.emit / broadcast
 * lleguen a clientes conectados en cualquier instancia PM2.
 * Usa clientes dedicados SIN keyPrefix (los canales los gestiona Socket.IO).
 */
export async function attachSocketRedisAdapter(
  io: Server,
  logLabel = "pasarela",
): Promise<boolean> {
  const url = process.env.REDIS_URL?.trim();
  if (!url) {
    console.warn(
      `[socket-redis][${logLabel}] REDIS_URL no configurado; adapter en memoria (solo válido con 1 instancia)`,
    );
    return false;
  }

  try {
    pubClient = new Redis(url, {
      maxRetriesPerRequest: 2,
      enableReadyCheck: true,
      connectTimeout: 5_000,
      retryStrategy(times) {
        if (times > 20) return null;
        return Math.min(times * 200, 2_000);
      },
    });
    subClient = pubClient.duplicate();

    pubClient.on("error", (err) => {
      console.error(`[socket-redis][${logLabel}] pubClient: ${err.message}`);
    });
    subClient.on("error", (err) => {
      console.error(`[socket-redis][${logLabel}] subClient: ${err.message}`);
    });

    await Promise.all([pubClient.ping(), subClient.ping()]);

    io.adapter(createAdapter(pubClient, subClient));
    console.log(`[socket-redis][${logLabel}] Adapter Redis conectado`);
    return true;
  } catch (error) {
    console.error(
      `[socket-redis][${logLabel}] No se pudo conectar el adapter:`,
      error instanceof Error ? error.message : error,
    );
    await closeSocketRedisAdapter();
    return false;
  }
}

export async function closeSocketRedisAdapter(): Promise<void> {
  const clients = [pubClient, subClient].filter(Boolean) as Redis[];
  pubClient = null;
  subClient = null;
  await Promise.all(
    clients.map(async (client) => {
      try {
        await client.quit();
      } catch {
        client.disconnect();
      }
    }),
  );
}
