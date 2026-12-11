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
