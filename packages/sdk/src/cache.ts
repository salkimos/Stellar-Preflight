import type { Chain } from "./chain.ts";

// Contract calls that only read metadata and are safe to share across checks.
const VIEW_CALLS = new Set(["name", "symbol", "decimals"]);

/**
 * Wrap a chain so repeated lookups within one batch hit the network once.
 * Issuers, SACs and token metadata repeat on almost every row of a payout list.
 * Transfer simulations are never cached.
 */
export function cachedChain(chain: Chain): Chain {
  const memo = new Map<string, Promise<unknown>>();
  const once = <T>(key: string, fn: () => Promise<T>): Promise<T> => {
    let p = memo.get(key) as Promise<T> | undefined;
    if (!p) {
      p = fn();
      memo.set(key, p);
      p.catch(() => memo.delete(key));
    }
    return p;
  };

  return {
    passphrase: chain.passphrase,
    account: (id) => once(`a:${id}`, () => chain.account(id)),
    trustline: (id, asset) => once(`t:${id}:${asset.toString()}`, () => chain.trustline(id, asset)),
    contract: (id) => once(`c:${id}`, () => chain.contract(id)),
    sacBalance: (sac, holder) => once(`b:${sac}:${holder}`, () => chain.sacBalance(sac, holder)),
    call: (id, fn, args, source) =>
      VIEW_CALLS.has(fn) && args.length === 0
        ? once(`v:${id}:${fn}`, () => chain.call(id, fn, args, source))
        : chain.call(id, fn, args, source),
    ...(chain.resolveFederation
      ? { resolveFederation: (a: string) => once(`f:${a}`, () => chain.resolveFederation!(a)) }
      : {}),
    ...(chain.errorName
      ? { errorName: (id: string, code: number) => once(`e:${id}:${code}`, () => chain.errorName!(id, code)) }
      : {}),
  };
}
