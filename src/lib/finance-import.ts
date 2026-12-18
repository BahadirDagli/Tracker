/**
 * CSV import for bank exports. Built for the Sparkasse formats "CSV-CAMT V2",
 * "CSV-CAMT V8" and "CSV-MT940"; columns are found by their header names, so exports of other
 * banks (DKB, ING, Volksbank, N26) usually work as well.
 */
import { categorize, type FinanceCategory, type FinanceRule, type FinanceTransaction } from "@/lib/finance";

export type ParsedBooking = {
  dateKey: string;
  amountCents: number;
  counterparty: string;
  purpose: string;
  bookingText: string;
};

export type ImportPreview = {
  bookings: (ParsedBooking & { importHash: string; duplicate: boolean; categoryId: string | null })[];
  skippedPending: number;
  invalidRows: number;
  error: string | null;
};

/** Decodes as UTF-8 and falls back to Windows-1252, which the Sparkasse uses. */
export function decodeCsv(buffer: ArrayBuffer) {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buffer).replace(/^\uFEFF/, "");
  } catch {
    return new TextDecoder("windows-1252").decode(buffer);
  }
}

/** Splits CSV text into rows, honouring quotes. */
export function parseCsv(input: string, delimiter: string) {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let index = 0; index < input.length; index += 1) {
    const char = input[index];
    if (quoted) {
      if (char === '"' && input[index + 1] === '"') { field += '"'; index += 1; }
      else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"') quoted = true;
    else if (char === delimiter) { row.push(field); field = ""; }
    else if (char === "\n" || char === "\r") {
      if (char === "\r" && input[index + 1] === "\n") index += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += char;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows.filter((entry) => entry.some((cell) => cell.trim() !== ""));
}

const normalizeHeader = (value: string) => value.toLowerCase()
  .replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
  .replace(/[^a-z]/g, "");

const headerNames = {
  date: ["buchungstag", "buchungsdatum", "datum", "valutadatum", "wertstellung"],
  amount: ["betrag", "betrageur", "betragineur", "umsatz", "umsatzineur", "betrageuro", "buchungsbetrag"],
  counterparty: [
    "beguenstigterzahlungspflichtiger", "namezahlungsbeteiligter", "zahlungsempfaengerin", "zahlungspflichtiger",
    "auftraggeberempfaenger", "empfaenger", "zahlungsempfaenger", "gegenseite", "partnername", "name",
  ],
  purpose: ["verwendungszweck", "beschreibung", "transaktionsbeschreibung"],
  bookingText: ["buchungstext", "umsatztyp", "transaktionstyp"],
  info: ["info", "status"],
};

function findColumn(headers: string[], names: string[]) {
  for (const name of names) {
    const index = headers.indexOf(name);
    if (index >= 0) return index;
  }
  return -1;
}

/** "31.12.25", "31.12.2025" or "2025-12-31" as a date key. */
export function parseBankDate(value: string) {
  const trimmed = value.trim();
  let match = /^(\d{1,2})\.(\d{1,2})\.(\d{2}|\d{4})$/.exec(trimmed);
  if (match) {
    const year = match[3].length === 2 ? 2000 + Number(match[3]) : Number(match[3]);
    return `${year}-${match[2].padStart(2, "0")}-${match[1].padStart(2, "0")}`;
  }
  match = /^(\d{4})-(\d{2})-(\d{2})/.exec(trimmed);
  return match ? `${match[1]}-${match[2]}-${match[3]}` : null;
}

/** "-1.234,56" (German) or "-1234.56" as cents. */
export function parseBankAmount(value: string) {
  let raw = value.replace(/[€\s]|EUR/g, "");
  if (!raw) return null;
  if (raw.includes(",")) raw = raw.replace(/\./g, "").replace(",", ".");
  const number = Number(raw);
  return Number.isFinite(number) ? Math.round(number * 100) : null;
}

const squash = (value: string) => value.replace(/\s+/g, " ").trim();

/** Reads bookings from a bank CSV. */
export function parseBankCsv(text: string): { bookings: ParsedBooking[]; skippedPending: number; invalidRows: number; error: string | null } {
  const firstLines = text.split(/\r?\n/).slice(0, 30).join("\n");
  const delimiter = (firstLines.match(/;/g)?.length ?? 0) >= (firstLines.match(/,/g)?.length ?? 0) ? ";" : ",";
  const rows = parseCsv(text, delimiter);
  const headerIndex = rows.findIndex((row) => {
    const headers = row.map(normalizeHeader);
    return findColumn(headers, headerNames.date) >= 0 && findColumn(headers, headerNames.amount) >= 0;
  });
  if (headerIndex < 0) {
    return { bookings: [], skippedPending: 0, invalidRows: 0, error: "In der Datei wurde keine Kopfzeile mit Buchungstag und Betrag gefunden. Exportiere die Umsätze im Online-Banking als CSV (CAMT oder MT940)." };
  }
  const headers = rows[headerIndex].map(normalizeHeader);
  const column = {
    date: findColumn(headers, headerNames.date),
    amount: findColumn(headers, headerNames.amount),
    counterparty: findColumn(headers, headerNames.counterparty),
    purpose: findColumn(headers, headerNames.purpose),
    bookingText: findColumn(headers, headerNames.bookingText),
    info: findColumn(headers, headerNames.info),
  };
  const cell = (row: string[], index: number) => (index >= 0 ? squash(row[index] ?? "") : "");

  const bookings: ParsedBooking[] = [];
  let skippedPending = 0;
  let invalidRows = 0;
  for (const row of rows.slice(headerIndex + 1)) {
    if (/vorgemerkt|pending/i.test(cell(row, column.info))) { skippedPending += 1; continue; }
    const dateKey = parseBankDate(cell(row, column.date));
    const amountCents = parseBankAmount(cell(row, column.amount));
    if (!dateKey || amountCents === null) { invalidRows += 1; continue; }
    const bookingText = cell(row, column.bookingText);
    bookings.push({
      dateKey,
      amountCents,
      counterparty: cell(row, column.counterparty).slice(0, 200),
      purpose: (cell(row, column.purpose) || bookingText).slice(0, 500),
      bookingText,
    });
  }
  return { bookings, skippedPending, invalidRows, error: bookings.length ? null : "Die Datei enthält keine Buchungen, die gelesen werden konnten." };
}

/** FNV-1a, 2 × 32 bit, as hex. Good enough to recognise the same booking again. */
function hash(value: string) {
  let first = 0x811c9dc5;
  let second = 0x01000193 ^ 0x5bd1e995;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    first = Math.imul(first ^ code, 0x01000193) >>> 0;
    second = Math.imul(second ^ code, 0x5bd1e995) >>> 0;
  }
  return first.toString(16).padStart(8, "0") + second.toString(16).padStart(8, "0");
}

/**
 * Marks bookings that are already saved for the account. Identical bookings on
 * the same day (two coffees for 3,20 €) get a running number, so both are kept.
 */
export function buildImportPreview(text: string, accountId: string, existing: FinanceTransaction[], rules: FinanceRule[], categories: FinanceCategory[]): ImportPreview {
  const parsed = parseBankCsv(text);
  const known = new Set(existing.filter((transaction) => transaction.accountId === accountId && transaction.importHash).map((transaction) => transaction.importHash));
  const seen = new Map<string, number>();
  const bookings = parsed.bookings.map((booking) => {
    const base = [accountId, booking.dateKey, booking.amountCents, booking.counterparty.toLowerCase(), booking.purpose.toLowerCase()].join("|");
    const occurrence = (seen.get(base) ?? 0) + 1;
    seen.set(base, occurrence);
    const importHash = hash(`${base}|${occurrence}`);
    return {
      ...booking,
      importHash,
      duplicate: known.has(importHash),
      categoryId: categorize(rules, [booking.counterparty, booking.purpose, booking.bookingText], { amountCents: booking.amountCents, categories }),
    };
  });
  return { bookings, skippedPending: parsed.skippedPending, invalidRows: parsed.invalidRows, error: parsed.error };
}
