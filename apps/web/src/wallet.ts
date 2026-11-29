// Stellar Wallets Kit, loaded on first use so the demo stays light until a
// wallet is actually needed.

type Kit = typeof import("@creit.tech/stellar-wallets-kit/sdk").StellarWalletsKit;

let kit: Kit | null = null;
let kitNetwork = "";

const PASSPHRASE = {
  testnet: "Test SDF Network ; September 2015",
  mainnet: "Public Global Stellar Network ; September 2015",
} as const;

export type WalletNetwork = keyof typeof PASSPHRASE;

async function load(network: WalletNetwork): Promise<Kit> {
  if (!kit) {
    const [{ StellarWalletsKit }, { defaultModules }] = await Promise.all([
      import("@creit.tech/stellar-wallets-kit/sdk"),
      import("@creit.tech/stellar-wallets-kit/modules/utils"),
    ]);
    StellarWalletsKit.init({ modules: defaultModules() });
    kit = StellarWalletsKit;
  }
  if (kitNetwork !== network) {
    kit.setNetwork(PASSPHRASE[network] as never);
    kitNetwork = network;
  }
  return kit;
}

/** Opens the wallet picker and returns the selected account address. */
export async function connect(network: WalletNetwork): Promise<string> {
  const k = await load(network);
  const { address } = await k.authModal();
  return address;
}

export async function disconnect() {
  if (kit) await kit.disconnect();
}

/** Ask the connected wallet to sign; returns the signed XDR. */
export async function sign(xdr: string, address: string, network: WalletNetwork): Promise<string> {
  const k = await load(network);
  const { signedTxXdr } = await k.signTransaction(xdr, { address, networkPassphrase: PASSPHRASE[network] });
  return signedTxXdr;
}
