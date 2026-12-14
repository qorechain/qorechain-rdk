/**
 * Safe resending after a timeout or a network halt.
 *
 * A transaction whose broadcast timed out, or whose node stopped answering
 * (for example while the network halts at an upgrade height), may still be
 * included. Sending the same deposit or post again at the NEXT sequence would
 * then do it twice. Resending is safe only while the account's sequence has
 * not moved: a new transaction signed at the same sequence can never land
 * next to the first one, at most one of the two is included.
 *
 * `checkBeforeResend` answers which case applies:
 * - `included`: the first transaction is on chain (by its hash); do not resend.
 * - `sequence_used`: the account's sequence moved past the one the transaction
 *   was signed at, so that transaction (or another one from the same account)
 *   was included; do not resend, look at the account's history.
 * - `safe_to_resend`: the sequence has not moved; sending again signs at the
 *   same sequence.
 * - `unknown`: neither the hash nor the sequence is known; do not resend
 *   blindly.
 */

/** The reads the check needs. `RdkTxClient.checkBeforeResend` supplies them. */
export interface ResendLookup {
  /** The transaction by hash, or `null` while the node does not know it. */
  findTx(hash: string): Promise<{ code: number; height: number; rawLog?: string } | null>;
  /** The account's current sequence (the next one a transaction must use). */
  currentSequence(address: string): Promise<bigint>;
}

export type ResendCheck =
  | { status: "included"; txHash: string; code: number; height: number; rawLog?: string }
  | { status: "sequence_used"; signedSequence: bigint; currentSequence: bigint }
  | { status: "safe_to_resend"; signedSequence: bigint }
  | { status: "unknown" };

/**
 * A broadcast whose outcome is not known: it timed out, or the node did not
 * answer. Carries what {@link checkBeforeResend} needs.
 */
export class BroadcastUncertainError extends Error {
  readonly txHash?: string;
  readonly address: string;
  readonly signedSequence?: bigint;
  constructor(input: { address: string; txHash?: string; signedSequence?: bigint; cause?: unknown }) {
    const what = input.txHash ? `transaction ${input.txHash}` : "the transaction";
    const seq = input.signedSequence !== undefined ? ` (sequence ${input.signedSequence})` : "";
    super(
      `the outcome of ${what}${seq} is not known: it may still be included. ` +
        "Do not send it again before checking with checkBeforeResend: a deposit or a post sent twice is done twice. " +
        `Cause: ${input.cause instanceof Error ? input.cause.message : String(input.cause ?? "no answer")}`,
    );
    this.name = "BroadcastUncertainError";
    this.txHash = input.txHash;
    this.address = input.address;
    this.signedSequence = input.signedSequence;
    if (input.cause !== undefined) (this as { cause?: unknown }).cause = input.cause;
  }
}

/** Whether `err` means the broadcast's outcome is unknown (a timeout or no answer), as opposed to a refusal. */
export function isUncertainBroadcast(err: unknown): boolean {
  if (err instanceof BroadcastUncertainError) return true;
  const e = err as { name?: string; txId?: string; code?: string; message?: string };
  if (!e) return false;
  if (e.name === "TimeoutError" || typeof e.txId === "string") return true;
  const msg = String(e.message ?? "");
  return /\b(timed? ?out|ETIMEDOUT|ECONNRESET|ECONNREFUSED|EAI_AGAIN|socket hang up|fetch failed|network error|502|503|504|was submitted but was not yet found on the chain)\b/i.test(msg) ||
    ["ETIMEDOUT", "ECONNRESET", "ECONNREFUSED", "EAI_AGAIN", "UND_ERR_SOCKET"].includes(String(e.code ?? ""));
}

/** The transaction hash an error carries, if any (cosmjs `TimeoutError.txId`). */
export function txHashOf(err: unknown): string | undefined {
  const e = err as { txId?: string; txHash?: string; transactionHash?: string };
  const h = e?.txId ?? e?.txHash ?? e?.transactionHash;
  return typeof h === "string" && h !== "" ? h.toUpperCase() : undefined;
}

/** Decide whether a transaction of unknown outcome may be sent again. */
export async function checkBeforeResend(
  lookup: ResendLookup,
  tx: { address: string; txHash?: string; signedSequence?: bigint | number },
): Promise<ResendCheck> {
  if (tx.txHash) {
    const found = await lookup.findTx(tx.txHash);
    if (found) return { status: "included", txHash: tx.txHash, code: found.code, height: found.height, rawLog: found.rawLog };
  }
  if (tx.signedSequence === undefined) return { status: "unknown" };
  const signed = BigInt(tx.signedSequence);
  const current = await lookup.currentSequence(tx.address);
  if (current > signed) return { status: "sequence_used", signedSequence: signed, currentSequence: current };
  return { status: "safe_to_resend", signedSequence: signed };
}
