# stellar-preflight-cli

Command line for [stellar-preflight](https://www.npmjs.com/package/stellar-preflight).

```sh
npx stellar-preflight-cli --to G... --asset XLM --amount 10
npm install -g stellar-preflight-cli
stellar-preflight --to G... --asset USDC:G... --amount 25 --from G...
stellar-preflight --csv payouts.csv --out results.csv
stellar-preflight --network mainnet --rpc https://mainnet.sorobanrpc.com --to name*domain --asset XLM --amount 5
```

Exit code 0 when ready, 1 when blocked (or warning with `--strict`), 2 for bad
input or a network error. `--json` prints the raw result.

Docs: https://github.com/salkimos/Stellar-Preflight
