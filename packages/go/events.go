package rdk

import "strings"

// RdkEventTypes are the event types emitted by the rdk module.
var RdkEventTypes = []string{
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
}

// EventAttribute is a single key/value pair on a Cosmos event.
type EventAttribute struct {
	Key   string `json:"key"`
	Value string `json:"value"`
}

// RawEvent is a minimal Cosmos event shape (as surfaced by tx results).
type RawEvent struct {
	Type       string           `json:"type"`
	Attributes []EventAttribute `json:"attributes"`
}

// DecodedRdkEvent is a decoded rdk event with its attributes as a map.
type DecodedRdkEvent struct {
	Type       string
	Attributes map[string]string
}

func isRdkEventType(t string) bool {
	for _, e := range RdkEventTypes {
		if e == t {
			return true
		}
	}
	return false
}

// DecodeRdkEvents filters and decodes the rdk events from a list of transaction
// events.
func DecodeRdkEvents(events []RawEvent) []DecodedRdkEvent {
	out := []DecodedRdkEvent{}
	for _, event := range events {
		if !isRdkEventType(event.Type) {
			continue
		}
		attrs := make(map[string]string, len(event.Attributes))
		for _, attr := range event.Attributes {
			attrs[attr.Key] = attr.Value
		}
		out = append(out, DecodedRdkEvent{Type: event.Type, Attributes: attrs})
	}
	return out
}

// FindRdkEvent returns the first decoded rdk event of a given type, and whether
// one was found.
func FindRdkEvent(events []RawEvent, eventType string) (DecodedRdkEvent, bool) {
	for _, e := range DecodeRdkEvents(events) {
		if e.Type == eventType {
			return e, true
		}
	}
	return DecodedRdkEvent{}, false
}

// RollupCreationBurn is the rollup creation burn, read from a creation
// transaction's events.
type RollupCreationBurn struct {
	// AmountUqor is the uqor burned, as a decimal string without a denom.
	AmountUqor string `json:"amountUqor"`
	// RollupID is the rollup the burn paid for ("" when the transaction names none).
	RollupID string `json:"rollupId"`
	// MsgIndex is the message index the burn belongs to ("" when the event has none).
	MsgIndex string `json:"msgIndex"`
	// Named reports whether the burn event itself named the rollup (newer
	// chains add rollup_id).
	Named bool `json:"named"`
}

func attrMap(e RawEvent) map[string]string {
	out := make(map[string]string, len(e.Attributes))
	for _, a := range e.Attributes {
		out[a.Key] = a.Value
	}
	return out
}

// ParseRollupCreationBurns returns the creation burns in a transaction's
// events: each "burn" event with source = rollup_create. Chains that add
// rollup_id to the event name the rollup there; on chains that do not, the
// rollup comes from the rollup_created event with the same msg_index (or the
// only one, when the events carry no index). The bank module's own burn event
// (burner, no source) is skipped.
func ParseRollupCreationBurns(events []RawEvent) []RollupCreationBurn {
	var created []map[string]string
	for _, e := range events {
		if e.Type == "rollup_created" {
			created = append(created, attrMap(e))
		}
	}
	out := []RollupCreationBurn{}
	for _, e := range events {
		if e.Type != "burn" {
			continue
		}
		a := attrMap(e)
		if a["source"] != "rollup_create" {
			continue
		}
		amount := strings.TrimSuffix(strings.TrimSpace(a["amount"]), "uqor")
		msgIndex := a["msg_index"]
		rollupID := a["rollup_id"]
		named := rollupID != ""
		if !named {
			var match map[string]string
			for _, c := range created {
				if msgIndex != "" && c["msg_index"] == msgIndex {
					match = c
					break
				}
			}
			if match == nil && len(created) == 1 {
				match = created[0]
			}
			if match != nil {
				rollupID = match["rollup_id"]
			}
		}
		out = append(out, RollupCreationBurn{AmountUqor: amount, RollupID: rollupID, MsgIndex: msgIndex, Named: named})
	}
	return out
}
