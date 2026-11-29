import { test } from "node:test";
import assert from "node:assert/strict";
import { Asset } from "@stellar/stellar-sdk";
import { preflightBatch, parsePaymentsCsv, parseCsvRows, batchToCsv, type PreflightInput } from "../src/index.ts";
import { FakeChain, g } from "./fake.ts";

function world() {
  const chain = new FakeChain();
  const issuer = chain.addAccount();
  const usdc = new Asset("USDC", issuer);
  const withTl = chain.addAccount();
  chain.addTrustline(withTl, usdc);
  const noTl = chain.addAccount();
  return { chain, usdc, withTl, noTl };
}

const p = (recipient: string, asset: string, amount = "10"): PreflightInput => ({ network: "testnet", recipient, asset, amount });

test("summary counts statuses and groups issues by code", async () => {
  const { chain, usdc, withTl, noTl } = world();
  const res = await preflightBatch([
    p(withTl, usdc.toString()),
    p(noTl, usdc.toString()),
    p(chain.addAccount(), usdc.toString()),
    p(g(), "XLM", "5"),
    p("nope", "XLM"),
  ], { chain });
  assert.deepEqual(
    { ...res.summary, issues: undefined },
    { total: 5, ready: 1, warning: 1, blocked: 3, failed: 0, issues: undefined },
  );
  assert.deepEqual(res.summary.issues[0], { code: "TRUSTLINE_MISSING", severity: "blocking", rows: 2 });
  assert.deepEqual(res.rows.map((r) => r.index), [0, 1, 2, 3, 4]);
});

test("shared lookups are fetched once", async () => {
  const { chain, usdc, withTl } = world();
  let issuerReads = 0;
  const account = chain.account.bind(chain);
  chain.account = async (id) => {
    if (id === usdc.getIssuer()) issuerReads++;
    return account(id);
  };
  await preflightBatch(Array.from({ length: 20 }, () => p(withTl, usdc.toString())), { chain, concurrency: 5 });
  assert.equal(issuerReads, 1);
});

test("a network error fails only its row", async () => {
  const { chain, withTl } = world();
  const bad = g();
  const account = chain.account.bind(chain);
  chain.account = async (id) => {
    if (id === bad) throw new Error("rpc timeout");
    return account(id);
  };
  const res = await preflightBatch([p(withTl, "XLM"), p(bad, "XLM")], { chain });
  assert.equal(res.summary.failed, 1);
  assert.equal(res.summary.ready, 1);
  assert.ok("error" in res.rows[1] && res.rows[1].error === "rpc timeout");
});

test("mixed networks are rejected", async () => {
  await assert.rejects(preflightBatch([p(g(), "XLM"), { ...p(g(), "XLM"), network: "mainnet" }], { chain: new FakeChain() }));
});

test("progress is reported", async () => {
  const { chain, withTl } = world();
  const seen: number[] = [];
  await preflightBatch([p(withTl, "XLM"), p(withTl, "XLM"), p(withTl, "XLM")], { chain, onProgress: (d) => seen.push(d) });
  assert.deepEqual(seen, [1, 2, 3]);
});

test("csv: quotes, CRLF, BOM, extra columns, blank lines", () => {
  assert.deepEqual(parseCsvRows('a,"b,c","d""e"\r\n\r\nx,y,z'), [["a", "b,c", 'd"e'], ["x", "y", "z"]]);
  const { payments, errors } = parsePaymentsCsv("﻿name,Recipient,asset,amount\nAyse,GA,XLM,10\nBob,,XLM,5\n", "testnet");
  assert.deepEqual(payments, [{ network: "testnet", recipient: "GA", asset: "XLM", amount: "10" }]);
  assert.deepEqual(errors, [{ line: 3, error: "recipient, asset and amount are required" }]);
});

test("csv: missing required column", () => {
  assert.match(parsePaymentsCsv("recipient,amount\nGA,1", "testnet").errors[0].error, /asset/);
});

test("csv export has one line per payment", async () => {
  const { chain, usdc, noTl } = world();
  const res = await preflightBatch([p(noTl, usdc.toString())], { chain });
  const lines = batchToCsv(res).trim().split("\n");
  assert.equal(lines.length, 2);
  assert.match(lines[1], /^1,G\w+,USDC:G\w+,10,,BLOCKED,TRUSTLINE_MISSING,Recipient has no trustline for USDC\.,/);
});
