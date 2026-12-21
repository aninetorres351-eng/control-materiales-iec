import * as XLSX from 'xlsx';

/**
 * Parses tab-separated text copied from Excel or Google Sheets.
 * Properly handles cells wrapped in double quotes containing internal newlines
 * (\n / \r\n) and escaped double quotes (""), without freezing on large batches.
 */
export function parseExcelTsv(rawText: string): string[][] {
  if (!rawText) return [];

  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentCell = '';
  let inQuotes = false;

  const len = rawText.length;

  for (let i = 0; i < len; i += 1) {
    const ch = rawText[i];

    if (inQuotes) {
      if (ch === '"') {
        if (i + 1 < len && rawText[i + 1] === '"') {
          currentCell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else if (ch === '\r') {
        // Skip CR inside quoted cells; LF will normalize to space below
      } else if (ch === '\n') {
        // Collapse internal multiline breaks inside Excel cells to a single space
        currentCell += ' ';
      } else {
        currentCell += ch;
      }
    } else if (ch === '"' && currentCell.length === 0) {
      inQuotes = true;
    } else if (ch === '\t') {
      currentRow.push(currentCell.replace(/\s+/g, ' ').trim());
      currentCell = '';
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && i + 1 < len && rawText[i + 1] === '\n') {
        i += 1;
      }
      currentRow.push(currentCell.replace(/\s+/g, ' ').trim());
      if (currentRow.some((cell) => cell.length > 0)) {
        rows.push(currentRow);
      }
      currentRow = [];
      currentCell = '';
    } else {
      currentCell += ch;
    }
  }

  // Flush final cell/row
  if (currentCell.length > 0 || currentRow.length > 0) {
    currentRow.push(currentCell.replace(/\s+/g, ' ').trim());
    if (currentRow.some((cell) => cell.length > 0)) {
      rows.push(currentRow);
    }
  }

  return rows;
}

/**
 * Normalizes a header cell label for flexible matching (lowercase, no accents/symbols).
 */
export function normalizeHeaderKey(value: string | null | undefined): string {
  return (value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

/**
 * Parses an uploaded .xlsx, .xls, or .csv file into a 2D array of trimmed strings.
 */
export async function parseSpreadsheetFile(file: File): Promise<string[][]> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) {
    throw new Error('El archivo no contiene hojas de cálculo.');
  }
  const sheet = workbook.Sheets[firstSheetName];
  const rawRows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    defval: '',
    raw: false,
  });

  const rows: string[][] = [];
  for (const rawRow of rawRows) {
    if (!Array.isArray(rawRow)) continue;
    const cleaned = rawRow.map((cell) =>
      String(cell ?? '')
        .replace(/\s+/g, ' ')
        .trim()
    );
    if (cleaned.some((cell) => cell.length > 0)) {
      rows.push(cleaned);
    }
  }
  return rows;
}

/**
 * Downloads a clean .xlsx template containing the exact header columns and widths.
 */
export function downloadExcelTemplate(params: {
  sheetName: string;
  headers: string[];
  colWidths: number[];
  filename: string;
}): void {
  const { sheetName, headers, colWidths, filename } = params;
  const workbook = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([headers]);
  ws['!cols'] = colWidths.map((wch) => ({ wch }));
  XLSX.utils.book_append_sheet(workbook, ws, sheetName);
  XLSX.writeFile(workbook, filename);
}
