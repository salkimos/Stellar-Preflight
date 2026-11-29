# Changelog

Covers both npm packages, `stellar-preflight` (SDK) and `stellar-preflight-cli`.

## 0.2.0

- Sender checks when `from` is given: spendable XLM after the reserve, XLM locked
  in sell offers and the fee; sender trustline, authorization and asset balance.
- Federation addresses (`name*domain`, SEP-2) as recipients, including the memo
  the federation server asks for.
- Archived contract instances, token contracts and contract balances are
  reported (`CONTRACT_ARCHIVED`, `TOKEN_ARCHIVED`, `BALANCE_ARCHIVED`).
- Batch checks: `preflightBatch`, `POST /preflight/batch`, `--csv` / `--out` in
  the CLI, CSV upload and export in the web demo. Shared lookups are cached.
- CSV helpers: `parsePaymentsCsv`, `batchToCsv`.
- First npm release.

## 0.1.0

- Recipient checks for G, M and C addresses: account, trustline, authorization,
  capacity, memo required (SEP-29).
- XLM, classic assets, Stellar Asset Contract transfers and SEP-41 tokens,
  with transfer simulation and contract error names.
- REST API, CLI, web demo, 21 testnet scenarios.
