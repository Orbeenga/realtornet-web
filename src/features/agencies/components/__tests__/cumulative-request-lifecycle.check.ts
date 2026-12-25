/**
 * Cumulative request-lifecycle emitter checks: lineage filtering, U-034b
 * terminal discriminator, chronological order, and message mapping.
 *
 * Run: pnpm exec tsx src/features/agencies/components/__tests__/cumulative-request-lifecycle.check.ts
 */
import {
  getRejectedDecisionHistory,
  groupAgencyRequestCycles,
  resolveCumulativeRequestLifecycleTimeline,
  resolveExpiredNarrativeTimeline,
  resolveExpiredPairBadgeStatus,
  timelineEntryKey,
  type CumulativeRequestMatch,
} from "../membershipHistory";
import type { AgencyJoinRequestResponse } from "@/types";
import type { MembershipTimelineEntry } from "@/types";
import { resolveHistoryReasonText, resolveTimelineLabel } from "../MembershipHistoryList";

let failures = 0;
function assert(condition: boolean, message: string) {
  if (!condition) {
    failures += 1;
    console.error(`FAIL: ${message}`);
  } else {
    console.log(`ok: ${message}`);
  }
}

function request(partial: Partial<CumulativeRequestMatch> & { join_request_id: number }): CumulativeRequestMatch {
  return {
    status: "cancelled",
    submitted_at: "2026-09-01T10:00:00Z",
    created_at: "2026-09-01T10:00:00Z",
    agency_id: 42,
    agency_name: "Staging Test Agency",
    user_id: 7,
    ...partial,
  };
}

// 1. Cancelled lineage: submitted + cancelled rows only. Approved rows,
//    reactivation rows, and unrelated pendings never leak in.
const cancelled = resolveCumulativeRequestLifecycleTimeline(
  [
    request({ join_request_id: 1, status: "cancelled", cancel_reason: "Changed mind", decided_at: "2026-09-02T10:00:00Z", cover_note: "Hello" }),
    request({ join_request_id: 2, status: "approved", submitted_at: "2026-09-03T10:00:00Z", created_at: "2026-09-03T10:00:00Z", decided_at: "2026-09-04T10:00:00Z" }),
    request({ join_request_id: 3, status: "pending", submitted_at: "2026-09-05T10:00:00Z", created_at: "2026-09-05T10:00:00Z", reapplication_message: "Trying again" }),
    request({ join_request_id: 4, status: "pending", submitted_at: "2026-09-06T10:00:00Z", created_at: "2026-09-06T10:00:00Z" }),
  ],
  { kind: "cancelled" },
);
assert(
  cancelled.entries.length === 3,
  `cancelled card holds submitted+cancelled+reapply only, got ${cancelled.entries.length} entries`,
);
assert(
  cancelled.entries.filter((e) => e.action === "cancelled").length === 1,
  "exactly one cancelled decision row",
);
assert(cancelled.terminal === false, "cancelled groups are never terminal");
const submittedAnchor = cancelled.entries.find((e) => e.source_type === "join_request" && e.cover_note === "Hello");
assert(submittedAnchor !== undefined, "cover note rides the submitted anchor verbatim");
const cancelRow = cancelled.entries.find((e) => e.action === "cancelled");
assert(cancelRow?.reason === "Changed mind", "cancel reason rides the decision row verbatim");
const reapplyAnchor = cancelled.entries.find(
  (e) => e.source_type === "join_request" && (e as { isPendingReapply?: boolean }).isPendingReapply === true,
);
assert(reapplyAnchor !== undefined, "pending reapply submission row is annotated isPendingReapply");

// 1c. Null cancel reason (optional-reason era): the emitter carries
//     null through (no synthesis) and the reason line resolves null
//     (renders nothing — no "no reason" text, no blank line).
const nullReason = resolveCumulativeRequestLifecycleTimeline(
  [request({ join_request_id: 5, status: "cancelled", cancel_reason: null, decided_at: "2026-09-02T10:00:00Z" })],
  { kind: "cancelled" },
);
const nullReasonRow = nullReason.entries.find((e) => e.action === "cancelled");
assert(nullReasonRow?.reason == null, "null cancel reason rides the decision row as null");
assert(
  nullReasonRow != null && resolveHistoryReasonText(nullReasonRow, nullReason.entries) === null,
  "null cancel reason resolves no reason line",
);

// 1b. Message-less legacy reapply: lineage marker alone includes and annotates.
const legacyReapply = resolveCumulativeRequestLifecycleTimeline(
  [
    request({ join_request_id: 5, status: "cancelled", cancel_reason: "Moved on", decided_at: "2026-09-02T10:00:00Z" }),
    request({ join_request_id: 6, status: "pending", submitted_at: "2026-09-05T10:00:00Z", created_at: "2026-09-05T10:00:00Z", reapplied_from_request_id: 5 }),
  ],
  { kind: "cancelled" },
);
const legacyAnchor = legacyReapply.entries.find(
  (e) => e.source_type === "join_request" && (e as { isPendingReapply?: boolean }).isPendingReapply === true,
);
assert(legacyAnchor !== undefined, "pending lineage-marked reapply without a message is annotated isPendingReapply");

// 1d. Cancelled lineage retains reapplication descendants regardless of
//     current status (pending/approved/rejected), while unrelated
//     approved/pending rows stay excluded. An approved reapply's submit
//     anchor stays labelled "Application reapplied", inherits its parent
//     cancelled row's cycle number, preserves its message, and drops the
//     pending-reapply annotation so the ephemeral notice discharges.
const reapplyDescendants = resolveCumulativeRequestLifecycleTimeline(
  [
    request({
      join_request_id: 80,
      status: "cancelled",
      cancel_reason: "Moved",
      submitted_at: "2026-09-01T10:00:00Z",
      created_at: "2026-09-01T10:00:00Z",
      decided_at: "2026-09-02T10:00:00Z",
      cycle_number: 3,
    }),
    request({
      join_request_id: 81,
      status: "approved",
      submitted_at: "2026-09-03T10:00:00Z",
      created_at: "2026-09-03T10:00:00Z",
      decided_at: "2026-09-04T10:00:00Z",
      reapplied_from_request_id: 80,
      reapplication_message: "Ready now",
    }),
    request({
      join_request_id: 82,
      status: "rejected",
      submitted_at: "2026-09-05T10:00:00Z",
      created_at: "2026-09-05T10:00:00Z",
      decided_at: "2026-09-06T10:00:00Z",
      reapplied_from_request_id: 81,
    }),
    request({
      join_request_id: 83,
      status: "approved",
      submitted_at: "2026-09-07T10:00:00Z",
      created_at: "2026-09-07T10:00:00Z",
      decided_at: "2026-09-08T10:00:00Z",
    }),
    request({
      join_request_id: 84,
      status: "pending",
      submitted_at: "2026-09-09T10:00:00Z",
      created_at: "2026-09-09T10:00:00Z",
    }),
  ],
  { kind: "cancelled" },
);
const descendantAnchors = reapplyDescendants.entries.filter(
  (e) => e.source_type === "join_request",
);
assert(
  descendantAnchors.length === 3 &&
    descendantAnchors.some((e) => e.timestamp === "2026-09-01T10:00:00Z") &&
    descendantAnchors.some((e) => e.timestamp === "2026-09-03T10:00:00Z") &&
    descendantAnchors.some((e) => e.timestamp === "2026-09-05T10:00:00Z"),
  "cancelled lineage holds cancelled + approved/rejected descendants and excludes unrelated approved/pending rows",
);
const approvedReapplyAnchor = descendantAnchors.find(
  (e) => e.timestamp === "2026-09-03T10:00:00Z",
);
assert(
  approvedReapplyAnchor?.reapplied_from_request_id === 80 &&
    approvedReapplyAnchor.cycle_number === 3 &&
    approvedReapplyAnchor.reapplication_message === "Ready now" &&
    (approvedReapplyAnchor as { isPendingReapply?: boolean }).isPendingReapply === false,
  "approved reapply anchor preserves lineage/message/cycle and is not annotated pending",
);
assert(
  approvedReapplyAnchor != null &&
    resolveTimelineLabel(approvedReapplyAnchor, "application") === "Application reapplied",
  "approved reapply submission still renders Application reapplied",
);
const rejectedReapplyAnchor = descendantAnchors.find(
  (e) => e.timestamp === "2026-09-05T10:00:00Z",
);
assert(
  rejectedReapplyAnchor?.reapplied_from_request_id === 81 &&
    (rejectedReapplyAnchor as { isPendingReapply?: boolean }).isPendingReapply === false,
  "rejected descendant keeps lineage and is not annotated pending; chained descent is retained",
);
assert(
  !descendantAnchors.some((e) => e.timestamp === "2026-09-07T10:00:00Z" || e.timestamp === "2026-09-09T10:00:00Z"),
  "unrelated approved and pending rows never leak into cancelled lineage",
);

// 2. Global chronological ascending order across the whole card.
const timestamps = cancelled.entries.map((e) => new Date(e.timestamp).getTime());
const ordered = [...timestamps].sort((a, b) => a - b);
assert(
  JSON.stringify(timestamps) === JSON.stringify(ordered),
  "entries are in one global chronological (ascending) order",
);

// 3. Fresh single rejection: non-terminal, appeal CTA available.
const fresh = resolveCumulativeRequestLifecycleTimeline(
  [
    request({ join_request_id: 10, status: "rejected", rejection_reason: "No fit", decided_at: "2026-09-02T10:00:00Z" }),
  ],
  { kind: "rejected" },
);
assert(fresh.terminal === false, "single fresh rejection is non-terminal");
assert(fresh.hasReturningAppealRejection === false, "no returning-appeal discriminator on fresh rows");
assert(
  fresh.entries.some((e) => e.action === "rejected" && e.reason === "No fit"),
  "rejection reason recorded inline on the decision row",
);

// 4. Second rejection: terminal no-op.
const second = resolveCumulativeRequestLifecycleTimeline(
  [
    request({ join_request_id: 10, status: "rejected", decided_at: "2026-09-02T10:00:00Z" }),
    request({ join_request_id: 11, status: "rejected", submitted_at: "2026-09-10T10:00:00Z", created_at: "2026-09-10T10:00:00Z", decided_at: "2026-09-11T10:00:00Z", reapplied_from_request_id: 10 }),
  ],
  { kind: "rejected" },
);
assert(second.terminal === true, "second rejection is terminal");

// 5. Returning-appeal rejection: terminal immediately (U-013 discriminator).
const returning = resolveCumulativeRequestLifecycleTimeline(
  [
    request({ join_request_id: 20, status: "rejected", decided_at: "2026-09-02T10:00:00Z", reactivation_requested_at: "2026-09-01T10:00:00Z" }),
  ],
  { kind: "rejected" },
);
assert(returning.terminal === true, "returning-appeal rejection is immediately terminal");
assert(returning.hasReturningAppealRejection === true, "returning-appeal flag is set");

// 6. Rejection + pending reapply (not yet re-rejected): non-terminal.
const awaiting = resolveCumulativeRequestLifecycleTimeline(
  [
    request({ join_request_id: 30, status: "rejected", decided_at: "2026-09-02T10:00:00Z" }),
    request({ join_request_id: 31, status: "pending", submitted_at: "2026-09-10T10:00:00Z", created_at: "2026-09-10T10:00:00Z", reapplication_message: "Again" }),
  ],
  { kind: "rejected" },
);
assert(awaiting.terminal === false, "rejection with a pending (not yet re-rejected) reapply stays non-terminal");
assert(
  awaiting.entries.every((e) => e.action !== "cancelled"),
  "rejected cards never emit cancelled rows",
);

// 7. Empty group: no entries, non-terminal.
const empty = resolveCumulativeRequestLifecycleTimeline([], { kind: "rejected" });
assert(empty.entries.length === 0 && empty.terminal === false, "empty group yields no entries and non-terminal");

// 8. Cycle attribution is cancellation-rooted (U-048): the number opens
//    at the cancel decision and closes on the reapply — the initial
//    submission stays bare, and unnumbered rows carry null.
const numbered = resolveCumulativeRequestLifecycleTimeline(
  [
    request({ join_request_id: 40, status: "cancelled", submitted_at: "2026-09-01T10:00:00Z", created_at: "2026-09-01T10:00:00Z", decided_at: "2026-09-02T10:00:00Z", cycle_number: 2 }),
    request({ join_request_id: 41, status: "pending", submitted_at: "2026-09-10T10:00:00Z", created_at: "2026-09-10T10:00:00Z", reapplied_from_request_id: 40 }),
  ],
  { kind: "cancelled" },
);
const numberedRows = numbered.entries.filter((e) => e.cycle_number === 2);
assert(numberedRows.length === 2, "cancel decision plus its reapply carry the cycle number");
assert(
  numberedRows.every((e) => e.action === "cancelled" || e.reapplied_from_request_id === 40),
  "the numbered rows are the cancel and the reapply that closes it",
);
assert(
  numbered.entries.filter(
    (e) => e.source_type === "join_request" && e.reapplied_from_request_id == null,
  ).every((e) => e.cycle_number == null),
  "initial submissions never carry a cycle number",
);

// 9. Timeline keys stay unique without backend ids (null-decided_at cancel
//    shares its submitted anchor's timestamp and must not collide).
assert(timelineEntryKey({ id: 7, source_type: "audit_event", timestamp: "2026-09-02T10:00:00Z" }) === "audit_event:7", "id-carrying entries key on source-qualified id, never bare id (U-033 collision)");
assert(
  timelineEntryKey({ id: 7, source_type: "audit_event", timestamp: "2026-09-02T10:00:00Z" }) !==
    timelineEntryKey({ id: 7, source_type: "join_request", timestamp: "2026-09-02T10:00:00Z" }),
  "same id from different sources produces distinct keys",
);
const anchorKey = timelineEntryKey({ source_type: "join_request", timestamp: "2026-09-10T10:00:00Z" });
const decisionKey = timelineEntryKey({ source_type: "audit_event", action: "cancelled", timestamp: "2026-09-10T10:00:00Z" });
assert(anchorKey !== decisionKey, "same-timestamp anchor/decision rows get distinct keys");

// 10. Submitted anchors carry reapplied_from_request_id for the shared label
// map (reapply rows render "Reapplied"); fresh anchors carry null.
const reappliedGroup = resolveCumulativeRequestLifecycleTimeline(
  [
    request({ join_request_id: 50, status: "cancelled", decided_at: "2026-09-02T10:00:00Z" }),
    request({
      join_request_id: 51,
      status: "cancelled",
      submitted_at: "2026-09-10T10:00:00Z",
      created_at: "2026-09-10T10:00:00Z",
      decided_at: "2026-09-11T10:00:00Z",
      reapplied_from_request_id: 50,
    }),
  ],
  { kind: "cancelled" },
);
const anchors = reappliedGroup.entries.filter((e) => e.action == null);
assert(
  anchors.find((e) => e.timestamp.startsWith("2026-09-10"))?.reapplied_from_request_id === 50,
  "reapply anchor carries its lineage marker",
);
assert(
  anchors.find((e) => e.timestamp.startsWith("2026-09-01"))?.reapplied_from_request_id == null,
  "fresh anchor carries no lineage marker",
);

// 11. Rejected cards never synthesize appeal rows: reconsideration appeals
// surface as real history rows via getRejectedAppealHistory (Revoked
// mechanism), never from emitter input. The emitter stays silent here.
const rejectedNoSynthesize = resolveCumulativeRequestLifecycleTimeline(
  [request({ join_request_id: 60, status: "rejected", decided_at: "2026-09-02T10:00:00Z" })],
  { kind: "rejected" },
);
assert(
  rejectedNoSynthesize.entries.every((e) => e.action !== "reconsideration_requested"),
  "emitter never synthesizes appeal rows",
);

// U-054 Expired conversion (U-022d shape): reactivation sub-events ride
// narrative_text verbatim; submitted/expired render canonical. Approved
// and downstream membership moments never emit here (U-054 §2 scope).
const narrativeRows = resolveExpiredNarrativeTimeline(
  {
    status: "approved",
    submitted_at: "2026-09-01T10:00:00Z",
    created_at: "2026-09-01T10:00:00Z",
    originally_expired_at: "2026-09-05T10:00:00Z",
    reactivation_requested_at: "2026-09-06T10:00:00Z",
    reactivation_requested_by: 7,
    reactivation_accepted_at: "2026-09-07T10:00:00Z",
    decided_at: "2026-09-08T10:00:00Z",
    agency_id: 42,
    agency_name: "Staging Test Agency",
    user_id: 7,
    seeker_name: "Zed",
  },
  { viewerUserId: 7, viewerIsApplicant: true },
);
assert(
  narrativeRows.map((e) => e.action ?? "submitted").join(",") ===
    "submitted,expired,reactivation_requested,reactivation_accepted" &&
    narrativeRows.filter((e) => e.narrative_text != null).length === 2 &&
    narrativeRows.find((e) => e.action === "reactivation_requested")?.narrative_text ===
      "You requested to reactivate application" &&
    narrativeRows.every((e) => e.agency_id === 42 && e.user_id === 7),
  "expired rows scope to the expired lifecycle with U-022d narrative wins",
);
// Locked offer/request matrix: the initiator names the artifact (the
// agency offers, the seeker requests) and the accepter is always the
// non-initiator. Unstamped rows keep the historic generic text.
const narrativeBase = {
  status: "approved",
  submitted_at: "2026-09-01T10:00:00Z",
  created_at: "2026-09-01T10:00:00Z",
  originally_expired_at: "2026-09-05T10:00:00Z",
  reactivation_requested_at: "2026-09-06T10:00:00Z",
  reactivation_accepted_at: "2026-09-07T10:00:00Z",
  decided_at: "2026-09-08T10:00:00Z",
  agency_id: 42,
  agency_name: "Staging Test Agency",
  user_id: 7,
  seeker_name: "Zed",
};
function narrativePair(requestedBy: number | undefined, viewer: { viewerUserId: number; viewerIsApplicant: boolean }) {
  const rows = resolveExpiredNarrativeTimeline({ ...narrativeBase, reactivation_requested_by: requestedBy }, viewer);
  return {
    requested: rows.find((e) => e.action === "reactivation_requested")?.narrative_text,
    accepted: rows.find((e) => e.action === "reactivation_accepted")?.narrative_text,
  };
}
assert(
  narrativePair(7, { viewerUserId: 7, viewerIsApplicant: true }).accepted ===
    "Staging Test Agency accepted your reactivation request",
  "seeker-initiated accept names the counterparty accepter and the request",
);
assert(
  JSON.stringify(narrativePair(7, { viewerUserId: 99, viewerIsApplicant: false })) ===
    JSON.stringify({
      requested: "Zed requested to reactivate application",
      accepted: "Staging Test Agency accepted Zed's reactivation request",
    }),
  "agency view of a seeker request reads request on both rows",
);
assert(
  JSON.stringify(narrativePair(99, { viewerUserId: 7, viewerIsApplicant: true })) ===
    JSON.stringify({
      requested: "Staging Test Agency offered to reactivate application",
      accepted: "You accepted Staging Test Agency's reactivation offer",
    }),
  "seeker view of an agency offer reads offer on both rows",
);
assert(
  JSON.stringify(narrativePair(99, { viewerUserId: 99, viewerIsApplicant: false })) ===
    JSON.stringify({
      requested: "Staging Test Agency offered to reactivate application",
      accepted: "Zed accepted Staging Test Agency's reactivation offer",
    }),
  "agency view of its own offer reads offer on both rows",
);
assert(
  JSON.stringify(narrativePair(undefined, { viewerUserId: 7, viewerIsApplicant: true })) ===
    JSON.stringify({
      requested: "Staging Test Agency requested to reactivate application",
      accepted: "You accepted reactivation request",
    }),
  "unstamped rows keep the historic generic text (no guessed offer)",
);
assert(
  JSON.stringify(narrativePair(undefined, { viewerUserId: 99, viewerIsApplicant: false })) ===
    JSON.stringify({
      requested: "Zed requested to reactivate application",
      accepted: "Staging Test Agency accepted reactivation request",
    }),
  "unstamped agency view names the agency instead of second person",
);
const expiredReapplyAnchor = resolveExpiredNarrativeTimeline(
  {
    status: "expired",
    submitted_at: "2026-09-01T10:00:00Z",
    created_at: "2026-09-01T10:00:00Z",
    originally_expired_at: "2026-09-05T10:00:00Z",
    reapplied_from_request_id: 9,
    agency_id: 42,
    user_id: 7,
  },
  { viewerUserId: 7, viewerIsApplicant: true },
).find((e) => e.source_type === "join_request");
assert(
  expiredReapplyAnchor != null && !("reapplied_from_request_id" in expiredReapplyAnchor),
  "expired submitted anchor drops reapply lineage (Cancelled owns reapplied)",
);

// Expired pair header badge (finality rule, staging finding 3): the
// badge is ALWAYS "expired" — it never follows the pair's live record.
// A later accept/approval is downstream record (ambient + row), never
// the badge. Supersedes the earlier live-record badge.
assert(
  resolveExpiredPairBadgeStatus() === "expired",
  "expired pair badge is the finality label, unconditionally",
);

// U-055 multipath exclusion: superseded rows keep their audit rows but
// never count as rejections, carry no machine reason, and annotate
// their resolution for the tier notice.
const SUPERSEDED_REASON = "Auto-closed: membership resolved through another path.";
const mixedRejected = resolveCumulativeRequestLifecycleTimeline(
  [
    request({ join_request_id: 70, status: "rejected", rejection_reason: "No fit", decided_at: "2026-09-02T10:00:00Z" }),
    request({
      join_request_id: 71,
      status: "rejected",
      rejection_reason: SUPERSEDED_REASON,
      submitted_at: "2026-09-10T10:00:00Z",
      created_at: "2026-09-10T10:00:00Z",
      decided_at: "2026-09-11T10:00:00Z",
      reactivation_requested_at: "2026-09-10T12:00:00Z",
    }),
  ],
  { kind: "rejected" },
);
assert(mixedRejected.terminal === false, "superseded second rejection stays non-terminal");
assert(
  mixedRejected.hasReturningAppealRejection === false,
  "superseded rows never trip the returning-appeal flag",
);
const supersededRow = mixedRejected.entries.find((e) => e.action === "rejected" && e.timestamp === "2026-09-11T10:00:00Z");
assert(supersededRow?.reason == null, "superseded decision row suppresses the machine reason");
assert(
  (supersededRow as { multipathResolution?: string }).multipathResolution === "accepted",
  "superseded decision row annotates its resolution",
);
assert(
  mixedRejected.entries.filter((e) => e.source_type === "join_request").length === 2,
  "superseded cycles keep their submitted anchors",
);
const cancelledImmune = resolveCumulativeRequestLifecycleTimeline(
  [
    request({ join_request_id: 72, status: "cancelled", decided_at: "2026-09-02T10:00:00Z" }),
    request({
      join_request_id: 73,
      status: "rejected",
      rejection_reason: SUPERSEDED_REASON,
      submitted_at: "2026-09-10T10:00:00Z",
      created_at: "2026-09-10T10:00:00Z",
      decided_at: "2026-09-11T10:00:00Z",
    }),
  ],
  { kind: "cancelled" },
);
assert(
  cancelledImmune.entries.every((e) => (e as { multipathResolution?: string }).multipathResolution == null),
  "superseded rejected rows never enter cancelled lineage",
);
// Machine-code closes (SYS_CLOSE:*) exclude exactly like the prose
// pair: never a real rejection, reason suppressed, resolution
// annotated for the tier notice.
const codeClosed = resolveCumulativeRequestLifecycleTimeline(
  [
    request({ join_request_id: 74, status: "rejected", rejection_reason: "No fit", decided_at: "2026-09-02T10:00:00Z" }),
    request({
      join_request_id: 75,
      status: "rejected",
      rejection_reason: "SYS_CLOSE:JOIN_APPROVE",
      submitted_at: "2026-09-10T10:00:00Z",
      created_at: "2026-09-10T10:00:00Z",
      decided_at: "2026-09-11T10:00:00Z",
    }),
  ],
  { kind: "rejected" },
);
const codeClosedRow = codeClosed.entries.find((e) => e.action === "rejected" && e.timestamp === "2026-09-11T10:00:00Z");
assert(
  codeClosed.terminal === false &&
    codeClosedRow?.reason == null &&
    (codeClosedRow as { multipathResolution?: string }).multipathResolution === "approved",
  "code-closed joins never count as real rejections",
);
// Extension codes (REINSTATE/BLOCK) exclude exactly like the original
// pair: never a real rejection, reason suppressed, resolution
// annotated for the tier notice.
const extensionClosed = resolveCumulativeRequestLifecycleTimeline(
  [
    request({ join_request_id: 76, status: "rejected", rejection_reason: "No fit", decided_at: "2026-09-02T10:00:00Z" }),
    request({
      join_request_id: 77,
      status: "rejected",
      rejection_reason: "SYS_CLOSE:REINSTATE",
      submitted_at: "2026-09-10T10:00:00Z",
      created_at: "2026-09-10T10:00:00Z",
      decided_at: "2026-09-11T10:00:00Z",
    }),
    request({
      join_request_id: 78,
      status: "rejected",
      rejection_reason: "SYS_CLOSE:BLOCK",
      submitted_at: "2026-09-12T10:00:00Z",
      created_at: "2026-09-12T10:00:00Z",
      decided_at: "2026-09-13T10:00:00Z",
    }),
  ],
  { kind: "rejected" },
);
const reinstatedRow = extensionClosed.entries.find((e) => e.action === "rejected" && e.timestamp === "2026-09-11T10:00:00Z");
const blockedRow = extensionClosed.entries.find((e) => e.action === "rejected" && e.timestamp === "2026-09-13T10:00:00Z");
assert(
  extensionClosed.terminal === false &&
    reinstatedRow?.reason == null &&
    (reinstatedRow as { multipathResolution?: string }).multipathResolution === "reinstated" &&
    blockedRow?.reason == null &&
    (blockedRow as { multipathResolution?: string }).multipathResolution === "blocked",
  "reinstate/block-closed joins never count as real rejections",
);

// 12. Declined-appeal terminality (re-appeal follow-up, U-034b): the
// backend 400s a second appeal per origin, so a declined appeal on
// any origin terminalizes the card (Reconsider CTA hides with it).
// Matched on the raw feed — machine-closed rows count, other pairs
// and undecided appeals never do. No feed means no signal.
function feedEntry(partial: Partial<MembershipTimelineEntry> & { id: number }): MembershipTimelineEntry {
  return {
    source_type: "audit_event",
    author_role: "agency",
    timestamp: "2026-09-06T10:00:00Z",
    agency_id: 42,
    user_id: 7,
    ...partial,
  } as MembershipTimelineEntry;
}
const declinedOrigin = [request({ join_request_id: 80, status: "rejected", decided_at: "2026-09-02T10:00:00Z" })];
const declinedFeed = [
  feedEntry({ id: 81, source_type: "review_request", author_role: "seeker", timestamp: "2026-09-03T10:00:00Z", join_request_id: 80 }),
  feedEntry({ id: 82, action: "review_declined", timestamp: "2026-09-04T10:00:00Z", reason: "No fit" }),
];
const declined = resolveCumulativeRequestLifecycleTimeline(declinedOrigin, { kind: "rejected" }, {
  historyFeed: declinedFeed,
  pair: { agency_id: 42, user_id: 7 },
});
assert(
  declined.terminal === true && declined.hasDecidedAppeal === true,
  "declined appeal on the origin terminalizes (CTA hides)",
);
assert(
  resolveCumulativeRequestLifecycleTimeline(declinedOrigin, { kind: "rejected" }, {
    historyFeed: [
      feedEntry({ id: 83, source_type: "review_request", author_role: "seeker", timestamp: "2026-09-03T10:00:00Z", join_request_id: 80 }),
      feedEntry({ id: 84, action: "review_declined", timestamp: "2026-09-04T10:00:00Z", reason: "SYS_CLOSE:JOIN_APPROVE" }),
    ],
    pair: { agency_id: 42, user_id: 7 },
  }).terminal === true &&
    resolveCumulativeRequestLifecycleTimeline(declinedOrigin, { kind: "rejected" }, {
      historyFeed: [
        feedEntry({ id: 85, source_type: "review_request", author_role: "seeker", timestamp: "2026-09-03T10:00:00Z", join_request_id: 80, reason: "SYS_CLOSE:JOIN_APPROVE" }),
      ],
      pair: { agency_id: 42, user_id: 7 },
    }).terminal === true,
  "machine-closed declines and appeals count (raw feed, R1)",
);
assert(
  resolveCumulativeRequestLifecycleTimeline(declinedOrigin, { kind: "rejected" }, {
    historyFeed: [
      feedEntry({ id: 86, source_type: "review_request", author_role: "seeker", timestamp: "2026-09-03T10:00:00Z", join_request_id: 80 }),
    ],
    pair: { agency_id: 42, user_id: 7 },
  }).terminal === false &&
    resolveCumulativeRequestLifecycleTimeline(declinedOrigin, { kind: "rejected" }, {
      historyFeed: declinedFeed,
      pair: { agency_id: 42, user_id: 999 },
    }).terminal === false &&
    resolveCumulativeRequestLifecycleTimeline(declinedOrigin, { kind: "rejected" }).terminal === false,
  "undecided appeals, other pairs, and missing feeds stay non-terminal",
);

// 13. Decided-appeal terminality (Settlement Invariant): a joined audit
//     after the appeal (one-step acceptance) terminalizes exactly like
//     a decline — the backend 400s a second appeal per decided origin.
const acceptedFeed = [
  feedEntry({ id: 90, source_type: "review_request", author_role: "seeker", timestamp: "2026-09-03T10:00:00Z", join_request_id: 80 }),
  feedEntry({ id: 91, action: "joined", timestamp: "2026-09-04T10:00:00Z", reason: "Welcome!" }),
];
const accepted = resolveCumulativeRequestLifecycleTimeline(declinedOrigin, { kind: "rejected" }, {
  historyFeed: acceptedFeed,
  pair: { agency_id: 42, user_id: 7 },
});
assert(
  accepted.terminal === true && accepted.hasDecidedAppeal === true,
  "accepted appeal (joined after) terminalizes (CTA hides)",
);

// 14. Audit coverage (Settlement Invariant): a rejected row whose
//     decided_at sits inside the instant window of a non-marker
//     rejected audit suppresses its synthesized decision row (the
//     audit renders instead); legacy rows without audits keep
//     synthesis; approved rows lend a submit anchor only.
const covered = resolveCumulativeRequestLifecycleTimeline(
  [request({ join_request_id: 92, status: "rejected", decided_at: "2026-09-02T10:00:00Z", rejection_reason: "No fit" })],
  { kind: "rejected" },
  {
    historyFeed: [feedEntry({ id: 93, action: "rejected", timestamp: "2026-09-02T10:00:00.300Z", reason: "No fit" })],
    pair: { agency_id: 42, user_id: 7 },
  },
);
assert(
  covered.entries.length === 1 && covered.entries[0]?.source_type === "join_request",
  "covering audit suppresses synthesis (submit anchor only)",
);
const legacy = resolveCumulativeRequestLifecycleTimeline(
  [request({ join_request_id: 93, status: "rejected", decided_at: "2026-09-02T10:00:00Z", rejection_reason: "No fit" })],
  { kind: "rejected" },
  { historyFeed: [], pair: { agency_id: 42, user_id: 7 } },
);
assert(
  legacy.entries.length === 2 && legacy.entries.some((e) => e.action === "rejected" && e.reason === "No fit"),
  "legacy row without audit keeps synthesized decision",
);
const settled = resolveCumulativeRequestLifecycleTimeline(
  [request({ join_request_id: 94, status: "approved", decided_at: "2026-09-05T10:00:00Z" })],
  { kind: "rejected" },
  {
    historyFeed: [feedEntry({ id: 95, action: "rejected", timestamp: "2026-09-02T10:00:00Z", reason: "No fit" })],
    pair: { agency_id: 42, user_id: 7 },
  },
);
assert(
  settled.entries.length === 1 && settled.entries[0]?.source_type === "join_request",
  "approved row lends submit anchor only, never a decision",
);

// 15. Decision rows (Settlement Invariant): join rejected + joined
//     audits in; marker, invitation-context, and review rows out.
const decisions = getRejectedDecisionHistory(
  [
    feedEntry({ id: 96, action: "rejected", reason: "No fit" }),
    feedEntry({ id: 97, action: "joined", reason: "Welcome!" }),
    feedEntry({ id: 98, action: "rejected", reason: "SYS_CLOSE:JOIN_APPROVE" }),
    feedEntry({ id: 99, action: "joined", invitation_id: 3 }),
    feedEntry({ id: 100, source_type: "review_request", join_request_id: 94 }),
  ],
  { agency_id: 42, user_id: 7 },
);
assert(
  decisions.map((e) => e.id).join(",") === "96,97",
  "decision rows: join rejected+joined in; marker, invitation, review rows out",
);

// 16. Agency grouper admit set (Settlement Invariant): evidence users
//     anchor a Rejected card without a live rejected row; everyone
//     else stays out.
function agencyRequest(
  partial: Partial<AgencyJoinRequestResponse> & { join_request_id: number },
): AgencyJoinRequestResponse {
  return {
    agency_id: 42,
    user_id: 7,
    is_verified: false,
    status: "approved",
    created_at: "2026-09-01T10:00:00Z",
    updated_at: "2026-09-01T10:00:00Z",
    ...partial,
  };
}
const admittedGroups = groupAgencyRequestCycles(
  [
    agencyRequest({ join_request_id: 101, user_id: 7 }),
    agencyRequest({ join_request_id: 102, user_id: 8 }),
  ],
  "rejected",
  new Set([7]),
);
assert(
  admittedGroups.length === 1 && admittedGroups[0]?.userId === 7 && admittedGroups[0]?.requests.length === 1,
  "admit set anchors evidence users; others stay out",
);

// 17. Transition provenance (rejected kind only): a rejected row with an
//     expired/reactivation origin carries its single most-recent origin
//     event between the anchor and the verdict; native rows are unchanged
//     (anchor + verdict, no provenance row).
const transition = resolveCumulativeRequestLifecycleTimeline(
  [
    request({
      join_request_id: 40,
      status: "rejected",
      decided_at: "2026-09-07T10:00:00Z",
      rejection_reason: "Role filled",
      originally_expired_at: "2026-09-05T10:00:00Z",
      reactivation_requested_at: "2026-09-06T10:00:00Z",
      reactivation_requested_by: 9,
    }),
  ],
  { kind: "rejected" },
);
assert(
  transition.entries.length === 3 &&
    transition.entries.filter((e) => e.action === "reactivation_requested").length === 1 &&
    transition.entries.every((e) => e.action !== "expired"),
  "transition row carries exactly the latest origin moment (requested wins over expired)",
);
assert(
  transition.entries.find((e) => e.action === "reactivation_requested")?.author_role === "agency",
  "agency-initiated provenance stamps the offer direction",
);
const native = resolveCumulativeRequestLifecycleTimeline(
  [request({ join_request_id: 41, status: "rejected", decided_at: "2026-09-07T10:00:00Z" })],
  { kind: "rejected" },
);
assert(
  native.entries.length === 2 && native.entries.every((e) => e.action !== "reactivation_requested" && e.action !== "expired"),
  "native row keeps anchor + verdict with no provenance row",
);
const seekerTransition = resolveCumulativeRequestLifecycleTimeline(
  [
    request({
      join_request_id: 42,
      status: "rejected",
      decided_at: "2026-09-07T10:00:00Z",
      reactivation_requested_at: "2026-09-06T10:00:00Z",
      reactivation_requested_by: 7,
    }),
  ],
  { kind: "rejected" },
);
assert(
  seekerTransition.entries.find((e) => e.action === "reactivation_requested")?.author_role === "seeker",
  "seeker-initiated provenance stamps the request direction",
);

if (failures > 0) {
  console.error(`\n${failures} assertion(s) failed`);
  process.exit(1);
}
console.log("\nAll cumulative emitter assertions passed.");
