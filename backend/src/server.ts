import "dotenv/config";
import cors from "cors";
import express, { type Request, type Response } from "express";
import { randomUUID } from "node:crypto";
import { GoogleGenAI } from "@google/genai";
import { normalizeAuditUser, UNKNOWN_AUDIT_USER } from "./audit-user.js";
import { db, queryDb } from "./database.js";
import { validateReadOnlySelect } from "./query-security.js";
import {
  executeReadOnlySql,
  SensitiveColumnExpressionError,
  validatePreparedReadOnlySql,
} from "./query-execution.js";
import {
  findDeterministicClarification,
  parseGeneratedQuery,
  type GeneratedQuery,
} from "./query-response.js";
import { openApiDocument } from "./openapi.js";

const app = express();
const port = Number(process.env.PORT ?? 3001);
const ai = process.env.GEMINI_API_KEY
  ? new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY })
  : null;

app.use(
  cors({
    origin: ["http://localhost:3000", "http://127.0.0.1:3000"],
    allowedHeaders: ["Content-Type", "x-usuario-nome"],
  }),
);
app.use((req, res, next) => {
  const requestId = randomUUID();
  const startedAt = Date.now();
  res.setHeader("X-Request-Id", requestId);
  res.on("finish", () => {
    console.log(JSON.stringify({
      level: res.statusCode >= 500 ? "error" : "info",
      timestamp: new Date().toISOString(),
      request_id: requestId,
      method: req.method,
      path: req.path,
      status_code: res.statusCode,
      duration_ms: Date.now() - startedAt,
    }));
  });
  next();
});
app.use(express.json({ limit: "16kb" }));

const schemaDescription = `
Tabelas disponíveis:
TB_CLIENTES(id_cliente INTEGER, nm_razao TEXT, regiao TEXT, nr_cpf TEXT)
TB_PRODUTOS(id_produto INTEGER, nome_produto TEXT, categoria TEXT,
  preco_unitario REAL, estoque INTEGER)
TB_PEDIDOS(id_pedido INTEGER, id_cliente INTEGER, dt_pedido TEXT,
  vl_bruto REAL, vl_liquido REAL, status TEXT)
Relacionamento: TB_PEDIDOS.id_cliente referencia TB_CLIENTES.id_cliente.
As datas estão no formato YYYY-MM-DD. Os valores monetários estão em reais.
`;

const queryPrompt = (pergunta: string) => `
Você converte perguntas em português em consultas SQLite somente leitura para uma base comercial.
Responda exclusivamente com um objeto JSON válido contendo as propriedades:
{"sql":"...","explicacao":"...","fora_escopo":false,"esclarecimento":null}

Regras:
- Use apenas as tabelas/colunas listadas. Gere somente uma instrução SELECT.
- Nunca gere escrita, alteração de esquema, comentários SQL ou múltiplas instruções.
- Se a pergunta não puder ser respondida pelas tabelas, use sql="" e fora_escopo=true.
- Se houver duas ou mais interpretações comerciais plausíveis que mudem a coluna, métrica, status ou período, não escolha por conta própria: use sql="", fora_escopo=false e esclarecimento={"pergunta":"...","opcoes":["...","..."]}.
- Em uma resposta que peça esclarecimento, sempre inclua de 2 a 5 opções concretas e não gere SQL.
- Exemplo: "valor das vendas" sem dizer bruto ou líquido exige perguntar se deve usar vl_bruto ou vl_liquido.
- "Pedidos" sem status/período só exige esclarecimento quando o contexto indicar leituras plausíveis diferentes; não invente filtros.
- Se a pergunta for clara, use esclarecimento=null.
- Não selecione nr_cpf; é dado pessoal e não é necessário para responder consultas comerciais.
- Escreva a explicação em português brasileiro, sem inventar resultados.

${schemaDescription}
Pergunta: ${pergunta}
`;

function saveHistory(
  pergunta: string,
  sql: string,
  explicacao: string,
  tempoMs: number,
  status: string,
  usuario = UNKNOWN_AUDIT_USER,
) {
  return db
    .prepare(`
      INSERT INTO HISTORICO_CONSULTA
        (pergunta_nl, sql_gerado, explicacao_pt, tempo_ms, status, usuario)
      VALUES (?, ?, ?, ?, ?, ?)
    `)
    .run(pergunta, sql, explicacao, tempoMs, status, usuario);
}

function getRequestAuditUser(req: Request): string {
  const headerUser = normalizeAuditUser(req.get("x-usuario-nome"));
  return headerUser !== UNKNOWN_AUDIT_USER
    ? headerUser
    : normalizeAuditUser(req.body?.usuario);
}

app.get("/api/health", (_req, res) => {
  res.json({ status: "ok" });
});
app.get("/api/openapi.json", (_req, res) => {
  res.json(openApiDocument);
});
app.get("/api/schema", (_req, res) => {
  const tables = queryDb
    .prepare(
      `SELECT name FROM sqlite_master
       WHERE type = 'table' AND name NOT LIKE 'sqlite_%'
       ORDER BY name`,
    )
    .all() as Array<{ name: string }>;

  const schema = tables.map(({ name }) => {
    const quotedName = `"${name.replace(/"/g, '""')}"`;
    const columns = queryDb.pragma(`table_info(${quotedName})`) as Array<{
      name: string;
      type: string;
      pk: number;
    }>;
    const foreignKeys = queryDb.pragma(`foreign_key_list(${quotedName})`) as Array<{
      from: string;
      table: string;
      to: string;
    }>;

    return {
      name,
      columns: columns.map((column) => {
        const foreignKey = foreignKeys.find((key) => key.from === column.name);
        return {
          name: column.name,
          type: column.type,
          key: column.pk ? "PK" : foreignKey ? "FK" : "",
          reference: foreignKey ? `${foreignKey.table}.${foreignKey.to}` : "",
          protected: column.name.toLocaleLowerCase("en-US") === "nr_cpf",
        };
      }),
    };
  });

  res.json(schema);
});

app.post("/api/consultar", async (req: Request, res: Response) => {
  const pergunta =
    typeof req.body?.pergunta === "string" ? req.body.pergunta.trim() : "";
  if (!pergunta || pergunta.length > 500) {
    res.status(400).json({
      erro: "Informe uma pergunta com até 500 caracteres.",
    });
    return;
  }
  const usuario = getRequestAuditUser(req);
  const startedAt = Date.now();
  const deterministicClarification = findDeterministicClarification(pergunta);
  if (deterministicClarification) {
    const explanation = deterministicClarification.pergunta;
    const historyRecord = saveHistory(
      pergunta,
      "",
      explanation,
      Date.now() - startedAt,
      "esclarecimento",
      usuario,
    );
    res.json({
      sql: "",
      explicacao: explanation,
      dados: [],
      tempo_ms: Date.now() - startedAt,
      historico_id: Number(historyRecord.lastInsertRowid),
      esclarecimento: deterministicClarification,
    });
    return;
  }

  if (!ai) {
    const historyRecord = saveHistory(
      pergunta,
      "",
      "Provedor de IA não configurado.",
      Date.now() - startedAt,
      "erro",
      usuario,
    );
    res.status(503).json({
      erro: "GEMINI_API_KEY não configurada. Defina a chave no arquivo backend/.env.",
      historico_id: Number(historyRecord.lastInsertRowid),
    });
    return;
  }

  let generated: GeneratedQuery;
  try {
    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash-lite",
      contents: queryPrompt(pergunta),
      config: { responseMimeType: "application/json" },
    });
    const responseText = response.text;
    if (!responseText) throw new Error("O Gemini retornou uma resposta vazia.");
    generated = parseGeneratedQuery(responseText);
  } catch (error) {
    const elapsed = Date.now() - startedAt;
    const detail =
      error instanceof Error ? error.message : "Erro desconhecido ao consultar o Gemini.";
    const historyRecord = saveHistory(
      pergunta,
      "",
      "A IA está indisponível no momento. Tente novamente mais tarde.",
      elapsed,
      "erro",
      usuario,
    );
    console.error("Falha ao gerar consulta com Gemini:", detail);
    res.status(502).json({
      erro: "Não foi possível gerar a consulta com a IA.",
      historico_id: Number(historyRecord.lastInsertRowid),
    });
    return;
  }

  const generationTime = Date.now() - startedAt;
  if (generated.esclarecimento) {
    const explanation = generated.esclarecimento.pergunta;
    const historyRecord = saveHistory(
      pergunta,
      "",
      explanation,
      generationTime,
      "esclarecimento",
      usuario,
    );
    res.json({
      sql: "",
      explicacao: explanation,
      dados: [],
      tempo_ms: generationTime,
      historico_id: Number(historyRecord.lastInsertRowid),
      esclarecimento: generated.esclarecimento,
    });
    return;
  }

  if (generated.fora_escopo) {
    const explanation =
      generated.explicacao || "A pergunta está fora do escopo das tabelas disponíveis.";
    const historyRecord = saveHistory(
      pergunta,
      generated.sql,
      explanation,
      generationTime,
      "fora_escopo",
      usuario,
    );
    res.json({
      sql: generated.sql,
      explicacao: explanation,
      dados: [],
      tempo_ms: generationTime,
      historico_id: Number(historyRecord.lastInsertRowid),
    });
    return;
  }

  if (!validateReadOnlySelect(generated.sql)) {
    const explanation =
      "A consulta foi bloqueada porque não passou pela validação de segurança.";
    const historyRecord = saveHistory(
      pergunta,
      generated.sql,
      explanation,
      generationTime,
      "bloqueada",
      usuario,
    );
    res.status(400).json({
      erro: explanation,
      sql: generated.sql,
      explicacao: explanation,
      dados: [],
      tempo_ms: generationTime,
      historico_id: Number(historyRecord.lastInsertRowid),
    });
    return;
  }

  try {
    const execution = executeReadOnlySql(queryDb, generated.sql);
    const elapsed = Date.now() - startedAt;
    const historyRecord = saveHistory(
      pergunta,
      execution.sql,
      generated.explicacao,
      elapsed,
      "sucesso",
      usuario,
    );
    res.json({
      sql: execution.sql,
      explicacao: generated.explicacao,
      dados: execution.rows,
      tempo_ms: elapsed,
      limite_aplicado: execution.limitApplied,
      historico_id: Number(historyRecord.lastInsertRowid),
    });
  } catch (error) {
    const elapsed = Date.now() - startedAt;
    const detail =
      error instanceof Error ? error.message : "Erro desconhecido ao executar a consulta.";
    const cpfExpressionBlocked = error instanceof SensitiveColumnExpressionError;
    const historyRecord = saveHistory(
      pergunta,
      generated.sql,
      "A consulta não pôde ser executada. Revise a pergunta e tente novamente.",
      elapsed,
      cpfExpressionBlocked ? "bloqueada" : "erro",
      usuario,
    );
    console.error("Falha ao executar SQL gerado:", detail);
    res.status(400).json({
      erro: "A consulta gerada não pôde ser executada.",
      historico_id: Number(historyRecord.lastInsertRowid),
    });
  }
});

app.post("/api/consultar/sql", (req: Request, res: Response) => {
  const sql = typeof req.body?.sql === "string" ? req.body.sql.trim() : "";
  const question =
    typeof req.body?.pergunta === "string" ? req.body.pergunta.trim() : "Execução manual SQL";
  if (!sql || sql.length > 5000 || question.length > 500) {
    res.status(400).json({
      erro: "Informe um SELECT com até 5.000 caracteres e uma pergunta de até 500 caracteres.",
    });
    return;
  }

  const usuario = getRequestAuditUser(req);
  const startedAt = Date.now();
  if (!validateReadOnlySelect(sql)) {
    const explanation = "SQL bloqueado: somente SELECT nas tabelas corporativas é permitido.";
    const historyRecord = saveHistory(
      question || "Execução manual SQL",
      sql,
      explanation,
      Date.now() - startedAt,
      "bloqueada",
      usuario,
    );
    res.status(400).json({
      erro: explanation,
      status: "bloqueada",
      sql,
      explicacao: explanation,
      dados: [],
      tempo_ms: Date.now() - startedAt,
      historico_id: Number(historyRecord.lastInsertRowid),
    });
    return;
  }

  try {
    const execution = executeReadOnlySql(queryDb, sql);
    const elapsed = Date.now() - startedAt;
    const explanation = "SQL editado manualmente e validado antes da execução.";
    const historyRecord = saveHistory(
      question || "Execução manual SQL",
      execution.sql,
      explanation,
      elapsed,
      "sucesso",
      usuario,
    );
    res.json({
      sql: execution.sql,
      explicacao: explanation,
      dados: execution.rows,
      tempo_ms: elapsed,
      limite_aplicado: execution.limitApplied,
      historico_id: Number(historyRecord.lastInsertRowid),
    });
  } catch (error) {
    const elapsed = Date.now() - startedAt;
    const cpfExpressionBlocked = error instanceof SensitiveColumnExpressionError;
    const explanation = cpfExpressionBlocked
      ? "SQL bloqueado: expressões derivadas de nr_cpf não são permitidas."
      : "A consulta SQL não pôde ser preparada ou executada.";
    const historyRecord = saveHistory(
      question || "Execução manual SQL",
      sql,
      explanation,
      elapsed,
      cpfExpressionBlocked ? "bloqueada" : "erro",
      usuario,
    );
    console.error(
      "Falha ao executar SQL manual:",
      error instanceof Error ? error.message : "Erro desconhecido.",
    );
    res.status(400).json({
      erro: explanation,
      status: cpfExpressionBlocked ? "bloqueada" : "erro",
      sql,
      explicacao: explanation,
      dados: [],
      tempo_ms: elapsed,
      historico_id: Number(historyRecord.lastInsertRowid),
    });
  }
});

app.get("/api/historico", (req, res) => {
  const search = typeof req.query.pergunta === "string" ? req.query.pergunta.trim() : "";
  const from = typeof req.query.de === "string" ? req.query.de : "";
  const to = typeof req.query.ate === "string" ? req.query.ate : "";
  if (
    (from && !/^\d{4}-\d{2}-\d{2}$/.test(from)) ||
    (to && !/^\d{4}-\d{2}-\d{2}$/.test(to))
  ) {
    res.status(400).json({ erro: "Informe as datas no formato AAAA-MM-DD." });
    return;
  }
  const filters: string[] = ["datetime(h.criado_em) >= datetime('now', '-90 days')"];
  const parameters: Record<string, string> = {};
  if (search) {
    filters.push("h.pergunta_nl LIKE @search");
    parameters.search = `%${search.slice(0, 200)}%`;
  }
  if (from) {
    filters.push("date(h.criado_em) >= @from");
    parameters.from = from;
  }
  if (to) {
    filters.push("date(h.criado_em) <= @to");
    parameters.to = to;
  }
  const historico = db
    .prepare(
      `SELECT h.id, h.pergunta_nl, h.sql_gerado, h.explicacao_pt, h.tempo_ms, h.status, h.usuario, h.criado_em,
              a.util AS avaliacao_util, a.comentario AS avaliacao_comentario
       FROM HISTORICO_CONSULTA h
       LEFT JOIN AVALIACAO_RESPOSTA a ON a.id_historico = h.id
       WHERE ${filters.join(" AND ")}
       ORDER BY h.id DESC LIMIT 1000`,
    )
    .all(parameters);
  res.json(historico);
});

app.post("/api/historico/:id/avaliacao", (req, res) => {
  const id = Number(req.params.id);
  const { util, comentario } = req.body ?? {};
  const comment = typeof comentario === "string" ? comentario.trim() : "";
  if (
    !Number.isInteger(id) ||
    id < 1 ||
    typeof util !== "boolean" ||
    (comentario !== undefined && typeof comentario !== "string") ||
    comment.length > 300
  ) {
    res.status(400).json({
      erro: "Avaliação válida e comentário de até 300 caracteres são obrigatórios.",
    });
    return;
  }
  const historyExists = db
    .prepare("SELECT 1 FROM HISTORICO_CONSULTA WHERE id = ?")
    .get(id);
  if (!historyExists) {
    res.status(404).json({ erro: "Consulta do histórico não encontrada." });
    return;
  }
  db.prepare(`
    INSERT INTO AVALIACAO_RESPOSTA (id_historico, util, comentario)
    VALUES (@id, @util, @comentario)
    ON CONFLICT(id_historico) DO UPDATE SET
      util = excluded.util,
      comentario = excluded.comentario,
      criado_em = CURRENT_TIMESTAMP
  `).run({ id, util: Number(util), comentario: comment });
  res.status(204).end();
});

app.get("/api/favoritas", (_req, res) => {
  const favoritas = db
    .prepare(
      `SELECT id, titulo, pergunta_nl, sql_gerado, criado_em
       FROM CONSULTA_FAVORITA ORDER BY id DESC`,
    )
    .all();
  res.json(favoritas);
});

app.post("/api/favoritas", (req, res) => {
  const { titulo, pergunta_nl, sql_gerado } = req.body ?? {};
  if (
    typeof titulo !== "string" ||
    !titulo.trim() ||
    typeof pergunta_nl !== "string" ||
    !pergunta_nl.trim() ||
    typeof sql_gerado !== "string" ||
    !validateReadOnlySelect(sql_gerado)
  ) {
    res.status(400).json({ erro: "Título, pergunta e SQL SELECT válidos são obrigatórios." });
    return;
  }
  try {
    validatePreparedReadOnlySql(queryDb, sql_gerado);
  } catch {
    res.status(400).json({ erro: "O SQL não é válido para execução somente leitura." });
    return;
  }
  const result = db
    .prepare(
      `INSERT INTO CONSULTA_FAVORITA (titulo, pergunta_nl, sql_gerado)
       VALUES (?, ?, ?)`,
    )
    .run(titulo.trim().slice(0, 120), pergunta_nl.trim().slice(0, 500), sql_gerado.trim());
  res.status(201).json(
    db
      .prepare(
        `SELECT id, titulo, pergunta_nl, sql_gerado, criado_em
         FROM CONSULTA_FAVORITA WHERE id = ?`,
      )
      .get(result.lastInsertRowid),
  );
});

app.put("/api/favoritas/:id", (req, res) => {
  const id = Number(req.params.id);
  const titulo = typeof req.body?.titulo === "string" ? req.body.titulo.trim() : "";
  if (!Number.isInteger(id) || id < 1 || !titulo) {
    res.status(400).json({ erro: "ID e título válido são obrigatórios." });
    return;
  }
  const result = db
    .prepare("UPDATE CONSULTA_FAVORITA SET titulo = ? WHERE id = ?")
    .run(titulo.slice(0, 120), id);
  if (!result.changes) {
    res.status(404).json({ erro: "Consulta favorita não encontrada." });
    return;
  }
  res.json(
    db
      .prepare(
        `SELECT id, titulo, pergunta_nl, sql_gerado, criado_em
         FROM CONSULTA_FAVORITA WHERE id = ?`,
      )
      .get(id),
  );
});

app.delete("/api/favoritas/:id", (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) {
    res.status(400).json({ erro: "ID inválido." });
    return;
  }
  const result = db.prepare("DELETE FROM CONSULTA_FAVORITA WHERE id = ?").run(id);
  if (!result.changes) {
    res.status(404).json({ erro: "Consulta favorita não encontrada." });
    return;
  }
  res.status(204).end();
});

app.use((error: unknown, _req: Request, res: Response, _next: express.NextFunction) => {
  if (
    typeof error === "object" &&
    error !== null &&
    "type" in error &&
    error.type === "entity.parse.failed"
  ) {
    res.status(400).json({ erro: "O corpo da requisição não contém JSON válido." });
    return;
  }
  console.error(JSON.stringify({
    level: "error",
    timestamp: new Date().toISOString(),
    event: "unhandled_api_error",
  }));
  res.status(500).json({ erro: "Erro interno do servidor." });
});

app.listen(port, () => {
  console.log(`API assistente-nlsql disponível em http://localhost:${port}`);
});
