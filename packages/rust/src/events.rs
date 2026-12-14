//! Decode `rdk` module events from a transaction result.
//!
//! QoreChain emits typed events for rollup and batch state changes. The decoders
//! here filter a transaction's events down to the `rdk` ones and expose their
//! attributes as a plain map.

use std::collections::BTreeMap;

/// The event types emitted by the `rdk` module.
pub const RDK_EVENT_TYPES: &[&str] = &[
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
];

/// A minimal Cosmos event shape.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RawEvent {
    /// The event type.
    pub event_type: String,
    /// The event attributes, as key/value pairs.
    pub attributes: Vec<(String, String)>,
}

/// A decoded `rdk` event with its attributes as a map.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DecodedRdkEvent {
    /// The event type.
    pub event_type: String,
    /// The event attributes.
    pub attributes: BTreeMap<String, String>,
}

/// Whether a string names an `rdk` event type.
pub fn is_rdk_event_type(event_type: &str) -> bool {
    RDK_EVENT_TYPES.contains(&event_type)
}

/// Filter and decode the `rdk` events from a list of transaction events.
pub fn decode_rdk_events(events: &[RawEvent]) -> Vec<DecodedRdkEvent> {
    events
        .iter()
        .filter(|e| is_rdk_event_type(&e.event_type))
        .map(|e| DecodedRdkEvent {
            event_type: e.event_type.clone(),
            attributes: e.attributes.iter().cloned().collect(),
        })
        .collect()
}

/// Return the first decoded `rdk` event of a given type, if present.
pub fn find_rdk_event(events: &[RawEvent], event_type: &str) -> Option<DecodedRdkEvent> {
    decode_rdk_events(events)
        .into_iter()
        .find(|e| e.event_type == event_type)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn filters_and_decodes() {
        let events = vec![
            RawEvent {
                event_type: "message".to_string(),
                attributes: vec![],
            },
            RawEvent {
                event_type: "rollup_created".to_string(),
                attributes: vec![("rollup_id".to_string(), "my-rollup".to_string())],
            },
        ];
        let decoded = decode_rdk_events(&events);
        assert_eq!(decoded.len(), 1);
        assert_eq!(decoded[0].event_type, "rollup_created");
        assert_eq!(
            decoded[0].attributes.get("rollup_id"),
            Some(&"my-rollup".to_string())
        );
        assert!(find_rdk_event(&events, "rollup_paused").is_none());
    }
}

/// The rollup creation burn, read from a creation transaction's events.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RollupCreationBurn {
    /// The uqor burned, as a decimal string without a denom.
    pub amount_uqor: String,
    /// The rollup the burn paid for (empty when the transaction names none).
    pub rollup_id: String,
    /// The message index the burn belongs to (empty when the event has none).
    pub msg_index: String,
    /// Whether the burn event itself named the rollup (newer chains add `rollup_id`).
    pub named: bool,
}

fn attr_map(e: &RawEvent) -> BTreeMap<String, String> {
    e.attributes.iter().cloned().collect()
}

/// The creation burns in a transaction's events: each `burn` event with
/// `source = rollup_create`. Chains that add `rollup_id` to the event name the
/// rollup there; on chains that do not, the rollup comes from the
/// `rollup_created` event with the same `msg_index` (or the only one, when
/// the events carry no index). The bank module's own `burn` event (`burner`,
/// no `source`) is skipped.
pub fn parse_rollup_creation_burns(events: &[RawEvent]) -> Vec<RollupCreationBurn> {
    let created: Vec<BTreeMap<String, String>> = events
        .iter()
        .filter(|e| e.event_type == "rollup_created")
        .map(attr_map)
        .collect();
    let mut out = Vec::new();
    for e in events.iter().filter(|e| e.event_type == "burn") {
        let a = attr_map(e);
        if a.get("source").map(String::as_str) != Some("rollup_create") {
            continue;
        }
        let amount = a.get("amount").map(|s| s.trim()).unwrap_or("");
        let amount = amount.strip_suffix("uqor").unwrap_or(amount).to_string();
        let msg_index = a.get("msg_index").cloned().unwrap_or_default();
        let mut rollup_id = a.get("rollup_id").cloned().unwrap_or_default();
        let named = !rollup_id.is_empty();
        if !named {
            let by_index = created
                .iter()
                .find(|c| !msg_index.is_empty() && c.get("msg_index") == Some(&msg_index));
            let m = by_index.or(if created.len() == 1 {
                created.first()
            } else {
                None
            });
            rollup_id = m
                .and_then(|c| c.get("rollup_id").cloned())
                .unwrap_or_default();
        }
        out.push(RollupCreationBurn {
            amount_uqor: amount,
            rollup_id,
            msg_index,
            named,
        });
    }
    out
}
