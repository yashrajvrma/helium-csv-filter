import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error("DATABASE_URL is not set. Add it to .env before starting the app.");
}

/**
 * In development the client lives on globalThis, so hot reloads reuse one
 * connection pool instead of opening a new one per edit. It is kept together
 * with the PrismaClient class that built it: `prisma generate` after a schema
 * change produces a new class, and a client built from the old one has no
 * models for the new tables (prisma.columnHeader is undefined). When the class
 * changes, the old client is dropped and a fresh one is built.
 */
const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
  prismaClass: typeof PrismaClient | undefined;
};

const cached =
  globalForPrisma.prismaClass === PrismaClient ? globalForPrisma.prisma : undefined;

if (!cached && globalForPrisma.prisma) {
  void globalForPrisma.prisma.$disconnect().catch(() => {});
}

export const prisma =
  cached ?? new PrismaClient({ adapter: new PrismaPg({ connectionString }) });

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
  globalForPrisma.prismaClass = PrismaClient;
}
