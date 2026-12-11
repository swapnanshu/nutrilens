/**
 * Lightweight RFC 4180 CSV parser (zero external deps) for INDB/IFCT/USDA/OFF exports.
 */
export function parseCsvRecords(content: string, delimiter = ','): Record<string, string>[] {
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;

  for (let i = 0; i < content.length; i++) {
    const ch = content[i];
    const next = content[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        currentField += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else if (ch !== undefined) {
        currentField += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      currentRow.push(currentField);
      currentField = '';
    } else if (ch === '\r' && next === '\n') {
      currentRow.push(currentField);
      rows.push(currentRow);
      currentRow = [];
      currentField = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      currentRow.push(currentField);
      rows.push(currentRow);
      currentRow = [];
      currentField = '';
    } else if (ch !== undefined) {
      currentField += ch;
    }
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField);
    rows.push(currentRow);
  }

  const headerRow = rows[0];
  if (!headerRow) return [];
  const headers = headerRow.map((h) => h.trim().replace(/^\uFEFF/, ''));

  const records: Record<string, string>[] = [];
  for (let r = 1; r < rows.length; r++) {
    const row = rows[r];
    if (!row || row.every((cell) => cell.trim() === '')) continue;
    const obj: Record<string, string> = {};
    for (let c = 0; c < headers.length; c++) {
      const key = headers[c];
      if (!key) continue;
      obj[key] = (row[c] ?? '').trim();
    }
    records.push(obj);
  }

  return records;
}

/**
 * Parses an optional nutrient value while strictly preserving null (NEVER zero-fills).
 * Empty strings, "NA", "N/A", "tr", "-", "--", "null" -> null.
 * Explicit "0" or "0.0" -> 0 (verified zero).
 */
export function parseOptionalNutrient(raw: unknown): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw >= 0 ? raw : null;
  }
  const str = String(raw).trim();
  if (
    str === '' ||
    /^(na|n\/a|null|none|nd|tr|trace|-|--|—)$/i.test(str)
  ) {
    return null;
  }
  const parsed = Number(str);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return null;
  }
  return parsed;
}

/**
 * Parses a required macro/energy number; returns null if missing/invalid so caller can skip corrupt rows.
 */
export function parseRequiredNutrient(raw: unknown): number | null {
  return parseOptionalNutrient(raw);
}
