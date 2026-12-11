import { closeSync, mkdirSync, openSync } from "node:fs";
// Prisma's Windows migration engine expects the SQLite file to exist.
mkdirSync(new URL("../prisma/", import.meta.url), { recursive: true });
closeSync(openSync(new URL("../prisma/dev.sqlite", import.meta.url), "a"));
