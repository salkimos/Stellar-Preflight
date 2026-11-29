import type { IncomingMessage, ServerResponse } from "node:http";
import { preflight, preflightBatch, BATCH_LIMIT, type PreflightInput, type PreflightOptions, type BatchOptions } from "@stellar-preflight/sdk";

const MAX_BODY = 16 * 1024;
const MAX_BATCH_BODY = 1024 * 1024;
const FIELDS = ["recipient", "asset", "amount"] as const;

export interface AppOptions {
  /** RPC url per network. Mainnet is disabled unless one is set. */
  rpc?: Partial<Record<PreflightInput["network"], string>>;
  /** Test hook: override how preflight is called. */
  run?: (input: PreflightInput, opts: PreflightOptions) => ReturnType<typeof preflight>;
  runBatch?: (inputs: PreflightInput[], opts: BatchOptions) => ReturnType<typeof preflightBatch>;
}

function send(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, {
    "content-type": "application/json",
    "access-control-allow-origin": "*",
    "access-control-allow-headers": "content-type",
    "access-control-allow-methods": "GET, POST, OPTIONS",
  });
  res.end(JSON.stringify(body, null, 2));
}

async function readJson(req: IncomingMessage, max = MAX_BODY): Promise<unknown> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > max) throw new Error("body too large");
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

function validate(body: unknown, defaultNetwork: unknown = "testnet"): PreflightInput | string {
  if (!body || typeof body !== "object") return "body must be a JSON object";
  const b = body as Record<string, unknown>;
  for (const f of FIELDS) if (typeof b[f] !== "string") return `"${f}" is required and must be a string`;
  const network = b.network ?? defaultNetwork;
  if (network !== "testnet" && network !== "mainnet") return `"network" must be "testnet" or "mainnet"`;
  if (b.from !== undefined && typeof b.from !== "string") return `"from" must be a string`;
  return {
    network,
    recipient: b.recipient as string,
    asset: b.asset as string,
    amount: b.amount as string,
    ...(b.from ? { from: b.from as string } : {}),
  };
}

function validateBatch(body: unknown): PreflightInput[] | string {
  if (!body || typeof body !== "object") return "body must be a JSON object";
  const b = body as Record<string, unknown>;
  if (!Array.isArray(b.payments) || !b.payments.length) return `"payments" must be a non-empty array`;
  if (b.payments.length > BATCH_LIMIT) return `at most ${BATCH_LIMIT} payments per request`;
  const out: PreflightInput[] = [];
  for (const [i, p] of b.payments.entries()) {
    const v = validate(p, b.network ?? "testnet");
    if (typeof v === "string") return `payments[${i}]: ${v}`;
    out.push(v);
  }
  if (new Set(out.map((p) => p.network)).size > 1) return "all payments must use the same network";
  return out;
}

export function createHandler(opts: AppOptions = {}) {
  const run = opts.run ?? preflight;
  const runBatch = opts.runBatch ?? preflightBatch;

  return async (req: IncomingMessage, res: ServerResponse) => {
    const path = new URL(req.url ?? "/", "http://x").pathname;

    if (req.method === "OPTIONS") return send(res, 204, null);
    if (req.method === "GET" && path === "/health") return send(res, 200, { ok: true });
    if (path !== "/preflight" && path !== "/preflight/batch") return send(res, 404, { error: "not found" });
    if (req.method !== "POST") return send(res, 405, { error: "use POST" });

    if (path === "/preflight/batch") {
      let body: unknown;
      try {
        body = await readJson(req, MAX_BATCH_BODY);
      } catch (e) {
        return send(res, 400, { error: `invalid request body: ${(e as Error).message}` });
      }
      const inputs = validateBatch(body);
      if (typeof inputs === "string") return send(res, 400, { error: inputs });
      const rpcUrl = opts.rpc?.[inputs[0].network];
      if (inputs[0].network === "mainnet" && !rpcUrl) {
        return send(res, 400, { error: "mainnet is not configured on this server" });
      }
      try {
        return send(res, 200, await runBatch(inputs, { rpcUrl }));
      } catch (e) {
        return send(res, 502, { error: `network error: ${(e as Error).message}` });
      }
    }

    let body: unknown;
    try {
      body = await readJson(req);
    } catch (e) {
      return send(res, 400, { error: `invalid request body: ${(e as Error).message}` });
    }

    const input = validate(body);
    if (typeof input === "string") return send(res, 400, { error: input });

    const rpcUrl = opts.rpc?.[input.network];
    if (input.network === "mainnet" && !rpcUrl) {
      return send(res, 400, { error: "mainnet is not configured on this server" });
    }

    try {
      return send(res, 200, await run(input, { rpcUrl }));
    } catch (e) {
      return send(res, 502, { error: `network error: ${(e as Error).message}` });
    }
  };
}
