import type { PreflightInput } from "./preflight.ts";
import type { Network } from "./chain.ts";
import type { BatchResult } from "./batch.ts";

/** Minimal RFC 4180 parser: commas, quoted fields, doubled quotes, CRLF. */
export function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") { row.push(field); field = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.some((f) => f.trim() !== "")) rows.push(row);
      row = [];
    } else field += ch;
  }
  row.push(field);
  if (row.some((f) => f.trim() !== "")) rows.push(row);
  return rows;
}

const COLUMNS = ["recipient", "asset", "amount", "from"] as const;

export interface CsvPayments {
  payments: PreflightInput[];
  /** Line numbers (1-based, header is line 1) and what is wrong with them. */
  errors: { line: number; error: string }[];
}

/**
 * Read a payout list. Needs a header row with recipient, asset and amount;
 * from is optional. Extra columns (names, notes) are ignored.
 */
export function parsePaymentsCsv(text: string, network: Network): CsvPayments {
  const rows = parseCsvRows(text.replace(/^﻿/, ""));
  if (!rows.length) return { payments: [], errors: [{ line: 1, error: "empty file" }] };
  const header = rows[0].map((h) => h.trim().toLowerCase());
  const col = Object.fromEntries(COLUMNS.map((c) => [c, header.indexOf(c)])) as Record<(typeof COLUMNS)[number], number>;
  const missing = (["recipient", "asset", "amount"] as const).filter((c) => col[c] < 0);
  if (missing.length) return { payments: [], errors: [{ line: 1, error: `missing column: ${missing.join(", ")}` }] };

  const payments: PreflightInput[] = [];
  const errors: CsvPayments["errors"] = [];
  rows.slice(1).forEach((r, i) => {
    const get = (c: number) => (c >= 0 ? (r[c] ?? "").trim() : "");
    const p: PreflightInput = { network, recipient: get(col.recipient), asset: get(col.asset), amount: get(col.amount) };
    const from = get(col.from);
    if (from) p.from = from;
    if (!p.recipient || !p.asset || !p.amount) errors.push({ line: i + 2, error: "recipient, asset and amount are required" });
    else payments.push(p);
  });
  return { payments, errors };
}

const esc = (s: string) => (/[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);

/** One line per payment, in input order, ready to open in a spreadsheet. */
export function batchToCsv(batch: BatchResult): string {
  const lines = [["row", "recipient", "asset", "amount", "from", "status", "codes", "first_issue", "action"].join(",")];
  for (const row of batch.rows) {
    const { input } = row;
    const base = [String(row.index + 1), input.recipient, input.asset, input.amount, input.from ?? ""];
    if ("error" in row) {
      lines.push([...base, "ERROR", "", row.error, ""].map(esc).join(","));
      continue;
    }
    const issues = row.result.issues.filter((i) => i.severity !== "info");
    const first = issues[0];
    lines.push([...base, row.result.status, issues.map((i) => i.code).join(" "), first?.message ?? "", first?.action ?? ""].map(esc).join(","));
  }
  return lines.join("\n") + "\n";
}
