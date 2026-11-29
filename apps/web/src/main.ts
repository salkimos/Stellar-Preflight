import { preflight, preflightBatch, parsePaymentsCsv, batchToCsv, type PreflightInput, type PreflightResult, type BatchResult } from "stellar-preflight";
import { connect, disconnect } from "./wallet.ts";
import sampleCsv from "../../../examples/payouts-testnet.csv?raw";
import fixtures from "../../../examples/testnet.json" with { type: "json" };

type Scenario = PreflightInput & { name: string; expect: string; rpcUrl?: string };

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const form = $<HTMLFormElement>("form");
const example = $<HTMLSelectElement>("example");
const network = $<HTMLSelectElement>("network");
const result = $<HTMLElement>("result");
const run = $<HTMLButtonElement>("run");
const busy = $<HTMLElement>("busy");
const FIELDS = ["network", "recipient", "asset", "amount", "from"] as const;

const scenarios = fixtures.scenarios as Scenario[];
scenarios.forEach((s, i) => example.add(new Option(`${s.name}  (${s.expect.toLowerCase()})`, String(i))));

function field(name: string) {
  return form.elements.namedItem(name) as HTMLInputElement | HTMLSelectElement;
}

function fill(input: Partial<PreflightInput>) {
  for (const f of FIELDS) field(f).value = input[f] ?? (f === "network" ? "testnet" : "");
  syncRpc();
}

function read(): PreflightInput {
  const v = (f: string) => field(f).value.trim();
  return {
    network: v("network") as PreflightInput["network"],
    recipient: v("recipient"),
    asset: v("asset"),
    amount: v("amount"),
    ...(v("from") ? { from: v("from") } : {}),
  };
}

function syncRpc() {
  $("rpc-row").hidden = network.value !== "mainnet";
}

const el = (tag: string, cls?: string, text?: string) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
};

const SUMMARY = {
  READY: "No problems found. The payment should go through.",
  WARNING: "The payment can work, but read the notes below first.",
  BLOCKED: "This payment would fail as described.",
};

function render(r: PreflightResult) {
  result.replaceChildren();
  result.append(el("div", `status ${r.status}`, r.status), el("p", "summary", SUMMARY[r.status]));

  const dl = el("dl");
  const row = (k: string, v?: string) => { if (v) dl.append(el("dt", "", k), el("dd", "", v)); };
  if (r.federation) {
    row("federation", `${r.federation.address} → ${r.federation.accountId}`);
    row("memo", r.federation.memo && `${r.federation.memo} (${r.federation.memoType ?? "text"})`);
  }
  if (r.recipient) {
    row("recipient", r.recipient.kind);
    if (r.recipient.kind === "muxed") row("base account", `${r.recipient.base}  id ${r.recipient.id}`);
  }
  if (r.asset) {
    row("asset", `${r.asset.kind}  ${r.asset.label}`);
    if (r.asset.contractId && r.asset.contractId !== r.asset.label) row("token contract", r.asset.contractId);
  }
  row("route", r.route?.replace("_", " "));
  if (dl.children.length) result.append(dl);

  if (r.issues.length) {
    const ul = el("ul", "issues");
    for (const i of r.issues) {
      const li = el("li", i.severity);
      li.append(el("div", "code", `${i.severity}  ${i.code}`), el("div", "", i.message));
      if (i.action) li.append(el("div", "action", i.action));
      ul.append(li);
    }
    result.append(ul);
  }

  const raw = el("details");
  raw.append(el("summary", "", "raw result"), el("pre", "", JSON.stringify(r, null, 2)));
  result.append(raw);
  result.hidden = false;
}

async function check() {
  const input = read();
  const rpcUrl = (field("rpc").value.trim() || undefined);
  const params = new URLSearchParams(input as unknown as Record<string, string>);
  if (rpcUrl) params.set("rpc", rpcUrl);
  history.replaceState(null, "", "?" + params);
  run.disabled = true;
  busy.hidden = false;
  try {
    render(await preflight(input, { rpcUrl }));
  } catch (e) {
    result.replaceChildren(el("p", "error", `Could not reach the network: ${(e as Error).message}`));
    result.hidden = false;
  } finally {
    run.disabled = false;
    busy.hidden = true;
  }
}

form.addEventListener("submit", (e) => {
  e.preventDefault();
  check();
});

example.addEventListener("change", () => {
  const s = scenarios[Number(example.value)];
  if (!s) return;
  const { name: _n, expect: _e, rpcUrl, ...input } = s;
  fill(input);
  field("rpc").value = rpcUrl ?? "";
  check();
});

network.addEventListener("change", syncRpc);
form.addEventListener("input", (e) => { if (e.target !== example) example.value = ""; });

// Prefilled links: ?network=testnet&recipient=...&asset=...&amount=...
const q = new URLSearchParams(location.search);
if (q.get("recipient")) {
  fill(Object.fromEntries(q) as Partial<PreflightInput>);
  field("rpc").value = q.get("rpc") ?? "";
  check();
}

// ---- batch ----

const csvText = $<HTMLTextAreaElement>("csv-text");
const batchRun = $<HTMLButtonElement>("batch-run");
const batchBusy = $<HTMLElement>("batch-busy");
const batchOut = $<HTMLElement>("batch-result");
const shorten = (s: string) => (s.length > 16 ? `${s.slice(0, 6)}…${s.slice(-4)}` : s);
const assetShort = (a: string) => (a.includes(":") ? `${a.split(":")[0]}:${shorten(a.split(":")[1])}` : shorten(a));

$<HTMLInputElement>("csv-file").addEventListener("change", async (e) => {
  const f = (e.target as HTMLInputElement).files?.[0];
  if (f) csvText.value = await f.text();
});

$("batch-sample").addEventListener("click", () => {
  csvText.value = sampleCsv;
  network.value = "testnet";
  syncRpc();
});

function download(name: string, text: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: "text/csv" }));
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

function renderBatch(b: BatchResult, lineErrors: { line: number; error: string }[]) {
  batchOut.replaceChildren();
  const s = b.summary;
  batchOut.append(el("div", "counts", `${s.total} payments: ${s.ready} ready, ${s.warning} warning, ${s.blocked} blocked${s.failed ? `, ${s.failed} failed` : ""}`));
  for (const e of lineErrors) batchOut.append(el("div", "row-errors", `line ${e.line}: ${e.error}`));

  if (s.issues.length) {
    const ul = el("ul", "groups");
    for (const i of s.issues) ul.append(el("li", "", `${String(i.rows).padStart(3, " ")}  ${i.code}`));
    batchOut.append(ul);
  }

  const table = el("table");
  const head = el("tr");
  for (const h of ["#", "recipient", "asset", "amount", "status", "issue"]) head.append(el("th", "", h));
  table.append(head);
  for (const row of b.rows) {
    const tr = el("tr");
    const status = "error" in row ? "ERROR" : row.result.status;
    const first = "error" in row ? row.error : row.result.issues.find((i) => i.severity !== "info")?.message ?? "";
    tr.append(
      el("td", "", String(row.index + 1)),
      el("td", "", shorten(row.input.recipient)),
      el("td", "", assetShort(row.input.asset)),
      el("td", "", row.input.amount),
      el("td", status, status),
      el("td", "msg", first),
    );
    tr.title = row.input.recipient;
    table.append(tr);
  }
  const wrap = el("div", "table-wrap");
  wrap.append(table);
  batchOut.append(wrap);

  const actions = el("div", "actions batch-actions");
  const csvBtn = el("button", "secondary", "Download results CSV") as HTMLButtonElement;
  csvBtn.type = "button";
  csvBtn.onclick = () => download("preflight-results.csv", batchToCsv(b));
  const jsonBtn = el("button", "secondary", "Download JSON") as HTMLButtonElement;
  jsonBtn.type = "button";
  jsonBtn.onclick = () => download("preflight-results.json", JSON.stringify(b, null, 2));
  actions.append(csvBtn, jsonBtn);
  batchOut.append(actions);
  batchOut.hidden = false;
}

batchRun.addEventListener("click", async () => {
  const net = network.value as PreflightInput["network"];
  const { payments, errors } = parsePaymentsCsv(csvText.value, net);
  if (!payments.length) {
    batchOut.replaceChildren(el("p", "error", errors[0]?.error ?? "no payments found"));
    batchOut.hidden = false;
    return;
  }
  batchRun.disabled = true;
  batchBusy.hidden = false;
  try {
    const b = await preflightBatch(payments, {
      rpcUrl: field("rpc").value.trim() || undefined,
      onProgress: (d, t) => { batchBusy.textContent = `checking ${d}/${t}…`; },
    });
    renderBatch(b, errors);
  } catch (e) {
    batchOut.replaceChildren(el("p", "error", (e as Error).message));
    batchOut.hidden = false;
  } finally {
    batchRun.disabled = false;
    batchBusy.hidden = true;
  }
});

// ---- wallet ----

const connectBtn = $<HTMLButtonElement>("connect");
let connected = "";
connectBtn.addEventListener("click", async () => {
  if (connected) {
    await disconnect();
    connected = "";
    field("from").value = "";
    connectBtn.textContent = "connect wallet";
    return;
  }
  connectBtn.disabled = true;
  try {
    connected = await connect(network.value as "testnet" | "mainnet");
    field("from").value = connected;
    connectBtn.textContent = "disconnect";
    example.value = "";
  } catch (e) {
    const msg = (e as { message?: string }).message;
    if (msg) console.warn("wallet:", msg);
  } finally {
    connectBtn.disabled = false;
  }
});

// #sample runs the bundled testnet payout list, so the batch view has a link.
if (location.hash === "#sample") {
  $("batch-sample").click();
  batchRun.click();
  $("batch").scrollIntoView();
}
