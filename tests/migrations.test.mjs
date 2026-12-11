import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
test("all Prisma migrations create the session, settings and inventory tables", () => {
  const db = new DatabaseSync(":memory:");
  try {
    for (const entry of fs.readdirSync("prisma/migrations", { withFileTypes: true }).filter(e => e.isDirectory() && e.name !== "20261211000000_postgresql_baseline").sort((a, b) => a.name.localeCompare(b.name))) db.exec(fs.readFileSync("prisma/migrations/" + entry.name + "/migration.sql", "utf8"));
    const names = db.prepare("SELECT name FROM sqlite_master WHERE type = ?").all("table").map(row => row.name);
    for (const name of ["Session", "GiftoraSettings", "InventoryJob"]) assert.ok(names.includes(name));
    db.prepare('INSERT INTO "GiftoraSettings" ("shop","config","updatedAt") VALUES (?,?,?)').run("demo.myshopify.com", "{}", new Date().toISOString());
    assert.throws(() => db.prepare('INSERT INTO "GiftoraSettings" ("shop","config","updatedAt") VALUES (?,?,?)').run("demo.myshopify.com", "{}", new Date().toISOString()));
  } finally { db.close(); }
});
