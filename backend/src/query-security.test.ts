import assert from "node:assert/strict";
import test from "node:test";
import Database from "better-sqlite3";
import { applyResultLimit, validateReadOnlySelect } from "./query-security.js";

test("accepts SELECT statements limited to corporate tables", () => {
  assert.equal(
    validateReadOnlySelect(
      "SELECT c.regiao, COUNT(p.id_pedido) FROM TB_CLIENTES c JOIN TB_PEDIDOS p ON p.id_cliente = c.id_cliente GROUP BY c.regiao",
    ),
    true,
  );
  assert.equal(validateReadOnlySelect("SELECT 'DROP TABLE' AS aviso FROM TB_PRODUTOS"), true);
  assert.equal(validateReadOnlySelect("SELECT 1"), true);
  assert.equal(
    validateReadOnlySelect(
      "SELECT * FROM (SELECT id_produto, nome_produto FROM TB_PRODUTOS ORDER BY id_produto LIMIT 5) AS _nlsql_result LIMIT 1000",
    ),
    true,
  );
});

test("rejects writes, comments, multiple statements, and non-corporate tables", () => {
  for (const sql of [
    "DELETE FROM TB_CLIENTES",
    "SELECT * FROM TB_CLIENTES; DELETE FROM TB_CLIENTES",
    "SELECT * FROM HISTORICO_CONSULTA",
    "SELECT COUNT(*) FROM sqlite_master",
    "SELECT * FROM TB_CLIENTES -- bypass",
    "SELECT * FROM TB_CLIENTES /* hidden */",
    "SELECT * FROM TB_CLIENTES, HISTORICO_CONSULTA",
    "SELECT * FROM (SELECT * FROM TB_CLIENTES, TB_PEDIDOS) AS _nlsql_result",
    'SELECT * FROM TB_CLIENTES AS "GROUP", TB_PEDIDOS',
  ]) {
    assert.equal(validateReadOnlySelect(sql), false, sql);
  }
});

test("wraps a valid query with the 1000-row limit", () => {
  assert.equal(
    applyResultLimit("SELECT id_produto FROM TB_PRODUTOS;"),
    "SELECT * FROM (SELECT id_produto FROM TB_PRODUTOS) AS _nlsql_result LIMIT 1000",
  );
});

test("never returns more than 1000 rows from the wrapped query", () => {
  const db = new Database(":memory:");
  try {
    db.exec("CREATE TABLE TB_PRODUTOS (id INTEGER PRIMARY KEY)");
    const insert = db.prepare("INSERT INTO TB_PRODUTOS (id) VALUES (?)");
    const seed = db.transaction(() => {
      for (let id = 1; id <= 1005; id += 1) insert.run(id);
    });
    seed();

    const rows = db
      .prepare(applyResultLimit("SELECT id FROM TB_PRODUTOS"))
      .all();
    assert.equal(rows.length, 1000);
  } finally {
    db.close();
  }
});
