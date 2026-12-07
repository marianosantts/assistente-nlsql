import assert from "node:assert/strict";
import test from "node:test";
import {
  findDeterministicClarification,
  parseGeneratedQuery,
} from "./query-response.js";

test("accepts a well-formed clarification only when SQL is empty", () => {
  const response = parseGeneratedQuery(
    JSON.stringify({
      sql: "",
      explicacao: "Escolha qual valor deseja consultar.",
      fora_escopo: false,
      esclarecimento: {
        pergunta: "Qual valor das vendas?",
        opcoes: ["Valor bruto (vl_bruto)", "Valor líquido (vl_liquido)"],
      },
    }),
  );

  assert.equal(response.sql, "");
  assert.equal(response.esclarecimento?.opcoes.length, 2);
});

test("rejects malformed or executable clarification responses", () => {
  for (const payload of [
    { sql: "SELECT 1", explicacao: "", fora_escopo: false, esclarecimento: { pergunta: "Qual?", opcoes: ["A", "B"] } },
    { sql: "", explicacao: "", fora_escopo: false, esclarecimento: { pergunta: "Qual?", opcoes: ["A"] } },
  ]) {
    assert.throws(() => parseGeneratedQuery(JSON.stringify(payload)));
  }
});

test("asks which sales amount to use before generating SQL", () => {
  assert.equal(
    findDeterministicClarification("Qual foi o valor total das vendas?")?.opcoes.length,
    2,
  );
  assert.equal(
    findDeterministicClarification("Qual foi o valor líquido das vendas?"),
    null,
  );
});
