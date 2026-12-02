/**
 * Tab-scope registry enforcement (U-054 narrowing): every record tab
 * renders own-lifecycle rows only, plus (Approved/Accepted) bounded
 * downstream as the one O-002 exception. History is the superset log
 * and stays out; action tabs (Pending, queue) render live rows, not
 * timelines. Table-driven: TAB_SCOPE maps each tab to its composer
 * calls over one adversarial feed, and every emitted row must avoid
 * the tab's forbidden set — leakage fails the suite, not review.
 *
 * Run: pnpm exec tsx src/features/agencies/components/__tests__/tab-scope.check.ts
 */
import {
  getAcceptedInvitationDownstreamEvents,
  getApprovedRequestCycleHistory,
  getInvitationDecisionResults,
  getMembershipHistoryByAction,
  getRejectedAppealHistory,
  getRevokedMembershipHistory,
  resolveAcceptedInvitationTimeline,
  resolveCumulativeRequestLifecycleTimeline,
  resolveExpiredNarrativeTimeline,
  resolveInvitationColumnTimeline,
} from "../membershipHistory";
import type { MembershipTimelineEntry } from "@/types";

let failures = 0;
function assert(condition: boolean, message: string) {
  if (condition) {
    console.log(`ok: ${message}`);
  } else {
    failures += 1;
    console.error(`FAIL: ${message}`);
  }
}

function feedEntry(partial: Partial<MembershipTimelineEntry> & { id: number }): MembershipTimelineEntry {
  return {
    source_type: "audit_event",
    timestamp: "2026-10-05T10:00:00Z",
    agency_id: 42,
    user_id: 7,
    ...partial,
  } as MembershipTimelineEntry;
}

// Adversarial feed: every action kind the selectors could leak,
// pair-scoped plus decoys from another pair.
const ADVERSARIAL_FEED: MembershipTimelineEntry[] = [
  feedEntry({ id: 1, action: "joined", timestamp: "2026-10-06T10:00:00Z" }),
  feedEntry({ id: 2, action: "joined", invitation_id: 9, timestamp: "2026-10-07T10:00:00Z" }),
  feedEntry({ id: 3, action: "revoked", timestamp: "2026-10-08T10:00:00Z" }),
  feedEntry({ id: 4, action: "reinstated", timestamp: "2026-10-09T10:00:00Z" }),
  feedEntry({ id: 5, action: "applied", timestamp: "2026-10-10T10:00:00Z" }),
  feedEntry({ id: 6, action: "expired", timestamp: "2026-10-11T10:00:00Z" }),
  feedEntry({ id: 7, action: "left", timestamp: "2026-10-12T10:00:00Z" }),
  feedEntry({ id: 8, action: "suspended", timestamp: "2026-10-13T10:00:00Z" }),
  feedEntry({ id: 9, action: "blocked", timestamp: "2026-10-14T10:00:00Z" }),
  feedEntry({ id: 10, action: "invited", invitation_id: 9, timestamp: "2026-10-15T10:00:00Z" }),
  feedEntry({ id: 11, action: "reactivation_rejected", reason: "No fit", timestamp: "2026-10-16T10:00:00Z" }),
  feedEntry({ id: 12, action: "reactivation_rejected", reason: "SYS_CLOSE:BLOCK", timestamp: "2026-10-17T10:00:00Z" }),
  feedEntry({ id: 13, action: "reactivation_requested", timestamp: "2026-10-18T10:00:00Z" }),
  feedEntry({ id: 14, action: "reactivated", timestamp: "2026-10-19T10:00:00Z" }),
  feedEntry({ id: 15, action: "revoked", agency_id: 43, user_id: 8, timestamp: "2026-10-20T10:00:00Z" }),
  feedEntry({ id: 16, source_type: "review_request", timestamp: "2026-10-21T10:00:00Z", join_request_id: 80 }),
  feedEntry({ id: 17, source_type: "review_request", timestamp: "2026-10-22T10:00:00Z", join_request_id: null }),
];

function joinRequest(partial: Record<string, unknown>) {
  return {
    join_request_id: 80,
    agency_id: 42,
    user_id: 7,
    status: "rejected",
    submitted_at: "2026-09-01T10:00:00Z",
    created_at: "2026-09-01T10:00:00Z",
    decided_at: "2026-09-05T10:00:00Z",
    ...partial,
  } as never;
}

function invitation(partial: Record<string, unknown>) {
  return {
    invitation_id: 9,
    agency_id: 42,
    agency_name: "Beta",
    invited_user_id: 7,
    status: "pending",
    created_at: "2026-09-01T10:00:00Z",
    ...partial,
  } as never;
}

interface TabScope {
  tab: string;
  build: () => MembershipTimelineEntry[];
  forbiddenActions: string[];
}

const AGENCY_VIEWER = { viewerUserId: 2, viewerIsApplicant: false };

const TAB_SCOPE: TabScope[] = [
  {
    tab: "join-rejected",
    build: () => [
      ...resolveCumulativeRequestLifecycleTimeline(
        [joinRequest({ join_request_id: 80 }), joinRequest({ join_request_id: 81 })],
        { kind: "rejected" },
      ).entries,
      ...getRejectedAppealHistory(ADVERSARIAL_FEED, { agency_id: 42, user_id: 7 }, false),
    ],
    // Cycle rows are request rows (no audit action); appeals are
    // review_request rows. No audit event of any kind rides.
    forbiddenActions: ["joined", "revoked", "reinstated", "applied", "expired", "left", "suspended", "blocked", "invited"],
  },
  {
    tab: "join-cancelled",
    build: () =>
      resolveCumulativeRequestLifecycleTimeline(
        [joinRequest({ join_request_id: 80, status: "cancelled" })],
        { kind: "cancelled" },
      ).entries,
    forbiddenActions: ["joined", "revoked", "reinstated", "applied", "expired", "left", "suspended", "blocked", "invited"],
  },
  {
    tab: "join-expired",
    build: () =>
      resolveExpiredNarrativeTimeline(
        joinRequest({ status: "expired", originally_expired_at: "2026-09-05T10:00:00Z", reapplied_from_request_id: 9 }) as never,
        { viewerUserId: 7, viewerIsApplicant: true },
      ),
    // Submitted/expired/reactivation trace only; reapplied belongs to
    // Cancelled and downstream wins belong to the ambient.
    forbiddenActions: ["joined", "revoked", "reinstated", "approved", "applied"],
  },
  {
    tab: "join-approved",
    build: () =>
      getApprovedRequestCycleHistory(ADVERSARIAL_FEED, joinRequest({ status: "approved" }) as never, {
        windowEnd: "2026-10-08T10:00:00Z",
      }),
    // O-002 exception: revoked/reinstated ride, bounded to the cycle
    // window. Joins (own-lifecycle approved arm) and applied never do.
    forbiddenActions: ["joined", "applied"],
  },
  {
    tab: "invitation-pending",
    build: () => resolveInvitationColumnTimeline(invitation({ status: "pending" }) as never),
    forbiddenActions: ["rejected", "expired", "withdrawn", "accepted", "joined", "revoked", "reinstated", "applied"],
  },
  {
    tab: "invitation-accepted",
    build: () => [
      ...resolveInvitationColumnTimeline(
        invitation({ status: "accepted", accepted_at: "2026-10-05T10:00:00Z" }) as never,
      ),
      ...getAcceptedInvitationDownstreamEvents(
        ADVERSARIAL_FEED,
        { agency_id: 42, invited_user_id: 7, accepted_at: "2026-10-05T10:00:00Z" },
        AGENCY_VIEWER,
        "2026-10-08T10:00:00Z",
      ),
    ],
    // O-002 exception, windowed like Approved. No applied rows, no
    // invitation-lifecycle duplication.
    forbiddenActions: ["applied"],
  },
  {
    tab: "invitation-rejected",
    build: () =>
      resolveInvitationColumnTimeline(
        invitation({ status: "rejected", rejected_at: "2026-10-05T10:00:00Z" }) as never,
      ),
    forbiddenActions: ["applied", "joined", "revoked", "reinstated"],
  },
  {
    tab: "invitation-expired",
    build: () => [
      ...resolveInvitationColumnTimeline(
        invitation({ status: "expired", expires_at: "2026-10-05T10:00:00Z" }) as never,
      ),
      ...getInvitationDecisionResults(ADVERSARIAL_FEED),
    ],
    // Column plus human decision trace (reactivation declines and
    // joined accepts from the invitation-scoped feed). No membership
    // downstream, no applied.
    forbiddenActions: ["revoked", "reinstated", "applied"],
  },
  {
    tab: "invitation-withdrawn",
    build: () => [
      ...resolveInvitationColumnTimeline(
        invitation({ status: "withdrawn", withdrawn_at: "2026-10-05T10:00:00Z" }) as never,
      ),
      ...getInvitationDecisionResults(ADVERSARIAL_FEED),
    ],
    forbiddenActions: ["revoked", "reinstated", "applied"],
  },
  {
    tab: "membership-suspended",
    build: () => getMembershipHistoryByAction(ADVERSARIAL_FEED, { agency_id: 42, user_id: 7 }, "suspended"),
    forbiddenActions: ["joined", "revoked", "reinstated", "applied", "left", "blocked", "expired"],
  },
  {
    tab: "membership-left",
    build: () => getMembershipHistoryByAction(ADVERSARIAL_FEED, { agency_id: 42, user_id: 7 }, "left"),
    forbiddenActions: ["joined", "revoked", "reinstated", "applied", "suspended", "blocked", "expired"],
  },
  {
    tab: "membership-blocked",
    build: () => getMembershipHistoryByAction(ADVERSARIAL_FEED, { agency_id: 42, user_id: 7 }, "blocked"),
    forbiddenActions: ["joined", "revoked", "reinstated", "applied", "suspended", "left", "expired"],
  },
  {
    tab: "membership-revoked",
    build: () =>
      getRevokedMembershipHistory(ADVERSARIAL_FEED, { agency_id: 42, user_id: 7 }, { includeReviewRequests: true }),
    // Revoked rows plus linked review rows plus their U-035
    // resolution rows (reinstated/review_declined render as
    // permanent rows here by design); nothing else.
    forbiddenActions: ["joined", "applied", "suspended", "left", "blocked", "expired"],
  },
];

for (const scope of TAB_SCOPE) {
  const rows = scope.build();
  const leaked = rows.filter(
    (row) => row.action != null && scope.forbiddenActions.includes(row.action),
  );
  assert(
    leaked.length === 0,
    `${scope.tab}: no forbidden actions leak (${leaked.map((row) => row.action).join(",") || "clean"})`,
  );
}

// Spot checks the table can't express: the O-002 window bound and
// the Expired reapplied exclusion (key absence, not action).
assert(
  getApprovedRequestCycleHistory(ADVERSARIAL_FEED, joinRequest({ status: "approved" }) as never, {
    windowEnd: "2026-10-08T10:00:00Z",
  }).every((row) => row.action !== "revoked" || row.timestamp < "2026-10-08T10:00:00Z") &&
    getAcceptedInvitationDownstreamEvents(
      ADVERSARIAL_FEED,
      { agency_id: 42, invited_user_id: 7, accepted_at: "2026-10-05T10:00:00Z" },
      AGENCY_VIEWER,
      "2026-10-08T10:00:00Z",
    ).every((row) => new Date(row.timestamp).getTime() < new Date("2026-10-08T10:00:00Z").getTime()),
  "O-002 downstream respects the cycle window on both Approved and Accepted",
);
assert(
  !("reapplied_from_request_id" in
    (resolveExpiredNarrativeTimeline(
      joinRequest({ status: "expired", originally_expired_at: "2026-09-05T10:00:00Z", reapplied_from_request_id: 9 }) as never,
      { viewerUserId: 7, viewerIsApplicant: true },
    ).find((row) => row.source_type === "join_request") ?? {})),
  "Expired anchors never carry reapplied lineage",
);
assert(
  getApprovedRequestCycleHistory(ADVERSARIAL_FEED, joinRequest({ status: "approved" }) as never).filter(
    (row) => row.action === "revoked" || row.action === "reinstated",
  ).length <= 1 &&
    resolveAcceptedInvitationTimeline(
      invitation({ status: "accepted", accepted_at: "2026-10-05T10:00:00Z" }) as never,
      ADVERSARIAL_FEED,
      { viewerUserId: 2, viewerIsApplicant: false },
    ).filter((row) => row.action === "revoked" || row.action === "reinstated").length <= 1,
  "Approved/Accepted carry at most one downstream row per section",
);

if (failures > 0) {
  console.error(`\n${failures} assertion(s) failed`);
  process.exit(1);
}
console.log("\nAll tab-scope checks passed.");
