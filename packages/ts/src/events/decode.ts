/**
 * Decode `rdk` module events from a transaction result.
 *
 * QoreChain emits these typed events for rollup and batch state changes. The
 * decoders here filter a transaction's events down to the `rdk` ones and expose
 * their attributes as a plain map.
 */

/** The event types emitted by the `rdk` module. */
export const RDK_EVENT_TYPES = [
  "rollup_created",
  "rollup_paused",
  "rollup_resumed",
  "rollup_stopped",
  "batch_submitted",
  "batch_challenged",
  "batch_finalized",
  "batch_rejected",
  "da_blob_stored",
  "da_blob_pruned",
  "profile_suggested",
] as const;

export type RdkEventType = (typeof RDK_EVENT_TYPES)[number];

/** A minimal Cosmos event shape (as surfaced by `@cosmjs` tx results). */
export interface RawEvent {
  type: string;
  attributes: readonly { key: string; value: string }[];
}

/** A decoded `rdk` event with its attributes as a map. */
export interface DecodedRdkEvent {
  type: RdkEventType;
  attributes: Record<string, string>;
}

function isRdkEventType(type: string): type is RdkEventType {
  return (RDK_EVENT_TYPES as readonly string[]).includes(type);
}

/** Filter and decode the `rdk` events from a list of transaction events. */
export function decodeRdkEvents(events: readonly RawEvent[]): DecodedRdkEvent[] {
  const out: DecodedRdkEvent[] = [];
  for (const event of events) {
    if (!isRdkEventType(event.type)) continue;
    const attributes: Record<string, string> = {};
    for (const attr of event.attributes) {
      attributes[attr.key] = attr.value;
    }
    out.push({ type: event.type, attributes });
  }
  return out;
}

/** Return the first decoded `rdk` event of a given type, if present. */
export function findRdkEvent(
  events: readonly RawEvent[],
  type: RdkEventType,
): DecodedRdkEvent | undefined {
  return decodeRdkEvents(events).find((e) => e.type === type);
}

/** The rollup creation burn, read from a creation transaction's events. */
export interface RollupCreationBurn {
  /** The uqor burned, as a decimal string without a denom. */
  amountUqor: string;
  /** The rollup the burn paid for ("" when the transaction names none). */
  rollupId: string;
  /** The message index the burn belongs to ("" when the event has none). */
  msgIndex: string;
  /** Whether the burn event itself named the rollup (newer chains add `rollup_id`). */
  named: boolean;
}

function attrs(event: RawEvent): Record<string, string> {
  const out: Record<string, string> = {};
  for (const a of event.attributes) out[a.key] = a.value;
  return out;
}

/**
 * The creation burns in a transaction's events: each `burn` event with
 * `source = rollup_create`. Chains that add `rollup_id` to the event name the
 * rollup there; on chains that do not, the rollup comes from the
 * `rollup_created` event with the same `msg_index` (or the only one, when the
 * events carry no index). The bank module's own `burn` event (with `burner`,
 * no `source`) is not a creation burn and is skipped.
 */
export function parseRollupCreationBurns(events: readonly RawEvent[]): RollupCreationBurn[] {
  const created = events.filter((e) => e.type === "rollup_created").map(attrs);
  const out: RollupCreationBurn[] = [];
  for (const event of events) {
    if (event.type !== "burn") continue;
    const a = attrs(event);
    if (a.source !== "rollup_create") continue;
    const amountUqor = (a.amount ?? "").trim().replace(/uqor$/, "");
    const msgIndex = a.msg_index ?? "";
    let rollupId = a.rollup_id ?? "";
    const named = rollupId !== "";
    if (!named) {
      const match =
        created.find((c) => msgIndex !== "" && c.msg_index === msgIndex) ?? (created.length === 1 ? created[0] : undefined);
      rollupId = match?.rollup_id ?? "";
    }
    out.push({ amountUqor, rollupId, msgIndex, named });
  }
  return out;
}

/** The creation burn for `rollupId` (or the first one), if the events hold one. */
export function findRollupCreationBurn(events: readonly RawEvent[], rollupId?: string): RollupCreationBurn | undefined {
  const burns = parseRollupCreationBurns(events);
  return rollupId === undefined ? burns[0] : burns.find((b) => b.rollupId === rollupId);
}
