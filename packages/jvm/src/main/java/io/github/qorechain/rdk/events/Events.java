package io.github.qorechain.rdk.events;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/** Decode {@code rdk} module events from a transaction result. */
public final class Events {
    private Events() {}

    /** The event types emitted by the {@code rdk} module. */
    public static final List<String> RDK_EVENT_TYPES =
            List.of(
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
                    "profile_suggested");

    private static final Set<String> RDK_EVENT_TYPE_SET = Set.copyOf(RDK_EVENT_TYPES);

    /** A single key/value pair on a Cosmos event. */
    public static final class EventAttribute {
        public final String key;
        public final String value;

        public EventAttribute(String key, String value) {
            this.key = key;
            this.value = value;
        }
    }

    /** A minimal Cosmos event shape (as surfaced by tx results). */
    public static final class RawEvent {
        public final String type;
        public final List<EventAttribute> attributes;

        public RawEvent(String type, List<EventAttribute> attributes) {
            this.type = type;
            this.attributes = attributes;
        }
    }

    /** A decoded {@code rdk} event with its attributes as a map. */
    public static final class DecodedRdkEvent {
        public final String type;
        public final Map<String, String> attributes;

        public DecodedRdkEvent(String type, Map<String, String> attributes) {
            this.type = type;
            this.attributes = attributes;
        }
    }

    private static boolean isRdkEventType(String type) {
        return RDK_EVENT_TYPE_SET.contains(type);
    }

    /** Filter and decode the {@code rdk} events from a list of transaction events. */
    public static List<DecodedRdkEvent> decodeRdkEvents(List<RawEvent> events) {
        List<DecodedRdkEvent> out = new ArrayList<>();
        for (RawEvent event : events) {
            if (!isRdkEventType(event.type)) {
                continue;
            }
            Map<String, String> attrs = new LinkedHashMap<>();
            for (EventAttribute attr : event.attributes) {
                attrs.put(attr.key, attr.value);
            }
            out.add(new DecodedRdkEvent(event.type, attrs));
        }
        return out;
    }

    /** Return the first decoded {@code rdk} event of a given type, or {@code null}. */
    public static DecodedRdkEvent findRdkEvent(List<RawEvent> events, String type) {
        for (DecodedRdkEvent e : decodeRdkEvents(events)) {
            if (e.type.equals(type)) {
                return e;
            }
        }
        return null;
    }

    /** A rollup creation burn: the fee burned when a rollup is created. */
    public static final class RollupCreationBurn {
        /** The uqor burned, as a decimal string without a denom. */
        public final String amountUqor;
        /** The rollup the burn paid for (empty when the transaction names none). */
        public final String rollupId;
        /** The message index the burn belongs to (empty when the event has none). */
        public final String msgIndex;
        /** Whether the burn event itself named the rollup (newer chains add {@code rollup_id}). */
        public final boolean named;

        public RollupCreationBurn(String amountUqor, String rollupId, String msgIndex, boolean named) {
            this.amountUqor = amountUqor;
            this.rollupId = rollupId;
            this.msgIndex = msgIndex;
            this.named = named;
        }
    }

    private static Map<String, String> attrs(RawEvent e) {
        Map<String, String> m = new LinkedHashMap<>();
        for (EventAttribute a : e.attributes) {
            m.put(a.key, a.value);
        }
        return m;
    }

    /**
     * The rollup creation burns in a transaction's events ({@code burn} events with {@code
     * source=rollup_create}), in both forms: with {@code rollup_id} on the burn (newer chains), or
     * without it, matched to the {@code rollup_created} event of the same message index (or the
     * only one).
     */
    public static List<RollupCreationBurn> parseRollupCreationBurns(List<RawEvent> events) {
        List<Map<String, String>> created = new ArrayList<>();
        for (RawEvent e : events) {
            if ("rollup_created".equals(e.type)) {
                created.add(attrs(e));
            }
        }
        List<RollupCreationBurn> out = new ArrayList<>();
        for (RawEvent e : events) {
            if (!"burn".equals(e.type)) {
                continue;
            }
            Map<String, String> a = attrs(e);
            if (!"rollup_create".equals(a.get("source"))) {
                continue;
            }
            String amount = a.getOrDefault("amount", "").trim();
            if (amount.endsWith("uqor")) {
                amount = amount.substring(0, amount.length() - 4);
            }
            String msgIndex = a.getOrDefault("msg_index", "");
            String rollupId = a.getOrDefault("rollup_id", "");
            boolean named = !rollupId.isEmpty();
            if (!named) {
                Map<String, String> match = null;
                for (Map<String, String> c : created) {
                    if (!msgIndex.isEmpty() && msgIndex.equals(c.get("msg_index"))) {
                        match = c;
                        break;
                    }
                }
                if (match == null && created.size() == 1) {
                    match = created.get(0);
                }
                if (match != null) {
                    rollupId = match.getOrDefault("rollup_id", "");
                }
            }
            out.add(new RollupCreationBurn(amount, rollupId, msgIndex, named));
        }
        return out;
    }
}
