# Using Stellar Preflight

A short guide for wallets and payment apps.

## When to call it

Call preflight after the user has entered a recipient, asset and amount, and
before you build the transaction. It answers one question: will this payment
fail for a reason we can see in advance?

- `READY`: build and send as usual.
- `WARNING`: the payment can work, but something needs attention first
  (use createAccount instead of payment, add a memo, the transfer was not
  simulated). Show the issues to the user.
- `BLOCKED`: the payment will fail. Show the issue and its action, and don't
  let the user submit.

## Input

| Field | Required | Format |
|---|---|---|
| `network` | yes | `testnet` or `mainnet` |
| `recipient` | yes | `G...`, `M...`, `C...` or a federation address `name*domain` |
| `asset` | yes | `XLM`, `CODE:ISSUER`, or a token contract id `C...` |
| `amount` | yes | decimal string, e.g. `"10"` or `"0.25"` |
| `from` | no | sender address; turns on sender checks, and transfer simulation for contract routes |

Amounts are strings so nothing is lost to floating point. Classic assets and XLM
accept up to 7 decimal places; SEP-41 tokens use the token's own `decimals()`.

## Result

```json
{
  "status": "BLOCKED",
  "route": "payment",
  "recipient": { "kind": "account", "address": "G..." },
  "asset": { "kind": "classic", "label": "USDC:G...", "decimals": 7 },
  "issues": [
    {
      "code": "TRUSTLINE_MISSING",
      "severity": "blocking",
      "message": "Recipient has no trustline for USDC.",
      "action": "The recipient must add a trustline for USDC (changeTrust) before they can receive it."
    }
  ]
}
```

| Field | Meaning |
|---|---|
| `status` | `READY`, `WARNING` or `BLOCKED` |
| `route` | how to send it: `payment`, `create_account` or `contract_transfer`. Omitted when blocked. |
| `recipient.kind` | `account`, `muxed` (with `base` and `id`) or `contract` |
| `federation` | present when the recipient was a federation address: `address`, `accountId`, and `memo` / `memoType` when the server returns one |
| `asset.kind` | `native`, `classic`, `sac` or `sep41` |
| `asset.contractId` | the token contract to call for contract transfers |
| `issues[]` | everything found, in the order it was checked |
| `issues[].code` | stable identifier, safe to match on in code |
| `issues[].severity` | `blocking`, `warning` or `info` |
| `issues[].action` | what to do about it, when there is something to do |

All codes are listed in [codes.md](codes.md).

## Routes

- **payment**: a classic `payment` operation.
- **create_account**: the recipient does not exist yet. Use `createAccount`
  with at least 1 XLM.
- **contract_transfer**: call `transfer(from, to, amount)` on
  `asset.contractId`. This applies to every contract recipient (they cannot
  receive classic payments), and to any asset given as a contract id.

## Sender checks

With `from` set to a `G...` or `M...` address, preflight reads the sender's
account and trustline:

- **XLM**: spendable = balance - minimum balance - XLM locked in sell offers.
  The minimum balance is `(2 + subentries + sponsoring - sponsored) * 0.5 XLM`.
  The amount plus the fee must fit in what is spendable.
- **Classic assets**: the sender needs a trustline, it must be authorized, and
  balance - selling liabilities must cover the amount. The issuer can always
  send its own asset. The sender also needs enough XLM above its reserve for
  the fee.

For `C...` senders and custom tokens these checks come from the simulation.

## Federation addresses

`name*domain` is resolved through the domain's `stellar.toml`
(`FEDERATION_SERVER`, SEP-2). The resolved account is checked as usual. If the
server returns a memo, the result is at least `WARNING`, because the payment
must carry that memo to be credited (exchanges use this for deposits).

## Archived state

Contract instances and contract balances live for a limited number of ledgers
(their TTL). After that they are archived and must be restored before use.
Preflight reports `CONTRACT_ARCHIVED`, `TOKEN_ARCHIVED` or `BALANCE_ARCHIVED`
as warnings: the payment can still work, but the transaction has to include
the restore (simulating it with `prepareTransaction` does this) and costs more.

## What a simulation adds

Without a sender, preflight reads ledger state: accounts, trustlines, contract
instances, SAC balances. That covers everything on the receiving side for XLM
and classic assets.

Custom SEP-41 tokens can run arbitrary logic in `transfer`, and some problems
are on the sending side. With `from` set, preflight simulates the transfer on
the network. Nothing is signed; the simulation only needs addresses. If the
token fails with a numbered error, preflight looks up its name in the token's
contract spec, e.g. `token returned Frozen (error #3)`.

## Mainnet

Testnet has a default RPC. For mainnet pass any Stellar RPC url: `rpcUrl` in
the SDK, `--rpc` in the CLI, `MAINNET_RPC_URL` for the API. Public endpoints
that need no account include `https://mainnet.sorobanrpc.com`,
`https://soroban-rpc.mainnet.stellar.gateway.fm` and `https://rpc.lightsail.network`.

## Batch

`preflightBatch(payments, { concurrency, onProgress })` checks up to 1000
payments on one network and returns:

```json
{
  "summary": {
    "total": 14, "ready": 4, "warning": 4, "blocked": 6, "failed": 0,
    "issues": [{ "code": "TRUSTLINE_MISSING", "severity": "blocking", "rows": 2 }]
  },
  "rows": [{ "index": 0, "input": { "...": "..." }, "result": { "status": "READY", "issues": [] } }]
}
```

A row whose lookups fail on the network gets `error` instead of `result` and
counts as `failed`; the rest of the batch still completes. The REST API takes
the same list at `POST /preflight/batch` as `{ "network": "testnet",
"payments": [...] }`. `parsePaymentsCsv` and `batchToCsv` read and write the
CSV form used by the CLI and the web demo.

## Errors

If the network cannot be reached, the SDK throws, the CLI exits with code 2,
and the API answers `502`. Invalid input is not an error: it comes back as a
`BLOCKED` result with an `INVALID_*` code, so callers handle both the same way.

## Custom chain reader

`preflight(input, { chain })` accepts anything implementing the `Chain`
interface in `packages/sdk/src/chain.ts`. The tests use this to run every
scenario against an in-memory ledger; you can use it to add caching or point at
your own infrastructure.
