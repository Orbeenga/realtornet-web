/**
 * Standing matrix enforcement (path first, standing second): kind ×
 * standing × viewer. Every record ambient names its path (fixed
 * fact, optional) plus the live standing sentence, and suggests
 * only actions the server permits for the standing. Table-driven
 * like the tab-scope registry: unknown stays quiet (null — never a
 * guess, never none), and the combiner assembles the four slots in
 * fixed order. All-quiet resolves null; the paragraph does not
 * render.
 *
 * Run: pnpm exec tsx src/features/agencies/components/__tests__/standing-matrix.check.ts
 */
import {
  composeRecordAmbient,
  resolvePairAmbient,
  resolveStatusBadge,
  splitRecordScan,
} from "@/lib/membership-lifecycle-messages";
import {
  resolveLiveStanding,
  standingSentenceFor,
  standingSuggestionFor,
  UNKNOWN_STANDING,
  type LiveStanding,
  type OpenPairItem,
} from "@/lib/request-qualifier-vocabulary";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { formatMembershipDate } from "@/lib/membership-dates";
import {
  resolveActivePairAmbient,
  resolveAgencyStandingRow,
  resolveDeclinedMembershipReview,
  resolveDualLiveRoute,
  resolveMembershipStandingAmbient,
  resolvePendingMembershipReview,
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

const SEEKER = { viewerIsApplicant: true, agencyName: "Beta" };
const AGENCY = { viewerIsApplicant: false, seekerName: "Zed", agencyName: "Beta" };
const standingOf = (status: string | null): LiveStanding =>
  resolveLiveStanding({ row: status == null ? null : { status }, loaded: true });
const ACTIVE = standingOf("active");
const SUSPENDED = standingOf("suspended");
const REVOKED = standingOf("revoked");
const LEFT = standingOf("left");
const BLOCKED = standingOf("blocked");
const INACTIVE = standingOf("inactive");
const NONE: LiveStanding = { kind: "none" };

// 1. Tri-state resolver: loaded row, loaded absence, unloaded — and a
// row without a status reads unknown, never none.
assert(
  resolveLiveStanding({ row: { status: "revoked" }, loaded: true }).kind === "known" &&
    resolveLiveStanding({ row: null, loaded: true }).kind === "none" &&
    resolveLiveStanding({ row: { status: "active" }, loaded: false }).kind === "unknown" &&
    resolveLiveStanding({ row: {}, loaded: true }).kind === "unknown",
  "standing resolves known/none/unknown without ever guessing",
);

// 2. Standing sentences, all eight standings verbatim, both viewers;
//    unknown stays quiet (null).
const SENTENCES: Array<[LiveStanding, string | null, string | null]> = [
  [ACTIVE, "You are now a member of Beta.", "Zed is now a member."],
  [SUSPENDED, "Your membership with Beta is currently suspended.", "Zed is currently suspended."],
  [REVOKED, "Your membership with Beta is currently revoked.", "Zed is currently revoked."],
  [LEFT, "You have left Beta.", "Zed has left Beta."],
  [BLOCKED, "Your membership with Beta is currently blocked.", "Zed is currently blocked."],
  [INACTIVE, "Your membership with Beta is currently inactive.", "Zed is currently inactive."],
  [NONE, "You have no membership with Beta.", "Zed has no membership with Beta."],
  [UNKNOWN_STANDING, null, null],
];
for (const [standing, seeker, agency] of SENTENCES) {
  assert(
    standingSentenceFor(standing, SEEKER) === seeker &&
      standingSentenceFor(standing, AGENCY) === agency,
    `standing sentence (${standing.kind === "known" ? (standing as { standing: string }).standing : standing.kind})`,
  );
}

// 3. Suggestions follow the CTA vocabulary by standing, both voices;
// active, blocked, and unknown suggest nothing.
const SUGGESTIONS: Array<[LiveStanding, string | null, string | null]> = [
  [NONE, "You can apply to join them any time from Find an Agency.", "They can still apply to join any time."],
  [INACTIVE, "You can apply to join them any time from Find an Agency.", "They can still apply to join any time."],
  [REVOKED, "You can request a review from the Revoked tab.", "They can request a review."],
  [LEFT, "You can rejoin from the Left tab.", "They can rejoin."],
  [SUSPENDED, "You can appeal from the Suspended tab.", "They can appeal."],
  [ACTIVE, null, null],
  [BLOCKED, null, null],
  [UNKNOWN_STANDING, null, null],
];
for (const [standing, seeker, agency] of SUGGESTIONS) {
  assert(
    standingSuggestionFor(standing, true) === seeker &&
      standingSuggestionFor(standing, false) === agency,
    `suggestion gated by standing (${standing.kind === "known" ? (standing as { standing: string }).standing : standing.kind})`,
  );
}

// 3b. Live-route guide (item 3): an open item replaces the standing
//     default with guide-with-truth copy — both viewers, both lifecycles,
//     both directions. Active, blocked, and unknown stay silent even
//     with an item (nothing to replace); gates omit the item entirely.
const GUIDE_SUBJECT = { agencyName: "Beta", seekerName: "Zed" };
const GUIDE_CASES: Array<[OpenPairItem, string, string]> = [
  [
    { kind: "invitation", record: "invitation", awaitingViewer: true },
    "You have a pending invitation from Beta. Find it in the Pending tab.",
    "Zed has a pending invitation awaiting a decision.",
  ],
  [
    { kind: "application", record: "application", awaitingViewer: true },
    "You have a pending application with Beta. Find it in the Pending tab.",
    "Zed has a pending application awaiting a decision.",
  ],
  [
    { kind: "reactivation", record: "invitation", awaitingViewer: true },
    "You have a pending reactivation from Beta. Find it in the Pending tab.",
    "Zed reactivated their expired invitation. Find it in the Review Requests tab.",
  ],
  [
    { kind: "reactivation", record: "application", awaitingViewer: false },
    "Your reactivation request is pending a response from Beta.",
    "Reactivation offer is pending a response from Zed.",
  ],
  [
    { kind: "reconsideration", record: "application", awaitingViewer: false },
    "Your reconsideration request is pending a decision from Beta.",
    "Zed requested reconsideration of their rejected application. Respond to it in Review Requests.",
  ],
  [
    { kind: "rejection", record: "invitation", awaitingViewer: false },
    "Your invitation was rejected. Find it in the Rejected tab.",
    "Zed's invitation was rejected. Find it in the Rejected tab.",
  ],
  [
    { kind: "rejection", record: "application", awaitingViewer: false },
    "Your application was rejected. Find it in the Rejected tab.",
    "Zed's application was rejected. Find it in the Rejected tab.",
  ],
  [
    {
      kind: "rejection",
      record: "invitation",
      awaitingViewer: false,
      rejectedBy: "seeker",
      rejectionKind: "initial",
    },
    "You declined the invitation. Find it in the Rejected tab.",
    "Zed declined the invitation. Find it in the Rejected tab.",
  ],
  [
    {
      kind: "rejection",
      record: "invitation",
      awaitingViewer: false,
      rejectedBy: "seeker",
      rejectionKind: "reactivation-offer",
    },
    "You declined the reactivation offer. Find it in the Rejected tab.",
    "Zed declined the reactivation offer. Find it in the Rejected tab.",
  ],
  [
    {
      kind: "rejection",
      record: "invitation",
      awaitingViewer: false,
      rejectedBy: "agency",
      rejectionKind: "reactivation-request",
    },
    "Your reactivation request was declined. Find it in the Rejected tab.",
    "Zed's reactivation request was declined. Find it in the Rejected tab.",
  ],
  [
    {
      kind: "rejection",
      record: "application",
      awaitingViewer: false,
      rejectedBy: "agency",
      rejectionKind: "interest",
    },
    "Your expression of interest was declined. Find it in the Rejected tab.",
    "Zed's expression of interest was declined. Find it in the Rejected tab.",
  ],
  [
    {
      kind: "rejection",
      record: "application",
      awaitingViewer: false,
      rejectedBy: "agency",
      rejectionKind: "initial",
    },
    "Your application was rejected. Find it in the Rejected tab.",
    "Zed's application was rejected. Find it in the Rejected tab.",
  ],
  [
    { kind: "cancelled", record: "application", awaitingViewer: false },
    "You can reapply to Beta from the Cancelled tab.",
    "Zed can reapply from the Cancelled tab.",
  ],
];
for (const [openItem, seeker, agency] of GUIDE_CASES) {
  assert(
    standingSuggestionFor(NONE, true, { ...GUIDE_SUBJECT, openItem }) === seeker &&
      standingSuggestionFor(NONE, false, { ...GUIDE_SUBJECT, openItem }) === agency,
    `guide names the live route (${openItem.kind}/${openItem.record}/${openItem.awaitingViewer ? "awaiting" : "waiting"})`,
  );
  if (openItem.kind === "rejection") {
    assert(
      !/\b(you|your|yours)\b/i.test(agency),
      `agency-side rejection report stays neutral (${openItem.rejectionKind ?? "legacy"})`,
    );
  }
}
assert(
  standingSuggestionFor(ACTIVE, true, {
    ...GUIDE_SUBJECT,
    openItem: { kind: "invitation", record: "invitation", awaitingViewer: true },
  }) === null &&
    standingSuggestionFor(BLOCKED, false, {
      ...GUIDE_SUBJECT,
      openItem: { kind: "reactivation", record: "invitation", awaitingViewer: true },
    }) === null &&
    standingSuggestionFor(UNKNOWN_STANDING, true, {
      ...GUIDE_SUBJECT,
      openItem: { kind: "invitation", record: "invitation", awaitingViewer: true },
    }) === null,
  "active, blocked, and unknown stay silent even with a live route",
);

// 3b2. Cancelled-return route (re-entry rule B): outside record-tab
//      contexts the guide points at the Cancelled tab; record tabs keep
//      their own pointer/silence (Rejected stays silent when closed), so
//      invitation Expired/Withdrawn cards inherit the pointer while
//      invitation Rejected cards stay silent.
const CANCELLED_ITEM: OpenPairItem = { kind: "cancelled", record: "application", awaitingViewer: false };
assert(
  standingSuggestionFor(NONE, true, {
    ...GUIDE_SUBJECT,
    openItem: CANCELLED_ITEM,
    recordTab: "rejected",
    reconsiderationClosed: true,
  }) === null &&
    standingSuggestionFor(NONE, false, {
      ...GUIDE_SUBJECT,
      openItem: CANCELLED_ITEM,
      recordTab: "rejected",
      reconsiderationClosed: true,
    }) === null &&
    standingSuggestionFor(NONE, true, { ...GUIDE_SUBJECT, openItem: CANCELLED_ITEM, recordTab: "rejected" }) ===
      "You can request reconsideration from the Rejected tab." &&
    standingSuggestionFor(NONE, true, { ...GUIDE_SUBJECT, openItem: CANCELLED_ITEM, recordTab: "expired" }) === null &&
    standingSuggestionFor(NONE, true, { ...GUIDE_SUBJECT, openItem: CANCELLED_ITEM, recordTab: "cancelled" }) ===
      "You can reapply to Beta from the Cancelled tab.",
  "cancelled route: record tabs keep their own pointer/silence",
);
const INVITATION_EXPIRED_CANCELLED_AMBIENT = composeRecordAmbient({
  scanned: null,
  standing: NONE,
  viewerIsApplicant: true,
  agencyName: "Beta",
  openItem: CANCELLED_ITEM,
});
assert(
  INVITATION_EXPIRED_CANCELLED_AMBIENT?.text ===
    "You have no membership with Beta. You can reapply to Beta from the Cancelled tab.",
  "cancelled route: invitation Expired/Withdrawn ambient points to the Cancelled tab",
);

// 3c. Rejection report meets record tabs: cancelled appends the note
//     after its own return path; expired reports it alone (otherwise
//     quiet); rejected skips it (own verdict dominates, pointer kept).
const REJECTION_ITEM: OpenPairItem = {
  kind: "rejection",
  record: "invitation",
  awaitingViewer: false,
  rejectedBy: "seeker",
  rejectionKind: "initial",
};
assert(
  standingSuggestionFor(NONE, true, { ...GUIDE_SUBJECT, openItem: REJECTION_ITEM, recordTab: "cancelled" }) ===
    "You can reapply to Beta from the Cancelled tab. You declined the invitation. Find it in the Rejected tab." &&
    standingSuggestionFor(NONE, false, { ...GUIDE_SUBJECT, openItem: REJECTION_ITEM, recordTab: "cancelled" }) ===
      "Zed can reapply from the Cancelled tab. Zed declined the invitation. Find it in the Rejected tab.",
  "cancelled appends the foreign rejection after its return path",
);
assert(
  standingSuggestionFor(NONE, true, { ...GUIDE_SUBJECT, openItem: REJECTION_ITEM, recordTab: "expired" }) ===
    "You declined the invitation. Find it in the Rejected tab." &&
    standingSuggestionFor(NONE, false, { ...GUIDE_SUBJECT, openItem: REJECTION_ITEM, recordTab: "expired" }) ===
      "Zed declined the invitation. Find it in the Rejected tab.",
  "expired reports the foreign rejection alone",
);
assert(
  standingSuggestionFor(NONE, true, { ...GUIDE_SUBJECT, openItem: REJECTION_ITEM, recordTab: "rejected" }) ===
    "You can request reconsideration from the Rejected tab." &&
    standingSuggestionFor(NONE, false, { ...GUIDE_SUBJECT, openItem: REJECTION_ITEM, recordTab: "rejected" }) ===
      "Zed can request reconsideration from the Rejected tab." &&
    standingSuggestionFor(NONE, true, {
      ...GUIDE_SUBJECT,
      openItem: REJECTION_ITEM,
      recordTab: "rejected",
      reconsiderationClosed: true,
    }) === null,
  "rejected skips the foreign note and keeps its own pointer",
);
const REVERSE_REJECTION_ITEM: OpenPairItem = {
  kind: "rejection",
  record: "application",
  awaitingViewer: false,
  rejectedBy: "agency",
  rejectionKind: "initial",
};
assert(
  standingSuggestionFor(NONE, true, {
    ...GUIDE_SUBJECT,
    openItem: REVERSE_REJECTION_ITEM,
    recordTab: "rejected",
    reconsiderationClosed: true,
  }) === null &&
    standingSuggestionFor(NONE, false, {
      ...GUIDE_SUBJECT,
      openItem: REVERSE_REJECTION_ITEM,
      recordTab: "rejected",
      reconsiderationClosed: true,
    }) === null,
  "invitation Rejected retires the pointer and skips the reverse note (no reconsideration)",
);

// 3d. Membership-review interim: the standing sentence stays while
//     the suggestion narrates the in-flight request — both viewers,
//     every artifact. Same-pair interim outranks cross-record guides
//     and record-tab pointers; active, blocked, and unknown stay
//     silent exactly as today.
const PENDING_CASES: Array<[LiveStanding, { origin: "revoked" | "suspended" | "left" | "inactive" }, string, string]> = [
  [REVOKED, { origin: "revoked" }, "Your review request is pending a response from Beta.", "Zed's review request is pending a decision. Respond to it in Review Requests."],
  [SUSPENDED, { origin: "suspended" }, "Your appeal is pending a response from Beta.", "Zed's appeal is pending a decision. Respond to it in Review Requests."],
  [LEFT, { origin: "left" }, "Your rejoin request is pending a response from Beta.", "Zed's rejoin request is pending a decision. Respond to it in Review Requests."],
  [INACTIVE, { origin: "inactive" }, "Your review request is pending a response from Beta.", "Zed's review request is pending a decision. Respond to it in Review Requests."],
];
for (const [standing, pendingReview, seeker, agency] of PENDING_CASES) {
  assert(
    standingSuggestionFor(standing, true, { ...GUIDE_SUBJECT, pendingReview }) === seeker &&
      standingSuggestionFor(standing, false, { ...GUIDE_SUBJECT, pendingReview }) === agency,
    `interim narrates the in-flight ${pendingReview.origin} review (${seeker.slice(0, 24)}…)`,
  );
}
assert(
  standingSuggestionFor(REVOKED, true, {
    ...GUIDE_SUBJECT,
    pendingReview: { origin: "revoked" },
    openItem: { kind: "invitation", record: "invitation", awaitingViewer: true },
  }) === "Your review request is pending a response from Beta." &&
    standingSuggestionFor(REVOKED, true, {
      ...GUIDE_SUBJECT,
      pendingReview: { origin: "revoked" },
      recordTab: "cancelled",
    }) === "Your review request is pending a response from Beta." &&
    standingSuggestionFor(REVOKED, true, {
      ...GUIDE_SUBJECT,
      pendingReview: { origin: "revoked" },
      recordTab: "rejected",
      reconsiderationClosed: true,
    }) === "Your review request is pending a response from Beta.",
  "same-pair interim outranks guides, pointers, and retired-pointer silence",
);
assert(
  standingSuggestionFor(ACTIVE, true, { ...GUIDE_SUBJECT, pendingReview: { origin: "revoked" } }) === null &&
    standingSuggestionFor(BLOCKED, false, { ...GUIDE_SUBJECT, pendingReview: { origin: "revoked" } }) === null &&
    standingSuggestionFor(UNKNOWN_STANDING, true, { ...GUIDE_SUBJECT, pendingReview: { origin: "revoked" } }) === null,
  "active, blocked, and unknown stay silent even with a pending review",
);
assert(
  JSON.stringify(resolvePendingMembershipReview({ status: "revoked", pending_review_request_id: 7 })) ===
    JSON.stringify({ origin: "revoked" }) &&
    JSON.stringify(resolvePendingMembershipReview({ status: "suspended", pending_review_request_id: 7 })) ===
      JSON.stringify({ origin: "suspended" }) &&
    JSON.stringify(resolvePendingMembershipReview({ status: "left", pending_review_request_id: 7 })) ===
      JSON.stringify({ origin: "left" }) &&
    JSON.stringify(resolvePendingMembershipReview({ status: "inactive", pending_review_request_id: 7 })) ===
      JSON.stringify({ origin: "inactive" }) &&
    JSON.stringify(resolvePendingMembershipReview({ membership_status: "revoked", pending_review_request_id: 7 })) ===
      JSON.stringify({ origin: "revoked" }),
  "pending-review derivation admits the four reviewable standings, both row shapes",
);
assert(
  resolvePendingMembershipReview({ status: "active", pending_review_request_id: 7 }) === null &&
    resolvePendingMembershipReview({ status: "blocked", pending_review_request_id: 7 }) === null &&
    resolvePendingMembershipReview({ status: null, pending_review_request_id: 7 }) === null &&
    resolvePendingMembershipReview({ status: "revoked", pending_review_request_id: null }) === null &&
    resolvePendingMembershipReview({ status: "revoked" }) === null &&
    resolvePendingMembershipReview(null) === null &&
    resolvePendingMembershipReview(undefined) === null,
  "stale ids and non-reviewable standings never narrate an interim",
);

// 4. Dispatcher kinds resolve the path alone; the combiner owns
// standing and suggestion. Standing passed to a win kind is
// ignored (the row-gated kinds, cancelled/cooldown, still read it).
assert(
  resolvePairAmbient({ kind: "resolved", viewerIsApplicant: true, rowKind: "application", resolution: "approved", agencyName: "Beta", standing: REVOKED })?.text ===
    "This application was resolved in Approved." &&
    resolvePairAmbient({ kind: "resolved", viewerIsApplicant: false, rowKind: "invitation", resolution: "accepted", seekerName: "Zed", standing: ACTIVE })?.text ===
      "This invitation was resolved in Accepted." &&
    resolvePairAmbient({ kind: "resolved", viewerIsApplicant: true, rowKind: "application", resolution: "approved", agencyName: "Beta" })?.text ===
      "This application was resolved in Approved.",
  "resolved kind resolves the fixed path with no state claim",
);
assert(
  resolvePairAmbient({ kind: "membership-resolved", viewerIsApplicant: false, resolution: "reinstated", seekerName: "Zed", standing: ACTIVE })?.text ===
    "Membership reinstated and active.",
  "membership-resolved kind resolves the reason with no state claim",
);

// 5. Record combiner: four slots in fixed order (scan, standing,
// suggestion, tab content); every slot optional; all-quiet is
// null; tone is max severity across scan, standing-derived, and
// tab-content tones (a terminal danger is never flattened by a
// neutral sibling).
assert(
  composeRecordAmbient({ scanned: null, standing: REVOKED, ...SEEKER })?.text ===
    "Your membership with Beta is currently revoked. You can request a review from the Revoked tab." &&
    composeRecordAmbient({
      scanned: { text: "This application was resolved in Approved.", tone: "neutral" },
      standing: ACTIVE,
      ...SEEKER,
      tabContent: "Your reapplication cooldown resets 12 Dec.",
    })?.text ===
      "This application was resolved in Approved. You are now a member of Beta. Your reapplication cooldown resets 12 Dec.",
  "combiner assembles scan, standing, suggestion, tab content in order",
);
assert(
  composeRecordAmbient({ scanned: null, standing: UNKNOWN_STANDING, ...SEEKER }) === null &&
    composeRecordAmbient({ scanned: null, standing: NONE, ...SEEKER })?.text ===
      "You have no membership with Beta. You can apply to join them any time from Find an Agency." &&
    composeRecordAmbient({
      scanned: { text: "Request is pending.", tone: "caution" },
      standing: UNKNOWN_STANDING,
      ...SEEKER,
    })?.tone === "caution",
  "all-quiet is null; lone scan tone survives",
);
// 5b. Cross-tab pulled-forward ordering (Fix C): a resolved scan from
//     another tab leads, live standing follows with its membership
//     path fragment, and tab content closes — path before standing.
assert(
  composeRecordAmbient({
    scanned: { text: "This application was resolved in Approved.", tone: "neutral" },
    standing: ACTIVE,
    viewerIsApplicant: false,
    seekerName: "Saater Apine",
    membershipPath: "approved-reapplication",
  })?.text ===
    "This application was resolved in Approved. Saater Apine is now a member through approved reapplication." &&
    composeRecordAmbient({
      scanned: { text: "This invitation was resolved in Accepted.", tone: "neutral" },
      standing: ACTIVE,
      viewerIsApplicant: true,
      agencyName: "Beta",
      membershipPath: "accepted-invitation",
    })?.text ===
      "This invitation was resolved in Accepted. You are now a member of Beta through accepted invitation.",
  "cross-tab resolved scan renders before standing plus path (scan, standing/path order)",
);
assert(
  resolveActivePairAmbient({
    standing: ACTIVE,
    downstream: [
      {
        source_type: "audit_event",
        action: "joined",
        timestamp: "2026-09-07T10:00:00Z",
        agency_id: 42,
        user_id: 7,
      } as unknown as MembershipTimelineEntry,
    ],
    viewerIsApplicant: false,
    seekerName: "Saater Apine",
    membershipPath: "approved-reapplication",
  })?.text ===
    "This application was resolved in Approved. Saater Apine is now a member through approved reapplication.",
  "active-pair funnel keeps scan first and forwards membershipPath to standing",
);
assert(
  resolveMembershipStandingAmbient({
    standing: ACTIVE,
    downstream: [
      {
        source_type: "audit_event",
        action: "revoked",
        timestamp: "2026-09-06T10:00:00Z",
        agency_id: 42,
        user_id: 7,
      } as unknown as MembershipTimelineEntry,
      {
        source_type: "audit_event",
        action: "reinstated",
        timestamp: "2026-09-07T10:00:00Z",
        agency_id: 42,
        user_id: 7,
      } as unknown as MembershipTimelineEntry,
    ],
    viewerIsApplicant: true,
    agencyName: "Beta",
    membershipPath: "reinstated",
  })?.text === "Membership reinstated and active. You are now a member of Beta through reinstatement." &&
    resolveMembershipStandingAmbient({
      standing: ACTIVE,
      downstream: [
        {
          source_type: "audit_event",
          action: "reinstated",
          timestamp: "2026-09-07T10:00:00Z",
          agency_id: 42,
          user_id: 7,
        } as unknown as MembershipTimelineEntry,
      ],
      viewerIsApplicant: false,
      seekerName: "Saater Apine",
      membershipPath: "reinstated",
    })?.text === "Membership reinstated and active. Saater Apine is now a member through reinstatement.",
  "membership-standing funnel keeps scan first and forwards membershipPath to standing",
);
assert(
  composeRecordAmbient({
    scanned: { text: "This application was resolved in Approved.", tone: "neutral" },
    standing: REVOKED,
    ...SEEKER,
  })?.tone === "danger" &&
    composeRecordAmbient({
      scanned: { text: "Request is pending.", tone: "caution" },
      standing: REVOKED,
      ...SEEKER,
    })?.tone === "danger" &&
    composeRecordAmbient({ scanned: null, standing: SUSPENDED, ...SEEKER })?.tone === "caution" &&
    composeRecordAmbient({ scanned: null, standing: BLOCKED, ...SEEKER })?.tone === "danger" &&
    composeRecordAmbient({
      scanned: null,
      standing: UNKNOWN_STANDING,
      ...SEEKER,
      tabContent: { text: "Cooldown resets 12 Dec.", tone: "caution" },
    })?.tone === "caution" &&
    composeRecordAmbient({ scanned: null, standing: NONE, ...SEEKER })?.tone === "neutral",
  "combiner tone is max severity across scan, standing, and tab content",
);

// 6. Funnel nullability: funnels resolve null only when every slot
// is quiet (unknown standing, no win); otherwise standing plus
// suggestion at minimum.
assert(
  resolveActivePairAmbient({ standing: REVOKED, downstream: [], viewerIsApplicant: true, agencyName: "Beta" })?.text ===
    "Your membership with Beta is currently revoked. You can request a review from the Revoked tab." &&
    resolveActivePairAmbient({ standing: UNKNOWN_STANDING, downstream: [], viewerIsApplicant: true, agencyName: "Beta" }) ===
      null &&
    resolveMembershipStandingAmbient({ standing: LEFT, viewerIsApplicant: false, seekerName: "Zed", agencyName: "Beta" })?.text ===
      "Zed has left Beta. They can rejoin.",
  "funnels resolve null only when all-quiet",
);

// 7. Agency pair-standing row (cooler-date fix): the roster is the
// authority — absent from a loaded roster reads none (never unknown),
// so applicant-only pairs keep their sentence, suggestion, and cooler
// line. Unloaded callers still pass loaded:false (unknown, no signal).
const ROSTER = [
  { user_id: 7, membership_status: "revoked" },
  { user_id: 9, membership_status: null },
];
assert(
  resolveLiveStanding({ row: resolveAgencyStandingRow(ROSTER, 7), loaded: true }).kind === "known" &&
    resolveLiveStanding({ row: resolveAgencyStandingRow(ROSTER, 11), loaded: true }).kind === "none" &&
    resolveLiveStanding({ row: resolveAgencyStandingRow(ROSTER, null), loaded: true }).kind === "none" &&
    resolveLiveStanding({ row: resolveAgencyStandingRow(ROSTER, 9), loaded: true }).kind === "unknown" &&
    resolveLiveStanding({ row: resolveAgencyStandingRow(ROSTER, 11), loaded: false }).kind === "unknown",
  "agency roster hit/miss/null-user/null-status/unloaded resolve known/none/none/unknown/unknown",
);
const agencySource = readFileSync(
  join(process.cwd(), "src", "features", "agencies", "components", "AgencyMembersClient.tsx"),
  "utf8",
);
assert(
  !agencySource.includes("member === undefined ? null : { status: member.status }"),
  "no agency standing input reads the header map's optional status",
);
assert(
  agencySource.split("resolveAgencyStandingRow(agents, group.userId)").length - 1 === 8,
  "all eight agency standing inputs resolve through the roster row",
);
// 8. Agency ambient agency name: person-entity headers never show it,
// so every agency combiner passes the dashboard name (none/left
// standings would otherwise read the generic "the agency").
assert(
  agencySource.includes("const dashboardAgencyName = invitations.find((i) => i.agency_name)?.agency_name;"),
  "dashboard agency name derives once from served invitation rows",
);
assert(
  agencySource.split("agencyName: dashboardAgencyName").length - 1 === 7,
  "all seven agency ambients name the agency",
);

// 9. Tone/color alignment (operator mapping): affirm green, destructive
// red, pending/attention orange, settled grey. Badge variants and the
// pending-family ambient tones pin here; any drift fails.
assert(
  resolveStatusBadge("approved").variant === "success" &&
    resolveStatusBadge("accepted").variant === "success" &&
    resolveStatusBadge("active").variant === "success",
  "badges: affirm states are green",
);
assert(
  resolveStatusBadge("pending").variant === "warning",
  "badges: pending is orange",
);
assert(
  resolveStatusBadge("rejected").variant === "danger" &&
    resolveStatusBadge("revoked").variant === "danger" &&
    resolveStatusBadge("blocked").variant === "danger",
  "badges: destructive states are red",
);
assert(
  resolveStatusBadge("suspended").variant === "warning",
  "badges: suspended is orange (appealable attention, not terminal)",
);
assert(
  resolveStatusBadge("cancelled").variant === "outline" &&
    resolveStatusBadge("expired").variant === "outline" &&
    resolveStatusBadge("withdrawn").variant === "outline" &&
    resolveStatusBadge("inactive").variant === "outline" &&
    resolveStatusBadge("left").variant === "outline",
  "badges: settled states are grey",
);
assert(
  resolvePairAmbient({ kind: "pending-awaiting", viewerIsApplicant: true, agencyName: "Beta" })?.tone ===
    "caution",
  "ambient: pending-awaiting is orange",
);
assert(
  resolvePairAmbient({
    kind: "reactivation",
    viewerIsApplicant: true,
    stage: "seeker_requested",
    agencyName: "Beta",
  })?.tone === "caution" &&
    resolvePairAmbient({ kind: "reactivation", viewerIsApplicant: false, stage: "initial" })
      ?.tone === "caution",
  "ambient: pending/default reactivation arms are orange",
);
assert(
  resolvePairAmbient({
    kind: "invitation-expired",
    viewerIsApplicant: true,
    agencyName: "Beta",
  })?.tone === "caution",
  "ambient: invitation-expired is orange (pending or actionable in every arm)",
);

// 10. Same-kind yield: a scan narrating the live route stands the guide
// down (no restated pending state); review pointers survive the yield.
const YIELD_SCAN = resolvePairAmbient({
  kind: "reactivation",
  viewerIsApplicant: false,
  stage: "agency_requested",
  seekerName: "Zed",
  agencyName: "Beta",
});
assert(
  YIELD_SCAN?.routeKind === "reactivation",
  "yield: reactivation scans carry their route kind",
);
const YIELDED = composeRecordAmbient({
  scanned: YIELD_SCAN,
  standing: NONE,
  viewerIsApplicant: false,
  agencyName: "Beta",
  seekerName: "Zed",
  openItem: { kind: "reactivation", record: "application", awaitingViewer: false },
});
assert(
  YIELDED?.text ===
    "Reactivation offer is pending a response from Zed. Zed has no membership with Beta.",
  "yield: agency offer card renders scan plus standing only (no third line)",
);
const YIELDED_REVOKED = composeRecordAmbient({
  scanned: YIELD_SCAN,
  standing: REVOKED,
  viewerIsApplicant: false,
  agencyName: "Beta",
  seekerName: "Zed",
  openItem: { kind: "reactivation", record: "application", awaitingViewer: false },
});
assert(
  YIELDED_REVOKED?.text?.endsWith("They can request a review.") === true,
  "yield: revoked review pointer survives the guide yield",
);
const UNYIELDED = composeRecordAmbient({
  scanned: YIELD_SCAN,
  standing: NONE,
  viewerIsApplicant: false,
  agencyName: "Beta",
  seekerName: "Zed",
  openItem: { kind: "invitation", record: "invitation", awaitingViewer: false },
});
assert(
  UNYIELDED?.text?.endsWith("Zed has a pending invitation awaiting a decision.") === true,
  "yield: cross-kind guides still fire (different live route)",
);

// 10b. Invitation-expired route kinds: the narration arms (an
//     outstanding request) carry the reactivation route, and the
//     split preserves it for yield while the narrative closes in
//     tab content (standing first); the initial arm names no
//     pending route and carries none, so a live route on another
//     row still guides.
const INV_OFFERED_AGENCY = resolvePairAmbient({
  kind: "invitation-expired",
  viewerIsApplicant: false,
  inviteeName: "Zed",
  invitationStatus: "expired",
  requestedAt: "2026-12-01T10:00:00Z",
  requestedBy: 3,
  inviteeId: 7,
});
assert(
  INV_OFFERED_AGENCY?.routeKind === "reactivation",
  "yield: invitation-expired offer scans carry the reactivation route",
);
const INV_OFFERED_COMBINED =
  INV_OFFERED_AGENCY == null
    ? null
    : composeRecordAmbient({
        ...splitRecordScan({ ambient: INV_OFFERED_AGENCY, row: { ambientResolution: null } }),
        standing: NONE,
        viewerIsApplicant: false,
        agencyName: "Beta",
        seekerName: "Zed",
        openItem: { kind: "reactivation", record: "invitation", awaitingViewer: false },
      });
assert(
  INV_OFFERED_COMBINED?.text ===
    "Zed has no membership with Beta. Reactivation offer is pending a response from Zed." &&
    INV_OFFERED_COMBINED?.tone === "caution",
  "yield: invitation offer card renders standing plus narrative (guide still yielded)",
);
const INV_REQUESTED_AGENCY = resolvePairAmbient({
  kind: "invitation-expired",
  viewerIsApplicant: false,
  inviteeName: "Zed",
  invitationStatus: "expired",
  requestedAt: "2026-12-01T10:00:00Z",
  requestedBy: 7,
  inviteeId: 7,
});
const INV_REQUESTED_AGENCY_COMBINED =
  INV_REQUESTED_AGENCY == null
    ? null
    : composeRecordAmbient({
        ...splitRecordScan({ ambient: INV_REQUESTED_AGENCY, row: { ambientResolution: null } }),
        standing: NONE,
        viewerIsApplicant: false,
        agencyName: "Beta",
        seekerName: "Zed",
        openItem: { kind: "reactivation", record: "invitation", awaitingViewer: true },
      });
assert(
  INV_REQUESTED_AGENCY?.routeKind === "reactivation" &&
    INV_REQUESTED_AGENCY_COMBINED?.text ===
      "Zed has no membership with Beta. Zed has requested to reactivate their expired invitation. Respond to it in Review Requests." &&
    INV_REQUESTED_AGENCY_COMBINED?.tone === "caution",
  "yield: agency requested card renders standing plus narrative (guide still yielded)",
);
const INV_REQUESTED_SEEKER = resolvePairAmbient({
  kind: "invitation-expired",
  viewerIsApplicant: true,
  agencyName: "Beta",
  requestedAt: "2026-12-01T10:00:00Z",
  requestedBy: 7,
  inviteeId: 7,
});
const INV_REQUESTED_SEEKER_COMBINED =
  INV_REQUESTED_SEEKER == null
    ? null
    : composeRecordAmbient({
        ...splitRecordScan({ ambient: INV_REQUESTED_SEEKER, row: { ambientResolution: null } }),
        standing: NONE,
        viewerIsApplicant: true,
        agencyName: "Beta",
        openItem: { kind: "reactivation", record: "invitation", awaitingViewer: false },
      });
assert(
  INV_REQUESTED_SEEKER?.routeKind === "reactivation" &&
    INV_REQUESTED_SEEKER_COMBINED?.text ===
      "You have no membership with Beta. Your reactivation request is pending a response from Beta." &&
    INV_REQUESTED_SEEKER_COMBINED?.tone === "caution",
  "yield: seeker requested card renders standing plus narrative (guide still yielded)",
);
const INV_INITIAL_AGENCY = resolvePairAmbient({
  kind: "invitation-expired",
  viewerIsApplicant: false,
  inviteeName: "Zed",
  invitationStatus: "expired",
});
const INV_INITIAL_AGENCY_COMBINED =
  INV_INITIAL_AGENCY == null
    ? null
    : composeRecordAmbient({
        ...splitRecordScan({ ambient: INV_INITIAL_AGENCY, row: { ambientResolution: null } }),
        standing: NONE,
        viewerIsApplicant: false,
        agencyName: "Beta",
        seekerName: "Zed",
        openItem: { kind: "invitation", record: "invitation", awaitingViewer: false },
      });
assert(
  INV_INITIAL_AGENCY?.routeKind === undefined &&
    INV_INITIAL_AGENCY_COMBINED?.text ===
      "Zed has no membership with Beta. Zed has a pending invitation awaiting a decision. Invitation to Zed has expired. Reactivation can be offered." &&
    INV_INITIAL_AGENCY_COMBINED?.tone === "caution",
  "yield: initial arm carries no route, so a live route elsewhere still guides (standing first)",
);

// 10c. Record-tab slot split: resolved verdicts stay in scan (first);
//     kind narratives close in tab content with the route preserved
//     for yield. Withdrawn mirrors expired exactly.
const INV_RESOLVED_SCAN = resolvePairAmbient({
  kind: "resolved",
  resolution: "accepted",
  rowKind: "invitation",
  viewerIsApplicant: false,
});
const INV_RESOLVED_COMBINED =
  INV_RESOLVED_SCAN == null
    ? null
    : composeRecordAmbient({
        ...splitRecordScan({ ambient: INV_RESOLVED_SCAN, row: { ambientResolution: "accepted" } }),
        standing: { kind: "known", standing: "active" },
        viewerIsApplicant: false,
        agencyName: "Beta",
        seekerName: "Zed",
      });
assert(
  INV_RESOLVED_COMBINED?.text === "This invitation was resolved in Accepted. Zed is now a member.",
  "split: resolved verdicts stay first on record tabs",
);
const WD_INTEREST_SEEKER = resolvePairAmbient({
  kind: "invitation-withdrawn",
  viewerIsApplicant: true,
  agencyName: "Beta",
  interestAt: "2026-12-01T10:00:00Z",
});
const WD_INTEREST_SEEKER_COMBINED =
  WD_INTEREST_SEEKER == null
    ? null
    : composeRecordAmbient({
        ...splitRecordScan({ ambient: WD_INTEREST_SEEKER, row: { ambientResolution: null } }),
        standing: NONE,
        viewerIsApplicant: true,
        agencyName: "Beta",
        openItem: { kind: "invitation", record: "invitation", awaitingViewer: false },
      });
assert(
  WD_INTEREST_SEEKER?.routeKind === "invitation" &&
    WD_INTEREST_SEEKER_COMBINED?.text ===
      "You have no membership with Beta. Your expression of interest is pending a response from Beta." &&
    WD_INTEREST_SEEKER_COMBINED?.tone === "caution",
  "split: withdrawn interest seeker renders standing plus narrative (guide still yielded)",
);
const WD_INTEREST_AGENCY = resolvePairAmbient({
  kind: "invitation-withdrawn",
  viewerIsApplicant: false,
  inviteeName: "Zed",
  interestAt: "2026-12-01T10:00:00Z",
});
const WD_INTEREST_AGENCY_COMBINED =
  WD_INTEREST_AGENCY == null
    ? null
    : composeRecordAmbient({
        ...splitRecordScan({ ambient: WD_INTEREST_AGENCY, row: { ambientResolution: null } }),
        standing: NONE,
        viewerIsApplicant: false,
        agencyName: "Beta",
        seekerName: "Zed",
        openItem: { kind: "invitation", record: "invitation", awaitingViewer: true },
      });
assert(
  WD_INTEREST_AGENCY?.routeKind === "invitation" &&
    WD_INTEREST_AGENCY_COMBINED?.text ===
      "Zed has no membership with Beta. Zed has expressed interest in their withdrawn invitation. Respond to it in Review Requests." &&
    WD_INTEREST_AGENCY_COMBINED?.tone === "caution",
  "split: withdrawn interest agency renders standing plus narrative (guide still yielded)",
);
const WD_PLAIN_SEEKER = resolvePairAmbient({
  kind: "invitation-withdrawn",
  viewerIsApplicant: true,
  agencyName: "Beta",
});
const WD_PLAIN_SEEKER_COMBINED =
  WD_PLAIN_SEEKER == null
    ? null
    : composeRecordAmbient({
        ...splitRecordScan({ ambient: WD_PLAIN_SEEKER, row: { ambientResolution: null } }),
        standing: NONE,
        viewerIsApplicant: true,
        agencyName: "Beta",
        openItem: { kind: "invitation", record: "invitation", awaitingViewer: false },
      });
assert(
  WD_PLAIN_SEEKER?.routeKind === undefined &&
    WD_PLAIN_SEEKER_COMBINED?.text ===
      "You have no membership with Beta. You have a pending invitation from Beta. Find it in the Pending tab. Beta has withdrawn their invitation to you. You can express interest." &&
    WD_PLAIN_SEEKER_COMBINED?.tone === "neutral",
  "split: withdrawn plain seeker guides a live route elsewhere (standing first)",
);
const WD_PLAIN_AGENCY = resolvePairAmbient({
  kind: "invitation-withdrawn",
  viewerIsApplicant: false,
  inviteeName: "Zed",
});
const WD_PLAIN_AGENCY_COMBINED =
  WD_PLAIN_AGENCY == null
    ? null
    : composeRecordAmbient({
        ...splitRecordScan({ ambient: WD_PLAIN_AGENCY, row: { ambientResolution: null } }),
        standing: NONE,
        viewerIsApplicant: false,
        agencyName: "Beta",
        seekerName: "Zed",
        openItem: { kind: "invitation", record: "invitation", awaitingViewer: true },
      });
assert(
  WD_PLAIN_AGENCY?.routeKind === undefined &&
    WD_PLAIN_AGENCY_COMBINED?.text ===
      "Zed has no membership with Beta. Zed has a pending invitation awaiting a decision. Zed can see their withdrawn invitation. They can express interest." &&
    WD_PLAIN_AGENCY_COMBINED?.tone === "neutral",
  "split: withdrawn plain agency guides a live route elsewhere (standing first)",
);
const SPLIT_NULL = splitRecordScan(null);
assert(
  SPLIT_NULL.scanned === null && SPLIT_NULL.tabContent === null && SPLIT_NULL.yieldRoute === null,
  "split: null stays null on every slot",
);

// 11. Dual-live convergence guidance (item 7 allow-and-converge): an
// undecided reactivation plus a live application renders the
// convergence sentence instead of the guide. Direction (seeker request
// vs agency offer) times record (application vs invitation), both
// viewers, verbatim.
const DUAL_REQ_APP = {
  status: "expired",
  reactivation_requested_at: "2026-11-20T10:00:00Z",
  reactivation_requested_by: 7,
  reactivation_accepted_at: null,
};
const DUAL_REQ_INV = { ...DUAL_REQ_APP };
const DUAL_FRESH = { status: "pending", reactivation_accepted_at: null };
const dualOf = (found: { direction: string; record: string } | null): string =>
  found == null ? "null" : `${found.direction}/${found.record}`;
assert(
  dualOf(resolveDualLiveRoute({ joinRequests: [DUAL_REQ_APP, DUAL_FRESH], invitations: [], userId: 7 })) ===
    "request/application" &&
    dualOf(
      resolveDualLiveRoute({ joinRequests: [DUAL_FRESH], invitations: [DUAL_REQ_INV], userId: 7 }),
    ) === "request/invitation",
  "dual: seeker-requested rows resolve with their record",
);
assert(
  dualOf(
    resolveDualLiveRoute({
      joinRequests: [{ ...DUAL_REQ_APP, reactivation_requested_by: 3 }, DUAL_FRESH],
      invitations: [],
      userId: 7,
    }),
  ) === "offer/application",
  "dual: foreign-initiated rows resolve as offers",
);
assert(
  dualOf(
    resolveDualLiveRoute({
      joinRequests: [
        { ...DUAL_REQ_APP, reactivation_requested_by: 3 },
        { ...DUAL_REQ_APP },
        DUAL_FRESH,
      ],
      invitations: [],
      userId: 7,
    }),
  ) === "request/application",
  "dual: requests win over offers",
);
assert(
  resolveDualLiveRoute({ joinRequests: [DUAL_REQ_APP], invitations: [], userId: 7 }) === null &&
    resolveDualLiveRoute({ joinRequests: [DUAL_FRESH], invitations: [], userId: 7 }) === null &&
    resolveDualLiveRoute({ joinRequests: [DUAL_REQ_APP, DUAL_FRESH], invitations: [], userId: null }) ===
      null &&
    resolveDualLiveRoute({
      joinRequests: [{ ...DUAL_REQ_APP, reactivation_accepted_at: "2026-11-21T10:00:00Z" }, DUAL_FRESH],
      invitations: [],
      userId: 7,
    }) === null &&
    resolveDualLiveRoute({
      joinRequests: [{ ...DUAL_REQ_APP, status: "rejected" }, DUAL_FRESH],
      invitations: [],
      userId: 7,
    }) === null &&
    resolveDualLiveRoute({
      joinRequests: [{ ...DUAL_REQ_APP, reactivation_requested_by: null }, DUAL_FRESH],
      invitations: [],
      userId: 7,
    }) === null,
  "dual: single routes, unknown parties, and decided rows read null",
);
const DUAL_ITEM = { kind: "reactivation", record: "application", awaitingViewer: false } as const;
const dualCopy = (
  viewerIsApplicant: boolean,
  dual: { direction: "request" | "offer"; record: "application" | "invitation" },
): string | null =>
  standingSuggestionFor(NONE, viewerIsApplicant, { ...GUIDE_SUBJECT, openItem: DUAL_ITEM, dual });
assert(
  dualCopy(true, { direction: "request", record: "application" }) ===
    "Your application and reactivation request are now both pending a response from Beta. Whichever resolves first closes the other.",
  "dual: seeker request line verbatim",
);
assert(
  dualCopy(true, { direction: "offer", record: "invitation" }) ===
    "You have a pending application with Beta and a reactivation offer for your expired invitation awaiting your decision. Whichever resolves first closes the other.",
  "dual: seeker offer line verbatim",
);
assert(
  dualCopy(false, { direction: "request", record: "application" }) ===
    "Zed has requested to reactivate their expired application. Zed also has a pending application. Whichever resolves first closes the other.",
  "dual: agency request line verbatim",
);
assert(
  dualCopy(false, { direction: "offer", record: "invitation" }) ===
    "The reactivation offer for Zed's expired invitation is pending a decision. Zed also has a pending application. Whichever resolves first closes the other.",
  "dual: agency offer line verbatim",
);
const DUAL_COMBINED = composeRecordAmbient({
  scanned: YIELD_SCAN,
  standing: NONE,
  viewerIsApplicant: true,
  agencyName: "Beta",
  seekerName: "Zed",
  openItem: { kind: "reactivation", record: "application", awaitingViewer: false },
  dualLiveRoute: { direction: "request", record: "application" },
});
assert(
  DUAL_COMBINED?.text?.endsWith(
    "Your application and reactivation request are now both pending a response from Beta. Whichever resolves first closes the other.",
  ) === true,
  "dual: yielded guides yield to the convergence sentence",
);

// 12. Record-tab suggestion redirect (cancelled/rejected/expired): on
//     request-lifecycle record tabs the generic apply-any-time default
//     would point past the record's own return path. Cancelled redirects
//     to the reapply pointer, rejected to the reconsideration pointer;
//     expired suppresses (its tab content carries the return path).
//     Unset recordTab preserves §3.
assert(
  standingSuggestionFor(NONE, true, { agencyName: "Beta", recordTab: "cancelled" }) ===
    "You can reapply to Beta from the Cancelled tab." &&
    standingSuggestionFor(NONE, false, { agencyName: "Beta", seekerName: "Zed", recordTab: "cancelled" }) ===
      "Zed can reapply from the Cancelled tab." &&
    standingSuggestionFor(INACTIVE, true, { agencyName: "Beta", recordTab: "cancelled" }) ===
      "You can reapply to Beta from the Cancelled tab." &&
    standingSuggestionFor(NONE, true, { agencyName: "Beta", recordTab: "rejected" }) ===
      "You can request reconsideration from the Rejected tab." &&
    standingSuggestionFor(NONE, false, { seekerName: "Zed", recordTab: "rejected" }) ===
      "Zed can request reconsideration from the Rejected tab." &&
    standingSuggestionFor(INACTIVE, true, { agencyName: "Beta", recordTab: "rejected" }) ===
      "You can request reconsideration from the Rejected tab." &&
    standingSuggestionFor(NONE, true, { agencyName: "Beta", recordTab: "expired" }) === null &&
    standingSuggestionFor(REVOKED, true, { agencyName: "Beta", recordTab: "cancelled" }) ===
      "You can request a review from the Revoked tab.",
  "recordTab: cancelled/rejected redirect, expired suppresses, other standings untouched",
);
const RECORD_COMBINED = composeRecordAmbient({
  scanned: null,
  standing: NONE,
  viewerIsApplicant: true,
  agencyName: "Beta",
  recordTab: "cancelled",
});
assert(
  RECORD_COMBINED?.text ===
    "You have no membership with Beta. You can reapply to Beta from the Cancelled tab.",
  "recordTab: combiner emits sentence plus reapply pointer, never the bypass default",
);
const RECORD_REJECTED = composeRecordAmbient({
  scanned: null,
  standing: NONE,
  viewerIsApplicant: false,
  agencyName: "Beta",
  seekerName: "Zed",
  recordTab: "rejected",
});
assert(
  RECORD_REJECTED?.text ===
    "Zed has no membership with Beta. Zed can request reconsideration from the Rejected tab.",
  "recordTab: rejected combiner emits sentence plus reconsideration pointer",
);

// 12b. Rejected three-state copy (item 2): the rejected-tab pointer
//     renders only while a request is still possible. A live appeal
//     guides instead — the seeker card yields to its own pending
//     narrative (echo-free), the agency card guides (only the
//     timeline narrates it there) — and terminal closure silences
//     the pointer for both viewers.
const RECONSIDERATION_WAITER: OpenPairItem = { kind: "reconsideration", record: "application", awaitingViewer: false };
const RECONSIDERATION_DECIDER: OpenPairItem = { kind: "reconsideration", record: "application", awaitingViewer: true };
assert(
  standingSuggestionFor(NONE, true, { agencyName: "Beta", recordTab: "rejected", reconsiderationClosed: true }) === null &&
    standingSuggestionFor(NONE, false, { seekerName: "Zed", recordTab: "rejected", reconsiderationClosed: true }) === null &&
    standingSuggestionFor(NONE, true, { agencyName: "Beta", recordTab: "rejected", reconsiderationClosed: false }) ===
      "You can request reconsideration from the Rejected tab.",
  "rejected: closed retires the pointer, open keeps it",
);
const RECORD_REJECTED_SEEKER = composeRecordAmbient({
  scanned: null,
  standing: NONE,
  viewerIsApplicant: true,
  agencyName: "Beta",
  recordTab: "rejected",
  reconsiderationClosed: false,
});
const RECORD_REJECTED_PENDING_SEEKER = composeRecordAmbient({
  scanned: null,
  standing: NONE,
  viewerIsApplicant: true,
  agencyName: "Beta",
  tabContent: resolvePairAmbient({ kind: "pending-awaiting", viewerIsApplicant: true, agencyName: "Beta" }),
  openItem: RECONSIDERATION_WAITER,
  recordTab: "rejected",
  yieldRoute: "reconsideration",
  reconsiderationClosed: true,
});
const RECORD_REJECTED_PENDING_AGENCY = composeRecordAmbient({
  scanned: null,
  standing: NONE,
  viewerIsApplicant: false,
  agencyName: "Beta",
  seekerName: "Zed",
  openItem: RECONSIDERATION_DECIDER,
  recordTab: "rejected",
  reconsiderationClosed: true,
});
const RECORD_REJECTED_TERMINAL_SEEKER = composeRecordAmbient({
  scanned: null,
  standing: NONE,
  viewerIsApplicant: true,
  agencyName: "Beta",
  tabContent: resolvePairAmbient({ kind: "terminal", viewerIsApplicant: true }),
  recordTab: "rejected",
  reconsiderationClosed: true,
});
const RECORD_REJECTED_TERMINAL_AGENCY = composeRecordAmbient({
  scanned: null,
  standing: NONE,
  viewerIsApplicant: false,
  agencyName: "Beta",
  seekerName: "Zed",
  tabContent: resolvePairAmbient({ kind: "terminal", viewerIsApplicant: false }),
  recordTab: "rejected",
  reconsiderationClosed: true,
});
assert(
  RECORD_REJECTED_SEEKER?.text ===
    "You have no membership with Beta. You can request reconsideration from the Rejected tab." &&
    RECORD_REJECTED_PENDING_SEEKER?.text ===
      "You have no membership with Beta. Your reconsideration request is pending a decision from Beta." &&
    RECORD_REJECTED_PENDING_AGENCY?.text ===
      "Zed has no membership with Beta. Zed requested reconsideration of their rejected application. Respond to it in Review Requests." &&
    RECORD_REJECTED_TERMINAL_SEEKER?.text ===
      "You have no membership with Beta. This application was declined after a reactivation attempt and is now closed." &&
    RECORD_REJECTED_TERMINAL_AGENCY?.text ===
      "Zed has no membership with Beta. This application was declined after a reactivation attempt and is now closed.",
  "rejected: initial/pending/terminal combiner text for both viewers",
);

// Item 2 (declined review memory arm): below-interim, feed-derived, both
// viewers; seeker reads server review_cooldown_unlock_at (never client math),
// agency stays date-free.
const REVIEW_PAIR = { agency_id: 42, user_id: 7 };
const declinedFeed: MembershipTimelineEntry[] = [
  {
    id: 501,
    source_type: "review_request",
    author_role: "seeker",
    timestamp: "2026-12-01T10:00:00Z",
    agency_id: 42,
    user_id: 7,
    join_request_id: null,
  },
  {
    id: 502,
    source_type: "audit_event",
    author_role: "system",
    action: "review_declined",
    timestamp: "2026-12-02T10:00:00Z",
    agency_id: 42,
    user_id: 7,
  },
];
const joinDeclinedFeed: MembershipTimelineEntry[] = [
  {
    id: 503,
    source_type: "review_request",
    author_role: "seeker",
    timestamp: "2026-12-01T10:00:00Z",
    agency_id: 42,
    user_id: 7,
    join_request_id: 88,
  },
  {
    id: 504,
    source_type: "audit_event",
    author_role: "system",
    action: "review_declined",
    timestamp: "2026-12-02T10:00:00Z",
    agency_id: 42,
    user_id: 7,
  },
];
assert(
  JSON.stringify(
    resolveDeclinedMembershipReview(declinedFeed, REVIEW_PAIR, {
      status: "revoked",
      review_cooldown_unlock_at: "2027-01-01T10:00:00Z",
    }),
  ) === JSON.stringify({ origin: "revoked", unlockAt: "2027-01-01T10:00:00Z" }) &&
    JSON.stringify(
      resolveDeclinedMembershipReview(declinedFeed, REVIEW_PAIR, {
        membership_status: "suspended",
      }),
    ) === JSON.stringify({ origin: "suspended", unlockAt: null }) &&
    JSON.stringify(
      resolveDeclinedMembershipReview([], REVIEW_PAIR, {
        status: "revoked",
        review_cooldown_unlock_at: "2027-01-01T10:00:00Z",
      }),
    ) === JSON.stringify({ origin: "revoked", unlockAt: "2027-01-01T10:00:00Z" }),
  "declined-review derivation reads feed outcome + server unlock date across both row shapes",
);
assert(
  resolveDeclinedMembershipReview(joinDeclinedFeed, REVIEW_PAIR, { status: "revoked" }) === null &&
    resolveDeclinedMembershipReview(
      [
        ...declinedFeed,
        {
          id: 505,
          source_type: "audit_event",
          author_role: "system",
          action: "reinstated",
          timestamp: "2026-12-03T10:00:00Z",
          agency_id: 42,
          user_id: 7,
        },
      ],
      REVIEW_PAIR,
      { status: "revoked" },
    ) === null &&
    resolveDeclinedMembershipReview(
      [
        ...declinedFeed,
        {
          id: 506,
          source_type: "review_request",
          author_role: "seeker",
          timestamp: "2026-12-04T10:00:00Z",
          agency_id: 42,
          user_id: 7,
          join_request_id: null,
        },
      ],
      REVIEW_PAIR,
      { status: "revoked" },
    ) === null &&
    resolveDeclinedMembershipReview(declinedFeed, REVIEW_PAIR, { status: "active" }) === null &&
    resolveDeclinedMembershipReview(declinedFeed, REVIEW_PAIR, { status: "blocked" }) === null,
  "join-linked declines, reinstated pairs, newer appeals, and non-reviewable standings stay quiet",
);
// Membership-scoped review requests are source_type "membership_review_request";
// they seed the declined memory like the unlinked review_request arm, and a
// newer pending membership request suppresses it in the feed-only path.
const membershipReviewDeclinedFeed: MembershipTimelineEntry[] = [
  {
    id: 511,
    source_type: "membership_review_request",
    author_role: "agent",
    timestamp: "2026-12-01T10:00:00Z",
    agency_id: 42,
    user_id: 7,
  },
  {
    id: 512,
    source_type: "audit_event",
    author_role: "system",
    action: "review_declined",
    timestamp: "2026-12-02T10:00:00Z",
    agency_id: 42,
    user_id: 7,
  },
];
assert(
  JSON.stringify(resolveDeclinedMembershipReview(membershipReviewDeclinedFeed, REVIEW_PAIR, { status: "revoked" })) ===
    JSON.stringify({ origin: "revoked", unlockAt: null }) &&
    resolveDeclinedMembershipReview(
      [
        ...membershipReviewDeclinedFeed,
        {
          id: 513,
          source_type: "membership_review_request",
          author_role: "agent",
          timestamp: "2026-12-04T10:00:00Z",
          agency_id: 42,
          user_id: 7,
        },
      ],
      REVIEW_PAIR,
      { status: "revoked" },
    ) === null,
  "membership_review_request feed rows seed declined memory and a newer pending suppresses it",
);
assert(
  JSON.stringify(
    resolveDeclinedMembershipReview(
      [
        ...declinedFeed,
        {
          id: 514,
          source_type: "audit_event",
          author_role: "system",
          action: "reinstated",
          timestamp: "2026-12-03T10:00:00Z",
          agency_id: 42,
          user_id: 7,
        },
        {
          id: 515,
          source_type: "membership_review_request",
          author_role: "agent",
          timestamp: "2026-12-04T10:00:00Z",
          agency_id: 42,
          user_id: 7,
        },
      ],
      REVIEW_PAIR,
      { status: "revoked", review_cooldown_unlock_at: "2027-01-01T10:00:00Z" },
    ),
  ) === JSON.stringify({ origin: "revoked", unlockAt: "2027-01-01T10:00:00Z" }),
  "served review_cooldown_unlock_at stays authoritative over partial/reinstated feed evidence (mirrors server gate)",
);
assert(
  standingSuggestionFor(REVOKED, true, {
    ...GUIDE_SUBJECT,
    declinedReview: { origin: "revoked", unlockAt: null },
  }) === "Your last review request was declined by Beta. You can request again." &&
    standingSuggestionFor(REVOKED, true, {
      ...GUIDE_SUBJECT,
      declinedReview: { origin: "revoked", unlockAt: "2027-01-01T10:00:00Z" },
    }) ===
      `Your last review request was declined by Beta. You can request again on ${formatMembershipDate("2027-01-01T10:00:00Z")}.` &&
    standingSuggestionFor(REVOKED, false, {
      ...GUIDE_SUBJECT,
      declinedReview: { origin: "revoked", unlockAt: "2027-01-01T10:00:00Z" },
    }) === "Zed's last review request was declined. They can request again.",
  "declined-review suggestion renders both viewers (seeker dated when served, agency date-free)",
);
assert(
  standingSuggestionFor(REVOKED, true, {
    ...GUIDE_SUBJECT,
    pendingReview: { origin: "revoked" },
    declinedReview: { origin: "revoked", unlockAt: "2027-01-01T10:00:00Z" },
  }) === "Your review request is pending a response from Beta." &&
    standingSuggestionFor(ACTIVE, true, {
      ...GUIDE_SUBJECT,
      declinedReview: { origin: "revoked", unlockAt: "2027-01-01T10:00:00Z" },
    }) === null &&
    standingSuggestionFor(BLOCKED, false, {
      ...GUIDE_SUBJECT,
      declinedReview: { origin: "revoked" },
    }) === null &&
    standingSuggestionFor(UNKNOWN_STANDING, true, {
      ...GUIDE_SUBJECT,
      declinedReview: { origin: "revoked" },
    }) === null,
  "pending interim outranks declined memory; active/blocked/unknown stay silent",
);

// Item 3 (pending purity pin): none of the four pending blocks invoke the
// combiner or pass openItem:/pendingReview:.
{
  const seekerSource = readFileSync(
    join(process.cwd(), "src", "features", "agencies", "components", "MyJoinRequestsClient.tsx"),
    "utf8",
  );
  const pendingBlocks: Array<{ name: string; source: string; start: string; end: string }> = [
    {
      name: "agency join pending",
      source: agencySource,
      start: '{requestSubTab === "pending" ? (',
      end: 'requestSubTab === "approved" ?',
    },
    {
      name: "agency invitation pending",
      source: agencySource,
      start: '{invitationSubTab === "pending" ? (',
      end: 'invitationSubTab === "accepted" ?',
    },
    {
      name: "seeker invitation pending",
      source: seekerSource,
      start: '{invitationSubTab === "pending" ? (',
      end: 'invitationSubTab === "accepted" ?',
    },
    {
      name: "seeker join pending",
      source: seekerSource,
      start: '{requestSubTab === "pending" ? (',
      end: 'requestSubTab === "approved" ?',
    },
  ];
  for (const block of pendingBlocks) {
    const startIdx = block.source.indexOf(block.start);
    const endIdx = block.source.indexOf(block.end, startIdx);
    assert(
      startIdx !== -1 && endIdx > startIdx,
      `pending slice located: ${block.name}`,
    );
    const slice = block.source.slice(startIdx, endIdx);
    assert(
      !slice.includes("openItem:") &&
        !slice.includes("pendingReview:") &&
        !slice.includes("composeRecordAmbient") &&
        !slice.includes("resolveMembershipStandingAmbient") &&
        !slice.includes("resolvePairWinScan") &&
        !slice.includes("resolveRowAmbientResolution") &&
        !slice.includes("standingSuggestionFor") &&
        !slice.includes("dualLiveRoute:") &&
        !slice.includes("recordTab:") &&
        !slice.includes("reconsiderationClosed:") &&
        !slice.includes("yieldRoute:"),
      `pending block purity (no openItem/pendingReview/combiner/guide params): ${block.name}`,
    );
  }
}

if (failures > 0) {
  console.error(`\n${failures} assertion(s) failed`);
  process.exit(1);
}
console.log("\nAll standing-matrix checks passed.");
