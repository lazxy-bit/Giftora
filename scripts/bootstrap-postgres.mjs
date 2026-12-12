import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { PrismaClient } from "@prisma/client";

for (const name of [".env.development.local", ".env.local", ".env"]) {
  try {
    process.loadEnvFile(fileURLToPath(new URL(`../${name}`, import.meta.url)));
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
  }
}

process.env.DATABASE_URL = process.env.DATABASE_URL_POOLED || process.env.POSTGRES_PRISMA_URL || process.env.DATABASE_URL || process.env.POSTGRES_URL || "";
process.env.DIRECT_URL = process.env.DIRECT_URL || process.env.PRISMA_DATABASE_URL || process.env.POSTGRES_URL_NON_POOLING || process.env.POSTGRES_URL || process.env.DATABASE_URL || "";

const legacyMigrations = [
  "20240530213853_create_session_table",
  "20261210000000_giftora",
];
const baselineMigration = "20261211000000_postgresql_baseline";
const prismaCli = fileURLToPath(new URL("../node_modules/prisma/build/index.js", import.meta.url));

if (!process.env.DATABASE_URL || !process.env.DIRECT_URL) {
  throw new Error("Set DATABASE_URL and DIRECT_URL in the project .env file (or shell environment) before preparing Giftora's PostgreSQL database. Use the rotated Prisma Postgres pooled URL for DATABASE_URL and direct URL for DIRECT_URL.");
}

for (const name of ["DATABASE_URL", "DIRECT_URL"]) {
  if (!/^postgres(?:ql)?:\/\//i.test(process.env[name].trim())) {
    throw new Error(`${name} must start with postgres:// or postgresql://. Remove any backslash before :// and paste the raw connection URL.`);
  }
}

const prisma = new PrismaClient();
function runPrisma(args) {
  execFileSync(process.execPath, [prismaCli, ...args], { stdio: "inherit", env: process.env });
}

try {
  const [{ migrationTable }] = await prisma.$queryRaw`SELECT to_regclass('public._prisma_migrations')::text AS "migrationTable"`;
  const recorded = migrationTable
    ? await prisma.$queryRaw`SELECT migration_name AS name FROM "_prisma_migrations"`
    : [];
  const names = new Set(recorded.map(row => row.name));
  const appTables = await prisma.$queryRaw`SELECT tablename AS name FROM pg_catalog.pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  const hasBaseline = names.has(baselineMigration);

  if (hasBaseline) {
    const expected = new Set(["Session", "GiftoraSettings", "InventoryJob"]);
    const existing = new Set(appTables.map(row => row.name));
    if ([...expected].some(name => !existing.has(name))) throw new Error("The PostgreSQL baseline is marked applied but Giftora tables are missing. Stopped without changing the database.");
  } else {
    const unknown = [...names].filter(name => !legacyMigrations.includes(name));
    if (unknown.length || appTables.length) throw new Error("This PostgreSQL database is not empty or has an unfamiliar migration history. Stopped without changing it; inspect the database before baselining.");
    for (const migration of legacyMigrations) {
      if (!names.has(migration)) runPrisma(["migrate", "resolve", "--applied", migration]);
    }
  }

  runPrisma(["migrate", "deploy"]);
} finally {
  await prisma.$disconnect();
}
