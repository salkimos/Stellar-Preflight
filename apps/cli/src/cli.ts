#!/usr/bin/env node
import { parseArgs } from "node:util";
import { readFileSync, writeFileSync } from "node:fs";
import { preflight, preflightBatch, parsePaymentsCsv, batchToCsv, type PreflightResult } from "@stellar-preflight/sdk";
import { format, formatBatch } from "./format.ts";

const USAGE = `usage: stellar-preflight --to <address> --asset <asset> --amount <n> [options]
       stellar-preflight --csv <payouts.csv> [--out results.csv] [options]

  --to        recipient: G..., M..., C... or name*domain
  --asset     XLM, CODE:ISSUER, or a token contract id (C...)
  --amount    decimal amount, e.g. 10 or 0.5
  --from      sender address; enables sender checks and transfer simulation
  --network   testnet (default) or mainnet
  --rpc       RPC url (required for mainnet)
  --csv       check every row of a CSV with recipient, asset, amount[, from] columns
  --out       with --csv, also write the results to this CSV file
  --json      print the raw result as JSON
  --strict    exit non-zero on WARNING too

exit codes: 0 ready, 1 blocked (or warning with --strict), 2 usage or network error`;

async function main(argv: string[]): Promise<number> {
  let args;
  try {
    args = parseArgs({
      args: argv,
      options: {
        to: { type: "string" },
        asset: { type: "string" },
        amount: { type: "string" },
        from: { type: "string" },
        network: { type: "string", default: "testnet" },
        rpc: { type: "string" },
        csv: { type: "string" },
        out: { type: "string" },
        json: { type: "boolean", default: false },
        strict: { type: "boolean", default: false },
        help: { type: "boolean", short: "h", default: false },
      },
    }).values;
  } catch (e) {
    console.error(`${(e as Error).message}\n\n${USAGE}`);
    return 2;
  }

  if (args.help) {
    console.log(USAGE);
    return 0;
  }
  if (args.network !== "testnet" && args.network !== "mainnet") {
    console.error(`unknown network: ${args.network}`);
    return 2;
  }
  if (args.csv) return batch(args.csv, args.network, args);
  if (!args.to || !args.asset || !args.amount) {
    console.error(USAGE);
    return 2;
  }

  let result: PreflightResult;
  try {
    result = await preflight(
      { network: args.network, recipient: args.to, asset: args.asset, amount: args.amount, from: args.from },
      { rpcUrl: args.rpc },
    );
  } catch (e) {
    console.error(`error: ${(e as Error).message}`);
    return 2;
  }

  console.log(args.json ? JSON.stringify(result, null, 2) : format(result, process.stdout.isTTY));
  if (result.status === "BLOCKED") return 1;
  if (result.status === "WARNING" && args.strict) return 1;
  return 0;
}

async function batch(file: string, network: "testnet" | "mainnet", args: { rpc?: string; json?: boolean; strict?: boolean; out?: string }) {
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch (e) {
    console.error(`cannot read ${file}: ${(e as Error).message}`);
    return 2;
  }
  const { payments, errors } = parsePaymentsCsv(text, network);
  for (const e of errors) console.error(`${file}:${e.line}: ${e.error}`);
  if (!payments.length) return 2;

  let res;
  try {
    res = await preflightBatch(payments, {
      rpcUrl: args.rpc,
      onProgress: process.stderr.isTTY && !args.json ? (d, t) => process.stderr.write(`\rchecking ${d}/${t}`) : undefined,
    });
  } catch (e) {
    console.error(`error: ${(e as Error).message}`);
    return 2;
  }
  if (process.stderr.isTTY && !args.json) process.stderr.write("\r\x1b[K");

  if (args.out) writeFileSync(args.out, batchToCsv(res));
  console.log(args.json ? JSON.stringify(res, null, 2) : formatBatch(res, process.stdout.isTTY));
  if (res.summary.failed) return 2;
  if (res.summary.blocked || (args.strict && res.summary.warning)) return 1;
  return 0;
}

process.exitCode = await main(process.argv.slice(2));
