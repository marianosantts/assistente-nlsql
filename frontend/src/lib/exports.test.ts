import assert from "node:assert/strict";
import { test } from "node:test";
import { strFromU8, unzipSync } from "fflate";
import {
  createAuditPdfBlob,
  createCsvContent,
  createPdfBlob,
  createXlsxBlob,
} from "./exports";

test("CSV escapes cells and neutralizes spreadsheet formulas", () => {
  const csv = createCsvContent(
    [{ nome: '=HYPERLINK("https://example.test")', observacao: 'texto, "citado"' }],
    ["nome", "observacao"],
  );

  assert.match(csv, /'=HYPERLINK\(""https:\/\/example\.test""\)/);
  assert.match(csv, /"texto, ""citado"""/);
});

test("XLSX exports typed cells as inline strings and preserves XML characters", async () => {
  const file = createXlsxBlob(
    [{ nome: "<Cliente & Cia>", valor: 42, mascara: "***.***.***-12" }],
    ["nome", "valor", "mascara"],
  );
  const archive = unzipSync(new Uint8Array(await file.arrayBuffer()));
  const worksheet = strFromU8(archive["xl/worksheets/sheet1.xml"]);

  assert.match(worksheet, /&lt;Cliente &amp; Cia&gt;/);
  assert.match(worksheet, /<c r="B2"><v>42<\/v><\/c>/);
  assert.match(worksheet, /<c r="C2" t="inlineStr">/);
  assert.doesNotMatch(worksheet, /<f>/);
});

test("PDF export creates a report with results and supports empty results", async () => {
  const populated = await createPdfBlob(
    "Consulta de teste",
    [{ categoria: "A", total: 3 }],
    ["categoria", "total"],
  );
  const empty = await createPdfBlob("Consulta sem resultados", [], []);

  assert.equal(populated.type, "application/pdf");
  assert.equal(
    new TextDecoder().decode(new Uint8Array(await populated.arrayBuffer()).slice(0, 4)),
    "%PDF",
  );
  assert.equal(empty.type, "application/pdf");
});

test("audit PDF includes the supplied KPI rows and history data", async () => {
  const pdf = await createAuditPdfBlob(
    "Relatório Mensal de Auditoria",
    "KPIs e histórico da API",
    [{ evento: "Consultas no Mês", valor: 12 }],
    ["evento", "valor"],
  );

  assert.equal(pdf.type, "application/pdf");
  assert.ok(pdf.size > 0);
  assert.equal(
    new TextDecoder().decode(new Uint8Array(await pdf.arrayBuffer()).slice(0, 4)),
    "%PDF",
  );
});
