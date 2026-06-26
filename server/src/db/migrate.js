import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { db } from "./connection.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const migrationsDir = path.join(__dirname, "migrations");

function ensureMigrationsTable() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS migrations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      applied_at TEXT NOT NULL
    );
  `);
}

function getAppliedMigrationNames() {
  const rows = db.prepare("SELECT name FROM migrations ORDER BY name ASC").all();
  return new Set(rows.map((row) => row.name));
}

function applyMigrationFile(fileName) {
  const migrationPath = path.join(migrationsDir, fileName);
  const sql = fs.readFileSync(migrationPath, "utf-8");
  const nowIso = new Date().toISOString();

  const transaction = db.transaction(() => {
    db.exec(sql);
    db.prepare("INSERT INTO migrations (name, applied_at) VALUES (?, ?)").run(fileName, nowIso);
  });

  transaction();
}

export function runMigrations() {
  ensureMigrationsTable();
  const applied = getAppliedMigrationNames();
  const files = fs
    .readdirSync(migrationsDir)
    .filter((name) => name.endsWith(".sql"))
    .sort((a, b) => a.localeCompare(b));

  for (const file of files) {
    if (applied.has(file)) {
      continue;
    }
    applyMigrationFile(file);
  }

  return files.length;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  runMigrations();
  console.log("Migrations completed.");
}
