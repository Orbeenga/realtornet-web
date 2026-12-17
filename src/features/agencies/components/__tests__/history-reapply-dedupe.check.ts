/**
 * History reapply-twin checks: a reapply writes two feed rows for one
 * event (the join row plus its audit twin) and History renders both
 * identically. The shared dedupe drops the audit twin so a reapply
 * emits one row; cancels stay doubled by shape but single by label
 * (join rows never render terminal labels), so they are pinned intact.
 *
 * Run: pnpm exec tsx src/features/agencies/components/__tests__/history-reapply-dedupe.check.ts
 */
import {
  REACTIVATION_ACCEPTED_AUDIT_REASON,
  dedupeReapplyTwins,
  getApprovedRequestCycleHistory,
  isReapplySubmission,
  type RequestLifecycleMatch,
} from "../membershipHistory";
import { resolveTimelineLabel } from "../MembershipHistoryList";
import type { MembershipTimelineEntry } from "@/types";

let failures = 0;
function assert(condition: boolean, message: string) {
  if (!condition) {
    failures += 1;
    console.error(`FAIL: ${message}`);
  } else {
    console.log(`ok: ${message}`);
  }
}

const INSTANT = "2026-12-08T10:00:00Z";
const LATER = "2026-12-08T10:01:00Z";

function joinEntry(partial: Record<string, unknown>): MembershipTimelineEntry {
  return {
    source_type: "join_request",
    timestamp: INSTANT,
    agency_id: 42,
    user_id: 7,
    ...partial,
  } as unknown as MembershipTimelineEntry;
}

function auditEntry(partial: Record<string, unknown>): MembershipTimelineEntry {
  return {
    source_type: "audit_event",
    timestamp: INSTANT,
    agency_id: 42,
    user_id: 7,
    ...partial,
  } as unknown as MembershipTimelineEntry;
}

// 1. Current-action pair: the join row survives and labels reapplied;
//    the audit twin drops. One event, one row.
const reapplyJoin = joinEntry({
  id: 501,
  reapplied_from_request_id: 40,
  reapplication_message: "I expect my stock to be ready soon.",
});
const reappliedAudit = auditEntry({
  id: 502,
  action: "reapplied",
  reason: "I expect my stock to be ready soon.",
});
const deduped = dedupeReapplyTwins([reapplyJoin, reappliedAudit]);
assert(
  deduped.length === 1 &&
    deduped[0] === reapplyJoin &&
    resolveTimelineLabel(deduped[0]) === "Application reapplied",
  "reapply emits one row: the join survives, labeled reapplied",
);

// 2. Legacy pair: pre-split "reactivated" audits with a non-marker
//    reason are reapply artifacts and pair the same way.
const legacyAudit = auditEntry({ id: 503, action: "reactivated", reason: "legacy reapply row" });
const legacyDeduped = dedupeReapplyTwins([reapplyJoin, legacyAudit]);
assert(
  legacyDeduped.length === 1 && legacyDeduped[0] === reapplyJoin,
  "legacy reactivated audit pairs as a reapply twin",
);

// 3. Genuine reactivation never pairs: the marker reason exempts the
//    audit even beside a same-instant reapply join.
const genuineAudit = auditEntry({
  id: 504,
  action: "reactivated",
  reason: REACTIVATION_ACCEPTED_AUDIT_REASON,
});
assert(
  dedupeReapplyTwins([reapplyJoin, genuineAudit]).length === 2,
  "marker-reason reactivation audit never drops as a twin",
);

// 3b. Composer-era acceptance never pairs either: the named reason
//     marks the same genuine event as the retired constant.
const composerGenuineAudit = auditEntry({
  id: 507,
  action: "reactivated",
  reason: "Saater Apine accepted reactivation of expired application",
});
assert(
  dedupeReapplyTwins([reapplyJoin, composerGenuineAudit]).length === 2,
  "composer-era acceptance audit never drops as a twin",
);

// 3c. Invitation undo never pairs: the frozen undo constant marks a
//     real invitation event, not a reapply artifact, even unstamped
//     beside a same-instant reapply join.
const undoAudit = auditEntry({
  id: 508,
  action: "reactivated",
  reason: "Agency owner reactivated invitation",
});
assert(
  dedupeReapplyTwins([reapplyJoin, undoAudit]).length === 2,
  "invitation undo audit never drops as a twin",
);

// 4. Cancels are not twins: join rows never render terminal labels, so
//    the join (submission label) and the audit (Cancelled) are distinct
//    events and both stay.
const cancelledJoin = joinEntry({ id: 505 });
const cancelledAudit = auditEntry({ id: 506, action: "cancelled", reason: "Not ready yet." });
const cancelPair = dedupeReapplyTwins([cancelledJoin, cancelledAudit]);
assert(
  cancelPair.length === 2 &&
    resolveTimelineLabel(cancelledJoin) === "Application submitted" &&
    resolveTimelineLabel(cancelledAudit) === "Cancelled",
  "cancel join plus cancel audit both survive with distinct labels",
);

// 5. Window: a reapplied audit a minute from any reapply join is not a
//    twin (backend double-write stays visible, never silently hides).
assert(
  dedupeReapplyTwins([
    reapplyJoin,
    auditEntry({ id: 507, action: "reapplied", reason: "stale twin", timestamp: LATER }),
  ]).length === 2,
  "out-of-window audit survives the dedupe",
);

// 6. Pairing is one audit per join: a double-written audit still
//    renders beside the surviving join.
const doubleWrite = dedupeReapplyTwins([
  reapplyJoin,
  reappliedAudit,
  auditEntry({ id: 508, action: "reapplied", reason: "I expect my stock to be ready soon." }),
]);
assert(
  doubleWrite.length === 2 &&
    doubleWrite.includes(reapplyJoin) &&
    doubleWrite.filter((entry) => entry.source_type === "audit_event").length === 1,
  "double-written audit pairs one-to-one; the extra renders",
);

// 7. Message-less reapply: pairing is window-based, so the empty case
//    (backend neutral-factual reason) pairs without message equality.
const bareJoin = joinEntry({ id: 509, reapplied_from_request_id: 40 });
const bareAudit = auditEntry({
  id: 510,
  action: "reapplied",
  // Backend empty-case string, mirrored from the wire shape.
  reason: "Reapplication submitted after cancellation",
});
const bareDeduped = dedupeReapplyTwins([bareJoin, bareAudit]);
assert(
  bareDeduped.length === 1 && bareDeduped[0] === bareJoin,
  "message-less reapply pairs by instant, join survives",
);

// 8. No-op stability: twinless feeds return untouched (same ref).
const twinless = [cancelledJoin, cancelledAudit];
assert(dedupeReapplyTwins(twinless) === twinless, "twinless feed returns the same array");
assert(dedupeReapplyTwins([]).length === 0, "empty feed stays empty");

// 9. Predicate coherence: the labeler and the dedupe share one rule,
//    so a join renders "reapplied" exactly when it can pair.
assert(
  isReapplySubmission(reapplyJoin) === true &&
    isReapplySubmission(cancelledJoin) === false &&
    isReapplySubmission(bareJoin) === true,
  "isReapplySubmission matches lineage-or-message on both sides",
);

// 10. Composer level: an approved reapply selects both twins, and the
//     Approved section emits one row (the same echo, same fix).
const approvedReapply: RequestLifecycleMatch = {
  status: "approved",
  submitted_at: INSTANT,
  agency_id: 42,
  user_id: 7,
};
const approvedRows = getApprovedRequestCycleHistory([reapplyJoin, reappliedAudit], approvedReapply);
assert(
  approvedRows.filter((entry) => resolveTimelineLabel(entry) === "Application reapplied").length ===
    1 && approvedRows.some((entry) => entry.source_type === "join_request"),
  "approved reapply section emits one reapplied row",
);

if (failures > 0) {
  console.error(`\n${failures} assertion(s) failed`);
  process.exit(1);
}
console.log("\nAll history reapply-dedupe checks passed.");
