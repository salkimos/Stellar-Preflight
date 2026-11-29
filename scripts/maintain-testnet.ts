// Restores the month-1 testnet contracts after their TTL runs out and extends
// them, so the saved scenarios keep resolving. The GATED SAC is left archived
// on purpose: it is the live example for archived-state detection.
//
//   node scripts/maintain-testnet.ts

import { readFileSync } from "node:fs";
import {
  rpc, xdr, Keypair, Operation, TransactionBuilder, Networks, BASE_FEE,
  Contract, SorobanDataBuilder, nativeToScVal,
} from "@stellar/stellar-sdk";

const server = new rpc.Server("https://soroban-testnet.stellar.org");
const passphrase = Networks.TESTNET;
const fx = JSON.parse(readFileSync(new URL("../examples/testnet.json", import.meta.url), "utf8"));
const EXTEND_TO = 500_000; // ledgers, about a month

const instanceKey = (id: string) => new Contract(id).getFootprint();
const dataKey = (contract: string, sym: string, addr: string) =>
  xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({
    contract: new Contract(contract).address().toScAddress(),
    key: nativeToScVal([sym, addr], { type: ["symbol", "address"] }),
    durability: xdr.ContractDataDurability.persistent,
  }));

async function codeKey(id: string): Promise<xdr.LedgerKey | null> {
  const r = await server.getLedgerEntries(instanceKey(id));
  const v = r.entries[0]?.val;
  if (v?.type !== "contractData" || v.contractData.val.type !== "scvContractInstance") return null;
  const exe = v.contractData.val.value.executable;
  if (exe.type !== "contractExecutableWasm") return null;
  return xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({ hash: exe.wasmHash }));
}

async function existing(keys: xdr.LedgerKey[]) {
  const r = await server.getLedgerEntries(...keys);
  const found = new Set(r.entries.map((e) => e.key.toXdr("base64")));
  return keys.filter((k) => found.has(k.toXdr("base64")));
}

async function submit(kp: Keypair, op: xdr.Operation, data: SorobanDataBuilder) {
  const acc = await server.getAccount(kp.publicKey());
  const tx = new TransactionBuilder(acc, { fee: BASE_FEE, networkPassphrase: passphrase })
    .addOperation(op).setSorobanData(data.build()).setTimeout(60).build();
  const prepared = await server.prepareTransaction(tx);
  prepared.sign(kp);
  const sent = await server.sendTransaction(prepared);
  if (sent.status === "ERROR") throw new Error(JSON.stringify(sent.errorResult));
  const done = await server.pollTransaction(sent.hash, { attempts: 30 });
  if (done.status !== "SUCCESS") throw new Error(`${sent.hash} ${done.status}`);
  return sent.hash;
}

const kp = Keypair.random();
await fetch(`https://friendbot.stellar.org?addr=${kp.publicKey()}`);

const { demoToken, vault, openSac } = fx.contracts;
const { sender, frozen } = fx.accounts;
const keys: xdr.LedgerKey[] = [instanceKey(demoToken), instanceKey(vault), instanceKey(openSac)];
const code = await codeKey(demoToken);
if (code) keys.push(code);
keys.push(dataKey(demoToken, "Balance", sender), dataKey(demoToken, "Frozen", frozen));

const present = await existing(keys);
console.log(`restoring ${present.length} entries`);
console.log("restore", await submit(kp, Operation.restoreFootprint({}), new SorobanDataBuilder().setReadWrite(present)));
console.log("extend ", await submit(kp, Operation.extendFootprintTtl({ extendTo: EXTEND_TO }), new SorobanDataBuilder().setReadOnly(present)));
