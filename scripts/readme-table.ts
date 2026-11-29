// Prints the README scenario table from examples/testnet.json and examples/results.
//   node scripts/readme-table.ts
import { readFileSync, readdirSync } from "node:fs";

const root = new URL("../", import.meta.url);
const fx = JSON.parse(readFileSync(new URL("examples/testnet.json", root), "utf8"));
const files = readdirSync(new URL("examples/results/", root)).sort();
const quiet = new Set(["TRANSFER_NOT_SIMULATED", "CONTRACT_NEEDS_SAC_TRANSFER", "ASSET_AUTH_REVOCABLE", "ASSET_CLAWBACK_ENABLED"]);

console.log("| # | Scenario | Network | Result | Main issue |\n|---|---|---|---|---|");
fx.scenarios.forEach((s: { name: string; network: string }, i: number) => {
  const { result } = JSON.parse(readFileSync(new URL(`examples/results/${files[i]}`, root), "utf8"));
  const main = result.issues.find((x: { severity: string }) => x.severity !== "info")
    ?? result.issues.find((x: { code: string }) => !quiet.has(x.code));
  console.log(`| ${i + 1} | [${s.name}](examples/results/${files[i]}) | ${s.network} | \`${result.status}\` | ${main ? `\`${main.code}\`` : ""} |`);
});
