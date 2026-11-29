// Example integration. The whole pattern is:
//   1. run preflight with the user's wallet as `from`
//   2. refuse to continue on BLOCKED, show warnings otherwise
//   3. build the transaction the result's `route` asks for, sign, submit
import {
  rpc, TransactionBuilder, Operation, Asset, Memo, Networks, BASE_FEE, nativeToScVal, Contract,
} from "@stellar/stellar-sdk";
import { preflight, type PreflightResult } from "stellar-preflight";
import { connect, sign } from "./wallet.ts";

const RPC = "https://soroban-testnet.stellar.org";
const server = new rpc.Server(RPC);
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const val = (id: string) => $<HTMLInputElement>(id).value.trim();
const out = $<HTMLElement>("result");
const submitBtn = $<HTMLButtonElement>("submit");
const busy = $<HTMLElement>("busy");
let address = "";
let checked: { result: PreflightResult; key: string } | null = null;

const el = (tag: string, cls = "", text = "") => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
};

const inputKey = () => [address, val("recipient"), val("asset"), val("amount"), val("memo")].join("|");

function show(r: PreflightResult) {
  out.replaceChildren(el("div", `status ${r.status}`, r.status));
  const ul = el("ul", "issues");
  for (const i of r.issues) {
    const li = el("li", i.severity);
    li.append(el("div", "code", `${i.severity}  ${i.code}`), el("div", "", i.message));
    if (i.action) li.append(el("div", "action", i.action));
    ul.append(li);
  }
  out.append(ul);
  if (r.status === "BLOCKED") out.append(el("p", "error", "Sending is disabled: this payment would fail."));
  out.hidden = false;
}

function note(text: string, cls = "summary") {
  out.append(el("p", cls, text));
  out.hidden = false;
}

$("connect").addEventListener("click", async () => {
  try {
    address = await connect("testnet");
    $<HTMLInputElement>("address").value = address;
  } catch {
    /* closed the picker */
  }
});

$("send").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!address) return note("Connect a wallet first.", "error");
  submitBtn.disabled = true;
  busy.textContent = "checking…";
  busy.hidden = false;
  try {
    const result = await preflight({ network: "testnet", recipient: val("recipient"), asset: val("asset"), amount: val("amount"), from: address });
    show(result);
    checked = { result, key: inputKey() };
    if (result.federation?.memo && !val("memo")) $<HTMLInputElement>("memo").value = result.federation.memo;
    submitBtn.disabled = result.status === "BLOCKED";
  } catch (err) {
    note(`Could not reach the network: ${(err as Error).message}`, "error");
  } finally {
    busy.hidden = true;
  }
});

// Any edit invalidates the last check.
$("send").addEventListener("input", () => {
  checked = null;
  submitBtn.disabled = true;
});

function memo(): Memo {
  const m = val("memo");
  if (!m) return Memo.none();
  return /^\d+$/.test(m) ? Memo.id(m) : Memo.text(m);
}

async function build(r: PreflightResult) {
  const source = await server.getAccount(address);
  const tx = new TransactionBuilder(source, { fee: BASE_FEE, networkPassphrase: Networks.TESTNET }).setTimeout(120).addMemo(memo());
  const to = r.recipient!.address;
  const amount = val("amount");

  if (r.route === "create_account") {
    return tx.addOperation(Operation.createAccount({ destination: to, startingBalance: amount })).build();
  }
  if (r.route === "payment") {
    const asset = r.asset!.kind === "native" ? Asset.native() : new Asset(...(r.asset!.label.split(":") as [string, string]));
    return tx.addOperation(Operation.payment({ destination: to, asset, amount })).build();
  }
  // contract_transfer: call transfer() on the token contract, then let RPC add resources.
  const decimals = r.asset!.decimals ?? 7;
  const [whole, frac = ""] = amount.split(".");
  const units = BigInt(whole + frac.padEnd(decimals, "0"));
  const op = new Contract(r.asset!.contractId!).call("transfer",
    nativeToScVal(address, { type: "address" }),
    nativeToScVal(r.recipient!.kind === "muxed" ? r.recipient!.base : to, { type: "address" }),
    nativeToScVal(units, { type: "i128" }));
  return server.prepareTransaction(tx.addOperation(op).build());
}

submitBtn.addEventListener("click", async () => {
  if (!checked || checked.key !== inputKey() || checked.result.status === "BLOCKED") return;
  submitBtn.disabled = true;
  busy.hidden = false;
  try {
    busy.textContent = "building…";
    const tx = await build(checked.result);
    busy.textContent = "waiting for the wallet…";
    const signed = TransactionBuilder.fromXDR(await sign(tx.toXDR(), address, "testnet"), Networks.TESTNET);
    busy.textContent = "submitting…";
    const sent = await server.sendTransaction(signed);
    if (sent.status === "ERROR") throw new Error("rejected by the network");
    const done = await server.pollTransaction(sent.hash, { attempts: 20 });
    if (done.status !== "SUCCESS") throw new Error(`transaction ${done.status.toLowerCase()}`);
    const link = el("a", "", sent.hash) as HTMLAnchorElement;
    link.href = `https://stellar.expert/explorer/testnet/tx/${sent.hash}`;
    const p = el("p", "summary", "Sent: ");
    p.append(link);
    out.append(p);
    checked = null;
  } catch (err) {
    note(`Not sent: ${(err as Error).message}`, "error");
    submitBtn.disabled = false;
  } finally {
    busy.hidden = true;
  }
});
