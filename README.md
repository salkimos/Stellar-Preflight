# Stellar Preflight

Check whether a Stellar payment can succeed before you build it.

Give it a recipient, an asset, an amount and a network. It returns `READY`,
`WARNING` or `BLOCKED`, the reason for every problem it finds, and what to do
about it.

```
$ stellar-preflight --to GDPR...OXAC --asset OPEN:GDS5...OM2N --amount 10
BLOCKED
recipient account
asset     classic OPEN:GDS5...OM2N

x TRUSTLINE_LIMIT_EXCEEDED  Recipient can receive at most 5 OPEN, less than 10.
  -> Send a smaller amount, or ask the recipient to raise their trustline limit.
```

Live demo: https://salkimos.github.io/Stellar-Preflight/

Preflight is read-only. It never signs, submits, or creates anything.

## What it checks

| Recipient | Asset | Checks |
|---|---|---|
| `G...` account | XLM | account exists; createAccount needed (and 1 XLM minimum); SEP-29 memo required |
| `M...` muxed | any | decodes the base account and id, then runs the account checks on the base |
| `G...` / `M...` | classic `CODE:ISSUER` | issuer exists; trustline exists; trustline authorized; room under the trustline limit (limit - balance - buying liabilities); clawback and revocable flags |
| `C...` contract | XLM / classic | contract exists; asset's Stellar Asset Contract (SAC) is deployed; contract balance authorized when the issuer requires auth |
| any | SAC contract id | resolves the SAC to its classic asset and runs the checks above |
| any | SEP-41 token id | contract exists and implements decimals, symbol, balance; amount fits the token's decimals; transfer simulated |
| \`name*domain\` | any | resolves the federation address (SEP-2) to an account and memo, then runs the checks above |
| sender (\`--from\`) | XLM / classic | account exists; spendable XLM after reserve, sell offers and fee; trustline exists and is authorized; asset balance not locked in offers |
| \`C...\` / token | any | contract instance or contract balance archived (TTL expired) and needs a restore |

When a sender is given (`--from` / `from`), preflight checks the sender's
account from the ledger and simulates contract transfers on the network. That catches sender-side problems (balance, authorization) and
custom token rules that cannot be read any other way. Contract error codes are
translated to names using the token's own contract spec.

Every issue has a stable code. See [docs/codes.md](docs/codes.md) for the full list.

## Use it

```sh
npm install stellar-preflight          # SDK
npx stellar-preflight-cli --help       # CLI
```

To work on the repository itself you need Node 22.18 or newer and pnpm.

```sh
pnpm install
```

**CLI**

```sh
pnpm preflight --to <address> --asset XLM --amount 10
pnpm preflight --to <address> --asset USDC:G... --amount 10 --json
pnpm preflight --to C... --asset C... --amount 10 --from G...
```

Exit code is 0 for ready, 1 for blocked, 2 for bad input or a network error.
`--strict` also exits 1 on warnings.

**SDK**

```ts
import { preflight } from "stellar-preflight";

const result = await preflight({
  network: "testnet",
  recipient: "G...",
  asset: "USDC:G...",
  amount: "25",
});

if (result.status === "BLOCKED") {
  for (const issue of result.issues) console.log(issue.code, issue.action);
}
```

**REST API**

```sh
pnpm api            # http://localhost:8787
curl -X POST localhost:8787/preflight \
  -d '{"network":"testnet","recipient":"G...","asset":"XLM","amount":"10"}'
```

The response body is the same result object the SDK returns.

**Batch (payout lists)**

```sh
pnpm preflight --csv examples/payouts-testnet.csv --out results.csv
curl -X POST localhost:8787/preflight/batch \
  -d '{"network":"testnet","payments":[{"recipient":"G...","asset":"XLM","amount":"10"}]}'
```

The CSV needs a header with `recipient`, `asset` and `amount`, and optionally
`from`; other columns are ignored. Results come back in input order with a
summary grouped by issue. Issuers, asset contracts and token metadata are
looked up once per batch, and checks run four at a time to stay within public
RPC limits. Up to 1000 payments per batch.

```ts
import { preflightBatch, parsePaymentsCsv, batchToCsv } from "stellar-preflight";

const { payments } = parsePaymentsCsv(csvText, "testnet");
const batch = await preflightBatch(payments);
console.log(batch.summary); // { total, ready, warning, blocked, failed, issues: [{ code, rows }] }
```

The sample list [examples/payouts-testnet.csv](examples/payouts-testnet.csv)
has 14 testnet payments; its results are in
[examples/payouts-testnet-results.csv](examples/payouts-testnet-results.csv).

**Web demo**

```sh
pnpm web            # http://localhost:5178
```

Pick one of the testnet examples, or enter your own values. Every check gets a
shareable link with the inputs in the URL. The batch section takes a CSV file
(or "Load testnet sample"), shows a results table and summary, and exports the
results as CSV or JSON. "connect wallet" uses
[Stellar Wallets Kit](https://stellarwalletskit.dev) (Freighter, xBull, Albedo,
LOBSTR and others) to fill the sender, so sender checks and simulations run
against your own account.

**Example integration**

[apps/web/src/send.ts](apps/web/src/send.ts) is a testnet send form, live at
https://salkimos.github.io/Stellar-Preflight/send.html. It runs preflight with
the connected wallet as the sender, refuses to continue on `BLOCKED`, then
builds the transaction the result's `route` asks for (payment, createAccount,
or a token contract `transfer`), asks the wallet to sign and submits it. A payment sent through it with
Freighter on testnet:
[ac4f9d66…8373](https://stellar.expert/explorer/testnet/tx/ac4f9d66c62d924ed2bc9146eb415dc3ade7783b66763235b57f9a943b1a8373).

Mainnet works with any Stellar RPC: pass `--rpc`, `rpcUrl`, or set
`MAINNET_RPC_URL` for the API. Testnet uses `https://soroban-testnet.stellar.org`
by default.

## Screenshots

Taken against testnet with the scenarios below (the federation example runs on mainnet).

| | |
|---|---|
| Web, ready | [web-ready-xlm.png](docs/screenshots/web-ready-xlm.png) |
| Web, warning: inactive account | [web-warning-inactive-account.png](docs/screenshots/web-warning-inactive-account.png) |
| Web, blocked: no trustline | [web-blocked-no-trustline.png](docs/screenshots/web-blocked-no-trustline.png) |
| Web, blocked: trustline limit | [web-blocked-trustline-limit.png](docs/screenshots/web-blocked-trustline-limit.png) |
| Web, muxed address | [web-ready-muxed.png](docs/screenshots/web-ready-muxed.png) |
| Web, SAC transfer | [web-ready-sac-transfer.png](docs/screenshots/web-ready-sac-transfer.png) |
| Web, SEP-41 token rule caught by simulation | [web-blocked-sep41-frozen.png](docs/screenshots/web-blocked-sep41-frozen.png) |
| CLI, accounts and classic assets | [cli-accounts.png](docs/screenshots/cli-accounts.png) |
| CLI, contracts and SAC | [cli-contracts.png](docs/screenshots/cli-contracts.png) |
| CLI, SEP-41 token | [cli-sep41.png](docs/screenshots/cli-sep41.png) |
| REST API response | [api-response.png](docs/screenshots/api-response.png) |
| Web, sender short of XLM after its reserve | [web-sender-insufficient-xlm.png](docs/screenshots/web-sender-insufficient-xlm.png) |
| Web, sender XLM locked in an offer | [web-sender-offer-locked.png](docs/screenshots/web-sender-offer-locked.png) |
| Web, sender without a trustline | [web-sender-no-trustline.png](docs/screenshots/web-sender-no-trustline.png) |
| Web, sender trustline not authorized | [web-sender-not-authorized.png](docs/screenshots/web-sender-not-authorized.png) |
| Web, archived token contract | [web-archived-token.png](docs/screenshots/web-archived-token.png) |
| Web, federation address on mainnet | [web-federation-mainnet.png](docs/screenshots/web-federation-mainnet.png) |
| Web, batch check of a payout list | [web-batch.png](docs/screenshots/web-batch.png) |
| Web, wallet connection | [web-wallet-connect.jpg](docs/screenshots/web-wallet-connect.jpg) |
| Web, send example | [web-send-example.png](docs/screenshots/web-send-example.png) |
| Send example, BLOCKED: sending refused | [send-blocked-refused.png](docs/screenshots/send-blocked-refused.png) |
| Send example, READY: signed with Freighter and sent | [send-ready-sent.png](docs/screenshots/send-ready-sent.png) |
| CLI, sender checks | [cli-sender.png](docs/screenshots/cli-sender.png) |
| CLI, federation and archived state | [cli-federation-archived.png](docs/screenshots/cli-federation-archived.png) |
| CLI, batch | [cli-batch.png](docs/screenshots/cli-batch.png) |

![web demo](docs/screenshots/web-blocked-sep41-frozen.png)

## Testnet examples

`scripts/seed-testnet.ts` builds one real account or contract per scenario on
testnet: issuers, trustlines, an auth-required asset, a low-limit trustline,
SACs, and a small SEP-41 token ([contracts/demo-token](contracts/demo-token))
that can freeze addresses. The addresses are in
[examples/testnet.json](examples/testnet.json) and every result is saved in
[examples/results](examples/results).

| # | Scenario | Network | Result | Main issue |
|---|---|---|---|---|
| 1 | [XLM to an active account](examples/results/01-xlm-to-an-active-account.json) | testnet | `READY` |  |
| 2 | [XLM to an inactive account](examples/results/02-xlm-to-an-inactive-account.json) | testnet | `WARNING` | `ACCOUNT_NOT_FOUND_CREATE` |
| 3 | [XLM below the account-creation minimum](examples/results/03-xlm-below-the-account-creation-minimum.json) | testnet | `BLOCKED` | `ACCOUNT_NOT_FOUND_LOW_AMOUNT` |
| 4 | [Muxed address](examples/results/04-muxed-address.json) | testnet | `READY` | `MUXED_RECIPIENT` |
| 5 | [Memo required (SEP-29)](examples/results/05-memo-required-sep-29.json) | testnet | `WARNING` | `MEMO_REQUIRED` |
| 6 | [Classic asset with a trustline](examples/results/06-classic-asset-with-a-trustline.json) | testnet | `READY` |  |
| 7 | [Classic asset, no trustline](examples/results/07-classic-asset-no-trustline.json) | testnet | `BLOCKED` | `TRUSTLINE_MISSING` |
| 8 | [Classic asset, unauthorized trustline](examples/results/08-classic-asset-unauthorized-trustline.json) | testnet | `BLOCKED` | `TRUSTLINE_NOT_AUTHORIZED` |
| 9 | [Classic asset, authorized trustline](examples/results/09-classic-asset-authorized-trustline.json) | testnet | `READY` |  |
| 10 | [Classic asset, trustline limit too low](examples/results/10-classic-asset-trustline-limit-too-low.json) | testnet | `BLOCKED` | `TRUSTLINE_LIMIT_EXCEEDED` |
| 11 | [Classic asset to an inactive account](examples/results/11-classic-asset-to-an-inactive-account.json) | testnet | `BLOCKED` | `ACCOUNT_NOT_FOUND` |
| 12 | [XLM to a contract](examples/results/12-xlm-to-a-contract.json) | testnet | `READY` |  |
| 13 | [Classic asset to a contract](examples/results/13-classic-asset-to-a-contract.json) | testnet | `READY` |  |
| 14 | [Auth-required asset to a contract](examples/results/14-auth-required-asset-to-a-contract.json) | testnet | `BLOCKED` | `TOKEN_ARCHIVED` |
| 15 | [SAC transfer to an account](examples/results/15-sac-transfer-to-an-account.json) | testnet | `READY` |  |
| 16 | [SAC transfer, no trustline](examples/results/16-sac-transfer-no-trustline.json) | testnet | `BLOCKED` | `TRUSTLINE_MISSING` |
| 17 | [SAC transfer, sender short of funds](examples/results/17-sac-transfer-sender-short-of-funds.json) | testnet | `BLOCKED` | `SENDER_INSUFFICIENT_BALANCE` |
| 18 | [SEP-41 token, simulated](examples/results/18-sep-41-token-simulated.json) | testnet | `READY` | `CUSTOM_TOKEN_LOGIC` |
| 19 | [SEP-41 token, not simulated](examples/results/19-sep-41-token-not-simulated.json) | testnet | `WARNING` | `SEP41_NOT_SIMULATED` |
| 20 | [SEP-41 token, recipient frozen by the token](examples/results/20-sep-41-token-recipient-frozen-by-the-token.json) | testnet | `BLOCKED` | `TRANSFER_SIMULATION_FAILED` |
| 21 | [SEP-41 token to a contract](examples/results/21-sep-41-token-to-a-contract.json) | testnet | `READY` | `CUSTOM_TOKEN_LOGIC` |
| 22 | [Sender can cover amount, reserve and fee](examples/results/22-sender-can-cover-amount-reserve-and-fee.json) | testnet | `READY` |  |
| 23 | [Sender short of XLM after its reserve](examples/results/23-sender-short-of-xlm-after-its-reserve.json) | testnet | `BLOCKED` | `SENDER_INSUFFICIENT_XLM` |
| 24 | [Sender XLM locked in an open offer](examples/results/24-sender-xlm-locked-in-an-open-offer.json) | testnet | `BLOCKED` | `SENDER_INSUFFICIENT_XLM` |
| 25 | [Classic asset with sender checks](examples/results/25-classic-asset-with-sender-checks.json) | testnet | `READY` |  |
| 26 | [Sender without a trustline](examples/results/26-sender-without-a-trustline.json) | testnet | `BLOCKED` | `SENDER_NO_TRUSTLINE` |
| 27 | [Sender short of the asset](examples/results/27-sender-short-of-the-asset.json) | testnet | `BLOCKED` | `SENDER_INSUFFICIENT_BALANCE` |
| 28 | [Sender trustline not authorized](examples/results/28-sender-trustline-not-authorized.json) | testnet | `BLOCKED` | `SENDER_TRUSTLINE_NOT_AUTHORIZED` |
| 29 | [Archived token contract](examples/results/29-archived-token-contract.json) | testnet | `WARNING` | `TOKEN_ARCHIVED` |
| 30 | [Federation address (mainnet)](examples/results/30-federation-address-mainnet.json) | mainnet | `READY` | `FEDERATION_RESOLVED` |

```sh
pnpm test:live      # runs all of these against testnet
pnpm seed           # rebuild them after a testnet reset
pnpm examples       # refresh examples/results
node scripts/seed-testnet-sender.ts   # add the sender-side scenarios
node scripts/maintain-testnet.ts      # restore the example contracts when their TTL runs out
```

The GATED asset's contract is left archived on purpose, as the live example for
archived-state detection. The federation example runs on mainnet against
`lobstr*lobstr.co`, using a public RPC (`https://mainnet.sorobanrpc.com`).

## Tests

```sh
pnpm test           # offline: SDK, CLI, API
pnpm test:live      # testnet scenarios
```

The offline suite runs the SDK against an in-memory ledger, so every scenario
above is also covered without network access.

## Layout

```
packages/sdk          core checks
apps/cli              command line
apps/api              REST API
apps/web              web demo
contracts/demo-token  SEP-41 token used by the examples
scripts               testnet setup and example generation
examples              testnet addresses and saved results
docs                  usage guide and issue codes
```

## Not in scope

Preflight does not hold funds, sign or submit transactions, create accounts or
trustlines, or sponsor reserves. It has not had a security audit.

## License

MIT
