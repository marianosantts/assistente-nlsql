"use client";

import {
  Alert,
  AlertDescription,
  AlertDialog,
  AlertDialogBody,
  AlertDialogContent,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogOverlay,
  Badge,
  Box,
  Button,
  Card,
  CardBody,
  Checkbox,
  Divider,
  Flex,
  FormControl,
  FormLabel,
  Grid,
  GridItem,
  Heading,
  HStack,
  Icon,
  Input,
  Modal,
  ModalBody,
  ModalCloseButton,
  ModalContent,
  ModalFooter,
  ModalHeader,
  ModalOverlay,
  Spinner,
  Stack,
  Select,
  Table,
  TableContainer,
  Tbody,
  Td,
  Text,
  Textarea,
  Th,
  Thead,
  Tr,
  VStack,
  useDisclosure,
  useToast,
} from "@chakra-ui/react";
import type { FormEvent, ReactNode } from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  createAuditPdfBlob,
  createCsvContent,
  createPdfBlob,
  createXlsxBlob,
} from "@/lib/exports";
import { formatDateTimeInSaoPaulo, getSaoPauloMonthKey } from "@/lib/date-time";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001";
const CONSENT_STORAGE_KEY = "assistente-nlsql-lgpd-consent-v1";
const DEMO_USAGE_STORAGE_KEY = "assistente-nlsql-demo-queries-used";
const SESSION_USER_STORAGE_KEY = "assistente-nlsql-session-user-v1";
const DEMO_QUERY_LIMIT = 5;
type SessionProfile = "Administrador" | "Gestor" | "Usuário comum" | "Visitante";
type SessionUser = { name: string; email: string; profile: SessionProfile };
const SESSION_PROFILES: SessionProfile[] = [
  "Administrador",
  "Gestor",
  "Usuário comum",
  "Visitante",
];
function isSessionProfile(value: unknown): value is SessionProfile {
  return SESSION_PROFILES.some((profile) => profile === value);
}
const USER_PRESETS: Record<"mariano" | "joao", SessionUser> = {
  mariano: {
    name: "Mariano N. Santos",
    email: "mariano.santos@empresa.com.br",
    profile: "Administrador",
  },
  joao: {
    name: "João Victor",
    email: "joao.victor@empresa.com.br",
    profile: "Gestor",
  },
};
const DEFAULT_SESSION_USER = USER_PRESETS.mariano;

function readStoredSessionUser(value: string | null): SessionUser | null {
  if (!value) return null;
  try {
    const parsed: unknown = JSON.parse(value);
    if (
      typeof parsed === "object" &&
      parsed !== null &&
      "name" in parsed &&
      typeof parsed.name === "string" &&
      "email" in parsed &&
      typeof parsed.email === "string" &&
      "profile" in parsed &&
      isSessionProfile(parsed.profile)
    ) {
      return {
        name: parsed.name.slice(0, 100),
        email: parsed.email.slice(0, 160),
        profile: parsed.profile,
      };
    }
  } catch {
    return null;
  }
  return null;
}
const examples = [
  "Quais são os 5 produtos com maior preço?",
  "Quantos pedidos existem por status?",
  "Quais clientes são da região Sudeste?",
  "Qual é o valor total líquido dos pedidos entregues?",
  "Quais são os 10 produtos com menor estoque disponível?",
];

type SchemaColumn = {
  name: string;
  type: string;
  key: string;
  reference: string;
  protected?: boolean;
};

type SchemaTable = {
  name: string;
  columns: SchemaColumn[];
};

type ChartModel = {
  categoryColumn: string;
  numericColumn: string;
  rows: { label: string; value: number }[];
};

type ChartType = "bar" | "line" | "pie";

type Clarification = {
  pergunta: string;
  opcoes: string[];
};

type PageKey = "query" | "manage" | "connections" | "glossary" | "audit";
type GlossaryTerm = { term: string; expression: string; description: string };
const INITIAL_GLOSSARY_TERMS: GlossaryTerm[] = [
  {
    term: "Ticket Médio",
    expression: "SUM(vl_liquido) / NULLIF(COUNT(id_pedido), 0)",
    description: "Valor médio líquido por pedido registrado no período.",
  },
  {
    term: "Pedidos Entregues",
    expression: "SUM(vl_liquido) WHERE status = 'Entregue'",
    description: "Total faturado considerando apenas pedidos com status Entregue.",
  },
  {
    term: "Estoque Crítico",
    expression: "SELECT nome_produto, estoque FROM TB_PRODUTOS WHERE estoque < 20",
    description: "Produtos com saldo disponível abaixo de 20 unidades em estoque.",
  },
];
const ACCESS_MATRIX = [
  { table: "TB_PEDIDOS", visitor: "Base Exemplo", client: "Permitido", manager: "Permitido", admin: "Permitido" },
  { table: "TB_PRODUTOS", visitor: "Base Exemplo", client: "Permitido", manager: "Permitido", admin: "Permitido" },
  { table: "TB_CLIENTES", visitor: "Negado", client: "Negado", manager: "Permitido", admin: "Permitido" },
  { table: "TB_CLIENTES (Coluna nr_cpf)", visitor: "Negado", client: "Negado", manager: "Negado", admin: "Bloqueada" },
];

type QueryResult = {
  sql: string;
  explicacao: string;
  dados: Record<string, unknown>[];
  tempo_ms: number;
  historico_id?: number;
  limite_aplicado?: boolean;
  esclarecimento?: Clarification | null;
  source?: "natural" | "manual";
  state: "success" | "outside_scope" | "blocked" | "error" | "clarification";
};

type ApiQueryResult = Omit<QueryResult, "state" | "source"> & { erro?: string };

type HistoryItem = {
  id: number;
  pergunta_nl: string;
  sql_gerado: string;
  explicacao_pt: string;
  tempo_ms: number;
  status: string;
  usuario?: string;
  criado_em: string;
  avaliacao_util: number | null;
  avaliacao_comentario: string | null;
};

type Favorite = {
  id: number;
  titulo: string;
  pergunta_nl: string;
  sql_gerado: string;
  criado_em: string;
};

type ApiErrorPayload = {
  erro?: string;
  status?: string;
  sql?: string;
  explicacao?: string;
  dados?: Record<string, unknown>[];
  tempo_ms?: number;
  historico_id?: number;
  limite_aplicado?: boolean;
  esclarecimento?: Clarification | null;
};

class ApiRequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly payload: ApiErrorPayload,
  ) {
    super(message);
    this.name = "ApiRequestError";
  }
}

function compareValues(left: unknown, right: unknown): number {
  if (left == null || right == null) {
    if (left == null && right == null) return 0;
    return left == null ? -1 : 1;
  }
  if (typeof left === "number" && typeof right === "number") return left - right;

  const leftDate = typeof left === "string" ? Date.parse(left) : Number.NaN;
  const rightDate = typeof right === "string" ? Date.parse(right) : Number.NaN;
  if (Number.isFinite(leftDate) && Number.isFinite(rightDate)) return leftDate - rightDate;

  return String(left).localeCompare(String(right), "pt-BR", {
    numeric: true,
    sensitivity: "base",
  });
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_URL}${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", ...init?.headers },
  });
  if (response.status === 204) return undefined as T;
  const payload = (await response.json().catch(() => ({}))) as ApiErrorPayload;
  if (!response.ok) {
    throw new ApiRequestError(
      payload.erro ?? `Falha na comunicação com a API (${response.status}).`,
      response.status,
      payload,
    );
  }
  return payload as T;
}

function displayValue(value: unknown): string {
  if (value === null || value === undefined) return "—";
  if (typeof value === "number") {
    return Number.isInteger(value)
      ? value.toLocaleString("pt-BR")
      : value.toLocaleString("pt-BR", {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        });
  }
  return String(value);
}

function summarizeResults(rows: Record<string, unknown>[]): string {
  if (!rows.length) return "A consulta foi executada, mas não retornou registros.";

  const columns = Object.keys(rows[0]);
  const categoryColumn = columns.find((column) =>
    rows.some((row) => typeof row[column] === "string"),
  );
  const numericColumns = columns.filter((column) =>
    rows.some((row) => typeof row[column] === "number" && Number.isFinite(row[column])),
  );

  if (categoryColumn && numericColumns.length) {
    const numericColumn =
      numericColumns.find((column) => !/(^id$|^id_|_id$)/i.test(column)) ?? numericColumns[0];
    const highestRow = rows
      .filter((row) => typeof row[numericColumn] === "number")
      .reduce<Record<string, unknown> | null>(
        (highest, row) =>
          !highest || Number(row[numericColumn]) > Number(highest[numericColumn]) ? row : highest,
        null,
      );
    if (highestRow) {
      return `A consulta retornou ${rows.length} ${rows.length === 1 ? "registro" : "registros"}. O maior valor de ${numericColumn.replaceAll("_", " ")} foi ${displayValue(highestRow[numericColumn])} para ${displayValue(highestRow[categoryColumn])} (${categoryColumn.replaceAll("_", " ")}).`;
    }
  }

  return `A consulta retornou ${rows.length} ${rows.length === 1 ? "registro" : "registros"} da base SQLite demonstrativa.`;
}

function historyStatus(status: string) {
  if (status === "esclarecimento") {
    return {
      label: "Aguardando esclarecimento",
      background: "#dbeafe",
      color: "#1d4ed8",
    };
  }
  if (status === "sucesso") {
    return { label: "Sucesso", background: "#dcfce7", color: "#15803d" };
  }
  if (status === "fora_escopo" || status === "bloqueada" || status === "bloqueado") {
    return {
      label: "Bloqueada (LGPD / Escopo)",
      background: "#fef3c7",
      color: "#b45309",
    };
  }
  return { label: "Erro", background: "#fee2e2", color: "#b91c1c" };
}

function getClarificationOptionDisplay(
  questionText: string,
  option: string,
): { title: string; description?: string } {
  const normalizedQuestion = questionText
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("pt-BR");
  const normalizedOption = option
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("pt-BR");
  const involvesOrderValue =
    /\b(vendas?|pedidos?)\b/.test(normalizedQuestion) &&
    /\b(valor|total|vendas?|pedidos?)\b/.test(normalizedQuestion);

  if (involvesOrderValue && /vl_liquido|liquid[oa]/.test(normalizedOption)) {
    return {
      title: "Valor Líquido dos Pedidos (vl_liquido)",
      description:
        "Considera o valor líquido registrado na tabela TB_PEDIDOS (ex.: pedidos com status 'Entregue' ou total líquido da base).",
    };
  }
  if (involvesOrderValue && /vl_bruto|brut[oa]/.test(normalizedOption)) {
    return {
      title: "Valor Bruto dos Pedidos (vl_bruto)",
      description:
        "Considera o valor bruto registrado na tabela TB_PEDIDOS antes de descontos/abatimentos.",
    };
  }
  return { title: option };
}

function orderClarificationOptions(questionText: string, options: string[]): string[] {
  const normalizedQuestion = questionText
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("pt-BR");
  const isOrderValueQuestion =
    /\b(vendas?|pedidos?)\b/.test(normalizedQuestion) &&
    /\b(valor|total|vendas?|pedidos?)\b/.test(normalizedQuestion);
  if (!isOrderValueQuestion) return options;

  return [...options].sort((left, right) => {
    const rank = (option: string) => {
      const normalized = option
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLocaleLowerCase("pt-BR");
      if (/vl_liquido|liquid[oa]/.test(normalized)) return 0;
      if (/vl_bruto|brut[oa]/.test(normalized)) return 1;
      return 2;
    };
    return rank(left) - rank(right);
  });
}

function SidebarIcon({
  kind,
}: {
  kind: "query" | "history" | "connections" | "glossary" | "audit";
}) {
  const paths = {
    query:
      "M10.8 18.2a7.4 7.4 0 1 1 5.2-2.1l4.3 4.3-1.4 1.4-4.3-4.3a7.3 7.3 0 0 1-3.8 1.1Zm0-2a5.4 5.4 0 1 0 0-10.8 5.4 5.4 0 0 0 0 10.8Z",
    history:
      "M5 3.5h14A1.5 1.5 0 0 1 20.5 5v14a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 19V5A1.5 1.5 0 0 1 5 3.5Zm.5 2v3h13v-3h-13Zm0 5v8h13v-8h-13Zm2 2h3v2h-3v-2Zm5 0h4v2h-4v-2Z",
    connections:
      "M12 2a3 3 0 0 0-3 3c0 .7.24 1.34.65 1.85L6.9 9.6A3 3 0 1 0 8 11l2.76-2.76a3 3 0 0 0 2.48 0L16 11a3 3 0 1 0 1.1-1.4l-2.75-2.75A3 3 0 0 0 12 2Zm0 2a1 1 0 1 1 0 2 1 1 0 0 1 0-2ZM5 10a1 1 0 1 1 0 2 1 1 0 0 1 0-2Zm14 0a1 1 0 1 1 0 2 1 1 0 0 1 0-2ZM12 14a3 3 0 0 0-2.35 1.13L7 14a3 3 0 1 0-.8 1.84l2.8 1.2A3 3 0 1 0 12 14Zm-7 2a1 1 0 1 1 0 2 1 1 0 0 1 0-2Zm7 0a1 1 0 1 1 0 2 1 1 0 0 1 0-2Z",
    glossary:
      "M4 4.5A2.5 2.5 0 0 1 6.5 2H20v17H6.5A2.5 2.5 0 0 0 4 21V4.5Zm2.5-.5a.5.5 0 0 0-.5.5v13.6c.16-.06.33-.1.5-.1H18V4H6.5ZM2 6h2v15H2z",
    audit:
      "M4 3h2v16h16v2H4a2 2 0 0 1-2-2V3h2Zm4 11 3-4 3 2 5-6 1.5 1.3-6.2 7.5-3-2-2.7 3.6L8 14Z",
  };
  return (
    <Icon viewBox="0 0 24 24" boxSize={5} fill="none" aria-hidden="true">
      <path d={paths[kind]} fill="currentColor" />
    </Icon>
  );
}

function SidebarNavButton({
  label,
  kind,
  active,
  isDisabled = false,
  onClick,
}: {
  label: string;
  kind: "query" | "history" | "connections" | "glossary" | "audit";
  active: boolean;
  isDisabled?: boolean;
  onClick: () => void;
}) {
  return (
    <Button
      justifyContent="flex-start"
      gap={3}
      h="35px"
      px="12px"
      bg={active ? "#2563eb" : "transparent"}
      color={active ? "#ffffff" : "#cbd5e1"}
      _hover={{ bg: active ? "#2563eb" : "#334155", color: "#ffffff" }}
      fontWeight="medium"
      fontSize="13.5px"
      borderRadius="8px"
      onClick={onClick}
      isDisabled={isDisabled}
      title={isDisabled ? "Disponível visualmente para Gestor/Administrador" : undefined}
      aria-current={active ? "page" : undefined}
    >
      <SidebarIcon kind={kind} />
      <Text>{label}</Text>
    </Button>
  );
}

function SqlCode({ sql }: { sql: string }) {
  const tokenPattern =
    /'(?:''|[^'])*'|"(?:[^"]|"")*"|\b(?:SELECT|FROM|WHERE|GROUP\s+BY|ORDER\s+BY|HAVING|LIMIT|OFFSET|AS|AND|OR|ON|JOIN|LEFT|RIGHT|INNER|OUTER|COUNT|SUM|AVG|MIN|MAX|DISTINCT|DESC|ASC|IN|IS|NOT|NULL|LIKE|BETWEEN|CASE|WHEN|THEN|ELSE|END)\b|\b\d+(?:\.\d+)?\b/gi;
  const parts: ReactNode[] = [];
  let lastIndex = 0;
  let tokenIndex = 0;

  for (const match of sql.matchAll(tokenPattern)) {
    const token = match[0];
    const index = match.index ?? 0;
    if (index > lastIndex) parts.push(sql.slice(lastIndex, index));
    const color = /^['"]/.test(token)
      ? "#34d399"
      : /^\d/.test(token)
        ? "#fbbf24"
        : "#60a5fa";
    parts.push(
        <Box as="span" color={color} fontWeight="700" key={`token-${tokenIndex}`}>
        {token}
      </Box>,
    );
    tokenIndex += 1;
    lastIndex = index + token.length;
  }
  if (lastIndex < sql.length) parts.push(sql.slice(lastIndex));

  return (
    <Box
      as="pre"
      bg="#0f172a"
      color="#e2e8f0"
      borderRadius="8px"
      p="14px"
      fontFamily="'Consolas', monospace"
      fontSize="13px"
      lineHeight="1.5"
      whiteSpace="pre-wrap"
      overflowX="auto"
      aria-label="Consulta SQL gerada"
    >
      {parts}
    </Box>
  );
}

function SurfaceCard({ children, ...props }: { children: ReactNode; [key: string]: unknown }) {
  return (
    <Card
      bg="#ffffff"
      border="1px solid #e2e8f0"
      borderRadius="12px"
      boxShadow="0 1px 3px rgba(15,23,42,.04)"
      {...props}
    >
      {children}
    </Card>
  );
}

export default function Home() {
  const [accessScreen, setAccessScreen] = useState<"login" | "consent" | "app">("login");
  const [consentReady, setConsentReady] = useState(false);
  const [consentAccepted, setConsentAccepted] = useState(false);
  const [consentChecked, setConsentChecked] = useState(false);
  const [consentStorageAvailable, setConsentStorageAvailable] = useState(true);
  const [demoStorageAvailable, setDemoStorageAvailable] = useState(true);
  const [storageNotice, setStorageNotice] = useState("");
  const [loginNotice, setLoginNotice] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [pendingEntryMode, setPendingEntryMode] = useState<"system" | "demo">("system");
  const [demoMode, setDemoMode] = useState(false);
  const [demoQueriesUsed, setDemoQueriesUsed] = useState(0);
  const [activeUser, setActiveUser] = useState<SessionUser>(DEFAULT_SESSION_USER);
  const [activePage, setActivePage] = useState<PageKey>("query");
  const [question, setQuestion] = useState("");
  const [result, setResult] = useState<QueryResult | null>(null);
  const [selectedClarificationOption, setSelectedClarificationOption] = useState("");
  const [sqlEditing, setSqlEditing] = useState(false);
  const [editedSql, setEditedSql] = useState("");
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [favorites, setFavorites] = useState<Favorite[]>([]);
  const [selectedHistoryItem, setSelectedHistoryItem] = useState<HistoryItem | null>(null);
  const [loading, setLoading] = useState(false);
  const [connectionActive, setConnectionActive] = useState(false);
  const [tableFilter, setTableFilter] = useState("");
  const [chartType, setChartType] = useState<ChartType>("bar");
  const [sortColumn, setSortColumn] = useState<string | null>(null);
  const [sortDirection, setSortDirection] = useState<"asc" | "desc">("asc");
  const [resultPage, setResultPage] = useState(0);
  const [historyFilter, setHistoryFilter] = useState("");
  const [schemaTables, setSchemaTables] = useState<SchemaTable[]>([]);
  const [selectedSchemaTable, setSelectedSchemaTable] = useState("");
  const [feedback, setFeedback] = useState<"useful" | "not_useful" | null>(null);
  const [feedbackComment, setFeedbackComment] = useState("");
  const [favoriteTitle, setFavoriteTitle] = useState("");
  const [editingFavorite, setEditingFavorite] = useState<Favorite | null>(null);
  const [favoriteToDelete, setFavoriteToDelete] = useState<Favorite | null>(null);
  const [favoriteSaving, setFavoriteSaving] = useState(false);
  const [auditExporting, setAuditExporting] = useState(false);
  const [glossaryTerms, setGlossaryTerms] = useState<GlossaryTerm[]>(INITIAL_GLOSSARY_TERMS);
  const [newGlossaryTerm, setNewGlossaryTerm] = useState<GlossaryTerm>({
    term: "",
    expression: "",
    description: "",
  });
  const toast = useToast();
  const isAdministrator = activeUser.profile === "Administrador";
  const isManager = activeUser.profile === "Gestor";
  const isVisitor = activeUser.profile === "Visitante";
  const canViewAdministrativePages = isAdministrator || isManager;
  const isElevatedProfile = canViewAdministrativePages;
  const favoriteModal = useDisclosure();
  const historyDetailsModal = useDisclosure();
  const deleteDialog = useDisclosure();
  const glossaryModal = useDisclosure();
  const cancelDeleteRef = useRef<HTMLButtonElement>(null);
  const auditExportLock = useRef(false);

  const refreshLists = useCallback(async () => {
    try {
      const [historyData, favoriteData] = await Promise.all([
        request<HistoryItem[]>("/api/historico"),
        request<Favorite[]>("/api/favoritas"),
      ]);
      setHistory(historyData);
      setFavorites(favoriteData);
    } catch (error) {
      toast({
        title: "Não foi possível carregar o histórico e as favoritas.",
        description:
          error instanceof Error ? error.message : "Verifique se o backend está ativo.",
        status: "error",
        isClosable: true,
      });
    }
  }, [toast]);

  const refreshSchema = useCallback(async () => {
    try {
      const tables = await request<SchemaTable[]>("/api/schema");
      setSchemaTables(tables);
      setSelectedSchemaTable((current) =>
        tables.some((table) => table.name === current) ? current : tables[0]?.name ?? "",
      );
    } catch (error) {
      toast({
        title: "Não foi possível carregar o esquema do banco.",
        description:
          error instanceof Error ? error.message : "Verifique se o backend está ativo.",
        status: "error",
        isClosable: true,
      });
    }
  }, [toast]);

  useEffect(() => {
    try {
      setConsentAccepted(localStorage.getItem(CONSENT_STORAGE_KEY) === "accepted-v1");
      const savedUser = readStoredSessionUser(localStorage.getItem(SESSION_USER_STORAGE_KEY));
      if (savedUser) {
        setActiveUser(savedUser);
      }
    } catch {
      setConsentStorageAvailable(false);
      setStorageNotice("O armazenamento local está indisponível; não é possível registrar o consentimento.");
    }

    try {
      const storedUsage = sessionStorage.getItem(DEMO_USAGE_STORAGE_KEY);
      const used = storedUsage === null ? 0 : Number(storedUsage);
      if (!Number.isInteger(used) || used < 0 || used > DEMO_QUERY_LIMIT) {
        throw new Error("Contador de demonstração inválido.");
      }
      setDemoQueriesUsed(used);
    } catch {
      setDemoQueriesUsed(DEMO_QUERY_LIMIT);
      setDemoStorageAvailable(false);
      setStorageNotice("Não foi possível carregar o contador da demonstração nesta sessão.");
    }
    setConsentReady(true);
  }, []);

  useEffect(() => {
    if (!consentReady || !consentStorageAvailable) return;
    try {
      localStorage.setItem(SESSION_USER_STORAGE_KEY, JSON.stringify(activeUser));
    } catch {
      setStorageNotice("A seleção do usuário não pôde ser salva neste navegador.");
    }
  }, [activeUser, consentReady, consentStorageAvailable]);

  useEffect(() => {
    if (accessScreen !== "app") return;
    void refreshLists();
    void request<{ status: string }>("/api/health")
      .then((health) => setConnectionActive(health.status === "ok"))
      .catch(() => setConnectionActive(false));
  }, [accessScreen, refreshLists]);

  const columns = useMemo(
    () => (result?.dados.length ? Object.keys(result.dados[0]) : []),
    [result],
  );

  const filteredRows = useMemo(() => {
    if (!result) return [];
    const term = tableFilter.trim().toLocaleLowerCase("pt-BR");
    if (!term) return result.dados;
    return result.dados.filter((row) =>
      Object.values(row).some((value) =>
        displayValue(value).toLocaleLowerCase("pt-BR").includes(term),
      ),
    );
  }, [result, tableFilter]);

  const sortedRows = useMemo(() => {
    if (!sortColumn) return filteredRows;
    return [...filteredRows].sort((left, right) => {
      const compared = compareValues(left[sortColumn], right[sortColumn]);
      return sortDirection === "asc" ? compared : -compared;
    });
  }, [filteredRows, sortColumn, sortDirection]);
  const resultPageSize = 50;
  const resultPageCount = Math.ceil(sortedRows.length / resultPageSize);
  const visibleRows = sortedRows.slice(
    resultPage * resultPageSize,
    (resultPage + 1) * resultPageSize,
  );

  const chartModel = useMemo<ChartModel | null>(() => {
    if (!result?.dados.length) return null;
    const columnNames = Object.keys(result.dados[0]);
    const categoryColumn = columnNames.find((column) =>
      result.dados.some((row) => typeof row[column] === "string"),
    );
    const numericColumns = columnNames.filter((column) =>
      result.dados.some((row) => typeof row[column] === "number" && Number.isFinite(row[column])),
    );
    const numericColumn =
      numericColumns.find((column) => !/(^id$|^id_|_id$)/i.test(column)) ?? numericColumns[0];
    if (!categoryColumn || !numericColumn) return null;
    const rows = result.dados
      .filter(
        (row) =>
          typeof row[categoryColumn] === "string" &&
          typeof row[numericColumn] === "number" &&
          Number.isFinite(row[numericColumn]),
      )
      .map((row) => ({
        label: String(row[categoryColumn]),
        value: Number(row[numericColumn]),
      }))
      .sort((left, right) => right.value - left.value)
      .slice(0, 20);
    return rows.length ? { categoryColumn, numericColumn, rows } : null;
  }, [result]);

  const chartMaximum = chartModel
    ? Math.max(...chartModel.rows.map((row) => row.value), 0)
    : 0;
  const pieColors = ["#2563eb", "#0f766e", "#d97706", "#7c3aed", "#db2777", "#0891b2"];
  const pieSegments = useMemo(() => {
    if (!chartModel) return [];
    const total = chartModel.rows.reduce((sum, row) => sum + Math.max(row.value, 0), 0);
    if (!total) return [];
    let offset = 0;
    return chartModel.rows
      .filter((row) => row.value > 0)
      .map((row, index) => {
        const start = offset;
        offset += (row.value / total) * 100;
        return {
          ...row,
          color: pieColors[index % pieColors.length],
          start,
          end: offset,
        };
      });
  }, [chartModel]);
  const linePoints = chartModel
    ? chartModel.rows
        .map((row, index) => {
          const x =
            chartModel.rows.length > 1
              ? 30 + (index / (chartModel.rows.length - 1)) * 580
              : 320;
          const y = 190 - (Math.max(row.value, 0) / (chartMaximum || 1)) * 160;
          return `${x},${y}`;
        })
        .join(" ")
    : "";

  const filteredHistory = useMemo(() => {
    const term = historyFilter.trim().toLocaleLowerCase("pt-BR");
    if (!term) return history;
    return history.filter((item) =>
      item.pergunta_nl.toLocaleLowerCase("pt-BR").includes(term),
    );
  }, [history, historyFilter]);

  const auditMetrics = useMemo(() => {
    const currentMonth = getSaoPauloMonthKey(new Date().toISOString());
    const successfulCount = history.filter((item) => item.status === "sucesso").length;
    const blockedCount = history.filter((item) =>
      ["fora_escopo", "bloqueada", "bloqueado"].includes(item.status),
    ).length;
    const averageMs = history.length
      ? history.reduce((total, item) => total + item.tempo_ms, 0) / history.length
      : 0;
    return {
      total: history.filter(
        (item) => getSaoPauloMonthKey(item.criado_em) === currentMonth,
      ).length,
      successRate: history.length ? (successfulCount / history.length) * 100 : 0,
      averageMs,
      blockedCount,
    };
  }, [history]);

  function enterApplication(mode: "system" | "demo") {
    setDemoMode(mode === "demo");
    setLoginPassword("");
    if (mode === "demo") {
      setActiveUser({
        name: "Visitante (Demo)",
        email: "",
        profile: "Visitante",
      });
    }
    setActivePage("query");
    setAccessScreen("app");
  }

  function identifyUserFromEmail(email: string) {
    const normalizedEmail = email
      .trim()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLocaleLowerCase("pt-BR");
    const userEmail = email.slice(0, 160);
    if (normalizedEmail.includes("joao")) {
      setActiveUser({ ...USER_PRESETS.joao, email: userEmail });
      return;
    }
    if (!normalizedEmail || normalizedEmail.includes("mariano")) {
      setActiveUser({ ...USER_PRESETS.mariano, email: userEmail });
      return;
    }

    const localPart = email.split("@", 1)[0] ?? "";
    const displayName = localPart
      .trim()
      .split(/[._+-]+/)
      .filter(Boolean)
      .map((part) => part.charAt(0).toLocaleUpperCase("pt-BR") + part.slice(1).toLocaleLowerCase("pt-BR"))
      .join(" ");
    setActiveUser({
      name: displayName.slice(0, 100) || "Usuário",
      email: userEmail,
      profile: "Usuário comum",
    });
  }

  function startSession(mode: "system" | "demo") {
    setLoginNotice("");
    if (mode === "system") {
      const email = activeUser.email.trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        setLoginNotice("Informe um e-mail corporativo válido.");
        return;
      }
      if (loginPassword.trim().length < 4) {
        setLoginNotice(
          "Informe sua senha para acessar o sistema (mínimo de 4 caracteres no modo demonstrativo).",
        );
        return;
      }
      identifyUserFromEmail(email);
    }
    if (!consentStorageAvailable) {
      setStorageNotice("O consentimento não pode ser verificado ou armazenado neste navegador.");
      return;
    }
    if (mode === "demo" && !demoStorageAvailable) {
      setStorageNotice("O limite da demonstração não pode ser controlado nesta sessão.");
      return;
    }
    if (!consentAccepted) {
      setPendingEntryMode(mode);
      setConsentChecked(false);
      setAccessScreen("consent");
      return;
    }
    enterApplication(mode);
  }

  function returnToLogin() {
    setAccessScreen("login");
    setDemoMode(false);
    setActivePage("query");
    setResult(null);
    setLoginNotice("");
  }

  function reviewConsent() {
    setPendingEntryMode(demoMode ? "demo" : "system");
    setConsentChecked(false);
    setAccessScreen("consent");
  }

  function acceptConsent() {
    if (!consentChecked || !consentStorageAvailable) return;
    try {
      localStorage.setItem(CONSENT_STORAGE_KEY, "accepted-v1");
    } catch {
      setConsentStorageAvailable(false);
      setStorageNotice("Não foi possível salvar o aceite neste navegador. O acesso não foi liberado.");
      return;
    }
    setConsentAccepted(true);
    setStorageNotice("");
    enterApplication(pendingEntryMode);
  }

  function declineConsent() {
    setConsentAccepted(false);
    try {
      localStorage.setItem(CONSENT_STORAGE_KEY, "declined");
    } catch {
      setConsentStorageAvailable(false);
    }
    setAccessScreen("login");
    setDemoMode(false);
    setLoginNotice("O aceite do Termo de Consentimento é necessário para usar o sistema.");
  }

  function showPasswordRecoveryNotice() {
    toast({
      title: "Recuperação de senha não configurada",
      description: "Este MVP não possui autenticação ou recuperação de senha conectada ao backend.",
      status: "info",
      isClosable: true,
    });
  }

  function consumeDemoQuery(): boolean {
    if (!demoMode) return true;
    if (demoQueriesUsed >= DEMO_QUERY_LIMIT) {
      toast({
        title: "Limite da demonstração atingido",
        description: "Esta sessão permite até 5 consultas. Volte ao login para encerrar a demonstração.",
        status: "warning",
        isClosable: true,
      });
      return false;
    }

    const nextUsage = demoQueriesUsed + 1;
    try {
      sessionStorage.setItem(DEMO_USAGE_STORAGE_KEY, String(nextUsage));
    } catch {
      setDemoStorageAvailable(false);
      toast({
        title: "Não foi possível atualizar o contador da demonstração",
        description: "A consulta não foi enviada para manter o limite de 5 consultas.",
        status: "error",
        isClosable: true,
      });
      return false;
    }
    setDemoQueriesUsed(nextUsage);
    return true;
  }

  async function executeQuestion(value: string) {
    const cleanedQuestion = value.trim();
    if (!cleanedQuestion || loading || !consumeDemoQuery()) return;
    setQuestion(cleanedQuestion);
    setSelectedClarificationOption("");
    setActivePage("query");
    setLoading(true);
    setSqlEditing(false);
    setResult(null);
    setTableFilter("");
    setResultPage(0);
    setFeedback(null);
    setFeedbackComment("");
    try {
      const response = await request<ApiQueryResult>("/api/consultar", {
        method: "POST",
        body: JSON.stringify({ pergunta: cleanedQuestion }),
        headers: { "x-usuario-nome": activeUser.name },
      });
      setResult({
        ...response,
        source: "natural",
        state: response.esclarecimento
          ? "clarification"
          : response.sql
            ? "success"
            : "outside_scope",
      });
      setEditedSql(response.sql);
      await refreshLists();
    } catch (error) {
      if (error instanceof ApiRequestError && error.payload.sql !== undefined) {
        setResult({
          sql: error.payload.sql,
          explicacao:
            error.payload.explicacao ??
            error.payload.erro ??
            "A consulta foi bloqueada pela validação de segurança.",
          dados: error.payload.dados ?? [],
          tempo_ms: error.payload.tempo_ms ?? 0,
          historico_id: error.payload.historico_id,
          limite_aplicado: error.payload.limite_aplicado,
          state: "blocked",
          source: "natural",
        });
      } else {
        toast({
          title: "Não foi possível concluir a consulta.",
          description: error instanceof Error ? error.message : "Tente novamente.",
          status: "error",
          isClosable: true,
        });
      }
      await refreshLists();
    } finally {
      setLoading(false);
    }
  }

  async function executeManualSql(sql: string, contextQuestion = question) {
    const cleanedSql = sql.trim();
    if (!cleanedSql || loading || !consumeDemoQuery()) return;
    setQuestion(contextQuestion);
    setActivePage("query");
    setLoading(true);
    setSqlEditing(true);
    setResult(null);
    setFeedback(null);
    setFeedbackComment("");
    try {
      const response = await request<ApiQueryResult>("/api/consultar/sql", {
        method: "POST",
        body: JSON.stringify({ sql: cleanedSql, pergunta: contextQuestion }),
        headers: { "x-usuario-nome": activeUser.name },
      });
      setResult({ ...response, source: "manual", state: "success" });
      setEditedSql(response.sql);
      await refreshLists();
    } catch (error) {
      if (error instanceof ApiRequestError && error.payload.sql !== undefined) {
        setResult({
          sql: error.payload.sql,
          explicacao:
            error.payload.explicacao ??
            error.payload.erro ??
            "A consulta foi bloqueada pela validação de segurança.",
          dados: error.payload.dados ?? [],
          tempo_ms: error.payload.tempo_ms ?? 0,
          historico_id: error.payload.historico_id,
          limite_aplicado: error.payload.limite_aplicado,
          source: "manual",
          state: error.payload.status === "erro" ? "error" : "blocked",
        });
        setEditedSql(error.payload.sql);
      } else {
        toast({
          title: "Não foi possível executar o SQL editado.",
          description: error instanceof Error ? error.message : "Tente novamente.",
          status: "error",
          isClosable: true,
        });
      }
      await refreshLists();
    } finally {
      setLoading(false);
    }
  }

  function executeEditedSql() {
    void executeManualSql(editedSql);
  }

  function executeSavedFavorite(favorite: Favorite) {
    if (isElevatedProfile) {
      void executeManualSql(favorite.sql_gerado, favorite.pergunta_nl);
      return;
    }
    void executeQuestion(favorite.pergunta_nl);
  }

  function chooseClarification(option: string) {
    setSelectedClarificationOption(option);
  }

  function confirmClarification() {
    if (!selectedClarificationOption) return;
    const option = selectedClarificationOption;
    const clarifiedQuestion = `${question.trim()} Critério escolhido: ${option}`;
    if (clarifiedQuestion.length > 500) {
      toast({
        title: "A pergunta esclarecida excede 500 caracteres",
        description: "Reduza a pergunta original antes de escolher uma opção.",
        status: "warning",
        isClosable: true,
      });
      return;
    }
    void executeQuestion(clarifiedQuestion);
  }

  function cancelClarification() {
    setResult(null);
    setQuestion("");
    setSelectedClarificationOption("");
    setTableFilter("");
  }

  async function submitQuestion(event: FormEvent) {
    event.preventDefault();
    await executeQuestion(question);
  }

  async function submitFeedback(value: "useful" | "not_useful") {
    if (!result?.historico_id) {
      toast({
        title: "Não foi possível associar a avaliação à consulta.",
        description: "Atualize a página e tente novamente.",
        status: "error",
        isClosable: true,
      });
      return;
    }
    try {
      await request<void>(`/api/historico/${result.historico_id}/avaliacao`, {
        method: "POST",
        body: JSON.stringify({
          util: value === "useful",
          comentario: feedbackComment,
        }),
      });
      setFeedback(value);
      await refreshLists();
      toast({
        title: value === "useful" ? "Obrigado pelo feedback." : "Feedback registrado.",
        status: "success",
        isClosable: true,
      });
    } catch (error) {
      toast({
        title: "Não foi possível registrar a avaliação.",
        description: error instanceof Error ? error.message : "Tente novamente.",
        status: "error",
        isClosable: true,
      });
    }
  }

  async function copySql() {
    if (!result?.sql) return;
    try {
      await navigator.clipboard.writeText(result.sql);
      toast({ title: "SQL copiado.", status: "success", isClosable: true });
    } catch {
      toast({
        title: "Não foi possível copiar o SQL.",
        description: "Verifique as permissões de área de transferência do navegador.",
        status: "error",
        isClosable: true,
      });
    }
  }

  function downloadFile(fileName: string, mimeType: string, content: string) {
    const blob = new Blob([content], { type: mimeType });
    downloadBlob(fileName, blob);
  }

  function downloadBlob(fileName: string, blob: Blob) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function exportResultsCsv() {
    if (!result || !columns.length) return;
    downloadFile(
      "assistente-nlsql-resultados.csv",
      "text/csv;charset=utf-8",
      createCsvContent(result.dados, columns),
    );
  }

  function exportResultsXlsx() {
    if (!result || !columns.length) return;
    try {
      downloadBlob(
        "assistente-nlsql-resultados.xlsx",
        createXlsxBlob(result.dados, columns),
      );
      toast({ title: "Arquivo XLSX exportado.", status: "success", isClosable: true });
    } catch (error) {
      toast({
        title: "Não foi possível gerar o arquivo XLSX.",
        description: error instanceof Error ? error.message : "Tente novamente.",
        status: "error",
        isClosable: true,
      });
    }
  }

  async function exportResultsPdf() {
    if (!result) return;
    try {
      const pdf = await createPdfBlob(question, result.dados, columns);
      downloadBlob("assistente-nlsql-relatorio.pdf", pdf);
      toast({ title: "Arquivo PDF exportado.", status: "success", isClosable: true });
    } catch (error) {
      toast({
        title: "Não foi possível gerar o arquivo PDF.",
        description: error instanceof Error ? error.message : "Tente novamente.",
        status: "error",
        isClosable: true,
      });
    }
  }

  async function exportAuditReport() {
    if (!isAdministrator) {
      toast({
        title: "Acesso restrito",
        description: "A exportação de auditoria é exclusiva do Administrador.",
        status: "warning",
        isClosable: true,
      });
      return;
    }
    if (auditExportLock.current) return;
    auditExportLock.current = true;
    setAuditExporting(true);
    let downloadAttempted = false;

    try {
      const reportRows: Record<string, unknown>[] = [
      {
        "Data / Hora": "Indicador",
        Usuário: "",
        "Pergunta / Evento": "Consultas no Mês",
        Tempo: auditMetrics.total,
        Situação: "",
        Avaliação: "",
      },
      {
        "Data / Hora": "Indicador",
        Usuário: "",
        "Pergunta / Evento": "Taxa de Sucesso",
        Tempo: `${auditMetrics.successRate.toLocaleString("pt-BR", {
          minimumFractionDigits: 1,
          maximumFractionDigits: 1,
        })}%`,
        Situação: "",
        Avaliação: "",
      },
      {
        "Data / Hora": "Indicador",
        Usuário: "",
        "Pergunta / Evento": "Tempo Médio Resposta",
        Tempo: `${(auditMetrics.averageMs / 1000).toLocaleString("pt-BR", {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        })} s`,
        Situação: "",
        Avaliação: "",
      },
      {
        "Data / Hora": "Indicador",
        Usuário: "",
        "Pergunta / Evento": "Bloqueios de Segurança",
        Tempo: auditMetrics.blockedCount,
        Situação: "",
        Avaliação: "",
      },
      ...history.map((item) => {
        const status = historyStatus(item.status);
        const auditStatus =
          status.label === "Bloqueada (LGPD / Escopo)"
            ? "Bloqueado (LGPD / Escopo)"
            : status.label;
        const evaluation =
          item.avaliacao_util === null
            ? ""
            : `Avaliação: ${item.avaliacao_util ? "Útil" : "Não útil"}${
                item.avaliacao_comentario ? ` — ${item.avaliacao_comentario}` : ""
              }`;
        return {
          "Data / Hora": formatDateTimeInSaoPaulo(item.criado_em),
          Usuário: item.usuario || "Não identificado",
          "Pergunta / Evento": item.pergunta_nl,
          Tempo: `${item.tempo_ms} ms`,
          Situação: auditStatus,
          Avaliação: evaluation,
        };
      }),
      ];
      const columns = [
        "Data / Hora",
        "Usuário",
        "Pergunta / Evento",
        "Tempo",
        "Situação",
        "Avaliação",
      ];
      const reportTitle = "Relatório Mensal de Auditoria";
      const reportSubtitle = `Indicadores e ${history.length} registros carregados da API`;

      const xlsx = createXlsxBlob(reportRows, columns);
      const pdf = await createAuditPdfBlob(
        reportTitle,
        reportSubtitle,
        reportRows,
        columns,
      );
      if (xlsx.size === 0 || pdf.size === 0 || pdf.type !== "application/pdf") {
        throw new Error("Um dos relatórios gerados está vazio ou em formato inválido.");
      }

      downloadAttempted = true;
      downloadBlob("assistente-nlsql-auditoria.xlsx", xlsx);
      downloadBlob("assistente-nlsql-auditoria.pdf", pdf);
      if (toast.isActive("audit-export")) toast.close("audit-export");
      toast({
        id: "audit-export",
        title: "Relatórios de auditoria exportados.",
        description: "Foram gerados arquivos PDF e XLSX com os dados carregados da API.",
        status: "success",
        isClosable: true,
      });
    } catch (error) {
      if (toast.isActive("audit-export")) toast.close("audit-export");
      toast({
        id: "audit-export",
        title: "Não foi possível exportar o relatório de auditoria.",
        description:
          `${error instanceof Error ? error.message : "Falha inesperada ao preparar os arquivos."} ${
            downloadAttempted
              ? "Os relatórios podem ter sido baixados parcialmente."
              : "Nenhum download foi iniciado."
          }`,
        status: "error",
        isClosable: true,
      });
    } finally {
      auditExportLock.current = false;
      setAuditExporting(false);
    }
  }

  function exportResultsReport() {
    if (!result) return;
    const report = {
      titulo: "Relatório de consulta NL-SQL",
      gerado_em: new Date().toISOString(),
      pergunta: question,
      sql: result.sql,
      explicacao: result.explicacao,
      resumo: summarizeResults(result.dados),
      total_registros: result.dados.length,
      tempo_ms: result.tempo_ms,
      dados: result.dados,
    };
    downloadFile(
      "assistente-nlsql-relatorio.json",
      "application/json;charset=utf-8",
      JSON.stringify(report, null, 2),
    );
  }

  function openCreateFavorite() {
    if (!result?.sql || result.state !== "success") return;
    setEditingFavorite(null);
    setFavoriteTitle(question.trim().slice(0, 80) || "Consulta favorita");
    favoriteModal.onOpen();
  }

  function openRenameFavorite(favorite: Favorite) {
    setEditingFavorite(favorite);
    setFavoriteTitle(favorite.titulo);
    favoriteModal.onOpen();
  }

  async function submitFavorite(event: FormEvent) {
    event.preventDefault();
    const title = favoriteTitle.trim();
    if (!title || favoriteSaving) return;
    setFavoriteSaving(true);
    try {
      if (editingFavorite) {
        await request<Favorite>(`/api/favoritas/${editingFavorite.id}`, {
          method: "PUT",
          body: JSON.stringify({ titulo: title }),
        });
        toast({ title: "Favorito renomeado.", status: "success", isClosable: true });
      } else if (result?.sql) {
        await request<Favorite>("/api/favoritas", {
          method: "POST",
          body: JSON.stringify({
            titulo: title,
            pergunta_nl: question.trim(),
            sql_gerado: result.sql,
          }),
        });
        toast({ title: "Consulta salva nos favoritos.", status: "success", isClosable: true });
      }
      favoriteModal.onClose();
      await refreshLists();
    } catch (error) {
      toast({
        title: editingFavorite
          ? "Não foi possível renomear o favorito."
          : "Não foi possível salvar a consulta.",
        description: error instanceof Error ? error.message : "Tente novamente.",
        status: "error",
        isClosable: true,
      });
    } finally {
      setFavoriteSaving(false);
    }
  }

  async function deleteFavorite() {
    if (!favoriteToDelete) return;
    try {
      await request<void>(`/api/favoritas/${favoriteToDelete.id}`, { method: "DELETE" });
      toast({ title: "Favorito excluído.", status: "success", isClosable: true });
      deleteDialog.onClose();
      setFavoriteToDelete(null);
      await refreshLists();
    } catch (error) {
      toast({
        title: "Não foi possível excluir o favorito.",
        description: error instanceof Error ? error.message : "Tente novamente.",
        status: "error",
        isClosable: true,
      });
    }
  }

  function submitGlossaryTerm(event: FormEvent) {
    event.preventDefault();
    if (!isAdministrator) {
      toast({
        title: "Ação exclusiva do Administrador",
        description: "O perfil Gestor pode consultar o glossário em modo somente leitura.",
        status: "warning",
        isClosable: true,
      });
      return;
    }
    const term = newGlossaryTerm.term.trim();
    const expression = newGlossaryTerm.expression.trim();
    const description = newGlossaryTerm.description.trim();
    if (!term || !expression || !description) return;

    setGlossaryTerms((current) => [
      ...current,
      { term: term.slice(0, 100), expression: expression.slice(0, 500), description: description.slice(0, 300) },
    ]);
    setNewGlossaryTerm({ term: "", expression: "", description: "" });
    glossaryModal.onClose();
  }

  const pageTitles: Record<PageKey, string> = {
    query: "Nova Consulta em Linguagem Natural",
    manage: "Histórico de Consultas e Favoritas",
    connections: "Conexões e Esquema",
    glossary: "Glossário e Perfis",
    audit: "Auditoria e Métricas",
  };
  const pageSubtitles: Record<PageKey, string> = {
    query: "Base SQLite de demonstração • resultados consultados via backend",
    manage: "Retenção das consultas recentes com reexecução em um clique",
    connections: "Estrutura SQLite do MVP e classificação LGPD das colunas",
    glossary: "Padronização de métricas empresariais e matriz de referência por perfil",
    audit: "Indicadores calculados com o histórico retornado pela API",
  };

  function navigateTo(page: PageKey) {
    if (
      (page === "audit" && !isAdministrator) ||
      ((page === "connections" || page === "glossary") && !canViewAdministrativePages)
    ) {
      toast({
        title: "Acesso restrito",
        description:
          page === "audit"
            ? "Auditoria e Métricas estão disponíveis apenas para Administrador."
            : "Esta área está disponível para Gestor e Administrador.",
        status: "warning",
        isClosable: true,
      });
      return;
    }
    setActivePage(page);
    if (page === "manage" || page === "audit") void refreshLists();
    if (page === "connections") void refreshSchema();
    if (page === "connections") {
      void request<{ status: string }>("/api/health")
        .then((health) => setConnectionActive(health.status === "ok"))
        .catch(() => setConnectionActive(false));
    }
  }

  function showHistoryDetails(item: HistoryItem) {
    setSelectedHistoryItem(item);
    historyDetailsModal.onOpen();
  }

  const demoQueriesRemaining = Math.max(0, DEMO_QUERY_LIMIT - demoQueriesUsed);
  const demoLimitReached = demoMode && demoQueriesRemaining === 0;

  if (!consentReady) {
    return (
      <Flex minH="100vh" align="center" justify="center" bg="#eff6ff">
        <Spinner color="#2563eb" label="Carregando preferências locais" />
      </Flex>
    );
  }

  if (accessScreen === "login") {
    return (
      <Flex
        minH="100vh"
        align="center"
        justify="center"
        px={4}
        py={8}
        bg="linear-gradient(135deg, #eff6ff 0%, #e2e8f0 100%)"
        fontFamily="'Segoe UI', Roboto, Arial, sans-serif"
      >
        <Card
          w="100%"
          maxW="440px"
          bg="white"
          border="1px solid #cbd5e1"
          borderRadius="14px"
          boxShadow="0 12px 34px rgba(15,23,42,.10)"
        >
          <CardBody p={{ base: 6, md: 8 }}>
            <Stack spacing={6}>
              <VStack spacing={3}>
                <Flex
                  w="42px"
                  h="42px"
                  align="center"
                  justify="center"
                  borderRadius="10px"
                  bg="#2563eb"
                  color="white"
                  fontSize="17px"
                  fontWeight="800"
                >
                  NL
                </Flex>
                <Box textAlign="center">
                  <Heading color="#0f172a" fontSize="22px">
                    Assistente NL-SQL
                  </Heading>
                  <Text mt={1} color="#64748b" fontSize="sm">
                    Consultas Inteligentes em Linguagem Natural
                  </Text>
                </Box>
              </VStack>

              {loginNotice && (
                <Alert
                  status="warning"
                  bg="#fffbeb"
                  border="1px solid #fde68a"
                  borderRadius="8px"
                  color="#92400e"
                  fontSize="sm"
                >
                  {loginNotice}
                </Alert>
              )}
              {storageNotice && (
                <Alert
                  status="warning"
                  bg="#fffbeb"
                  border="1px solid #fde68a"
                  borderRadius="8px"
                  color="#92400e"
                  fontSize="sm"
                >
                  {storageNotice}
                </Alert>
              )}

              <form
                noValidate
                onSubmit={(event) => {
                  event.preventDefault();
                  startSession("system");
                }}
              >
                <Stack spacing={4}>
                  <FormControl isRequired>
                    <FormLabel color="#334155" fontSize="sm" fontWeight="semibold">
                      E-mail corporativo
                    </FormLabel>
                    <Input
                      type="email"
                      autoComplete="email"
                      value={activeUser.email}
                      onChange={(event) => {
                        setLoginNotice("");
                        identifyUserFromEmail(event.target.value);
                      }}
                      maxLength={160}
                      required
                      borderColor="#cbd5e1"
                    />
                  </FormControl>
                  <FormControl isRequired>
                    <FormLabel color="#334155" fontSize="sm" fontWeight="semibold">
                      Senha
                    </FormLabel>
                    <Input
                      type="password"
                      autoComplete="current-password"
                      placeholder="Digite sua senha"
                      value={loginPassword}
                      onChange={(event) => {
                        setLoginNotice("");
                        setLoginPassword(event.target.value);
                      }}
                      minLength={4}
                      required
                      borderColor="#cbd5e1"
                    />
                  </FormControl>
                  <Flex justify="space-between" align="center" gap={3}>
                    <Text color="#64748b" fontSize="xs">
                      Sessão expira em 30 min*
                    </Text>
                    <Button
                      type="button"
                      variant="link"
                      color="#2563eb"
                      fontSize="xs"
                      onClick={showPasswordRecoveryNotice}
                    >
                      Esqueci minha senha
                    </Button>
                  </Flex>
                  <Text mt="-10px" color="#94a3b8" fontSize="10px">
                    *Prazo demonstrativo; não há expiração automática no MVP.
                  </Text>
                  <Button
                    type="submit"
                    h="44px"
                    bg="#2563eb"
                    color="white"
                    borderRadius="8px"
                    _hover={{ bg: "#1d4ed8" }}
                    isDisabled={!consentStorageAvailable}
                  >
                    Entrar no Sistema
                  </Button>
                  <Button
                    type="button"
                    h="auto"
                    minH="44px"
                    px={4}
                    py={2}
                    whiteSpace="normal"
                    bg="white"
                    color="#1e293b"
                    border="1px solid #cbd5e1"
                    borderRadius="8px"
                    _hover={{ bg: "#f8fafc" }}
                    isDisabled={!consentStorageAvailable || !demoStorageAvailable}
                    onClick={() => startSession("demo")}
                  >
                    Testar Modo Demonstração (Visitante • 5 perguntas)
                  </Button>
                </Stack>
              </form>

              <Divider borderColor="#e2e8f0" />
              <Text color="#64748b" fontSize="xs" textAlign="center">
                Requisito de produção: Comunicação protegida por HTTPS (TLS 1.2+) • Conformidade
                LGPD
              </Text>
              <Text color="#94a3b8" fontSize="10px" textAlign="center">
                Sessão demonstrativa local; sem autenticação corporativa.
              </Text>
            </Stack>
          </CardBody>
        </Card>
      </Flex>
    );
  }

  if (accessScreen === "consent") {
    return (
      <Flex
        minH="100vh"
        align="center"
        justify="center"
        px={4}
        py={8}
        bg="linear-gradient(135deg, #eff6ff 0%, #e2e8f0 100%)"
        fontFamily="'Segoe UI', Roboto, Arial, sans-serif"
      >
        <Card
          w="100%"
          maxW="560px"
          bg="white"
          border="1px solid #cbd5e1"
          borderRadius="14px"
          boxShadow="0 12px 34px rgba(15,23,42,.10)"
        >
          <CardBody p={{ base: 6, md: 8 }}>
            <Stack spacing={5}>
              <Badge
                alignSelf="flex-start"
                px={3}
                py={1.5}
                borderRadius="full"
                bg="#dbeafe"
                color="#1d4ed8"
                textTransform="none"
              >
                Primeiro Acesso • LGPD
              </Badge>
              <Box>
                <Heading color="#0f172a" fontSize="22px">
                  Termo de Consentimento e Privacidade de Dados
                </Heading>
                <Text mt={2} color="#475569" fontSize="sm" lineHeight="1.7">
                  A Lei nº 13.709/2018 (LGPD) estabelece regras para o tratamento de dados
                  pessoais. Leia como este MVP utiliza as informações antes de continuar.
                </Text>
              </Box>

              <Box
                p={4}
                bg="#f8fafc"
                border="1px solid #e2e8f0"
                borderRadius="10px"
              >
                <Stack spacing={4}>
                  <Box>
                    <Text color="#0f172a" fontSize="sm" fontWeight="bold">
                      Finalidade
                    </Text>
                    <Text mt={1} color="#475569" fontSize="sm">
                      Sua pergunta é enviada ao backend para gerar e executar uma consulta
                      comercial. Pergunta, SQL, explicação, tempo e status são gravados no
                      histórico local do sistema.
                    </Text>
                  </Box>
                  <Box>
                    <Text color="#0f172a" fontSize="sm" fontWeight="bold">
                      Privacidade com IA
                    </Text>
                    <Text mt={1} color="#475569" fontSize="sm">
                      A pergunta é encaminhada ao serviço Google Gemini para geração do SQL.
                      Evite inserir dados pessoais ou sensíveis. O backend tenta mascarar a coluna
                      nr_cpf quando ela é retornada.
                    </Text>
                  </Box>
                  <Box>
                    <Text color="#0f172a" fontSize="sm" fontWeight="bold">
                      Direito de Exclusão
                    </Text>
                    <Text mt={1} color="#475569" fontSize="sm">
                      O MVP não oferece exclusão individual pelo usuário. A remoção de registros
                      deve ser solicitada ao responsável pelo ambiente.
                    </Text>
                  </Box>
                </Stack>
              </Box>

              <Text color="#92400e" fontSize="xs">
                O aceite abaixo é salvo somente neste navegador (localStorage); o backend não
                registra consentimento nem autentica usuários.
              </Text>

              <Checkbox
                colorScheme="blue"
                isChecked={consentChecked}
                onChange={(event) => setConsentChecked(event.target.checked)}
                alignItems="flex-start"
              >
                <Text color="#334155" fontSize="sm">
                  Li e concordo com os Termos de Uso e Política de Privacidade (Versão 1.0).
                </Text>
              </Checkbox>

              {!consentStorageAvailable && (
                <Alert status="error" borderRadius="8px" fontSize="sm">
                  Não foi possível acessar o armazenamento local. O aceite não pode ser
                  registrado e o acesso permanece bloqueado.
                </Alert>
              )}

              <Flex
                justify="space-between"
                direction={{ base: "column-reverse", sm: "row" }}
                gap={3}
              >
                <Button
                  variant="outline"
                  borderColor="#cbd5e1"
                  color="#1e293b"
                  onClick={declineConsent}
                >
                  Recusar e Sair
                </Button>
                <Button
                  bg="#2563eb"
                  color="white"
                  _hover={{ bg: "#1d4ed8" }}
                  isDisabled={!consentChecked || !consentStorageAvailable}
                  onClick={acceptConsent}
                >
                  Aceitar e Continuar
                </Button>
              </Flex>
            </Stack>
          </CardBody>
        </Card>
      </Flex>
    );
  }

  return (
    <Flex
      minH="100vh"
      flexDirection={{ base: "column", md: "row" }}
      bg="#f1f5f9"
      color="#0f172a"
      fontFamily="'Segoe UI', Roboto, Arial, sans-serif"
    >
      <Box
        as="aside"
        position={{ base: "relative", md: "fixed" }}
        insetBlock={{ md: 0 }}
        left={{ md: 0 }}
        zIndex={10}
        w={{ base: "100%", md: "250px" }}
        h={{ md: "100vh" }}
        bg="#1e293b"
        color="#e2e8f0"
        borderRight="1px solid #334155"
        display="flex"
        flexDirection="column"
        flexShrink={0}
        px="14px"
        py="20px"
      >
        <Flex align="center" gap="10px" px="8px" pb="20px" borderBottom="1px solid #334155">
          <Flex
            w="34px"
            h="34px"
            align="center"
            justify="center"
            borderRadius="8px"
            bg="#2563eb"
            color="white"
            fontWeight="800"
            fontSize="14px"
          >
            NL
          </Flex>
          <Box>
            <Text fontWeight="700" fontSize="15px" color="white">
              Assistente NL-SQL
            </Text>
            <Text mt="2px" fontSize="11px" color="#94a3b8">
              SQLite demonstrativo • Somente Leitura
            </Text>
          </Box>
        </Flex>

        <Box pt="16px">
          <Text
            px="10px"
            pt="8px"
            pb="4px"
            fontSize="11px"
            fontWeight="semibold"
            color="#94a3b8"
            letterSpacing=".05em"
          >
            CONSULTAS
          </Text>
          <VStack align="stretch" spacing={1}>
            <SidebarNavButton
              label="Nova Consulta NL"
              kind="query"
              active={activePage === "query"}
              onClick={() => navigateTo("query")}
            />
            {!isVisitor && (
              <SidebarNavButton
                label="Histórico e Favoritas"
                kind="history"
                active={activePage === "manage"}
                onClick={() => navigateTo("manage")}
              />
            )}
          </VStack>
        </Box>
        {canViewAdministrativePages && (
          <Box mt="16px">
            <Text
              px="10px"
              pt="8px"
              pb="4px"
              fontSize="11px"
              fontWeight="semibold"
              color="#94a3b8"
              letterSpacing=".05em"
            >
              ADMINISTRAÇÃO
            </Text>
            <VStack align="stretch" spacing={1}>
              <SidebarNavButton
                label="Conexões e Esquema"
                kind="connections"
                active={activePage === "connections"}
                onClick={() => navigateTo("connections")}
              />
              <SidebarNavButton
                label="Glossário e Perfis"
                kind="glossary"
                active={activePage === "glossary"}
                onClick={() => navigateTo("glossary")}
              />
              {isAdministrator && (
                <SidebarNavButton
                  label="Auditoria e Métricas"
                  kind="audit"
                  active={activePage === "audit"}
                  onClick={() => navigateTo("audit")}
                />
              )}
            </VStack>
            <Text px="10px" mt={2} fontSize="10px" color="#94a3b8">
              Acesso por perfil na interface; backend sem RBAC.
            </Text>
          </Box>
        )}

        <Box
          mt={{ md: "auto" }}
          pt="16px"
          borderTop="1px solid #334155"
        />
        <Flex
          display="flex"
          direction="column"
          align="stretch"
          mt={0}
          pt={0}
        >
          <Box>
            <Text fontSize="13px" fontWeight="600" color="#ffffff">
              {activeUser.name.trim() || "Sessão local"}
            </Text>
            <Text mt="2px" fontSize="12px" color="#94a3b8">
              Perfil: {activeUser.profile}
            </Text>
          </Box>
          <Button
            mt="8px"
            w="100%"
            h="auto"
            px={0}
            py={1}
            justifyContent="flex-start"
            variant="link"
            color="#94a3b8"
            fontSize="11px"
            fontWeight="normal"
            onClick={reviewConsent}
          >
            Revisar Termo LGPD
          </Button>
          <Button
            mt="12px"
            w="100%"
            h="auto"
            px="12px"
            py="8px"
            fontSize="13px"
            fontWeight="500"
            variant="ghost"
            justifyContent="center"
            color="#e2e8f0"
            border="1px solid #334155"
            borderRadius="8px"
            _hover={{ bg: "rgba(255, 255, 255, 0.06)" }}
            onClick={returnToLogin}
          >
            Sair da Sessão
          </Button>
        </Flex>
      </Box>

      <Box
        as="main"
        ml={{ md: "250px" }}
        w={{ base: "100%", md: "calc(100% - 250px)" }}
        minH="100vh"
        px={{ base: 4, md: "36px" }}
        py={{ base: 5, md: "28px" }}
      >
        <Box maxW="1200px" mx="auto">
          <Flex
            justify="space-between"
            align={{ base: "flex-start", md: "center" }}
            gap={4}
            mb="22px"
          >
            <Box>
              <Heading size="lg" fontSize="22px" fontWeight="700" letterSpacing="normal">
                {activePage === "audit"
                  ? "Auditoria, Métricas Operacionais e Usuários"
                  : activePage === "glossary"
                    ? "Glossário de Negócio e Controle de Acesso"
                  : activePage === "query" && result
                    ? "Resultado da Consulta"
                    : pageTitles[activePage]}
              </Heading>
              <Text mt="2px" color="#64748b" fontSize="13.5px">
                {activePage === "audit"
                  ? "Monitoramento em tempo real e logs imutáveis (retenção de 12 meses)"
                  : activePage === "glossary"
                    ? "Padronização de métricas empresariais e matriz de permissão por perfil"
                  : activePage === "query" && result
                    ? `Pergunta: "${question}" • Tempo total: ${(result.tempo_ms / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 2 })}s`
                    : pageSubtitles[activePage]}
              </Text>
            </Box>
            {activePage === "audit" ? (
              <Button
                variant="outline"
                bg="white"
                color="#1e293b"
                border="1px solid #cbd5e1"
                borderRadius="8px"
                _hover={{ bg: "#f8fafc" }}
                whiteSpace="nowrap"
                isLoading={auditExporting}
                isDisabled={auditExporting}
                loadingText="Gerando relatórios..."
                onClick={() => void exportAuditReport()}
              >
                Exportar Relatório Mensal (PDF / XLSX)
              </Button>
            ) : activePage === "glossary" && isAdministrator ? (
              <Button
                bg="#2563eb"
                color="white"
                borderRadius="8px"
                _hover={{ bg: "#1d4ed8" }}
                whiteSpace="nowrap"
                onClick={() => glossaryModal.onOpen()}
              >
                + Novo Termo no Glossário
              </Button>
            ) : activePage === "glossary" && isManager ? (
              <Badge
                px={3}
                py={2}
                borderRadius="full"
                bg="#f1f5f9"
                color="#475569"
                fontSize="xs"
                textTransform="none"
              >
                Somente leitura • edição exclusiva do Administrador
              </Badge>
            ) : (
              <Badge
                display="inline-flex"
                alignItems="center"
                gap={2}
                px="9px"
                py="3px"
                borderRadius="full"
                bg={connectionActive ? "#dcfce7" : "#fee2e2"}
                color={connectionActive ? "#15803d" : "#b91c1c"}
                fontSize="xs"
                textTransform="none"
                whiteSpace="nowrap"
              >
                <Box w="7px" h="7px" borderRadius="full" bg="currentColor" />
                {connectionActive ? "Servidor Online" : "Servidor Offline"}
              </Badge>
            )}
          </Flex>

          {activePage === "query" ? (
            <Stack spacing="18px">
              {demoMode && (
                <Alert
                  status={demoLimitReached ? "error" : "info"}
                  bg={demoLimitReached ? "#fee2e2" : "#eff6ff"}
                  border={`1px solid ${demoLimitReached ? "#fecaca" : "#bfdbfe"}`}
                  borderRadius="8px"
                  color={demoLimitReached ? "#b91c1c" : "#1e40af"}
                >
                  <AlertDescription fontSize="sm">
                    Modo Demonstração: {demoQueriesRemaining}/{DEMO_QUERY_LIMIT} perguntas
                    restantes nesta sessão. O limite é controlado neste navegador e não é
                    imposto pelo backend.
                  </AlertDescription>
                </Alert>
              )}
              <Alert
                status="warning"
                bg="#fffbeb"
                border="1px solid #fde68a"
                borderRadius="8px"
                color="#92400e"
                alignItems="flex-start"
                py="11px"
                px="14px"
                fontSize="13px"
              >
                <Box mt="2px" mr={3} fontWeight="bold" aria-hidden="true">
                  !
                </Box>
                <AlertDescription fontSize="13px" lineHeight="1.5">
                  <Text as="span" fontWeight="semibold">
                    Aviso de Transparência:
                  </Text>{" "}
                  As consultas e resumos são gerados por Inteligência Artificial e podem conter
                  imprecisões. Confira sempre o SQL gerado antes de tomar decisões.
                </AlertDescription>
              </Alert>

              <SurfaceCard mb={0}>
                <CardBody p="20px">
                  <form onSubmit={submitQuestion}>
                    <FormControl>
                      <FormLabel fontSize="14px" fontWeight="700" color="#0f172a" mb={2}>
                        O que você deseja saber sobre os dados hoje?
                      </FormLabel>
                      <Textarea
                        value={question}
                        onChange={(event) => setQuestion(event.target.value.slice(0, 500))}
                        placeholder="Digite sua pergunta em linguagem natural..."
                        minH="92px"
                        resize="vertical"
                        bg="white"
                        borderColor="#cbd5e1"
                        borderRadius="8px"
                        fontSize="14px"
                        _hover={{ borderColor: "#94a3b8" }}
                        _focusVisible={{
                          borderColor: "#2563eb",
                          boxShadow: "0 0 0 1px #2563eb",
                        }}
                        aria-label="Pergunta em linguagem natural"
                      />
                    </FormControl>
                    <Flex
                      mt="10px"
                      justify="space-between"
                      align={{ base: "flex-start", sm: "center" }}
                      gap={3}
                      wrap="wrap"
                    >
                      <Text fontSize="12px" color="#64748b">
                        {question.length} / 500 caracteres
                      </Text>
                      <HStack spacing={2}>
                        <Button
                          variant="outline"
                          size="sm"
                          borderColor="#cbd5e1"
                          color="#1e293b"
                          onClick={() => {
                            setQuestion("");
                            setResult(null);
                            setTableFilter("");
                          }}
                          isDisabled={!question && !result}
                        >
                          Limpar
                        </Button>
                        <Button
                          type="submit"
                          size="sm"
                          bg="#2563eb"
                          color="white"
                          borderRadius="8px"
                          _hover={{ bg: "#1d4ed8" }}
                          _active={{ bg: "#1e40af" }}
                          isDisabled={!question.trim() || loading || demoLimitReached}
                          leftIcon={loading ? <Spinner size="xs" /> : undefined}
                        >
                          {loading ? "Consultando..." : "Gerar e Executar Consulta"}
                        </Button>
                      </HStack>
                    </Flex>
                  </form>
                </CardBody>
              </SurfaceCard>

              <SurfaceCard mb={0}>
                <CardBody p="20px">
                  <Text fontSize="14px" fontWeight="700" mb="10px">
                    Perguntas de Exemplo (disparam consulta real)
                  </Text>
                  <Grid templateColumns={{ base: "1fr", md: "repeat(2, minmax(0, 1fr))" }} gap={4}>
                    {examples.map((example) => (
                      <GridItem key={example}>
                        <Button
                          w="100%"
                          h="auto"
                          minH="40px"
                          px="10px"
                          py="10px"
                          justifyContent="flex-start"
                          whiteSpace="normal"
                          textAlign="left"
                          fontSize="13px"
                          fontWeight="normal"
                          color="#334155"
                          bg="#f8fafc"
                          border="1px solid #e2e8f0"
                          borderRadius="8px"
                          _hover={{ bg: "#f1f5f9", borderColor: "#cbd5e1" }}
                          onClick={() => void executeQuestion(example)}
                          isDisabled={loading || demoLimitReached}
                        >
                          {example}
                        </Button>
                      </GridItem>
                    ))}
                  </Grid>
                </CardBody>
              </SurfaceCard>

              {loading && (
                <SurfaceCard>
                  <CardBody p="20px">
                    <HStack color="#475569" fontSize="sm">
                      <Spinner size="sm" color="#2563eb" />
                      <Text>Gerando SQL e consultando a base SQLite demonstrativa...</Text>
                    </HStack>
                  </CardBody>
                </SurfaceCard>
              )}

              {result && (
                <Stack spacing={4}>
                  {result.limite_aplicado && (
                    <Alert
                      status="warning"
                      bg="#fffbeb"
                      border="1px solid #fde68a"
                      color="#92400e"
                      borderRadius="8px"
                      fontSize="13px"
                    >
                      O retorno atingiu o limite de 1.000 linhas. Refine a pergunta para consultar
                      um conjunto menor de registros.
                    </Alert>
                  )}
                  {result.state === "success" && (
                    <Alert
                      status="info"
                      bg="#eff6ff"
                      border="1px solid #bfdbfe"
                      color="#1e40af"
                      borderRadius="8px"
                      px="14px"
                      py="11px"
                      fontSize="13px"
                    >
                      <AlertDescription>
                        <Text as="span" fontWeight="700">
                          Resumo Automático:
                        </Text>{" "}
                        {summarizeResults(result.dados)}
                      </AlertDescription>
                    </Alert>
                  )}
                  {result.esclarecimento && (
                    <SurfaceCard>
                      <CardBody p="20px">
                        <Heading size="sm" mb={1}>
                          Esclarecimento de Ambiguidade
                        </Heading>
                        <Text mb={4} color="#64748b" fontSize="sm">
                          O assistente identificou mais de uma interpretação possível antes de
                          consultar o banco
                        </Text>
                        <Box
                          mb={4}
                          p={4}
                          bg="#f8fafc"
                          border="1px solid #e2e8f0"
                          borderRadius="8px"
                        >
                          <Text color="#64748b" fontSize="xs" fontWeight="semibold" mb={1}>
                            Pergunta enviada
                          </Text>
                          <Text color="#0f172a" fontSize="sm" fontWeight="semibold">
                            {question}
                          </Text>
                        </Box>
                        <Alert
                          status="info"
                          bg="#eff6ff"
                          border="1px solid #bfdbfe"
                          borderRadius="8px"
                          color="#1e40af"
                          mb={4}
                        >
                          <AlertDescription fontSize="sm">
                            {result.esclarecimento.pergunta} Nenhuma consulta SQL foi executada.
                            Selecione uma opção e confirme para continuar.
                          </AlertDescription>
                        </Alert>
                        <Stack align="stretch" spacing={3}>
                          {orderClarificationOptions(
                            question,
                            result.esclarecimento.opcoes,
                          ).map((option, index) => {
                            const display = getClarificationOptionDisplay(question, option);
                            return (
                              <Button
                                key={`${option}-${index}`}
                                variant="outline"
                                justifyContent="flex-start"
                                whiteSpace="normal"
                                h="auto"
                                minH="56px"
                                py={3}
                                px={4}
                                textAlign="left"
                                borderColor={
                                  selectedClarificationOption === option ? "#2563eb" : "#cbd5e1"
                                }
                                bg={selectedClarificationOption === option ? "#eff6ff" : "white"}
                                onClick={() => chooseClarification(option)}
                                isDisabled={loading || demoLimitReached}
                              >
                                <Stack align="flex-start" spacing={1}>
                                  <Text color="#0f172a" fontSize="sm" fontWeight="semibold">
                                    {display.title}
                                  </Text>
                                  {display.description && (
                                    <Text color="#64748b" fontSize="xs" fontWeight="normal">
                                      {display.description}
                                    </Text>
                                  )}
                                </Stack>
                              </Button>
                            );
                          })}
                        </Stack>
                        <Flex justify="flex-end" gap={2} mt={5} wrap="wrap">
                          <Button
                            variant="outline"
                            borderColor="#cbd5e1"
                            color="#334155"
                            onClick={cancelClarification}
                            isDisabled={loading}
                          >
                            Cancelar Pergunta
                          </Button>
                          <Button
                            bg="#2563eb"
                            color="white"
                            _hover={{ bg: "#1d4ed8" }}
                            onClick={confirmClarification}
                            isDisabled={
                              !selectedClarificationOption || loading || demoLimitReached
                            }
                          >
                            Confirmar e Executar Consulta
                          </Button>
                        </Flex>
                      </CardBody>
                    </SurfaceCard>
                  )}
                  <Grid
                    templateColumns={{ base: "1fr", md: "repeat(2, minmax(0, 1fr))" }}
                    gap="16px"
                    alignItems="stretch"
                  >
                    <SurfaceCard>
                      <CardBody p="20px">
                        <Flex justify="space-between" align="center" gap={3} mb={4}>
                          <Heading size="sm" color="#0f172a" fontSize="14px">
                            {result.state === "clarification"
                              ? "Esclarecimento necessário"
                              : "Consulta SQL Executada"}
                          </Heading>
                          <Badge
                            px={2.5}
                            py={1}
                            borderRadius="full"
                            bg={
                              result.state === "success"
                                ? "#dcfce7"
                                : result.state === "blocked" || result.state === "error"
                                  ? "#fee2e2"
                                  : result.state === "clarification"
                                    ? "#dbeafe"
                                    : "#fffbeb"
                            }
                            color={
                              result.state === "success"
                                ? "#15803d"
                                : result.state === "blocked" || result.state === "error"
                                  ? "#b91c1c"
                                  : result.state === "clarification"
                                    ? "#1d4ed8"
                                    : "#92400e"
                            }
                            textTransform="none"
                            fontSize="xs"
                          >
                            {result.state === "success"
                              ? "SELECT Validado"
                              : result.state === "blocked"
                                ? "Consulta Bloqueada"
                                : result.state === "error"
                                  ? "Erro na execução"
                                  : result.state === "clarification"
                                    ? "Aguardando esclarecimento"
                                    : "Fora do Escopo"}
                          </Badge>
                        </Flex>
                        {result.state !== "success" && (
                          <Alert
                            status={
                              result.state === "blocked"
                                ? "error"
                                : result.state === "error"
                                  ? "error"
                                : result.state === "clarification"
                                  ? "info"
                                  : "warning"
                            }
                            bg={
                              result.state === "blocked"
                                ? "#fef2f2"
                                : result.state === "error"
                                  ? "#fef2f2"
                                : result.state === "clarification"
                                  ? "#eff6ff"
                                  : "#fffbeb"
                            }
                            borderRadius="8px"
                            mb={3}
                            py={2}
                            fontSize="sm"
                          >
                            <AlertDescription>
                              {result.explicacao ||
                                "A pergunta não pôde ser atendida pelas tabelas disponíveis."}
                            </AlertDescription>
                          </Alert>
                        )}
                        <Flex justify="flex-end" mb={2}>
                          <Button
                            size="xs"
                            variant="ghost"
                            color="#64748b"
                            onClick={() => void copySql()}
                            isDisabled={!result.sql}
                          >
                            Copiar SQL
                          </Button>
                        </Flex>
                        {result.sql ? (
                          <SqlCode sql={result.sql} />
                        ) : (
                          <Box
                            bg="#f8fafc"
                            border="1px dashed #cbd5e1"
                            borderRadius="8px"
                            px={4}
                            py={6}
                          >
                            <Text color="#64748b" fontSize="sm">
                              Nenhuma consulta SQL foi gerada para esta pergunta.
                            </Text>
                          </Box>
                        )}
                        {(result.state === "success" || result.source === "manual") &&
                          isElevatedProfile && (
                            <Box w="100%" mt={4} pt={3} borderTop="1px solid #e2e8f0">
                              {!sqlEditing ? (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  borderColor="#cbd5e1"
                                  onClick={() => {
                                    setEditedSql(result.sql);
                                    setSqlEditing(true);
                                  }}
                                >
                                  Editar SQL manualmente
                                </Button>
                              ) : (
                                <Stack spacing={3}>
                                  <Text color="#64748b" fontSize="xs">
                                    Modo de edição explícito. O backend valida novamente o SELECT,
                                    tabelas e colunas antes de executar.
                                  </Text>
                                  <Textarea
                                    value={editedSql}
                                    onChange={(event) => setEditedSql(event.target.value)}
                                    maxLength={5000}
                                    minH="150px"
                                    fontFamily="mono"
                                    fontSize="sm"
                                    aria-label="Editar consulta SQL"
                                  />
                                  <Flex gap={2} wrap="wrap">
                                    <Button
                                      size="sm"
                                      bg="#2563eb"
                                      color="white"
                                      onClick={executeEditedSql}
                                      isDisabled={
                                        !editedSql.trim() || loading || demoLimitReached
                                      }
                                    >
                                      {loading ? "Executando..." : "Executar SQL Editado"}
                                    </Button>
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      onClick={() => {
                                        setSqlEditing(false);
                                        setEditedSql(result.sql);
                                      }}
                                    >
                                      Cancelar edição
                                    </Button>
                                  </Flex>
                                </Stack>
                              )}
                            </Box>
                          )}
                      </CardBody>
                    </SurfaceCard>

                    <SurfaceCard>
                      <CardBody
                        p="20px"
                        display="flex"
                        flexDirection="column"
                        alignItems="flex-start"
                      >
                        <Heading size="sm" color="#0f172a" fontSize="14px" mb={2}>
                          Explicação em Português Simples
                        </Heading>
                        <Text color="#334155" fontSize="13.5px" lineHeight="1.6" flex="1">
                          {result.explicacao ||
                            "A consulta foi processada sem uma explicação adicional."}
                        </Text>
                        {result.state === "success" && !isVisitor && (
                          <Button
                            mt={5}
                            size="sm"
                            variant="outline"
                            borderColor="#cbd5e1"
                            color="#334155"
                            _hover={{ bg: "#f8fafc" }}
                            onClick={openCreateFavorite}
                          >
                            Salvar Favorita
                          </Button>
                        )}
                        {result.state === "success" && (
                          <Box w="100%" mt={4} pt={3} borderTop="1px solid #e2e8f0">
                            <Textarea
                              value={feedbackComment}
                              onChange={(event) =>
                                setFeedbackComment(event.target.value.slice(0, 300))
                              }
                              maxLength={300}
                              placeholder="Comentário opcional (até 300 caracteres)"
                              aria-label="Comentário opcional sobre a resposta"
                              size="sm"
                              resize="vertical"
                              mb={2}
                            />
                            <Flex
                              justify="space-between"
                              align={{ base: "flex-start", sm: "center" }}
                              gap={2}
                              wrap="wrap"
                            >
                              <Text fontSize="12px" color="#64748b">
                                Esta resposta foi útil? · {feedbackComment.length}/300
                              </Text>
                              {feedback !== null && (
                                <Badge
                                  bg="#dcfce7"
                                  color="#15803d"
                                  textTransform="none"
                                >
                                  Avaliação salva
                                </Badge>
                              )}
                              <HStack spacing={2}>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  borderColor={feedback === "useful" ? "#16a34a" : "#cbd5e1"}
                                  color={feedback === "useful" ? "#15803d" : "#1e293b"}
                                  bg={feedback === "useful" ? "#f0fdf4" : "white"}
                                  onClick={() => void submitFeedback("useful")}
                                >
                                  Útil
                                </Button>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  borderColor={feedback === "not_useful" ? "#b91c1c" : "#cbd5e1"}
                                  color={feedback === "not_useful" ? "#b91c1c" : "#1e293b"}
                                  bg={feedback === "not_useful" ? "#fef2f2" : "white"}
                                  onClick={() => void submitFeedback("not_useful")}
                                >
                                  Não útil
                                </Button>
                              </HStack>
                            </Flex>
                          </Box>
                        )}
                      </CardBody>
                    </SurfaceCard>
                  </Grid>

                  {result.state === "success" && (
                    <SurfaceCard>
                      <CardBody p="20px">
                        <Flex
                          justify="space-between"
                          align={{ base: "flex-start", sm: "center" }}
                          gap={3}
                          mb={4}
                          wrap="wrap"
                        >
                          <Box>
                            <Heading size="sm" color="#0f172a">
                              Tabela de Resultados ({filteredRows.length} linhas)
                          </Heading>
                          <Text mt={1} fontSize="xs" color="#64748b">
                            {sortedRows.length
                              ? `${resultPage * resultPageSize + 1}–${Math.min(
                                  (resultPage + 1) * resultPageSize,
                                  sortedRows.length,
                                )} de ${sortedRows.length} registros`
                              : `0 de ${result.dados.length} registros`}
                            {result.tempo_ms > 0
                              ? ` · ${result.tempo_ms.toLocaleString("pt-BR")} ms`
                              : ""}
                          </Text>
                        </Box>
                        <Input
                          value={tableFilter}
                          onChange={(event) => setTableFilter(event.target.value)}
                          onChangeCapture={() => setResultPage(0)}
                          placeholder="Filtrar resultado na tela..."
                          aria-label="Filtrar resultados da tabela"
                          maxW={{ base: "100%", sm: "260px" }}
                          size="sm"
                          bg="white"
                          borderColor="#cbd5e1"
                          borderRadius="8px"
                          _focusVisible={{
                            borderColor: "#2563eb",
                            boxShadow: "0 0 0 1px #2563eb",
                          }}
                        />
                      </Flex>
                      {result.dados.length && columns.length ? (
                        filteredRows.length ? (
                          <Box>
                          <TableContainer>
                            <Table size="sm">
                              <Thead bg="#f8fafc">
                                <Tr>
                                  {columns.map((column) => (
                                    <Th
                                      key={column}
                                      color="#475569"
                                      fontSize="xs"
                                      textTransform="none"
                                      borderColor="#e2e8f0"
                                      aria-sort={
                                        sortColumn === column
                                          ? sortDirection === "asc"
                                            ? "ascending"
                                            : "descending"
                                          : "none"
                                      }
                                    >
                                      <Button
                                        variant="ghost"
                                        size="xs"
                                        px={0}
                                        color="#475569"
                                        fontWeight="600"
                                        _hover={{ bg: "transparent", color: "#0f172a" }}
                                        onClick={() => {
                                          setResultPage(0);
                                          if (sortColumn === column) {
                                            setSortDirection((direction) =>
                                              direction === "asc" ? "desc" : "asc",
                                            );
                                          } else {
                                            setSortColumn(column);
                                            setSortDirection("asc");
                                          }
                                        }}
                                      >
                                        {column.replaceAll("_", " ")}
                                        {sortColumn === column
                                          ? sortDirection === "asc"
                                            ? " ↑"
                                            : " ↓"
                                          : ""}
                                      </Button>
                                    </Th>
                                  ))}
                                </Tr>
                              </Thead>
                              <Tbody>
                                {visibleRows.map((row, rowIndex) => (
                                  <Tr key={rowIndex} _hover={{ bg: "#f8fafc" }}>
                                    {columns.map((column) => (
                                      <Td
                                        key={column}
                                        color="#334155"
                                        borderColor="#f1f5f9"
                                        fontSize="sm"
                                      >
                                        {displayValue(row[column])}
                                      </Td>
                                    ))}
                                  </Tr>
                                ))}
                              </Tbody>
                            </Table>
                          </TableContainer>
                          {resultPageCount > 1 && (
                            <Flex justify="space-between" align="center" mt={4}>
                              <Text color="#64748b" fontSize="sm">
                                Página {resultPage + 1} de {resultPageCount}
                              </Text>
                              <HStack>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  isDisabled={resultPage === 0}
                                  onClick={() => setResultPage((page) => page - 1)}
                                >
                                  Anterior
                                </Button>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  isDisabled={resultPage + 1 >= resultPageCount}
                                  onClick={() => setResultPage((page) => page + 1)}
                                >
                                  Próxima
                                </Button>
                              </HStack>
                            </Flex>
                          )}
                          </Box>
                        ) : (
                          <Text py={5} textAlign="center" color="#64748b" fontSize="sm">
                            Nenhum registro corresponde ao filtro informado.
                          </Text>
                        )
                      ) : (
                        <Text py={5} color="#64748b" fontSize="sm">
                          {result.state === "success"
                            ? "A consulta foi executada, mas não retornou registros."
                            : "Os resultados não estão disponíveis para esta consulta."}
                        </Text>
                      )}
                    </CardBody>
                    </SurfaceCard>
                  )}
                  {result?.state === "success" && (
                    <SurfaceCard>
                      <CardBody p="20px">
                        <Flex
                          justify="space-between"
                          align={{ base: "flex-start", md: "center" }}
                          direction={{ base: "column", md: "row" }}
                          gap={3}
                          mb={5}
                        >
                          <Box>
                            <Heading size="sm" fontSize="15px">
                              Visualização Gráfica e Exportação
                            </Heading>
                            <Text mt={1} color="#64748b" fontSize="12.5px">
                              {chartModel
                                ? `${chartModel.numericColumn.replaceAll("_", " ")} por ${chartModel.categoryColumn.replaceAll("_", " ")}`
                                : "Exporte os dados retornados pela consulta."}
                            </Text>
                          </Box>
                          <HStack spacing={2} flexWrap="wrap">
                            {chartModel && (
                              <Select
                                aria-label="Tipo de gráfico"
                                value={chartType}
                                onChange={(event) => setChartType(event.target.value as ChartType)}
                                size="sm"
                                w="130px"
                                bg="white"
                                borderColor="#cbd5e1"
                              >
                                <option value="bar">Barras</option>
                                <option value="line">Linhas</option>
                                <option value="pie">Pizza</option>
                              </Select>
                            )}
                            <Button size="sm" variant="outline" onClick={exportResultsCsv}>
                              Exportar CSV
                            </Button>
                            <Button size="sm" variant="outline" onClick={exportResultsReport}>
                              Exportar JSON / Relatório
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={exportResultsXlsx}
                              isDisabled={!columns.length}
                            >
                              Exportar XLSX
                            </Button>
                            <Button size="sm" variant="outline" onClick={exportResultsPdf}>
                              Exportar PDF
                            </Button>
                          </HStack>
                        </Flex>
                        {chartModel && chartType === "bar" && (
                          <Stack spacing={3} py={2}>
                            {chartModel.rows.map((row) => (
                              <Flex key={row.label} align="center" gap={3}>
                                <Text
                                  w="110px"
                                  flexShrink={0}
                                  fontSize="13px"
                                  fontWeight="semibold"
                                  noOfLines={1}
                                  title={row.label}
                                >
                                  {row.label}
                                </Text>
                                <Box
                                  flex="1"
                                  h="24px"
                                  bg="#e2e8f0"
                                  borderRadius="6px"
                                  overflow="hidden"
                                >
                                  <Flex
                                    w={`${chartMaximum > 0 ? Math.max((row.value / chartMaximum) * 100, 2) : 0}%`}
                                    minW={row.value > 0 ? "36px" : 0}
                                    h="100%"
                                    align="center"
                                    justify="flex-end"
                                    px={2}
                                    bg="#2563eb"
                                    color="white"
                                    fontSize="12px"
                                    fontWeight="semibold"
                                    whiteSpace="nowrap"
                                    overflow="hidden"
                                  >
                                    {displayValue(row.value)}
                                  </Flex>
                                </Box>
                              </Flex>
                            ))}
                          </Stack>
                        )}
                        {chartModel && chartType === "line" && (
                          <Box role="img" aria-label="Gráfico de linhas dos resultados">
                            <svg viewBox="0 0 640 220" width="100%" height="220">
                              <line
                                x1="20"
                                y1="190"
                                x2="620"
                                y2="190"
                                stroke="#cbd5e1"
                                strokeWidth="1"
                              />
                              <polyline
                                points={linePoints}
                                fill="none"
                                stroke="#2563eb"
                                strokeWidth="3"
                                strokeLinejoin="round"
                                strokeLinecap="round"
                              />
                              {chartModel.rows.map((row, index) => {
                                const x =
                                  chartModel.rows.length > 1
                                    ? 30 + (index / (chartModel.rows.length - 1)) * 580
                                    : 320;
                                const y =
                                  190 -
                                  (Math.max(row.value, 0) / (chartMaximum || 1)) * 160;
                                return (
                                  <circle
                                    key={row.label}
                                    cx={x}
                                    cy={y}
                                    r="5"
                                    fill="#2563eb"
                                  >
                                    <title>{`${row.label}: ${displayValue(row.value)}`}</title>
                                  </circle>
                                );
                              })}
                            </svg>
                            <Flex wrap="wrap" gap={3} fontSize="xs" color="#475569">
                              {chartModel.rows.map((row, index) => (
                                <Text key={row.label}>
                                  {index + 1}. {row.label}: {displayValue(row.value)}
                                </Text>
                              ))}
                            </Flex>
                          </Box>
                        )}
                        {chartModel && chartType === "pie" && (
                          <Flex
                            direction={{ base: "column", sm: "row" }}
                            align="center"
                            justify="center"
                            gap={6}
                            py={2}
                          >
                            <Box
                              role="img"
                              aria-label="Gráfico de pizza dos resultados"
                              w="190px"
                              h="190px"
                              borderRadius="full"
                              flexShrink={0}
                              style={{
                                background: pieSegments.length
                                  ? `conic-gradient(${pieSegments
                                      .map(
                                        (segment) =>
                                          `${segment.color} ${segment.start}% ${segment.end}%`,
                                      )
                                      .join(", ")})`
                                  : "#e2e8f0",
                              }}
                            />
                            <Stack spacing={2}>
                              {pieSegments.map((segment) => (
                                <HStack key={segment.label} fontSize="sm">
                                  <Box w={3} h={3} borderRadius="sm" bg={segment.color} />
                                  <Text color="#334155">{segment.label}</Text>
                                  <Text color="#64748b">{displayValue(segment.value)}</Text>
                                </HStack>
                              ))}
                              {!pieSegments.length && (
                                <Text color="#64748b" fontSize="sm">
                                  Não há valores positivos para este gráfico.
                                </Text>
                              )}
                            </Stack>
                          </Flex>
                        )}
                        <Text mt={4} pt={3} borderTop="1px solid #e2e8f0" color="#64748b" fontSize="12.5px">
                          <Text as="span" fontWeight="semibold" color="#334155">
                            Proteção LGPD Ativa:
                          </Text>{" "}
                          Os dados exibidos e exportados são exatamente os retornados pela API,
                          incluindo CPFs já mascarados.
                        </Text>
                      </CardBody>
                    </SurfaceCard>
                  )}
                </Stack>
              )}
            </Stack>
              ) : activePage === "connections" ? (
                <Stack spacing="18px">
                  <SurfaceCard>
                    <CardBody p="20px">
                      <Heading size="sm">
                        Parâmetros de Conexão (referência do protótipo)
                      </Heading>
                      <Text mt={2} mb={5} color="#64748b" fontSize="xs">
                        Valores de configuração documentados, não carregados dinamicamente. O
                        status abaixo verifica apenas se o endpoint /api/health responde.
                      </Text>
                      <Grid
                        templateColumns={{
                          base: "1fr",
                          md: "repeat(2, minmax(0, 1fr))",
                          xl: "repeat(4, minmax(0, 1fr))",
                        }}
                        gap={4}
                      >
                        {[
                          { label: "Motor", value: "SQLite 3 / Relacional" },
                          {
                            label: "Caminho padrão (DATABASE_PATH)",
                            value: "backend/data/assistente-nlsql.db",
                          },
                          {
                            label: "Modo das consultas NL",
                            value: "Somente leitura (SELECT)",
                          },
                        ].map((parameter) => (
                          <Box
                            key={parameter.label}
                            p={4}
                            border="1px solid #e2e8f0"
                            borderRadius="10px"
                            bg="#ffffff"
                          >
                            <Text color="#64748b" fontSize="xs" fontWeight="semibold">
                              {parameter.label}
                            </Text>
                            <Text mt={2} color="#0f172a" fontSize="sm" fontWeight="medium">
                              {parameter.value}
                            </Text>
                          </Box>
                        ))}
                        <Box
                          p={4}
                          border="1px solid #e2e8f0"
                          borderRadius="10px"
                          bg="#ffffff"
                        >
                          <Text color="#64748b" fontSize="xs" fontWeight="semibold">
                            Status
                          </Text>
                          <Badge
                            mt={2}
                            px={2}
                            py={1}
                            borderRadius="full"
                            bg={connectionActive ? "#dcfce7" : "#fee2e2"}
                            color={connectionActive ? "#15803d" : "#b91c1c"}
                            whiteSpace="normal"
                            textTransform="none"
                            fontSize="xs"
                          >
                            {connectionActive
                              ? "Servidor da API acessível"
                              : "API indisponível"}
                          </Badge>
                        </Box>
                      </Grid>
                    </CardBody>
                  </SurfaceCard>

                  <SurfaceCard>
                    <CardBody p="20px">
                      <Flex
                        justify="space-between"
                        align={{ base: "flex-start", md: "center" }}
                        direction={{ base: "column", md: "row" }}
                        gap={3}
                        mb={4}
                      >
                        <Box>
                          <Heading size="sm">Mapeamento de Tabelas e Proteção LGPD</Heading>
                          <Text mt={1} color="#64748b" fontSize="xs">
                            Estrutura carregada diretamente do esquema atual do SQLite.
                          </Text>
                        </Box>
                        <Select
                          aria-label="Selecionar tabela do esquema"
                          value={selectedSchemaTable}
                          onChange={(event) => setSelectedSchemaTable(event.target.value)}
                          isDisabled={!schemaTables.length}
                          maxW={{ base: "100%", md: "300px" }}
                          size="sm"
                          borderColor="#cbd5e1"
                          borderRadius="8px"
                        >
                          {schemaTables.map((table) => (
                            <option key={table.name} value={table.name}>
                              {table.name}
                            </option>
                          ))}
                        </Select>
                      </Flex>
                      <TableContainer>
                        <Table size="sm">
                          <Thead bg="#f8fafc">
                            <Tr>
                              <Th color="#475569" textTransform="none">Coluna</Th>
                              <Th color="#475569" textTransform="none">Tipo</Th>
                              <Th color="#475569" textTransform="none">Chave</Th>
                              <Th color="#475569" textTransform="none">Referência</Th>
                              <Th color="#475569" textTransform="none">Proteção LGPD</Th>
                            </Tr>
                          </Thead>
                          <Tbody>
                            {schemaTables
                              .find((table) => table.name === selectedSchemaTable)
                              ?.columns.map((column) => (
                              <Tr key={column.name}>
                                <Td color="#0f172a" fontFamily="mono">{column.name}</Td>
                                <Td color="#475569">{column.type}</Td>
                                <Td>
                                  {column.key ? (
                                    <Badge bg="#dbeafe" color="#1d4ed8">
                                      {column.key}
                                    </Badge>
                                  ) : (
                                    <Text color="#94a3b8">—</Text>
                                  )}
                                </Td>
                                <Td color="#475569">{column.reference || "—"}</Td>
                                <Td>
                                  <Badge
                                    px={2}
                                    py={1}
                                    borderRadius="full"
                                    bg={column.protected ? "#fef3c7" : "#f1f5f9"}
                                    color={column.protected ? "#b45309" : "#475569"}
                                    textTransform="none"
                                  >
                                    {column.protected
                                      ? "Mascarada na resposta pelo backend"
                                      : "Normal"}
                                  </Badge>
                                </Td>
                              </Tr>
                              ))}
                          </Tbody>
                        </Table>
                      </TableContainer>
                      {!schemaTables.length && (
                        <Text py={5} color="#64748b" fontSize="sm">
                          Nenhuma tabela foi retornada pelo backend.
                        </Text>
                      )}
                    </CardBody>
                  </SurfaceCard>
                </Stack>
              ) : activePage === "glossary" ? (
                <Stack spacing="18px">
                  <SurfaceCard>
                    <CardBody p="20px">
                      <Heading size="sm" fontSize="14px" mb={4}>
                        Termos de Negócio Cadastrados
                      </Heading>
                      <TableContainer>
                        <Table size="sm">
                          <Thead bg="#f8fafc">
                            <Tr>
                              <Th color="#475569" textTransform="none">Termo de Negócio</Th>
                              <Th color="#475569" textTransform="none">Expressão SQL Padronizada</Th>
                              <Th color="#475569" textTransform="none">Descrição</Th>
                            </Tr>
                          </Thead>
                          <Tbody>
                            {glossaryTerms.map((entry) => (
                              <Tr key={entry.term}>
                                <Td color="#0f172a" fontWeight="semibold">{entry.term}</Td>
                                <Td color="#1d4ed8" fontFamily="mono">{entry.expression}</Td>
                                <Td color="#475569">{entry.description}</Td>
                              </Tr>
                            ))}
                          </Tbody>
                        </Table>
                      </TableContainer>
                    </CardBody>
                  </SurfaceCard>

                  <SurfaceCard>
                    <CardBody p="20px">
                      <Heading size="sm" fontSize="14px" mb={4}>
                        Matriz de Acesso às Tabelas por Perfil (RBAC)
                      </Heading>
                      <TableContainer>
                        <Table size="sm">
                          <Thead bg="#f8fafc">
                            <Tr>
                              <Th color="#475569" textTransform="none">Tabela do Banco</Th>
                              <Th color="#475569" textTransform="none">Visitante (Demo)</Th>
                              <Th color="#475569" textTransform="none">Usuário Comum</Th>
                              <Th color="#475569" textTransform="none">Gestor</Th>
                              <Th color="#475569" textTransform="none">Administrador</Th>
                            </Tr>
                          </Thead>
                          <Tbody>
                            {ACCESS_MATRIX.map((row) => (
                              <Tr key={row.table}>
                                <Td color="#0f172a" fontFamily="mono">{row.table}</Td>
                                {[row.visitor, row.client, row.manager, row.admin].map((access, index) => (
                                  <Td key={`${row.table}-${index}`}>
                                    {access === "Base Exemplo" ? (
                                      <Text color="#475569" fontSize="sm">{access}</Text>
                                    ) : (
                                      <Badge
                                        px={2}
                                        py={1}
                                        borderRadius="full"
                                        bg={access === "Permitido" ? "#dcfce7" : "#fee2e2"}
                                        color={access === "Permitido" ? "#15803d" : "#b91c1c"}
                                        textTransform="none"
                                        whiteSpace="nowrap"
                                      >
                                        {access}
                                      </Badge>
                                    )}
                                  </Td>
                                ))}
                              </Tr>
                            ))}
                          </Tbody>
                        </Table>
                      </TableContainer>
                    </CardBody>
                  </SurfaceCard>
                </Stack>
              ) : activePage === "audit" ? (
                <Stack spacing="18px">
                  <Grid
                    templateColumns={{
                      base: "1fr",
                      sm: "repeat(2, minmax(0, 1fr))",
                      xl: "repeat(4, minmax(0, 1fr))",
                    }}
                    gap={4}
                  >
                    {[
                      {
                        label: "Consultas no Mês",
                        value: auditMetrics.total.toLocaleString("pt-BR"),
                        detail: "Atualizado em tempo real (API)",
                      },
                      {
                        label: "Taxa de Sucesso",
                        value: `${auditMetrics.successRate.toLocaleString("pt-BR", {
                          minimumFractionDigits: 1,
                          maximumFractionDigits: 1,
                        })}%`,
                        detail: "Meta: ≥ 80%",
                      },
                      {
                        label: "Tempo Médio Resposta",
                        value: `${(auditMetrics.averageMs / 1000).toLocaleString("pt-BR", {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })} s`,
                        detail: "Meta: ≤ 15 s",
                      },
                      {
                        label: "Bloqueios de Segurança",
                        value: auditMetrics.blockedCount.toLocaleString("pt-BR"),
                        detail: "Proteção LGPD e Somente Leitura",
                      },
                    ].map((metric) => (
                      <SurfaceCard key={metric.label}>
                        <CardBody p="20px">
                          <Text color="#64748b" fontSize="xs" fontWeight="semibold">
                            {metric.label}
                          </Text>
                          <Text mt={2} color="#0f172a" fontSize="2xl" fontWeight="bold">
                            {metric.value}
                          </Text>
                          <Text mt={1} color="#15803d" fontSize="xs">
                            {metric.detail}
                          </Text>
                        </CardBody>
                      </SurfaceCard>
                    ))}
                  </Grid>

                  <SurfaceCard>
                    <CardBody p="20px">
                      <Flex
                        justify="space-between"
                        align={{ base: "flex-start", md: "center" }}
                        direction={{ base: "column", md: "row" }}
                        gap={3}
                        mb={4}
                      >
                        <Heading size="sm">
                          Logs de Auditoria Imutáveis
                        </Heading>
                        <Badge
                          px={3}
                          py={2}
                          borderRadius="full"
                          bg="#f1f5f9"
                          color="#475569"
                          textTransform="none"
                        >
                          Edição/Exclusão desabilitada por segurança
                        </Badge>
                      </Flex>
                      <TableContainer>
                        <Table size="sm">
                          <Thead bg="#f8fafc">
                            <Tr>
                              <Th color="#475569" textTransform="none">Data / Hora</Th>
                              <Th color="#475569" textTransform="none">Usuário</Th>
                              <Th color="#475569" textTransform="none">Pergunta / Evento</Th>
                              <Th color="#475569" textTransform="none">Tempo</Th>
                              <Th color="#475569" textTransform="none">Situação</Th>
                            </Tr>
                          </Thead>
                          <Tbody>
                            {history.map((item) => {
                              const status = historyStatus(item.status);
                              const auditLabel =
                                status.label === "Bloqueada (LGPD / Escopo)"
                                  ? "Bloqueado (LGPD / Escopo)"
                                  : status.label;
                              return (
                                <Tr key={item.id}>
                                  <Td color="#475569" whiteSpace="nowrap">
                                    {formatDateTimeInSaoPaulo(item.criado_em)}
                                  </Td>
                                  <Td color="#475569" whiteSpace="nowrap">
                                    {item.usuario || "Não identificado"}
                                  </Td>
                                  <Td color="#0f172a" minW="260px">
                                    <Text>{item.pergunta_nl}</Text>
                                    {item.avaliacao_util !== null && (
                                      <Badge
                                        mt={1}
                                        bg={item.avaliacao_util ? "#dcfce7" : "#fee2e2"}
                                        color={item.avaliacao_util ? "#15803d" : "#b91c1c"}
                                        textTransform="none"
                                      >
                                        Avaliação salva: {item.avaliacao_util ? "Útil" : "Não útil"}
                                      </Badge>
                                    )}
                                    {item.avaliacao_comentario && (
                                      <Text mt={1} color="#64748b" fontSize="xs">
                                        Comentário: {item.avaliacao_comentario}
                                      </Text>
                                    )}
                                    {item.avaliacao_comentario && (
                                      <Text mt={1} color="#64748b" fontSize="xs">
                                        Comentário: {item.avaliacao_comentario}
                                      </Text>
                                    )}
                                  </Td>
                                  <Td color="#64748b" whiteSpace="nowrap">{item.tempo_ms} ms</Td>
                                  <Td>
                                    <Badge
                                      px={2}
                                      py={1}
                                      borderRadius="full"
                                      bg={status.background}
                                      color={status.color}
                                      textTransform="none"
                                    >
                                      {auditLabel}
                                    </Badge>
                                  </Td>
                                </Tr>
                              );
                            })}
                          </Tbody>
                        </Table>
                      </TableContainer>
                      {!history.length && (
                        <Text py={6} color="#64748b" fontSize="sm">
                          Ainda não há registros de auditoria.
                        </Text>
                      )}
                    </CardBody>
                  </SurfaceCard>
                </Stack>
          ) : (
            <Stack spacing="18px">
              <SurfaceCard>
                <CardBody p="20px">
                  <Box mb={5}>
                    <Heading size="sm">Consultas Favoritas</Heading>
                  </Box>
                  {favorites.length ? (
                    <Grid
                      templateColumns={{ base: "1fr", md: "repeat(3, 1fr)" }}
                      gap={4}
                    >
                      {favorites.map((favorite) => (
                        <Flex
                          key={favorite.id}
                          direction="column"
                          align="stretch"
                          gap={3}
                          p={4}
                          border="1px solid #e2e8f0"
                          borderRadius="10px"
                        >
                          <Badge
                            alignSelf="flex-start"
                            px={2}
                            py={0.5}
                            borderRadius="full"
                            bg="#e2e8f0"
                            color="#334155"
                            textTransform="none"
                            fontSize="xs"
                          >
                            Salva
                          </Badge>
                          <Text fontWeight="bold" color="#0f172a" fontSize="14px">
                            {favorite.titulo}
                          </Text>
                          <Text color="#475569" fontSize="12.5px" minH="38px">
                            {favorite.pergunta_nl}
                          </Text>
                          <HStack mt="auto" spacing={2} flexWrap="wrap">
                            <Button
                              size="xs"
                              bg="#2563eb"
                              color="white"
                              _hover={{ bg: "#1d4ed8" }}
                              onClick={() => executeSavedFavorite(favorite)}
                            >
                              Executar Agora
                            </Button>
                            <Button
                              size="xs"
                              variant="outline"
                              borderColor="#cbd5e1"
                              onClick={() => openRenameFavorite(favorite)}
                            >
                              Renomear
                            </Button>
                            <Button
                              size="xs"
                              variant="ghost"
                              color="#b91c1c"
                              onClick={() => {
                                setFavoriteToDelete(favorite);
                                deleteDialog.onOpen();
                              }}
                            >
                              Excluir
                            </Button>
                          </HStack>
                        </Flex>
                      ))}
                    </Grid>
                  ) : (
                    <Text
                      py={6}
                      px={4}
                      color="#64748b"
                      fontSize="sm"
                      bg="#f8fafc"
                      border="1px dashed #e2e8f0"
                      borderRadius="10px"
                    >
                      Nenhuma consulta favorita salva. Execute uma consulta e use &quot;Salvar
                      Favorita&quot; nos resultados para adicioná-la.
                    </Text>
                  )}
                </CardBody>
              </SurfaceCard>

              <SurfaceCard>
                <CardBody p="20px">
                  <Flex
                    justify="space-between"
                    align={{ base: "stretch", md: "center" }}
                    direction={{ base: "column", md: "row" }}
                    gap={3}
                    mb={4}
                  >
                    <Heading size="sm">Histórico Recente</Heading>
                    <HStack spacing={2}>
                      <Input
                        value={historyFilter}
                        onChange={(event) => setHistoryFilter(event.target.value)}
                        placeholder="Filtrar por palavra-chave..."
                        aria-label="Filtrar histórico por palavra-chave"
                        w={{ base: "auto", md: "240px" }}
                        flex="1"
                        minW={0}
                        size="sm"
                        borderColor="#cbd5e1"
                        borderRadius="8px"
                      />
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => void refreshLists()}
                      >
                        Atualizar
                      </Button>
                    </HStack>
                  </Flex>
                  {filteredHistory.length ? (
                    <TableContainer>
                      <Table size="sm">
                        <Thead bg="#f8fafc">
                          <Tr>
                            <Th color="#475569" fontWeight="600" textTransform="none">
                              Data / Hora
                            </Th>
                            <Th color="#475569" fontWeight="600" textTransform="none">
                              Pergunta em Português
                            </Th>
                            <Th color="#475569" fontWeight="600" textTransform="none">
                              Status
                            </Th>
                            <Th
                              color="#475569"
                              fontWeight="600"
                              textTransform="none"
                              textAlign="right"
                            >
                              Ações
                            </Th>
                          </Tr>
                        </Thead>
                        <Tbody>
                          {filteredHistory.map((item) => {
                            const status = historyStatus(item.status);
                            const isSuccessful = item.status.trim().toLocaleLowerCase("pt-BR") === "sucesso";
                            return (
                              <Tr key={item.id} _hover={{ bg: "#f8fafc" }}>
                                <Td color="#475569" borderColor="#f1f5f9" whiteSpace="nowrap">
                                  {formatDateTimeInSaoPaulo(item.criado_em)}
                                </Td>
                                <Td color="#0f172a" borderColor="#f1f5f9" minW="260px">
                                  <Text>{item.pergunta_nl}</Text>
                                  <Text mt={1} color="#94a3b8" fontSize="xs">
                                    Usuário: {item.usuario || "Não identificado"}
                                  </Text>
                                  {item.avaliacao_util !== null && (
                                    <Badge
                                      mt={1}
                                      bg={item.avaliacao_util ? "#dcfce7" : "#fee2e2"}
                                      color={item.avaliacao_util ? "#15803d" : "#b91c1c"}
                                      textTransform="none"
                                    >
                                      Avaliação salva: {item.avaliacao_util ? "Útil" : "Não útil"}
                                    </Badge>
                                  )}
                                </Td>
                                <Td borderColor="#f1f5f9">
                                  <HStack spacing={2} wrap="wrap">
                                    <Badge
                                      px={2}
                                      py={1}
                                      borderRadius="full"
                                      bg={status.background}
                                      color={status.color}
                                      textTransform="none"
                                      whiteSpace="nowrap"
                                    >
                                      {status.label}
                                    </Badge>
                                    <Text color="#94a3b8" fontSize="xs" whiteSpace="nowrap">
                                      {item.tempo_ms} ms
                                    </Text>
                                  </HStack>
                                </Td>
                                <Td borderColor="#f1f5f9" textAlign="right">
                                  {isSuccessful ? (
                                    <Button
                                      size="xs"
                                      color="#1d4ed8"
                                      variant="outline"
                                      borderColor="#bfdbfe"
                                      onClick={() => void executeQuestion(item.pergunta_nl)}
                                    >
                                      Reexecutar
                                    </Button>
                                  ) : (
                                    <Button
                                      size="xs"
                                      color="#334155"
                                      bg="white"
                                      variant="outline"
                                      borderColor="#cbd5e1"
                                      onClick={() => showHistoryDetails(item)}
                                    >
                                      Ver Detalhes
                                    </Button>
                                  )}
                                </Td>
                              </Tr>
                            );
                          })}
                        </Tbody>
                      </Table>
                    </TableContainer>
                  ) : (
                    <Text py={6} color="#64748b" fontSize="sm">
                      {history.length
                        ? "Nenhum registro corresponde ao filtro informado."
                        : "Suas consultas aparecerão aqui após a primeira execução."}
                    </Text>
                  )}
                </CardBody>
              </SurfaceCard>
            </Stack>
          )}
        </Box>
      </Box>

      <Modal
        isOpen={historyDetailsModal.isOpen && selectedHistoryItem !== null}
        onClose={() => {
          historyDetailsModal.onClose();
          setSelectedHistoryItem(null);
        }}
        isCentered
      >
        <ModalOverlay />
        <ModalContent borderRadius="12px" mx={4}>
          <ModalHeader color="#0f172a" fontSize="lg">
            Detalhes da Consulta
          </ModalHeader>
          <ModalCloseButton />
          <ModalBody>
            {selectedHistoryItem && (() => {
              const normalizedStatus = selectedHistoryItem.status.trim().toLocaleLowerCase("pt-BR");
              const isBlocked = ["fora_escopo", "bloqueada", "bloqueado"].includes(normalizedStatus);
              const isClarification =
                normalizedStatus === "esclarecimento" ||
                normalizedStatus === "aguardando esclarecimento";
              const status = historyStatus(selectedHistoryItem.status);
              return (
                <Stack spacing={4}>
                  <Box>
                    <Text color="#64748b" fontSize="xs" fontWeight="semibold">
                      Pergunta original
                    </Text>
                    <Text mt={1} color="#0f172a" fontSize="sm">
                      {selectedHistoryItem.pergunta_nl}
                    </Text>
                  </Box>
                  <Flex justify="space-between" align="center" gap={3}>
                    <Box>
                      <Text color="#64748b" fontSize="xs" fontWeight="semibold">
                        Data / Hora
                      </Text>
                      <Text mt={1} color="#334155" fontSize="sm">
                        {formatDateTimeInSaoPaulo(selectedHistoryItem.criado_em)}
                      </Text>
                    </Box>
                    <Badge
                      px={2}
                      py={1}
                      borderRadius="full"
                      bg={status.background}
                      color={status.color}
                      textTransform="none"
                    >
                      {status.label}
                    </Badge>
                  </Flex>
                  <Box p={3} bg="#f8fafc" border="1px solid #e2e8f0" borderRadius="8px">
                    <Text color="#64748b" fontSize="xs" fontWeight="semibold">
                      Motivo retornado pela API
                    </Text>
                    <Text mt={1} color="#334155" fontSize="sm">
                      {selectedHistoryItem.explicacao_pt.trim() ||
                        "A API não retornou um motivo específico para este registro."}
                    </Text>
                  </Box>
                  <Alert
                    status={isBlocked ? "warning" : "info"}
                    bg={isBlocked ? "#fffbeb" : "#eff6ff"}
                    borderRadius="8px"
                    fontSize="sm"
                  >
                    <AlertDescription>
                      {isClarification
                        ? "Esta consulta solicitou esclarecimento de ambiguidade antes da geração do SQL."
                        : isBlocked
                          ? "Consulta bloqueada pela política de proteção de dados sensíveis (LGPD) e operação somente leitura."
                          : "A consulta foi registrada como erro. Confira o motivo acima antes de tentar novamente."}
                    </AlertDescription>
                  </Alert>
                </Stack>
              );
            })()}
          </ModalBody>
          <ModalFooter>
            <Button
              variant="outline"
              borderColor="#cbd5e1"
              onClick={() => {
                historyDetailsModal.onClose();
                setSelectedHistoryItem(null);
              }}
            >
              Fechar
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>

      <Modal isOpen={favoriteModal.isOpen} onClose={favoriteModal.onClose} isCentered>
        <ModalOverlay />
        <ModalContent borderRadius="12px" mx={4}>
          <form onSubmit={submitFavorite}>
            <ModalHeader color="#0f172a" fontSize="lg">
              {editingFavorite ? "Renomear consulta favorita" : "Salvar nos Favoritos"}
            </ModalHeader>
            <ModalCloseButton />
            <ModalBody>
              <FormControl isRequired>
                <FormLabel fontSize="sm" color="#475569">
                  Nome da consulta
                </FormLabel>
                <Input
                  value={favoriteTitle}
                  onChange={(event) => setFavoriteTitle(event.target.value)}
                  maxLength={120}
                  autoFocus
                  borderColor="#cbd5e1"
                  _focusVisible={{
                    borderColor: "#2563eb",
                    boxShadow: "0 0 0 1px #2563eb",
                  }}
                />
              </FormControl>
            </ModalBody>
            <ModalFooter gap={2}>
              <Button variant="ghost" onClick={favoriteModal.onClose}>
                Cancelar
              </Button>
              <Button
                type="submit"
                bg="#2563eb"
                color="white"
                _hover={{ bg: "#1d4ed8" }}
                isLoading={favoriteSaving}
                isDisabled={!favoriteTitle.trim()}
              >
                {editingFavorite ? "Salvar alterações" : "Salvar consulta"}
              </Button>
            </ModalFooter>
          </form>
        </ModalContent>
      </Modal>

      <Modal
        isOpen={glossaryModal.isOpen && isAdministrator}
        onClose={glossaryModal.onClose}
        isCentered
      >
        <ModalOverlay />
        <ModalContent borderRadius="12px" mx={4}>
          <form onSubmit={submitGlossaryTerm}>
            <ModalHeader color="#0f172a" fontSize="lg">
              Novo Termo no Glossário
            </ModalHeader>
            <ModalCloseButton />
            <ModalBody>
              <Stack spacing={4}>
                <FormControl isRequired>
                  <FormLabel fontSize="sm" color="#475569">
                    Termo de Negócio
                  </FormLabel>
                  <Input
                    value={newGlossaryTerm.term}
                    onChange={(event) =>
                      setNewGlossaryTerm((current) => ({ ...current, term: event.target.value }))
                    }
                    maxLength={100}
                    autoFocus
                    borderColor="#cbd5e1"
                  />
                </FormControl>
                <FormControl isRequired>
                  <FormLabel fontSize="sm" color="#475569">
                    Expressão SQL Padronizada
                  </FormLabel>
                  <Textarea
                    value={newGlossaryTerm.expression}
                    onChange={(event) =>
                      setNewGlossaryTerm((current) => ({
                        ...current,
                        expression: event.target.value,
                      }))
                    }
                    maxLength={500}
                    rows={3}
                    fontFamily="mono"
                    borderColor="#cbd5e1"
                  />
                </FormControl>
                <FormControl isRequired>
                  <FormLabel fontSize="sm" color="#475569">
                    Descrição
                  </FormLabel>
                  <Textarea
                    value={newGlossaryTerm.description}
                    onChange={(event) =>
                      setNewGlossaryTerm((current) => ({
                        ...current,
                        description: event.target.value,
                      }))
                    }
                    maxLength={300}
                    rows={3}
                    borderColor="#cbd5e1"
                  />
                </FormControl>
              </Stack>
            </ModalBody>
            <ModalFooter gap={2}>
              <Button variant="ghost" onClick={glossaryModal.onClose}>
                Cancelar
              </Button>
              <Button
                type="submit"
                bg="#2563eb"
                color="white"
                borderRadius="8px"
                _hover={{ bg: "#1d4ed8" }}
                isDisabled={
                  !newGlossaryTerm.term.trim() ||
                  !newGlossaryTerm.expression.trim() ||
                  !newGlossaryTerm.description.trim()
                }
              >
                Cadastrar Termo
              </Button>
            </ModalFooter>
          </form>
        </ModalContent>
      </Modal>

      <AlertDialog
        isOpen={deleteDialog.isOpen}
        leastDestructiveRef={cancelDeleteRef}
        onClose={() => {
          deleteDialog.onClose();
          setFavoriteToDelete(null);
        }}
        isCentered
      >
        <AlertDialogOverlay>
          <AlertDialogContent borderRadius="12px" mx={4}>
            <AlertDialogHeader fontSize="lg" fontWeight="semibold">
              Excluir consulta favorita?
            </AlertDialogHeader>
            <AlertDialogBody color="#64748b">
              A consulta “{favoriteToDelete?.titulo}” será removida permanentemente dos favoritos.
            </AlertDialogBody>
            <AlertDialogFooter gap={2}>
              <Button
                ref={cancelDeleteRef}
                variant="ghost"
                onClick={() => {
                  deleteDialog.onClose();
                  setFavoriteToDelete(null);
                }}
              >
                Cancelar
              </Button>
              <Button colorScheme="red" onClick={() => void deleteFavorite()}>
                Excluir
              </Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialogOverlay>
      </AlertDialog>
    </Flex>
  );
}
