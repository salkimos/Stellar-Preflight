import type { PreflightResult, Severity, BatchResult } from "@stellar-preflight/sdk";

const COLORS = { READY: 32, WARNING: 33, BLOCKED: 31 } as const;
const MARK: Record<Severity, string> = { blocking: "x", warning: "!", info: "-" };

export function format(r: PreflightResult, color = false): string {
  const paint = (code: number, s: string) => (color ? `\x1b[${code}m${s}\x1b[0m` : s);
  const dim = (s: string) => paint(2, s);
  const lines: string[] = [paint(COLORS[r.status], r.status)];

  if (r.federation) {
    const memo = r.federation.memo ? ` memo ${r.federation.memo}` : "";
    lines.push(`${dim("federation")} ${r.federation.address} -> ${r.federation.accountId}${memo}`);
  }
  if (r.recipient) {
    const extra = r.recipient.kind === "muxed" ? ` (base ${r.recipient.base}, id ${r.recipient.id})` : "";
    lines.push(`${dim("recipient")} ${r.recipient.kind}${extra}`);
  }
  if (r.asset) lines.push(`${dim("asset    ")} ${r.asset.kind} ${r.asset.label}`);
  if (r.asset?.contractId && r.asset.contractId !== r.asset.label) lines.push(`${dim("contract ")} ${r.asset.contractId}`);
  if (r.route) lines.push(`${dim("route    ")} ${r.route}`);

  if (r.issues.length) lines.push("");
  for (const i of r.issues) {
    lines.push(`${MARK[i.severity]} ${i.code}  ${i.message}`);
    if (i.action) lines.push(`  ${dim("->")} ${i.action}`);
  }
  return lines.join("\n");
}

const short = (s: string) => (s.length > 16 ? `${s.slice(0, 6)}...${s.slice(-4)}` : s);
const assetShort = (a: string) => (a.includes(":") ? `${a.split(":")[0]}:${short(a.split(":")[1])}` : short(a));

export function formatBatch(b: BatchResult, color = false): string {
  const paint = (code: number, s: string) => (color ? `\x1b[${code}m${s}\x1b[0m` : s);
  const lines: string[] = [];
  for (const row of b.rows) {
    const n = String(row.index + 1).padStart(3);
    const what = `${short(row.input.recipient).padEnd(16)} ${assetShort(row.input.asset).padEnd(20)} ${row.input.amount.padStart(10)}`;
    if ("error" in row) {
      lines.push(`${n}  ${paint(31, "ERROR  ")}  ${what}  ${row.error}`);
      continue;
    }
    const st = row.result.status;
    const first = row.result.issues.find((i) => i.severity !== "info");
    lines.push(`${n}  ${paint(COLORS[st], st.padEnd(7))}  ${what}  ${first?.code ?? ""}`);
  }
  const s = b.summary;
  lines.push("", `${s.total} payments: ${paint(32, `${s.ready} ready`)}, ${paint(33, `${s.warning} warning`)}, ${paint(31, `${s.blocked} blocked`)}${s.failed ? `, ${s.failed} failed` : ""}`);
  for (const i of s.issues) lines.push(`  ${String(i.rows).padStart(3)}  ${i.code}`);
  return lines.join("\n");
}
