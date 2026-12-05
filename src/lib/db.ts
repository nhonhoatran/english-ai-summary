// src/lib/db.ts
import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

function createClient(): PrismaClient {
  if (process.env.ENGLISH_SUMMARY_DESKTOP === "1") {
    // The utility process initializes its selected native client before loading Next.js.
    throw new Error("Desktop database must be initialized before loading the application.");
  }
  return new PrismaClient();
}

export const db = globalForPrisma.prisma ?? createClient();

if (process.env.NODE_ENV !== "production" || process.env.ENGLISH_SUMMARY_DESKTOP === "1") {
  globalForPrisma.prisma = db;
}
