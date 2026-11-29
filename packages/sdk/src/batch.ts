import { preflight, type PreflightInput, type PreflightOptions, type PreflightResult, type Status } from "./preflight.ts";
import { rpcChain, type Network } from "./chain.ts";
import { cachedChain } from "./cache.ts";

export type BatchRow =
  | { index: number; input: PreflightInput; result: PreflightResult }
  | { index: number; input: PreflightInput; error: string };

export interface BatchSummary {
  total: number;
  ready: number;
  warning: number;
  blocked: number;
  /** Rows that could not be checked (network errors). */
  failed: number;
  /** Count of rows per non-info issue code, most common first. */
  issues: { code: string; severity: string; rows: number }[];
}

export interface BatchResult {
  summary: BatchSummary;
  rows: BatchRow[];
}

export interface BatchOptions extends PreflightOptions {
  /** Checks running at once. Keeps public RPC rate limits happy. Default 4. */
  concurrency?: number;
  onProgress?: (done: number, total: number) => void;
}

export const BATCH_LIMIT = 1000;

/** Check a list of payments. All rows must be on the same network. */
export async function preflightBatch(inputs: PreflightInput[], opts: BatchOptions = {}): Promise<BatchResult> {
  if (inputs.length > BATCH_LIMIT) throw new Error(`at most ${BATCH_LIMIT} payments per batch`);
  const networks = new Set(inputs.map((i) => i.network));
  if (networks.size > 1) throw new Error("all payments in a batch must use the same network");

  const network = (inputs[0]?.network ?? "testnet") as Network;
  const chain = cachedChain(opts.chain ?? rpcChain(network, opts.rpcUrl));
  const rows: BatchRow[] = new Array(inputs.length);
  let next = 0;
  let done = 0;

  async function worker() {
    while (next < inputs.length) {
      const index = next++;
      const input = inputs[index];
      try {
        rows[index] = { index, input, result: await preflight(input, { chain }) };
      } catch (e) {
        rows[index] = { index, input, error: (e as Error).message };
      }
      opts.onProgress?.(++done, inputs.length);
    }
  }

  const n = Math.max(1, Math.min(opts.concurrency ?? 4, inputs.length));
  await Promise.all(Array.from({ length: n }, worker));
  return { summary: summarize(rows), rows };
}

export function summarize(rows: BatchRow[]): BatchSummary {
  const count: Record<Status, number> = { READY: 0, WARNING: 0, BLOCKED: 0 };
  const issues = new Map<string, { code: string; severity: string; rows: number }>();
  let failed = 0;
  for (const row of rows) {
    if ("error" in row) {
      failed++;
      continue;
    }
    count[row.result.status]++;
    const seen = new Set<string>();
    for (const i of row.result.issues) {
      if (i.severity === "info" || seen.has(i.code)) continue;
      seen.add(i.code);
      const e = issues.get(i.code) ?? { code: i.code, severity: i.severity, rows: 0 };
      e.rows++;
      issues.set(i.code, e);
    }
  }
  return {
    total: rows.length,
    ready: count.READY,
    warning: count.WARNING,
    blocked: count.BLOCKED,
    failed,
    issues: [...issues.values()].sort((a, b) => b.rows - a.rows || a.code.localeCompare(b.code)),
  };
}
