/**
 * Pair-standing checks (Ruling B): an active pair flips every record tab's
 * ambient and action slot to the member sentence, and Approved captures
 * downstream membership events from the request's earliest lifecycle
 * moment (not decided_at alone), so multipath-era interleavings and
 * undecided rows still show the later state.
 *
 * Run: pnpm exec tsx src/features/agencies/components/__tests__/pair-standing.check.ts
 */
import {
  getApprovedDownstreamEvents,
  getApprovedRequestCycleHistory,
  getPairStandingDownstreamEvents,
  isPairActive,
  resolveActivePairAmbient,
  resolveCycleWindowEnd,
  resolveMembershipDecisionToast,
  resolveMembershipStandingAmbient,
} from "../membershipHistory";
import { resolvePairAmbient } from "@/lib/membership-lifecycle-messages";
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

// 2. Member-standing copy, verbatim per viewer (Ruling B sentence).
assert(
  resolvePairAmbient({ kind: "member-standing", viewerIsApplicant: true, agencyName: "Beta" })?.text ===
    "You are now a member of Beta.",
  "member-standing copy is verbatim for the seeker",
);
assert(
  resolvePairAmbient({ kind: "member-standing", viewerIsApplicant: false, seekerName: "Zed" })?.text ===
    "Zed is now a member.",
  "member-standing copy is verbatim for the agency",
);
assert(
  resolvePairAmbient({ kind: "member-standing", viewerIsApplicant: true })?.text ===
    "You are now a member of the agency." &&
    resolvePairAmbient({ kind: "member-standing", viewerIsApplicant: false })?.text ===
      "This seeker is now a member.",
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

// 4. Active-pair ambient: downstream wins name the resolution (the
//    Expired yardstick); active pairs without evidence read the member
//    sentence; inactive pairs fall through to lifecycle ambients.
const winFeed = [
  auditEntry({ id: 101, action: "revoked", timestamp: "2026-09-06T10:00:00Z" }),
  auditEntry({ id: 102, action: "joined", invitation_id: 9, timestamp: "2026-09-07T10:00:00Z" }),
];
assert(
  resolveActivePairAmbient({ pairActive: true, downstream: winFeed, viewerIsApplicant: true, agencyName: "Beta" })?.text ===
    "This application was resolved in Accepted. Membership created with Beta.",
  "active pair with a win names the resolution",
);
assert(
  resolveActivePairAmbient({ pairActive: true, downstream: [], viewerIsApplicant: true, agencyName: "Beta" })?.text ===
    "You are now a member of Beta.",
  "active pair without evidence reads the member sentence",
);
assert(
  resolveActivePairAmbient({ pairActive: false, downstream: winFeed, viewerIsApplicant: true, agencyName: "Beta" }) === null,
  "inactive pairs fall through to lifecycle ambients",
);
assert(
  resolveActivePairAmbient({ pairActive: true, downstream: [auditEntry({ id: 103, action: "revoked", timestamp: "2026-09-06T10:00:00Z" })], viewerIsApplicant: false, seekerName: "Zed" })?.text ===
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
//    still wins on conflict, and inactive pairs stay null.
assert(
  resolveActivePairAmbient({ pairActive: true, downstream: [], pairResolution: "approved", viewerIsApplicant: false, seekerName: "Zed" })?.text ===
    "This application was resolved in Approved. Zed is now a member." &&
    resolveActivePairAmbient({ pairActive: true, downstream: [], pairResolution: "accepted", viewerIsApplicant: true, agencyName: "Beta" })?.text ===
      "This application was resolved in Accepted. Membership created with Beta.",
  "pair verdict names the win when the tab feed holds none",
);
assert(
  resolveActivePairAmbient({ pairActive: true, downstream: winFeed, pairResolution: "approved", viewerIsApplicant: true, agencyName: "Beta" })?.text ===
    "This application was resolved in Accepted. Membership created with Beta.",
  "tab-feed win beats the pair verdict on conflict",
);
assert(
  resolveActivePairAmbient({ pairActive: false, downstream: [], pairResolution: "approved", viewerIsApplicant: true, agencyName: "Beta" }) === null,
  "inactive pairs ignore the verdict and fall through",
);

// 7. Membership-standing funnel: active rows read the member sentence
//    (both viewers); every other standing — and missing data —
//    returns null so the tab's lifecycle content speaks.
assert(
  resolveMembershipStandingAmbient({ membershipStatus: "active", viewerIsApplicant: true, agencyName: "Beta" })?.text ===
    "You are now a member of Beta." &&
    resolveMembershipStandingAmbient({ membershipStatus: "active", viewerIsApplicant: false, seekerName: "Zed" })?.text ===
      "Zed is now a member.",
  "active membership rows read the member sentence",
);
assert(
  resolveMembershipStandingAmbient({ membershipStatus: "suspended", viewerIsApplicant: true, agencyName: "Beta" }) === null &&
    resolveMembershipStandingAmbient({ membershipStatus: "revoked", viewerIsApplicant: true, agencyName: "Beta" }) === null &&
    resolveMembershipStandingAmbient({ membershipStatus: "left", viewerIsApplicant: true, agencyName: "Beta" }) === null &&
    resolveMembershipStandingAmbient({ membershipStatus: "blocked", viewerIsApplicant: true, agencyName: "Beta" }) === null &&
    resolveMembershipStandingAmbient({ membershipStatus: null, viewerIsApplicant: true, agencyName: "Beta" }) === null,
  "non-active and missing standings render no ambient",
);

// 8. Membership-resolved copy: active pairs with a downstream win read
// path plus standing (both viewers); revoked-latest falls back to the
// member sentence; the selector admits pair audits only.
const standingWin = [
  auditEntry({ id: 121, action: "revoked", timestamp: "2026-09-06T10:00:00Z" }),
  auditEntry({ id: 122, action: "joined", invitation_id: 9, timestamp: "2026-09-07T10:00:00Z" }),
];
assert(
  resolveMembershipStandingAmbient({ membershipStatus: "active", viewerIsApplicant: true, agencyName: "Beta", downstream: standingWin })?.text ===
    "Membership resolved through accepted invitation. You are now a member of Beta." &&
    resolveMembershipStandingAmbient({ membershipStatus: "active", viewerIsApplicant: false, seekerName: "Zed", downstream: standingWin })?.text ===
      "Membership resolved through accepted invitation. Zed is now a member.",
  "downstream win names path plus standing on both viewers",
);
assert(
  resolveMembershipStandingAmbient({
    membershipStatus: "active",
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
    membershipStatus: "active",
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

if (failures > 0) {
  console.error(`\n${failures} assertion(s) failed`);
  process.exit(1);
}
console.log("\nAll pair-standing checks passed.");
