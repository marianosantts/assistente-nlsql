export const openApiDocument = {
  openapi: "3.0.3",
  info: {
    title: "Assistente NL-SQL API",
    version: "1.0.0",
    description: "API REST do assistente de consultas em linguagem natural.",
  },
  servers: [{ url: "http://localhost:3001" }],
  paths: {
    "/api/health": {
      get: {
        summary: "Verifica a disponibilidade da API",
        responses: { "200": { description: "API disponível." } },
      },
    },
    "/api/schema": {
      get: {
        summary: "Lista as tabelas e colunas do banco SQLite",
        description:
          "Retorna metadados lidos diretamente do catálogo SQLite, incluindo tipos, chaves, referências e marcação da coluna nr_cpf.",
        responses: {
          "200": { description: "Esquema atual do banco SQLite." },
        },
      },
    },
    "/api/consultar": {
      post: {
        summary: "Gera e executa uma consulta somente leitura",
        parameters: [
          {
            name: "x-usuario-nome",
            in: "header",
            description: "Nome para registro de auditoria local; não autentica nem autoriza.",
            schema: { type: "string", maxLength: 100 },
          },
        ],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["pergunta"],
                properties: { pergunta: { type: "string", maxLength: 500 } },
              },
            },
          },
        },
        responses: {
          "200": { description: "Consulta processada, dados retornados ou opções de esclarecimento." },
          "400": { description: "Pergunta inválida ou SQL bloqueado." },
          "502": { description: "Falha ao gerar a consulta com IA." },
          "503": { description: "Provedor de IA não configurado." },
        },
      },
    },
    "/api/consultar/sql": {
      post: {
        summary: "Valida e executa SQL manual somente leitura",
        description:
          "Aceita apenas SELECT nas tabelas corporativas, valida colunas ao preparar a instrução, mascara nr_cpf direto e bloqueia expressões de saída que possam derivar de CPF; limita a 1.000 linhas.",
        parameters: [
          {
            name: "x-usuario-nome",
            in: "header",
            description: "Nome para registro de auditoria local; não autentica nem autoriza.",
            schema: { type: "string", maxLength: 100 },
          },
        ],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["sql"],
                properties: {
                  sql: { type: "string", maxLength: 5000 },
                  pergunta: { type: "string", maxLength: 500 },
                },
              },
            },
          },
        },
        responses: {
          "200": { description: "SQL validado e dados retornados." },
          "400": { description: "SQL bloqueado, inválido ou com coluna inexistente." },
        },
      },
    },
    "/api/historico": {
      get: {
        summary: "Lista consultas dos últimos 90 dias",
        parameters: [
          { name: "pergunta", in: "query", schema: { type: "string" } },
          { name: "de", in: "query", schema: { type: "string", format: "date" } },
          { name: "ate", in: "query", schema: { type: "string", format: "date" } },
        ],
        responses: {
          "200": { description: "Histórico com usuário de auditoria e avaliações salvas." },
        },
      },
    },
    "/api/historico/{id}/avaliacao": {
      post: {
        summary: "Registra ou atualiza a avaliação de uma resposta",
        parameters: [
          { name: "id", in: "path", required: true, schema: { type: "integer" } },
        ],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["util"],
                properties: {
                  util: { type: "boolean" },
                  comentario: { type: "string", maxLength: 300 },
                },
              },
            },
          },
        },
        responses: {
          "204": { description: "Avaliação salva." },
          "400": { description: "Avaliação ou comentário inválido." },
          "404": { description: "Consulta não encontrada." },
        },
      },
    },
    "/api/favoritas": {
      get: { summary: "Lista consultas favoritas", responses: { "200": { description: "Lista de favoritas." } } },
      post: { summary: "Cria uma consulta favorita", responses: { "201": { description: "Favorita criada." } } },
    },
    "/api/favoritas/{id}": {
      put: { summary: "Renomeia uma consulta favorita", responses: { "200": { description: "Favorita atualizada." } } },
      delete: { summary: "Exclui uma consulta favorita", responses: { "204": { description: "Favorita excluída." } } },
    },
  },
} as const;
