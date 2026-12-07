const allowedTables = new Set(["tb_clientes", "tb_pedidos", "tb_produtos"]);
const forbiddenCommands =
  /\b(?:INSERT|UPDATE|DELETE|DROP|ALTER|TRUNCATE|EXEC|REPLACE|ATTACH|DETACH|PRAGMA|CREATE|VACUUM)\b/i;
const tableReference =
  /\b(?:FROM|JOIN)\s+(?:"([^"]+)"|`([^`]+)`|\[([^\]]+)\]|([a-z_][a-z0-9_$]*))/gi;
const fromClauseTerminators = new Set([
  "WHERE",
  "GROUP",
  "ORDER",
  "HAVING",
  "LIMIT",
  "UNION",
  "EXCEPT",
  "INTERSECT",
]);

function stripQuotedValues(sql: string): string | null {
  let result = "";
  for (let index = 0; index < sql.length; index += 1) {
    const character = sql[index];
    const next = sql[index + 1];

    if (character === "'" || character === '"' || character === "`" || character === "[") {
      const closingCharacter = character === "[" ? "]" : character;
      if (character === "'") {
        result += " ";
        let closed = false;
        for (index += 1; index < sql.length; index += 1) {
          if (sql[index] !== closingCharacter) continue;
          if (sql[index + 1] === closingCharacter) {
            index += 1;
            continue;
          }
          closed = true;
          break;
        }
        if (!closed) return null;
        continue;
      }

      const endIndex = sql.indexOf(closingCharacter, index + 1);
      if (endIndex < 0) return null;
      result += sql.slice(index + 1, endIndex);
      index = endIndex;
      continue;
    }

    if ((character === "-" && next === "-") || (character === "/" && next === "*")) {
      return null;
    }
    result += character;
  }
  return result;
}

function hasCommaSeparatedTables(sql: string): boolean {
  const activeFromDepths = new Set<number>();
  let depth = 0;

  for (let index = 0; index < sql.length; index += 1) {
    const character = sql[index];
    if (character === "'" || character === '"' || character === "`" || character === "[") {
      const closingCharacter = character === "[" ? "]" : character;
      for (index += 1; index < sql.length; index += 1) {
        if (sql[index] !== closingCharacter) continue;
        if (sql[index + 1] === closingCharacter) {
          index += 1;
          continue;
        }
        break;
      }
      continue;
    }
    if (character === "(") {
      depth += 1;
      continue;
    }
    if (character === ")") {
      activeFromDepths.delete(depth);
      depth = Math.max(0, depth - 1);
      continue;
    }
    if (character === "," && activeFromDepths.has(depth)) return true;
    if (!/[a-z_]/i.test(character)) continue;

    let end = index + 1;
    while (end < sql.length && /[a-z0-9_$]/i.test(sql[end])) end += 1;
    const token = sql.slice(index, end).toUpperCase();
    if (fromClauseTerminators.has(token)) activeFromDepths.delete(depth);
    if (token === "FROM") activeFromDepths.add(depth);
    index = end - 1;
  }

  return false;
}

export function validateReadOnlySelect(sql: string): boolean {
  const normalized = sql.trim();
  if (!normalized || !/^SELECT\b/i.test(normalized)) return false;

  const code = stripQuotedValues(normalized);
  if (code === null || forbiddenCommands.test(code)) return false;

  const withoutTrailingSemicolon = code.replace(/;\s*$/, "");
  if (withoutTrailingSemicolon.includes(";")) return false;

  if (hasCommaSeparatedTables(normalized)) return false;

  tableReference.lastIndex = 0;
  for (const match of withoutTrailingSemicolon.matchAll(tableReference)) {
    const table = (match[1] ?? match[2] ?? match[3] ?? match[4]).toLowerCase();
    if (!allowedTables.has(table)) return false;
  }

  return true;
}

export function applyResultLimit(sql: string): string {
  const withoutTrailingSemicolon = sql.trim().replace(/;\s*$/, "");
  return `SELECT * FROM (${withoutTrailingSemicolon}) AS _nlsql_result LIMIT 1000`;
}
