import * as XLSX from 'xlsx';

export interface ParsedTabularData {
  headers: string[];
  rows: string[][];
  suggestedNameColIndex: number;
  suggestedRefColIndex: number; // -1 if none
  fileName: string;
  sourceType: 'csv' | 'excel';
}

const NAME_HEADER_HINTS = [
  /^(customer|client|recipient|buyer|consignee|full)?[\s_-]*name$/i,
  /^(customer|recipient|consignee|buyer|person|contact)$/i,
  /^ship[\s_-]*to$/i,
  /^deliver[\s_-]*to$/i,
];

const REF_HEADER_HINTS = [
  /^(order|invoice|ref|reference|tracking|awb|id|sku|code|batch)/i,
  /^(note|subtitle|company|department|city)$/i,
];

export async function parseSpreadsheetFile(file: File): Promise<ParsedTabularData> {
  const isCsv = /\.csv$/i.test(file.name);
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) {
    throw new Error('The uploaded workbook contains no sheets.');
  }

  const sheet = workbook.Sheets[firstSheetName];
  const rawRows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    defval: '',
    blankrows: false,
  });

  const normalizedRows: string[][] = rawRows
    .map((row) =>
      (Array.isArray(row) ? row : [row]).map((cell) => String(cell ?? '').trim())
    )
    .filter((row) => row.some((cell) => cell.length > 0));

  if (normalizedRows.length === 0) {
    throw new Error('The uploaded file is empty.');
  }

  const maxCols = Math.max(...normalizedRows.map((r) => r.length));
  const paddedRows = normalizedRows.map((r) => {
    const copy = [...r];
    while (copy.length < maxCols) copy.push('');
    return copy;
  });

  const firstRow = paddedRows[0];
  const hasLikelyHeader =
    paddedRows.length > 1 &&
    firstRow.some(
      (cell) =>
        NAME_HEADER_HINTS.some((rx) => rx.test(cell)) ||
        REF_HEADER_HINTS.some((rx) => rx.test(cell)) ||
        /^(email|phone|address|date|status|qty|quantity|amount)$/i.test(cell)
    );

  const headers = hasLikelyHeader
    ? firstRow.map((h, i) => h || `Column ${i + 1}`)
    : Array.from({ length: maxCols }, (_, i) => `Column ${i + 1}`);

  const dataRows = hasLikelyHeader ? paddedRows.slice(1) : paddedRows;

  let suggestedNameColIndex = headers.findIndex((h) =>
    NAME_HEADER_HINTS.some((rx) => rx.test(h))
  );
  if (suggestedNameColIndex === -1) suggestedNameColIndex = 0;

  let suggestedRefColIndex = headers.findIndex(
    (h, idx) => idx !== suggestedNameColIndex && REF_HEADER_HINTS.some((rx) => rx.test(h))
  );
  if (suggestedRefColIndex === -1 && maxCols > 1) {
    suggestedRefColIndex = suggestedNameColIndex === 0 ? 1 : 0;
  }

  return {
    headers,
    rows: dataRows,
    suggestedNameColIndex,
    suggestedRefColIndex,
    fileName: file.name,
    sourceType: isCsv ? 'csv' : 'excel',
  };
}

export type ManualDelimiterMode = 'auto' | 'comma' | 'newline' | 'tab';

export interface ParsedManualEntry {
  customerName: string;
  secondaryText: string;
}

export function parseBulkManualText(
  rawInput: string,
  mode: ManualDelimiterMode = 'auto'
): ParsedManualEntry[] {
  const trimmed = rawInput.trim();
  if (!trimmed) return [];

  const cleanToken = (val: string) =>
    val
      .replace(/^["'\s]+|["'\s]+$/g, '')
      .replace(/\s+/g, ' ')
      .trim();

  if (mode === 'comma') {
    return trimmed
      .split(/[,;\r\n]+/)
      .map(cleanToken)
      .filter((name) => name.length > 0)
      .map((customerName) => ({ customerName, secondaryText: '' }));
  }

  const lines = trimmed
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  const entries: ParsedManualEntry[] = [];

  for (const line of lines) {
    if (mode === 'tab' || (mode === 'auto' && line.includes('\t'))) {
      const [col1, col2] = line.split('\t').map((s) => cleanToken(s));
      if (col1) {
        entries.push({ customerName: col1, secondaryText: col2 || '' });
      }
      continue;
    }

    if (mode === 'auto' && line.includes('|')) {
      const [col1, col2] = line.split('|').map((s) => cleanToken(s));
      if (col1) {
        entries.push({ customerName: col1, secondaryText: col2 || '' });
      }
      continue;
    }

    // Auto mode: comma-separated list on one or multiple lines!
    if (mode === 'auto' && line.includes(',')) {
      const parts = line
        .split(',')
        .map(cleanToken)
        .filter((p) => p.length > 0);
      for (const part of parts) {
        entries.push({ customerName: part, secondaryText: '' });
      }
      continue;
    }

    const cleaned = cleanToken(line);
    if (cleaned) {
      entries.push({ customerName: cleaned, secondaryText: '' });
    }
  }

  return entries;
}
