import Redis from "ioredis";

declare global {
  var __redisClient: Redis | undefined;
}

export function getRedis(): Redis {
  if (global.__redisClient) return global.__redisClient;

  const url = process.env.REDIS_URL;
  if (!url) throw new Error("REDIS_URL is required");

  const client = new Redis(url, {
    maxRetriesPerRequest: 2,
    enableReadyCheck: true,
  });

  client.on("error", (err) => {
    console.error("[redis] connection error:", err.message);
  });

  if (process.env.NODE_ENV !== "production") {
    global.__redisClient = client;
  }

  return client;
}
