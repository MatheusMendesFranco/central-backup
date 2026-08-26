"use client";

import Papa from "papaparse";

const MAX_ROWS = 2_000;
const MAX_COLUMNS = 100;
const MAX_CELL_LENGTH = 2_000;

export type SpreadsheetPreview = {
  sheetNames: string[];
  sheets: Array<{ name: string; headers: string[]; rows: Array<Array<string | number | boolean | null>> }>;
};

type Cell = string | number | boolean | Date | null;
type Sheet = { name: string; data: Cell[][] };

function extensionOf(name: string): string {
  return name.toLowerCase().split(".").pop() || "";
}

function normalizedCell(value: Cell): string {
  const normalized = value instanceof Date ? value.toISOString() : String(value ?? "").trim();
  return normalized.slice(0, MAX_CELL_LENGTH);
}

function uniqueHeaders(row: Cell[]): string[] {
  const seen = new Map<string, number>();
  return row.slice(0, MAX_COLUMNS).map((value, index) => {
    const base = normalizedCell(value) || `Coluna ${index + 1}`;
    const count = (seen.get(base) || 0) + 1;
    seen.set(base, count);
    return count === 1 ? base : `${base} (${count})`;
  });
}

function parseDelimited(value: string): Sheet[] {
  const result = Papa.parse<Array<string | null>>(value, {
    skipEmptyLines: "greedy",
    transform: (cell) => cell.slice(0, MAX_CELL_LENGTH),
  });
  if (result.errors.length && !result.data.length) throw new Error("Não foi possível interpretar o arquivo de texto.");
  return [{ name: "Dados", data: result.data.slice(0, MAX_ROWS + 1) }];
}

async function readSheets(input: ArrayBuffer | string, name: string): Promise<Sheet[]> {
  if (typeof input === "string") return parseDelimited(input);
  const extension = extensionOf(name);
  if (extension === "csv") return parseDelimited(new TextDecoder("utf-8", { fatal: true }).decode(input));
  if (extension !== "xlsx") throw new Error("Use um arquivo XLSX ou CSV. O formato XLS legado pode apenas ser armazenado.");
  const { default: readXlsxFile } = await import("read-excel-file/browser");
  const sheets = await readXlsxFile(input);
  return sheets.slice(0, 5).map((sheet) => ({ name: sheet.sheet, data: sheet.data as Cell[][] }));
}

export async function parseLeadRows(input: ArrayBuffer | string, name: string): Promise<Record<string, string>[]> {
  const [sheet] = await readSheets(input, name);
  if (!sheet?.data.length) throw new Error("A lista não possui linhas de dados.");
  const headers = uniqueHeaders(sheet.data[0]);
  if (headers.length > MAX_COLUMNS) throw new Error("A lista ultrapassa o limite de 100 colunas.");
  const rows = sheet.data.slice(1, MAX_ROWS + 1).map((row) => Object.fromEntries(
    headers.map((header, index) => [header, normalizedCell(row[index] ?? null)]),
  )).filter((row) => Object.values(row).some(Boolean));
  if (!rows.length) throw new Error("A lista não possui linhas de dados.");
  return rows;
}

export async function parseSpreadsheetPreview(input: ArrayBuffer, name: string): Promise<SpreadsheetPreview> {
  const source = await readSheets(input, name);
  const sheets = source.slice(0, 5).map((sheet) => {
    const raw = sheet.data.slice(0, 51);
    const width = Math.min(25, Math.max(0, ...raw.map((row) => row.length)));
    return {
      name: sheet.name.slice(0, 80),
      headers: uniqueHeaders((raw[0] || []).slice(0, width)),
      rows: raw.slice(1).map((row) => row.slice(0, width).map((cell) => normalizedCell(cell))),
    };
  });
  return { sheetNames: sheets.map((sheet) => sheet.name), sheets };
}
