import assert from "node:assert/strict";
import test from "node:test";
import Database from "better-sqlite3";
import { executeReadOnlySql } from "./query-execution.js";

test("validates columns when preparing and masks direct and aliased CPF results", () => {
  const database = new Database(":memory:");
  try {
    database.exec(`
      CREATE TABLE TB_CLIENTES (id_cliente INTEGER, nm_razao TEXT, nr_cpf TEXT);
      INSERT INTO TB_CLIENTES VALUES (1, 'Cliente de teste', '12345678901');
    `);

    const direct = executeReadOnlySql(database, "SELECT nr_cpf FROM TB_CLIENTES");
    const aliased = executeReadOnlySql(database, "SELECT nr_cpf AS documento FROM TB_CLIENTES");
    const wrapped = executeReadOnlySql(
      database,
      "SELECT * FROM (SELECT nr_cpf AS documento FROM TB_CLIENTES) AS _nlsql_result LIMIT 1000",
    );
    assert.equal(direct.rows[0].nr_cpf, "***.***.***-01");
    assert.equal(aliased.rows[0].documento, "***.***.***-01");
    assert.equal(wrapped.rows[0].documento, "***.***.***-01");
    assert.throws(
      () => executeReadOnlySql(database, "SELECT substr(nr_cpf, 1, 3) AS documento FROM TB_CLIENTES"),
      /Expressões derivadas de nr_cpf/,
    );
    assert.throws(() =>
      executeReadOnlySql(database, "SELECT coluna_inexistente FROM TB_CLIENTES"),
    );
  } finally {
    database.close();
  }
});

test("applies the 1000-row cap before returning data", () => {
  const database = new Database(":memory:");
  try {
    database.exec("CREATE TABLE TB_PRODUTOS (id INTEGER)");
    const insert = database.prepare("INSERT INTO TB_PRODUTOS VALUES (?)");
    const seed = database.transaction(() => {
      for (let id = 1; id <= 1001; id += 1) insert.run(id);
    });
    seed();

    const result = executeReadOnlySql(database, "SELECT id FROM TB_PRODUTOS");
    assert.equal(result.rows.length, 1000);
    assert.equal(result.limitApplied, true);
  } finally {
    database.close();
  }
});
