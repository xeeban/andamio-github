/**
 * Server Wallet
 *
 * Managed Cardano wallet for auto-signing low-value transactions
 * triggered by GitHub webhook events.
 *
 * Security boundaries:
 * - Funded with minimal ADA (enough for TX fees + min-UTxO)
 * - NEVER holds treasury funds
 * - Only signs TX types in TX_SIGNING_POLICY.serverSigned
 * - Mnemonic stored as env var, never persisted to SQLite
 * - High-value operations (assessment) ALWAYS require manager's wallet
 */

import { MeshWallet } from "@meshsdk/core";
import { env } from "~/env";
import { TX_SIGNING_POLICY } from "~/config/github";
import type { StatusAction } from "./types";

// =============================================================================
// Singleton Wallet Instance
// =============================================================================

let _wallet: MeshWallet | null = null;

/**
 * Get or create the server wallet instance.
 * Throws if SERVER_WALLET_MNEMONIC is not set.
 */
async function getWallet(): Promise<MeshWallet> {
  if (_wallet) return _wallet;

  const mnemonic = env.SERVER_WALLET_MNEMONIC;
  if (!mnemonic) {
    throw new Error(
      "SERVER_WALLET_MNEMONIC not configured. Cannot auto-sign transactions.",
    );
  }

  const network = env.NEXT_PUBLIC_CARDANO_NETWORK === "mainnet" ? 1 : 0;

  _wallet = new MeshWallet({
    networkId: network,
    key: {
      type: "mnemonic",
      words: mnemonic.split(" "),
    },
  });

  return _wallet;
}

// =============================================================================
// Public API
// =============================================================================

/**
 * Sign an unsigned CBOR transaction with the server wallet.
 *
 * @param unsignedCbor - The unsigned transaction CBOR hex string
 * @param action - The status action that triggered this signing
 * @returns The signed transaction CBOR hex string
 * @throws If the action is not in the serverSigned policy
 */
export async function signWithServerWallet(
  unsignedCbor: string,
  action: StatusAction,
): Promise<string> {
  // Enforce signing policy
  if (!(TX_SIGNING_POLICY.serverSigned as readonly string[]).includes(action)) {
    throw new Error(
      `Server wallet cannot sign action '${action}'. ` +
        `Allowed: ${TX_SIGNING_POLICY.serverSigned.join(", ")}`,
    );
  }

  const wallet = await getWallet();
  const signedTx = await wallet.signTx(unsignedCbor);
  return signedTx;
}

/**
 * Get the server wallet's payment address.
 * Used for displaying in the settings UI and for funding.
 */
export async function getServerWalletAddress(): Promise<string> {
  const wallet = await getWallet();
  const addresses = await wallet.getUnusedAddresses();
  return addresses[0] ?? "";
}

/**
 * Check if the server wallet is configured (mnemonic is set).
 */
export function isServerWalletConfigured(): boolean {
  return !!env.SERVER_WALLET_MNEMONIC;
}
