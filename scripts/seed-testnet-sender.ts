// Adds the sender-side, archived-state and federation scenarios to
// examples/testnet.json, next to the ones from seed-testnet.ts.
//
//   node scripts/seed-testnet-sender.ts
//
// Keys are generated fresh and never saved.

import { readFileSync, writeFileSync } from "node:fs";
import {
  rpc, Keypair, Asset, Operation, TransactionBuilder, Networks, BASE_FEE,
  AuthRequiredFlag, AuthRevocableFlag, type xdr,
} from "@stellar/stellar-sdk";

const server = new rpc.Server("https://soroban-testnet.stellar.org");
const file = new URL("../examples/testnet.json", import.meta.url);
const fx = JSON.parse(readFileSync(file, "utf8"));
const MAINNET_RPC = "https://mainnet.sorobanrpc.com";

async function fund(kp: Keypair) {
  const res = await fetch(`https://friendbot.stellar.org?addr=${kp.publicKey()}`);
  if (!res.ok) throw new Error(`friendbot failed for ${kp.publicKey()}`);
}

async function submit(source: Keypair, ops: xdr.Operation[], signers: Keypair[] = []) {
  const acc = await server.getAccount(source.publicKey());
  let b = new TransactionBuilder(acc, { fee: BASE_FEE, networkPassphrase: Networks.TESTNET });
  for (const op of ops) b = b.addOperation(op);
  const tx = b.setTimeout(60).build();
  tx.sign(source, ...signers);
  const sent = await server.sendTransaction(tx);
  if (sent.status === "ERROR") throw new Error(JSON.stringify(sent.errorResult));
  const done = await server.pollTransaction(sent.hash, { attempts: 30 });
  if (done.status !== "SUCCESS") throw new Error(`${sent.hash} ${done.status}`);
}

const step = (m: string) => console.log(`- ${m}`);

const funder = Keypair.random();
const cashIssuer = Keypair.random();
const guardIssuer = Keypair.random();
const holder = Keypair.random();
const rich = Keypair.random();
const noTrust = Keypair.random();
const guardSender = Keypair.random();
const cashLow = Keypair.random();
const lowXlm = Keypair.random();
const offers = Keypair.random();

step("funding");
await Promise.all([funder, cashIssuer, guardIssuer, holder, rich, noTrust, guardSender, cashLow, offers].map(fund));

const CASH = new Asset("CASH", cashIssuer.publicKey());
const GUARD = new Asset("GUARD", guardIssuer.publicKey());

step("an account with only 3 XLM");
await submit(funder, [Operation.createAccount({ destination: lowXlm.publicKey(), startingBalance: "3" })]);

step("GUARD requires authorization");
await submit(guardIssuer, [Operation.setOptions({ setFlags: (AuthRequiredFlag | AuthRevocableFlag) as 3 })]);

step("trustlines");
await submit(holder, [Operation.changeTrust({ asset: CASH }), Operation.changeTrust({ asset: GUARD })]);
await submit(rich, [Operation.changeTrust({ asset: CASH })]);
await submit(cashLow, [Operation.changeTrust({ asset: CASH })]);
await submit(guardSender, [Operation.changeTrust({ asset: GUARD })]);
await submit(offers, [Operation.changeTrust({ asset: CASH })]);

step("authorize the GUARD holder only");
await submit(guardIssuer, [Operation.setTrustLineFlags({ trustor: holder.publicKey(), asset: GUARD, flags: { authorized: true } })]);

step("issue CASH");
await submit(cashIssuer, [
  Operation.payment({ destination: rich.publicKey(), asset: CASH, amount: "100" }),
  Operation.payment({ destination: cashLow.publicKey(), asset: CASH, amount: "5" }),
]);

step("lock most of one account's XLM in a sell offer");
// Leave about 25 XLM: drain the rest back to the funder, then offer 20 XLM for CASH.
const offersBal = 10_000;
await submit(offers, [
  Operation.payment({ destination: funder.publicKey(), asset: Asset.native(), amount: String(offersBal - 25) }),
  Operation.manageSellOffer({ selling: Asset.native(), buying: CASH, amount: "20", price: "1000" }),
]);

const t = "testnet";
const cash = CASH.toString();
const guard = GUARD.toString();
const added = [
  { name: "Sender can cover amount, reserve and fee", recipient: holder.publicKey(), asset: "XLM", amount: "10", from: rich.publicKey(), expect: "READY" },
  { name: "Sender short of XLM after its reserve", recipient: holder.publicKey(), asset: "XLM", amount: "5", from: lowXlm.publicKey(), expect: "BLOCKED" },
  { name: "Sender XLM locked in an open offer", recipient: holder.publicKey(), asset: "XLM", amount: "5", from: offers.publicKey(), expect: "BLOCKED" },
  { name: "Classic asset with sender checks", recipient: holder.publicKey(), asset: cash, amount: "10", from: rich.publicKey(), expect: "READY" },
  { name: "Sender without a trustline", recipient: holder.publicKey(), asset: cash, amount: "10", from: noTrust.publicKey(), expect: "BLOCKED" },
  { name: "Sender short of the asset", recipient: holder.publicKey(), asset: cash, amount: "10", from: cashLow.publicKey(), expect: "BLOCKED" },
  { name: "Sender trustline not authorized", recipient: holder.publicKey(), asset: guard, amount: "10", from: guardSender.publicKey(), expect: "BLOCKED" },
  { name: "Archived token contract", recipient: fx.accounts.ready, asset: fx.contracts.gatedSac, amount: "10", expect: "WARNING" },
].map((x) => ({ network: t, ...x }));

added.push(
  { name: "Federation address (mainnet)", network: "mainnet", rpcUrl: MAINNET_RPC, recipient: "lobstr*lobstr.co", asset: "XLM", amount: "10", expect: "READY" } as never,
);

fx.accounts = {
  ...fx.accounts,
  cashIssuer: cashIssuer.publicKey(), guardIssuer: guardIssuer.publicKey(), holder: holder.publicKey(),
  senderRich: rich.publicKey(), senderNoTrustline: noTrust.publicKey(), senderGuard: guardSender.publicKey(),
  senderCashLow: cashLow.publicKey(), senderLowXlm: lowXlm.publicKey(), senderOffers: offers.publicKey(),
};
const names = new Set(added.map((a) => a.name));
fx.scenarios = [...fx.scenarios.filter((s: { name: string }) => !names.has(s.name)), ...added];
fx.updatedAt = new Date().toISOString().slice(0, 10);
writeFileSync(file, JSON.stringify(fx, null, 2) + "\n");
console.log(`examples/testnet.json now has ${fx.scenarios.length} scenarios`);
