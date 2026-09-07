import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";

async function main() {
  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }),
  });

  const before = await prisma.installation.count();
  const { count } = await prisma.installation.deleteMany({});
  const after = await prisma.installation.count();

  console.log("before: " + before + ", deleted: " + count + ", after: " + after);
  await prisma.$disconnect();
}

main();
