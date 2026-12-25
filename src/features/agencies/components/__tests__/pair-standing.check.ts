/**
 * Pair-standing checks (Ruling B): an active pair flips every record tab's
 * ambient and action slot to the member sentence, and Approved captures
 * downstream membership events from the request's earliest lifecycle
 * moment (not decided_at alone), so multipath-era interleavings and
 * undecided rows still show the later state.
 *
 * Run: pnpm exec tsx src/features/agencies/components/__tests__/pair-standing.check.ts
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  firstDownstreamEvent,
  getApprovedDownstreamEvents,
  getApprovedRequestCycleHistory,
  getJoinPostAnchorDownstreamEvents,
  getPairStandingDownstreamEvents,
  isPairActive,
  isPreCycleRow,
  resolveActivePairAmbient,
  resolveCancelledCardTerminalAnchor,
  resolveCardTerminalAnchor,
  resolveCycleWindowEnd,
  resolveJoinCardPairResolution,
  resolveMembershipDecisionToast,
  resolveMembershipPath,
  resolveMembershipStandingAmbient,
  resolvePairWinScan,
} from "../membershipHistory";
import { composeRecordAmbient } from "@/lib/membership-lifecycle-messages";
import { standingSentenceFor, type LiveStanding } from "@/lib/request-qualifier-vocabulary";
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

// 1. Standing predicate: exactly "active" flips; every other standing
//    (and missing data) keeps lifecycle rendering.
assert(
  isPairActive("active") === true &&
    isPairActive("suspended") === false &&
    isPairActive("revoked") === false &&
    isPairActive("blocked") === false &&
    isPairActive("left") === false &&
    isPairActive("pending") === false &&
    isPairActive("") === false &&
    isPairActive(null) === false &&
    isPairActive(undefined) === false,
  "only the active standing flips record tabs",
);

const ACTIVE: LiveStanding = { kind: "known", standing: "active" };
const REVOKED: LiveStanding = { kind: "known", standing: "revoked" };

// 2. Member-standing copy, verbatim per viewer (Ruling B sentence,
//    now standing-driven: active pairs keep it exactly). The copy
//    lives in the standing sentence resolver; the combiner appends
//    it (the member-standing scan kind is gone).
assert(
  standingSentenceFor(ACTIVE, { viewerIsApplicant: true, agencyName: "Beta" }) ===
    "You are now a member of Beta.",
  "member-standing copy is verbatim for the seeker",
);
assert(
  standingSentenceFor(ACTIVE, { viewerIsApplicant: false, seekerName: "Zed" }) ===
    "Zed is now a member.",
  "member-standing copy is verbatim for the agency",
);
assert(
  standingSentenceFor(ACTIVE, { viewerIsApplicant: true }) ===
    "You are now a member of the agency." &&
    standingSentenceFor(ACTIVE, { viewerIsApplicant: false }) ===
      "The seeker is now a member.",
  "member-standing copy falls back without names",
);

// 3. Approved downstream capture: revoked/reinstated strictly after the
//    request's earliest lifecycle moment ride the card — including
//    revocations between sibling resolutions and rows with no
//    decided_at. Earlier rows and other pairs stay out.
function approvedRequest(partial: Record<string, unknown>) {
  return {
    agency_id: 42,
    user_id: 7,
    status: "approved",
    submitted_at: "2026-09-01T10:00:00Z",
    created_at: "2026-09-01T10:00:00Z",
    decided_at: "2026-09-05T10:00:00Z",
    ...partial,
  };
}

function auditEntry(partial: Record<string, unknown>): MembershipTimelineEntry {
  return {
    source_type: "audit_event",
    timestamp: "2026-09-10T10:00:00Z",
    agency_id: 42,
    user_id: 7,
    ...partial,
  } as unknown as MembershipTimelineEntry;
}

const hasRevokedAt = (timeline: MembershipTimelineEntry[], timestamp: string) =>
  timeline.some((entry) => entry.action === "revoked" && entry.timestamp === timestamp);

assert(
  hasRevokedAt(
    getApprovedRequestCycleHistory(
      [auditEntry({ id: 91, action: "revoked", timestamp: "2026-09-10T10:00:00Z" })],
      approvedRequest({}),
    ),
    "2026-09-10T10:00:00Z",
  ),
  "revocation after the decision rides the Approved card",
);
assert(
  hasRevokedAt(
    getApprovedRequestCycleHistory(
      [auditEntry({ id: 92, action: "revoked", timestamp: "2026-09-03T10:00:00Z" })],
      approvedRequest({}),
    ),
    "2026-09-03T10:00:00Z",
  ),
  "revocation between sibling resolutions rides the Approved card",
);
assert(
  !getApprovedRequestCycleHistory(
    [auditEntry({ id: 93, action: "revoked", timestamp: "2026-08-20T10:00:00Z" })],
    approvedRequest({}),
  ).some((entry) => entry.action === "revoked"),
  "revocation before the request stays off the Approved card",
);
assert(
  hasRevokedAt(
    getApprovedRequestCycleHistory(
      [auditEntry({ id: 94, action: "revoked", timestamp: "2026-09-10T10:00:00Z" })],
      approvedRequest({ decided_at: null }),
    ),
    "2026-09-10T10:00:00Z",
  ),
  "missing decided_at falls back to the request moment",
);
assert(
  !getApprovedRequestCycleHistory(
    [
      auditEntry({ id: 95, action: "revoked", timestamp: "2026-09-10T10:00:00Z", agency_id: 43 }),
      auditEntry({ id: 96, action: "revoked", timestamp: "2026-09-10T10:00:00Z", user_id: 8 }),
    ],
    approvedRequest({}),
  ).some((entry) => entry.action === "revoked"),
  "other pairs never leak into Approved downstream",
);
assert(
  getApprovedRequestCycleHistory(
    [auditEntry({ id: 97, action: "reinstated", timestamp: "2026-09-12T10:00:00Z" })],
    approvedRequest({}),
  ).some((entry) => entry.action === "reinstated"),
  "reinstatement rides the Approved card like revocation",
);

// 3b. Reconsideration-chain parity with the Rejected side: the
//     request's own join-linked appeal rows ride the Approved cycle
//     on exact FK linkage; other cycles' appeals and membership
//     appeals (null linkage) stay out.
function reviewEntry(partial: Record<string, unknown>): MembershipTimelineEntry {
  return {
    source_type: "review_request",
    timestamp: "2026-09-03T10:00:00Z",
    agency_id: 42,
    user_id: 7,
    ...partial,
  } as unknown as MembershipTimelineEntry;
}
assert(
  getApprovedRequestCycleHistory(
    [reviewEntry({ id: 98, join_request_id: 21 })],
    approvedRequest({ join_request_id: 21 }),
  ).some((entry) => entry.source_type === "review_request" && entry.id === 98),
  "join-linked appeal rides the Approved cycle",
);
assert(
  !getApprovedRequestCycleHistory(
    [
      reviewEntry({ id: 99, join_request_id: 22 }),
      reviewEntry({ id: 100, join_request_id: null }),
    ],
    approvedRequest({ join_request_id: 21 }),
  ).some((entry) => entry.source_type === "review_request"),
  "foreign-cycle and membership appeals stay off the Approved cycle",
);
assert(
  getApprovedRequestCycleHistory(
    [reviewEntry({ id: 101, join_request_id: 21 })],
    approvedRequest({}),
  ).every((entry) => entry.source_type !== "review_request" || entry.id !== 101),
  "appeals stay out when the request carries no join id",
);

// 4. Active-pair ambient (path first, standing second): a win reads
//    path plus live standing plus the standing-gated suggestion;
//    anything else reads standing plus suggestion.
const winFeed = [
  auditEntry({ id: 101, action: "revoked", timestamp: "2026-09-06T10:00:00Z" }),
  auditEntry({ id: 102, action: "joined", invitation_id: 9, timestamp: "2026-09-07T10:00:00Z" }),
];
assert(
  resolveActivePairAmbient({ standing: ACTIVE, downstream: winFeed, viewerIsApplicant: true, agencyName: "Beta" })?.text ===
    "This application was resolved in Accepted. You are now a member of Beta.",
  "win with live standing names path plus standing",
);
assert(
  resolveActivePairAmbient({ standing: ACTIVE, downstream: [], viewerIsApplicant: true, agencyName: "Beta" })?.text ===
    "You are now a member of Beta.",
  "active pair without evidence reads the member sentence",
);
assert(
  resolveActivePairAmbient({ standing: REVOKED, downstream: winFeed, viewerIsApplicant: true, agencyName: "Beta" })?.text ===
    "This application was resolved in Accepted. Your membership with Beta is currently revoked. You can request a review from the Revoked tab.",
  "stale wins never claim current state (standing comes from the row)",
);
assert(
  resolveActivePairAmbient({ standing: ACTIVE, downstream: [auditEntry({ id: 103, action: "revoked", timestamp: "2026-09-06T10:00:00Z" })], viewerIsApplicant: false, seekerName: "Zed" })?.text ===
    "Zed is now a member.",
  "revoked-only downstream never claims a win",
);

// 5. Approved downstream extraction: the shared selector feeds both
//    the composer timelines and the ambient win derivation.
const extractedRows = getApprovedDownstreamEvents(
  [auditEntry({ id: 111, action: "revoked", timestamp: "2026-09-10T10:00:00Z" })],
  approvedRequest({}),
);
assert(
  extractedRows.length === 1 &&
    getApprovedRequestCycleHistory(
      [auditEntry({ id: 111, action: "revoked", timestamp: "2026-09-10T10:00:00Z" })],
      approvedRequest({}),
    ).some((entry) => entry.id === 111),
  "extracted downstream matches the composer's appended rows",
);

// 6. Pair-verdict fallback: where the tab's own feed holds no win,
//    the verdict (sibling records past the card anchor) names it —
//    the Approved/Rejected/Cancelled yardstick fix. The tab feed
//    still wins on conflict; standing still comes from the row.
assert(
  resolveActivePairAmbient({ standing: ACTIVE, downstream: [], pairResolution: "approved", viewerIsApplicant: false, seekerName: "Zed" })?.text ===
    "This application was resolved in Approved. Zed is now a member." &&
    resolveActivePairAmbient({ standing: ACTIVE, downstream: [], pairResolution: "accepted", viewerIsApplicant: true, agencyName: "Beta" })?.text ===
      "This application was resolved in Accepted. You are now a member of Beta.",
  "pair verdict names the win when the tab feed holds none",
);
assert(
  resolveActivePairAmbient({ standing: ACTIVE, downstream: winFeed, pairResolution: "approved", viewerIsApplicant: true, agencyName: "Beta" })?.text ===
    "This application was resolved in Accepted. You are now a member of Beta.",
  "tab-feed win beats the pair verdict on conflict",
);
assert(
  resolveActivePairAmbient({ standing: REVOKED, downstream: [], pairResolution: "approved", viewerIsApplicant: true, agencyName: "Beta" })?.text ===
    "This application was resolved in Approved. Your membership with Beta is currently revoked. You can request a review from the Revoked tab.",
  "verdict path pairs with live standing on inactive rows",
);

// 7. Membership-standing funnel: active rows read the member
//    sentence (both viewers); every other standing names itself
//    plus its suggestion; unknown stays quiet (null).
assert(
  resolveMembershipStandingAmbient({ standing: ACTIVE, viewerIsApplicant: true, agencyName: "Beta" })?.text ===
    "You are now a member of Beta." &&
    resolveMembershipStandingAmbient({ standing: ACTIVE, viewerIsApplicant: false, seekerName: "Zed" })?.text ===
      "Zed is now a member." &&
    resolveMembershipStandingAmbient({
      standing: ACTIVE,
      viewerIsApplicant: true,
      agencyName: "Beta",
      membershipPath: "reinstated",
    })?.text === "You are now a member of Beta through reinstatement." &&
    resolveMembershipStandingAmbient({
      standing: { kind: "known", standing: "revoked" },
      viewerIsApplicant: true,
      agencyName: "Beta",
      membershipPath: "reinstated",
    })?.text === "Your membership with Beta is currently revoked. You can request a review from the Revoked tab.",
  "active membership rows read the member sentence (with resolved path when supplied)",
);
assert(
  resolveMembershipStandingAmbient({ standing: { kind: "known", standing: "suspended" }, viewerIsApplicant: true, agencyName: "Beta" })?.text ===
    "Your membership with Beta is currently suspended. You can appeal from the Suspended tab." &&
    resolveMembershipStandingAmbient({ standing: REVOKED, viewerIsApplicant: true, agencyName: "Beta" })?.text ===
      "Your membership with Beta is currently revoked. You can request a review from the Revoked tab." &&
    resolveMembershipStandingAmbient({ standing: { kind: "none" }, viewerIsApplicant: true, agencyName: "Beta" })?.text ===
      "You have no membership with Beta. You can apply to join them any time from Find an Agency." &&
    resolveMembershipStandingAmbient({ standing: { kind: "unknown" }, viewerIsApplicant: true, agencyName: "Beta" }) ===
      null,
  "every other standing names itself; unknown stays quiet",
);

// 8. Membership-resolved copy: active pairs with a downstream win read
// path plus standing (both viewers); revoked-latest falls back to the
// member sentence; the selector admits pair audits only.
const standingWin = [
  auditEntry({ id: 121, action: "revoked", timestamp: "2026-09-06T10:00:00Z" }),
  auditEntry({ id: 122, action: "joined", invitation_id: 9, timestamp: "2026-09-07T10:00:00Z" }),
];
assert(
  resolveMembershipStandingAmbient({ standing: ACTIVE, viewerIsApplicant: true, agencyName: "Beta", downstream: standingWin })?.text ===
    "Membership resolved through accepted invitation. You are now a member of Beta." &&
    resolveMembershipStandingAmbient({ standing: ACTIVE, viewerIsApplicant: false, seekerName: "Zed", downstream: standingWin })?.text ===
      "Membership resolved through accepted invitation. Zed is now a member.",
  "downstream win names path plus standing on both viewers",
);
assert(
  resolveMembershipStandingAmbient({
    standing: ACTIVE,
    viewerIsApplicant: true,
    agencyName: "Beta",
    downstream: [
      auditEntry({ id: 123, action: "revoked", timestamp: "2026-09-06T10:00:00Z" }),
      auditEntry({ id: 124, action: "reinstated", timestamp: "2026-09-07T10:00:00Z" }),
    ],
  })?.text === "Membership reinstated and active. You are now a member of Beta.",
  "reinstatement win reads restored and active",
);
assert(
  resolveMembershipStandingAmbient({
    standing: ACTIVE,
    viewerIsApplicant: true,
    agencyName: "Beta",
    downstream: [auditEntry({ id: 125, action: "revoked", timestamp: "2026-09-06T10:00:00Z" })],
  })?.text === "You are now a member of Beta.",
  "revoked-latest downstream falls back to the member sentence",
);
assert(
  getPairStandingDownstreamEvents(
    [
      auditEntry({ id: 126, action: "joined", timestamp: "2026-09-07T10:00:00Z" }),
      auditEntry({ id: 127, source_type: "review_request", timestamp: "2026-09-08T10:00:00Z" }),
      auditEntry({ id: 128, action: "revoked", agency_id: 43, timestamp: "2026-09-09T10:00:00Z" }),
      auditEntry({ id: 129, action: "left", timestamp: "2026-09-10T10:00:00Z" }),
    ],
    { agency_id: 42, user_id: 7 },
  ).map((e) => e.id).join(",") === "126",
  "selector admits pair audits only (joined/revoked/reinstated)",
);

// 9. Membership-decision toasts: named member, decision verb, seeker
// tab pointer (unblock states the restored capability instead).
assert(
  resolveMembershipDecisionToast("suspend", "Zed") ===
    "Zed's membership has been suspended. They can see the reason in their Suspended tab." &&
    resolveMembershipDecisionToast("revoke", "Zed") ===
      "Zed's membership has been revoked. They can see the reason in their Revoked tab." &&
    resolveMembershipDecisionToast("block", "Zed") ===
      "Zed's membership has been blocked. They can see the reason in their Blocked tab." &&
    resolveMembershipDecisionToast("unblock", "Zed") ===
      "Zed's membership has been unblocked. They can now submit a new join request.",
  "decision toasts name the member, verb, and destination",
);

// 10. Cycle-window bound (O-002 Approved/Accepted exception): the end
// is the next cycle start strictly after the anchor (original string,
// last cycle open); bounded selectors drop rows at or past the end.
assert(
  resolveCycleWindowEnd(["2026-09-01T10:00:00Z", "2026-09-10T10:00:00Z"], "2026-09-01T10:00:00Z") ===
    "2026-09-10T10:00:00Z" &&
    resolveCycleWindowEnd(["2026-09-01T10:00:00Z"], "2026-09-01T10:00:00Z") === null &&
    resolveCycleWindowEnd([null, "2026-09-10T10:00:00Z"], null) === null,
  "window end is the next start after the anchor, else open",
);
assert(
  getApprovedDownstreamEvents(
    [
      auditEntry({ id: 131, action: "revoked", timestamp: "2026-09-05T10:00:00Z" }),
      auditEntry({ id: 132, action: "revoked", timestamp: "2026-09-10T10:00:00Z" }),
      auditEntry({ id: 133, action: "reinstated", timestamp: "2026-09-12T10:00:00Z" }),
    ],
    approvedRequest({ submitted_at: "2026-09-01T10:00:00Z" }),
    "2026-09-10T10:00:00Z",
  ).map((e) => e.id).join(",") === "131",
  "bounded downstream drops rows at or past the window end",
);

// 11. Cycle entry + first downstream (U-043 narrowing): reactivated
// cycles start at re-entry (pre-cycle rows drop); exactly one
// downstream row rides per section.
assert(
  isPreCycleRow({ source_type: "join_request" }, true) === false &&
    isPreCycleRow({ source_type: "audit_event", action: "expired" }, true) === true &&
    isPreCycleRow({ source_type: "audit_event", action: "reactivation_requested" }, true) === true &&
    isPreCycleRow({ source_type: "audit_event", action: "reactivated" }, true) === false &&
    isPreCycleRow({ source_type: "audit_event", action: "joined" }, true) === false &&
    isPreCycleRow({ source_type: "join_request" }, false) === false,
  "pre-cycle predicate drops pre-entry lifecycle only when reactivated, never the submitted anchor",
);
assert(
  firstDownstreamEvent([
    auditEntry({ id: 141, action: "revoked", timestamp: "2026-09-06T10:00:00Z" }),
    auditEntry({ id: 142, action: "reinstated", timestamp: "2026-09-12T10:00:00Z" }),
  ]).map((e) => e.id).join(",") === "141" && firstDownstreamEvent([]).length === 0,
  "first downstream keeps the earliest row only",
);
assert(
  getApprovedRequestCycleHistory(
    [
      auditEntry({ id: 143, action: "expired", timestamp: "2026-09-05T10:00:00Z" }),
      auditEntry({ id: 144, action: "reactivation_requested", timestamp: "2026-09-06T10:00:00Z" }),
      auditEntry({ id: 145, action: "reactivated", timestamp: "2026-09-07T10:00:00Z" }),
      auditEntry({ id: 146, action: "joined", timestamp: "2026-09-08T10:00:00Z" }),
      auditEntry({ id: 147, action: "revoked", timestamp: "2026-09-10T10:00:00Z" }),
      auditEntry({ id: 148, action: "revoked", timestamp: "2026-09-20T10:00:00Z" }),
    ],
    approvedRequest({
      submitted_at: "2026-09-01T10:00:00Z",
      created_at: "2026-09-01T10:00:00Z",
      decided_at: "2026-09-08T10:00:00Z",
      originally_expired_at: "2026-09-05T10:00:00Z",
      reactivation_requested_at: "2026-09-06T10:00:00Z",
      reactivation_accepted_at: "2026-09-07T10:00:00Z",
    }),
  ).map((e) => e.action ?? e.source_type).join(",") === "reactivated,joined,revoked,join_request",
  "reactivated sections read origin, entry, approval, first downstream",
);

// 12. Approval-anchor synthesis (Accepted joined-parity): a bare
//     feed still anchors the decision row at decided_at; a real
//     approved or joined audit suppresses the synthesis (never two
//     anchors); joined feeds the ambient win derivation but never
//     the downstream row slot.
assert(
  getApprovedRequestCycleHistory([], approvedRequest({})).some(
    (entry) => entry.action === "approved" && entry.timestamp === "2026-09-05T10:00:00Z",
  ),
  "bare feed synthesizes the approval anchor at decided_at",
);
assert(
  getApprovedRequestCycleHistory(
    [auditEntry({ id: 151, action: "approved", timestamp: "2026-09-05T10:00:00Z" })],
    approvedRequest({}),
  ).filter((entry) => entry.action === "approved").length === 1,
  "real approved audit suppresses the synthesis",
);
assert(
  getApprovedRequestCycleHistory(
    [auditEntry({ id: 152, action: "joined", timestamp: "2026-09-05T10:00:00Z" })],
    approvedRequest({}),
  ).some((entry) => entry.action === "joined") &&
    !getApprovedRequestCycleHistory(
      [auditEntry({ id: 152, action: "joined", timestamp: "2026-09-05T10:00:00Z" })],
      approvedRequest({}),
    ).some((entry) => entry.action === "approved"),
  "cycle-joined evidence suppresses the synthesis",
);
assert(
  getApprovedDownstreamEvents(
    [auditEntry({ id: 153, action: "joined", timestamp: "2026-09-06T10:00:00Z" })],
    approvedRequest({}),
  ).some((entry) => entry.action === "joined"),
  "joined feeds the ambient win derivation",
);
assert(
  !getApprovedRequestCycleHistory(
    [auditEntry({ id: 153, action: "joined", timestamp: "2026-09-06T10:00:00Z" })],
    approvedRequest({}),
  ).some((entry) => entry.action === "joined"),
  "post-decision joined never takes the downstream row slot",
);

// 13. Cancelled cooler wiring: both Cancelled tabContent calls pass
//     live standing — without it the standing gate nulls the cooler
//     and the reapply date never renders.
const agencyClientSource = readFileSync(
  join(process.cwd(), "src", "features", "agencies", "components", "AgencyMembersClient.tsx"),
  "utf8",
);
const seekerClientSource = readFileSync(
  join(process.cwd(), "src", "features", "agencies", "components", "MyJoinRequestsClient.tsx"),
  "utf8",
);
assert(
  /kind: "cooldown",[\s\S]*?cooldownDate,[\s\S]*?standing,/.test(agencyClientSource),
  "agency cancelled cooler passes standing",
);
assert(
  /kind: "cancelled",[\s\S]*?applyAgainDate,[\s\S]*?standing,/.test(seekerClientSource),
  "seeker cancelled cooler passes standing",
);

// 14. Reactivation-moment synthesis (column parity with the invitation
//     column timeline): bare feeds anchor the requested/accepted rows
//     from the columns in audit vocabulary; real audits suppress; the
//     requested row still drops on reactivated cycles (pre-entry)
//     while the accepted row survives as the cycle entry.
const reactivatedBare = getApprovedRequestCycleHistory(
  [],
  approvedRequest({
    reactivation_requested_at: "2026-09-06T10:00:00Z",
    reactivation_requested_by: 7,
    reactivation_accepted_at: "2026-09-07T10:00:00Z",
  }),
);
assert(
  reactivatedBare.some(
    (entry) => entry.action === "reactivated" && entry.timestamp === "2026-09-07T10:00:00Z",
  ) && !reactivatedBare.some((entry) => entry.action === "reactivation_requested"),
  "reactivated bare feed synthesizes the entry, requested stays pre-entry",
);
const requestedOnly = getApprovedRequestCycleHistory(
  [],
  approvedRequest({ reactivation_requested_at: "2026-09-06T10:00:00Z", reactivation_requested_by: 7 }),
);
assert(
  requestedOnly.some(
    (entry) => entry.action === "reactivation_requested" && entry.timestamp === "2026-09-06T10:00:00Z",
  ),
  "requested-only columns anchor the requested row",
);
assert(
  getApprovedRequestCycleHistory(
    [
      auditEntry({ id: 154, action: "reactivation_requested", timestamp: "2026-09-06T10:00:00Z" }),
      auditEntry({ id: 155, action: "reactivated", timestamp: "2026-09-07T10:00:00Z" }),
    ],
    approvedRequest({
      reactivation_requested_at: "2026-09-06T10:00:00Z",
      reactivation_requested_by: 7,
      reactivation_accepted_at: "2026-09-07T10:00:00Z",
    }),
  ).filter((entry) => entry.action === "reactivation_requested" || entry.action === "reactivated").length === 1,
  "real reactivation audits suppress both syntheses",
);

// 15. Fix A: Cancelled-card terminal anchor (latest cancelled row) and
//     pair-verdict anchor override. The backend writes the joined audit
//     just before stamping the approved reapply row's decided_at; maxing
//     across all group rows would push the strict post-anchor boundary
//     past the resolving audit. The cancelled anchor keeps the audit in
//     range while pair resolution accepts an explicit anchor override.
const cancelledCardRows = [
  {
    join_request_id: 61,
    status: "cancelled",
    submitted_at: "2026-09-01T10:00:00Z",
    created_at: "2026-09-01T10:00:00Z",
    decided_at: "2026-09-02T10:00:00Z",
  },
  {
    join_request_id: 62,
    status: "approved",
    submitted_at: "2026-09-03T10:00:00Z",
    created_at: "2026-09-03T10:00:00Z",
    decided_at: "2026-09-04T10:00:00Z",
    reapplied_from_request_id: 61,
  },
];
const cancelledAnchor = resolveCancelledCardTerminalAnchor(cancelledCardRows);
const allRowAnchor = resolveCardTerminalAnchor(cancelledCardRows);
assert(
  cancelledAnchor === "2026-09-02T10:00:00.000Z" &&
    allRowAnchor === "2026-09-04T10:00:00.000Z",
  "cancelled anchor uses the cancelled row, not the later approved reapply row",
);
assert(
  resolveCancelledCardTerminalAnchor([
    { status: "cancelled", decided_at: "2026-09-02T10:00:00Z" },
    { status: "cancelled", decided_at: "2026-09-08T10:00:00Z" },
    { status: "approved", decided_at: "2026-09-09T10:00:00Z" },
  ]) === "2026-09-08T10:00:00.000Z" &&
    resolveCancelledCardTerminalAnchor([
      { status: "cancelled", submitted_at: "2026-09-05T10:00:00Z", created_at: "2026-09-04T10:00:00Z" },
    ]) === "2026-09-05T10:00:00.000Z" &&
    resolveCancelledCardTerminalAnchor([{ status: "approved", decided_at: "2026-09-04T10:00:00Z" }]) === null &&
    resolveCancelledCardTerminalAnchor([]) === null,
  "cancelled anchor tracks the latest cancelled row's terminal moment and nulls without cancelled rows",
);
const reapplyJoinedAudit = auditEntry({
  id: 161,
  action: "joined",
  timestamp: "2026-09-04T09:59:58Z",
});
const agencyViewer = { viewerUserId: null, viewerIsApplicant: false };
const oldDownstream = getJoinPostAnchorDownstreamEvents(
  [reapplyJoinedAudit],
  { agency_id: 42, user_id: 7, anchor_at: allRowAnchor },
  agencyViewer,
);
const newDownstream = getJoinPostAnchorDownstreamEvents(
  [reapplyJoinedAudit],
  { agency_id: 42, user_id: 7, anchor_at: cancelledAnchor },
  agencyViewer,
);
assert(
  oldDownstream.length === 0 && newDownstream.length === 1 && newDownstream[0]?.action === "joined",
  "all-row anchor excludes the joined audit; cancelled anchor admits it",
);
const reapplyJoinSibling = {
  user_id: 7,
  agency_id: 42,
  status: "approved",
  decided_at: "2026-09-04T10:00:00Z",
};
assert(
  resolveJoinCardPairResolution({
    userId: 7,
    agencyId: 42,
    requests: cancelledCardRows,
    joins: [reapplyJoinSibling],
    invitations: [],
    viewer: agencyViewer,
  }) === null &&
    resolveJoinCardPairResolution({
      userId: 7,
      agencyId: 42,
      requests: cancelledCardRows,
      joins: [reapplyJoinSibling],
      invitations: [],
      viewer: agencyViewer,
      anchor_at: cancelledAnchor,
    }) === "approved",
  "pair verdict accepts the cancelled anchor override where the all-row default excludes the resolving approval",
);
const reapplyPathFeed = [
  auditEntry({ id: 162, action: "joined", timestamp: "2026-09-04T09:59:58Z" }),
];
const reapplyJoinRows = [
  {
    join_request_id: 62,
    user_id: 7,
    agency_id: 42,
    submitted_at: "2026-09-03T10:00:00Z",
    created_at: "2026-09-03T10:00:00Z",
    decided_at: "2026-09-04T10:00:00Z",
    reapplied_from_request_id: 61,
  },
];
const reapplyPath = resolveMembershipPath(
  reapplyPathFeed,
  { agency_id: 42, user_id: 7 },
  reapplyJoinRows,
  [],
);
const reapplyScan = resolvePairWinScan({
  downstream: newDownstream,
  anchors: { invitations: [], joinRows: reapplyJoinRows, historyFeed: reapplyPathFeed },
});
const cancelledAmbient = composeRecordAmbient({
  scanned: reapplyScan,
  standing: ACTIVE,
  viewerIsApplicant: false,
  seekerName: "Saater Apine",
  membershipPath: reapplyPath,
});
assert(
  reapplyPath === "approved-reapplication" &&
    reapplyScan?.text === "This application was resolved in Approved." &&
    cancelledAmbient?.text ===
      "This application was resolved in Approved. Saater Apine is now a member through approved reapplication.",
  "cancelled ambient composes the resolved Approved scan before the approved-reapplication standing",
);
assert(
  resolveActivePairAmbient({
    standing: ACTIVE,
    downstream: [],
    pairResolution: "approved",
    viewerIsApplicant: false,
    seekerName: "Saater Apine",
    membershipPath: "approved-reapplication",
  })?.text ===
    "This application was resolved in Approved. Saater Apine is now a member through approved reapplication." &&
    resolveActivePairAmbient({
      standing: ACTIVE,
      downstream: [],
      viewerIsApplicant: true,
      agencyName: "Beta",
      membershipPath: "approved-reapplication",
    })?.text === "You are now a member of Beta through approved reapplication.",
  "resolveActivePairAmbient forwards membershipPath into the standing sentence",
);

if (failures > 0) {
  console.error(`\n${failures} assertion(s) failed`);
  process.exit(1);
}
console.log("\nAll pair-standing checks passed.");
