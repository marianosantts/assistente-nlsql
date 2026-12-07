import type Database from "better-sqlite3";
import { applyResultLimit } from "./query-security.js";

type QueryRow = Record<string, unknown>;

export class SensitiveColumnExpressionError extends Error {
  constructor() {
    super(
      "Expressões derivadas de nr_cpf não são permitidas para evitar exposição de dados pessoais.",
    );
    this.name = "SensitiveColumnExpressionError";
  }
}

function prepareReadOnlySql(database: Database.Database, sql: string): string[] {
  const statement = database.prepare(sql);
  const resultColumns = statement.columns();
  const referencesCpf = /\bnr_cpf\b/i.test(sql);
  if (referencesCpf && resultColumns.some((column) => !column.column)) {
    throw new SensitiveColumnExpressionError();
  }
  return resultColumns
    .filter((column) => column.column?.toLowerCase() === "nr_cpf")
    .map((column) => column.name);
}

export function validatePreparedReadOnlySql(database: Database.Database, sql: string): void {
  prepareReadOnlySql(database, sql);
}

export function executeReadOnlySql(database: Database.Database, sql: string) {
  const sensitiveColumnNames = prepareReadOnlySql(database, sql);
  const limitedSql = applyResultLimit(sql);
  const rows = database.prepare(limitedSql).all() as QueryRow[];
  const sensitiveNames = new Set(
    ["nr_cpf", ...sensitiveColumnNames].map((name) => name.toLowerCase()),
  );
  const safeRows = rows.map((row) =>
    Object.fromEntries(
      Object.entries(row).map(([name, value]) => {
        if (!sensitiveNames.has(name.toLowerCase()) || value == null) return [name, value];
        const digits = String(value).replace(/\D/g, "");
        return [name, digits.length >= 2 ? `***.***.***-${digits.slice(-2)}` : "***"];
      }),
    ),
  );

  return {
    sql: limitedSql,
    rows: safeRows,
    limitApplied: rows.length === 1000,
  };
}
