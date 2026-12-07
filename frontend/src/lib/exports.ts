import { strToU8, zipSync } from "fflate";

type ExportRow = Record<string, unknown>;

function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function escapeCsvCell(value: unknown): string {
  let text = value == null ? "" : String(value);
  if (typeof value === "string" && /^[\s]*[=+\-@]/.test(value)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}

function columnName(index: number): string {
  let name = "";
  let value = index + 1;
  while (value > 0) {
    const remainder = (value - 1) % 26;
    name = String.fromCharCode(65 + remainder) + name;
    value = Math.floor((value - 1) / 26);
  }
  return name;
}

function toCellXml(reference: string, value: unknown): string {
  if (value == null) return `<c r="${reference}"/>`;
  if (typeof value === "number" && Number.isFinite(value)) {
    return `<c r="${reference}"><v>${value}</v></c>`;
  }
  if (typeof value === "boolean") {
    return `<c r="${reference}" t="b"><v>${value ? 1 : 0}</v></c>`;
  }

  const text =
    typeof value === "string"
      ? value
      : typeof value === "object"
        ? JSON.stringify(value)
        : String(value);
  return `<c r="${reference}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(text ?? "")}</t></is></c>`;
}

export function createCsvContent(rows: ExportRow[], columns: string[]): string {
  const lines = [
    columns.map(escapeCsvCell).join(","),
    ...rows.map((row) => columns.map((column) => escapeCsvCell(row[column])).join(",")),
  ];
  return `\uFEFF${lines.join("\r\n")}`;
}

export function createXlsxBlob(rows: ExportRow[], columns: string[]): Blob {
  const sheetRows = [
    columns,
    ...rows.map((row) => columns.map((column) => row[column])),
  ];
  const sheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetData>${sheetRows
    .map(
      (row, rowIndex) =>
        `<row r="${rowIndex + 1}">${row
          .map((value, columnIndex) =>
            toCellXml(`${columnName(columnIndex)}${rowIndex + 1}`, value),
          )
          .join("")}</row>`,
    )
    .join("")}</sheetData>
</worksheet>`;
  const files = {
    "[Content_Types].xml": strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
</Types>`,
    ),
    "_rels/.rels": strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`,
    ),
    "xl/workbook.xml": strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets><sheet name="Resultados" sheetId="1" r:id="rId1"/></sheets>
</workbook>`,
    ),
    "xl/_rels/workbook.xml.rels": strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
</Relationships>`,
    ),
    "xl/worksheets/sheet1.xml": strToU8(sheetXml),
  };
  const bytes = zipSync(files, { level: 6 });
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  return new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
}

async function createTablePdfBlob(
  title: string,
  subtitle: string,
  rows: ExportRow[],
  columns: string[],
): Promise<Blob> {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([
    import("jspdf"),
    import("jspdf-autotable"),
  ]);
  const document = new jsPDF({ orientation: "landscape" });
  document.setFontSize(15);
  document.text(title, 14, 16);
  document.setFontSize(9);
  const subtitleLines = subtitle ? document.splitTextToSize(subtitle, 265) : [];
  if (subtitleLines.length) document.text(subtitleLines, 14, 24);
  const tableStartY = 29 + subtitleLines.length * 5;

  if (columns.length) {
    autoTable(document, {
      head: [columns],
      body: rows.map((row) =>
        columns.map((column) => {
          const value = row[column];
          if (value == null) return "—";
          if (typeof value === "number") {
            return Number.isInteger(value)
              ? value.toLocaleString("pt-BR")
              : value.toLocaleString("pt-BR", {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                });
          }
          return String(value);
        }),
      ),
      startY: tableStartY,
      styles: { fontSize: 8, cellPadding: 2, overflow: "linebreak" },
      headStyles: { fillColor: [248, 250, 252], textColor: [71, 85, 105] },
      margin: { left: 14, right: 14 },
    });
  } else {
    document.text("Não há registros para exibir.", 14, tableStartY);
  }

  const pdf = new Blob([document.output("arraybuffer")], { type: "application/pdf" });
  const signature = new Uint8Array(await pdf.slice(0, 4).arrayBuffer());
  if (
    pdf.size === 0 ||
    signature[0] !== 0x25 ||
    signature[1] !== 0x50 ||
    signature[2] !== 0x44 ||
    signature[3] !== 0x46
  ) {
    throw new Error("A biblioteca não gerou um arquivo PDF válido.");
  }
  return pdf;
}

export function createPdfBlob(
  question: string,
  rows: ExportRow[],
  columns: string[],
): Promise<Blob> {
  return createTablePdfBlob(
    "Relatório de consulta NL-SQL",
    `Pergunta: ${question}`,
    rows,
    columns,
  );
}

export function createAuditPdfBlob(
  title: string,
  subtitle: string,
  rows: ExportRow[],
  columns: string[],
): Promise<Blob> {
  return createTablePdfBlob(title, subtitle, rows, columns);
}
