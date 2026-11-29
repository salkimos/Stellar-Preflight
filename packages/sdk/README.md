# stellar-preflight

Check whether a Stellar payment can succeed before you build it.

```sh
npm install stellar-preflight
```

```ts
import { preflight } from "stellar-preflight";

const r = await preflight({ network: "testnet", recipient: "G...", asset: "USDC:G...", amount: "25" });
r.status;  // "READY" | "WARNING" | "BLOCKED"
r.issues;  // [{ code, severity, message, action }]
```

Checks G, M and C recipients, federation addresses, accounts, trustlines,
authorization and capacity, the sender's spendable balance, archived contracts,
Stellar Asset Contracts and SEP-41 tokens. Pass `from` to add sender checks and
simulate contract transfers. `preflightBatch` checks a whole payout list.

Read-only: it never signs or submits anything. Mainnet needs an RPC url:
`preflight(input, { rpcUrl })`.

Docs, issue codes and a live demo: https://github.com/salkimos/Stellar-Preflight
