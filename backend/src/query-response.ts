export type QueryClarification = {
  pergunta: string;
  opcoes: string[];
};

export type GeneratedQuery = {
  sql: string;
  explicacao: string;
  fora_escopo: boolean;
  esclarecimento: QueryClarification | null;
};

export function parseGeneratedQuery(responseText: string): GeneratedQuery {
  const parsed: unknown = JSON.parse(responseText);
  if (
    typeof parsed !== "object" ||
    parsed === null ||
    !("sql" in parsed) ||
    !("explicacao" in parsed) ||
    !("fora_escopo" in parsed) ||
    typeof parsed.sql !== "string" ||
    typeof parsed.explicacao !== "string" ||
    typeof parsed.fora_escopo !== "boolean"
  ) {
    throw new Error("O Gemini retornou um JSON fora do formato esperado.");
  }

  let esclarecimento: QueryClarification | null = null;
  if ("esclarecimento" in parsed && parsed.esclarecimento != null) {
    const candidate = parsed.esclarecimento;
    if (
      typeof candidate !== "object" ||
      candidate === null ||
      !("pergunta" in candidate) ||
      !("opcoes" in candidate) ||
      typeof candidate.pergunta !== "string" ||
      !candidate.pergunta.trim() ||
      candidate.pergunta.length > 300 ||
      !Array.isArray(candidate.opcoes) ||
      candidate.opcoes.length < 2 ||
      candidate.opcoes.length > 5 ||
      !candidate.opcoes.every(
        (option) => typeof option === "string" && option.trim().length > 0 && option.length <= 200,
      )
    ) {
      throw new Error("O Gemini retornou opções de esclarecimento inválidas.");
    }
    if (parsed.sql.trim() || parsed.fora_escopo) {
      throw new Error("Uma pergunta ambígua não pode incluir SQL ou estar fora do escopo.");
    }
    esclarecimento = {
      pergunta: candidate.pergunta.trim(),
      opcoes: candidate.opcoes.map((option) => option.trim()),
    };
  }

  return {
    sql: parsed.sql.trim(),
    explicacao: parsed.explicacao.trim(),
    fora_escopo: parsed.fora_escopo,
    esclarecimento,
  };
}

export function findDeterministicClarification(
  question: string,
): QueryClarification | null {
  const normalized = question
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  const asksForSalesValue = /\bvalor(?:\s+total)?\s+(?:das|de)\s+vendas?\b/.test(normalized);
  const specifiesAmount = /\b(brut[oa]s?|liquid[oa]s?|liquidas?)\b/.test(normalized);

  if (!asksForSalesValue || specifiesAmount) return null;

  return {
    pergunta: "Você quer considerar o valor bruto ou o valor líquido das vendas?",
    opcoes: [
      "Use o valor bruto dos pedidos (vl_bruto).",
      "Use o valor líquido dos pedidos (vl_liquido).",
    ],
  };
}
