import fs from "node:fs";
import path from "node:path";
import { databasePath, db, queryDb } from "./database.js";

const backupDirectory = path.resolve(
  process.cwd(),
  process.env.BACKUP_DIR ?? "./data/backups",
);
const backupName = `assistente-nlsql-${new Date()
  .toISOString()
  .replace(/[:.]/g, "-")}.db`;
const backupPath = path.join(backupDirectory, backupName);

async function createBackup() {
  try {
    fs.mkdirSync(backupDirectory, { recursive: true });
    await db.backup(backupPath);

    const backups = fs
      .readdirSync(backupDirectory)
      .filter((name) => name.startsWith("assistente-nlsql-") && name.endsWith(".db"))
      .sort((left, right) => right.localeCompare(left));
    for (const obsoleteBackup of backups.slice(7)) {
      fs.unlinkSync(path.join(backupDirectory, obsoleteBackup));
    }

    console.log(
      JSON.stringify({
        level: "info",
        timestamp: new Date().toISOString(),
        event: "database_backup_completed",
        source: databasePath,
        destination: backupPath,
        retained_backups: Math.min(backups.length, 7),
      }),
    );
  } catch (error) {
    console.error(
      JSON.stringify({
        level: "error",
        timestamp: new Date().toISOString(),
        event: "database_backup_failed",
        message: error instanceof Error ? error.message : "Erro desconhecido.",
      }),
    );
    process.exitCode = 1;
  } finally {
    queryDb.close();
    db.close();
  }
}

void createBackup();
