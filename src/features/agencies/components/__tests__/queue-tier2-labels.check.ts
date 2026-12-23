/**
 * Review-queue tier-2 label + B2 actionability checks: origin-precision
 * badges derived client-side from source_type + linkage/status, and the
 * actionable-row predicate admitting B2 expired rows to decisions.
 *
 * Run: pnpm exec tsx src/features/agencies/components/__tests__/queue-tier2-labels.check.ts
 */
import type { AgencyReviewRequestResponse } from "@/types";
import {
  composeQualifierDecline,
  composeQualifierOutcome,
  LEGACY_UNKNOWN_QUALIFIER,
  queueRowOrigin,
  REACTIVATION_REQUESTED_TOAST,
  REQUEST_SUBMITTED_TOAST,
  REQUESTER_CTAS,
  requesterCtaFor,
  legacyUnknownRequestEvent,
  membershipCloseWording,
  qualifierFor,
  REQUEST_QUALIFIERS,
  requestEventFor,
  resolveJoinApproveToast,
  resolveReactivationOfferedToast,
  resolveReviewDecisionToast,
  resolveSeekerReactivationRejectToast,
} from "@/lib/request-qualifier-vocabulary";
import {
  groupAgencyReviewRequests,
  isQueueActionableRequest,
  queueRowActionableAt,
  resolveReviewQueuePresentation,
  reviewQueueEventLine,
  reviewQueueNarrativeEvent,
  reviewQueueSourceLabel,
} from "../AgencyMembersClient";
import { formatMembershipDate, formatMembershipDateTime } from "../membershipHistory";

let failures = 0;
function assert(condition: boolean, message: string) {
  if (!condition) {
    failures += 1;
    console.error(`FAIL: ${message}`);
  } else {
    console.log(`ok: ${message}`);
  }
}

function queueRow(
  partial: Partial<AgencyReviewRequestResponse> & { id: number },
): AgencyReviewRequestResponse {
  return {
    user_id: 7,
    agency_id: 42,
    status: "pending",
    created_at: "2026-09-06T10:00:00Z",
    updated_at: "2026-09-06T10:00:00Z",
    ...partial,
  } as AgencyReviewRequestResponse;
}

// 1. Qualifier review_request origins (U-051 amended: badges render the
//    table qualifier verbatim, some spanning two words).
assert(
  reviewQueueSourceLabel(
    queueRow({ id: 1, source_type: "review_request", join_request_id: 9, origin_status: "rejected" }),
  ) === "Reconsideration",
  "rejected-origin appeal labels Reconsideration",
);
assert(
  JSON.stringify(
    resolveReviewQueuePresentation(
      queueRow({ id: 28, source_type: "invitation", origin: "withdrawn_interest" }),
    ),
  ) === JSON.stringify({ label: "Interest", narrativeEvent: "Interest expressed" }),
  "shared resolver returns the complete withdrawn-interest presentation",
);
assert(
  reviewQueueSourceLabel(
    queueRow({ id: 2, source_type: "review_request", join_request_id: 9, origin_status: "expired" }),
  ) === "Application reactivation",
  "expired-origin appeal labels Application reactivation",
);
assert(
  reviewQueueSourceLabel(queueRow({ id: 3, source_type: "review_request" })) === "Review",
  "unlinked review rows fall back to Review",
);

// 2. Join split rule: reactivation_requested_by wins over reapplied_from.
assert(
  reviewQueueSourceLabel(
    queueRow({ id: 4, source_type: "join_request", status: "pending", reactivation_requested_by: 3, reapplied_from_request_id: 68 }),
  ) === "Application reactivation",
  "requested_by set means Application reactivation even with a reapply parent",
);
assert(
  reviewQueueSourceLabel(
    queueRow({ id: 5, source_type: "join_request", status: "expired", reactivation_requested_by: 7 }),
  ) === "Application reactivation",
  "B2 expired rows label Application reactivation",
);
assert(
  reviewQueueSourceLabel(
    queueRow({ id: 6, source_type: "join_request", status: "pending", reapplied_from_request_id: 68 }),
  ) === "Reapplication",
  "reapply-only rows label Reapplication",
);

// 3. Membership split by served prior status; blocked has no badge.
assert(
  reviewQueueSourceLabel(
    queueRow({ id: 7, source_type: "membership_review_request", prior_membership_status: "revoked" }),
  ) === "Review",
  "revoked-origin appeal labels Review",
);
assert(
  reviewQueueSourceLabel(
    queueRow({ id: 8, source_type: "membership_review_request", prior_membership_status: "suspended" }),
  ) === "Appeal",
  "suspended-origin appeal labels Appeal",
);
assert(
  reviewQueueSourceLabel(
    queueRow({ id: 9, source_type: "membership_review_request", prior_membership_status: "left" }),
  ) === "Rejoin",
  "voluntary-leave appeal labels Rejoin",
);
assert(
  reviewQueueSourceLabel(
    queueRow({ id: 10, source_type: "membership_review_request", prior_membership_status: "blocked" }),
  ) === null,
  "blocked origin yields no badge (no return path)",
);
assert(
  reviewQueueSourceLabel(queueRow({ id: 11, source_type: "membership_review_request" })) ===
    "Review",
  "unknown prior status falls back to Review",
);
assert(
  reviewQueueSourceLabel(queueRow({ id: 12, source_type: null })) === null,
  "unknown source yields no badge",
);

// 3b. Invitation origins render table qualifiers; the narrative event
//     beside them composes qualifier plus request verb. Unknown
//     invitation origins fall back to the family word.
assert(
  reviewQueueSourceLabel(
    queueRow({ id: 13, source_type: "invitation", origin: "withdrawn_interest" }),
  ) === "Interest",
  "withdrawn-interest rows render Interest",
);
assert(
  reviewQueueSourceLabel(
    queueRow({ id: 14, source_type: "invitation", origin: "reactivation" }),
  ) === "Invitation reactivation",
  "invitation reactivation rows render Invitation reactivation",
);
assert(
  reviewQueueSourceLabel(queueRow({ id: 21, source_type: "invitation" })) === "Review",
  "unknown invitation origin falls back to Review",
);
assert(
  reviewQueueNarrativeEvent(
    queueRow({ id: 22, source_type: "invitation", origin: "withdrawn_interest" }),
  ) === "Interest expressed",
  "withdrawn-interest event is Interest expressed",
);
assert(
  reviewQueueNarrativeEvent(
    queueRow({ id: 23, source_type: "invitation", origin: "reactivation" }),
  ) === "Invitation reactivation requested",
  "invitation reactivation event names the lifecycle",
);
assert(
  reviewQueueNarrativeEvent(
    queueRow({ id: 24, source_type: "join_request", reactivation_requested_by: 7 }),
  ) === "Application reactivation requested",
  "application reactivation event names the lifecycle",
);
assert(
  reviewQueueNarrativeEvent(
    queueRow({ id: 25, source_type: "review_request", origin_status: "rejected" }),
  ) === "Reconsideration requested",
  "rejected-origin appeal event is Reconsideration requested",
);
assert(
  reviewQueueNarrativeEvent(
    queueRow({ id: 26, source_type: "review_request", origin_status: "expired" }),
  ) === "Application reactivation requested",
  "expired-origin appeal shares the application event",
);
assert(
  reviewQueueNarrativeEvent(
    queueRow({ id: 39, source_type: "review_request", origin_status: null }),
  ) === "Review requested",
  "unknown review origin falls back to Review requested",
);
assert(
  reviewQueueNarrativeEvent(
    queueRow({ id: 29, source_type: "join_request", reapplied_from_request_id: 3 }),
  ) === "Reapplication submitted",
  "reapplication event is Reapplication submitted",
);
assert(
  reviewQueueNarrativeEvent(
    queueRow({ id: 30, source_type: "membership_review_request", prior_membership_status: "suspended" }),
  ) === "Appeal requested",
  "suspended appeal event is Appeal requested",
);
assert(
  reviewQueueNarrativeEvent(
    queueRow({ id: 31, source_type: "membership_review_request", prior_membership_status: "left" }),
  ) === "Rejoin requested",
  "left appeal event is Rejoin requested",
);
assert(
  reviewQueueNarrativeEvent(
    queueRow({ id: 32, source_type: "membership_review_request", prior_membership_status: "revoked" }),
  ) === "Review requested",
  "revoked appeal event is Review requested",
);
assert(
  reviewQueueNarrativeEvent(
    queueRow({ id: 33, source_type: "membership_review_request", prior_membership_status: "blocked" }),
  ) === null,
  "blocked origin renders no event (matches null badge)",
);
assert(
  reviewQueueNarrativeEvent(queueRow({ id: 34, source_type: null })) === null,
  "unknown source renders no event (matches null badge)",
);
assert(
  reviewQueueNarrativeEvent(queueRow({ id: 40, source_type: "invitation" })) ===
    "Review requested",
  "unknown invitation origin falls back to Review requested",
);
assert(
  reviewQueueNarrativeEvent(queueRow({ id: 41, source_type: "membership_review_request" })) ===
    "Review requested",
  "unknown prior status falls back to Review requested",
);

// 3d. Merged event lines: one self-explanatory "{narrative} {datetime}" row.
// Datetimes render through the central day-first formatter; expected values
// use it directly so the pin holds in any timezone.
assert(
  formatMembershipDate("2026-12-08T12:00:00Z") === "8 Dec 2026",
  "central date renders day-first en-NG medium",
);
assert(
  reviewQueueEventLine(
    queueRow({
      id: 35,
      source_type: "invitation",
      origin: "withdrawn_interest",
      interest_expressed_at: "2026-11-18T12:00:00Z",
    }),
  ) === `Interest expressed ${formatMembershipDateTime("2026-11-18T12:00:00Z")}`,
  "actionable rows merge event and datetime in one line",
);
assert(
  reviewQueueEventLine(
    queueRow({
      id: 36,
      source_type: "membership_review_request",
      prior_membership_status: "blocked",
      status: "pending",
    }),
  ) === `Requested ${formatMembershipDateTime("2026-09-06T10:00:00Z")}`,
  "null-event actionable rows keep the legacy Requested line",
);
assert(
  reviewQueueEventLine(
    queueRow({ id: 37, source_type: "join_request", status: "accepted" }),
  ) === `Accepted ${formatMembershipDateTime("2026-09-06T10:00:00Z")}`,
  "decided rows keep the decision line",
);
assert(
  reviewQueueEventLine(
    queueRow({ id: 38, source_type: "review_request", origin_status: "rejected", status: "declined" }),
  ) === `Rejected ${formatMembershipDateTime("2026-09-06T10:00:00Z")}`,
  "declined rows read Rejected (a decline functions as a terminal rejection)",
);

// 3c. Invitation rows are actionable at the interest moment, not the send.
assert(
  queueRowActionableAt(
    queueRow({
      id: 15,
      source_type: "invitation",
      created_at: "2026-08-01T10:00:00Z",
      interest_expressed_at: "2026-11-20T10:00:00Z",
    }),
  ) === "2026-11-20T10:00:00Z",
  "invitation rows date at interest_expressed_at",
);
assert(
  queueRowActionableAt(
    queueRow({ id: 16, source_type: "invitation", interest_expressed_at: null }),
  ) === "2026-09-06T10:00:00Z",
  "invitation rows without interest fall back to created_at",
);
assert(
  queueRowActionableAt(queueRow({ id: 17, source_type: "join_request" })) ===
    "2026-09-06T10:00:00Z",
  "non-invitation rows keep created_at",
);
assert(
  queueRowActionableAt(
    queueRow({
      id: 27,
      source_type: "invitation",
      origin: "reactivation",
      created_at: "2026-08-01T10:00:00Z",
      reactivation_requested_at: "2026-11-21T10:00:00Z",
    }),
  ) === "2026-11-21T10:00:00Z",
  "invitation reactivation rows date at the request moment",
);

// 4. B2 actionability: pending as before; expired join rows only with a
//    recorded requester (agency-requested pre-consent rows never qualify
//    without one, and other sources never qualify expired).
assert(
  isQueueActionableRequest(queueRow({ id: 10, source_type: "join_request", status: "pending" })) === true,
  "pending join rows stay actionable",
);
assert(
  isQueueActionableRequest(
    queueRow({ id: 11, source_type: "join_request", status: "expired", reactivation_requested_by: 7 }),
  ) === true,
  "B2 expired requested rows are actionable",
);
assert(
  isQueueActionableRequest(
    queueRow({ id: 12, source_type: "join_request", status: "expired", reactivation_requested_by: null }),
  ) === false,
  "expired rows without a requester stay non-actionable",
);
assert(
  isQueueActionableRequest(queueRow({ id: 13, source_type: "join_request", status: "accepted" })) === false,
  "resolved rows stay non-actionable",
);
assert(
  isQueueActionableRequest(queueRow({ id: 14, source_type: "review_request", status: "pending" })) === true,
  "pending review rows stay actionable",
);

// 5. Grouper admits B2 rows to cards; resolved rows stay excluded (Rule 21
//    staleness defense at the grouping layer, not just the card layer).
const grouped = groupAgencyReviewRequests([
  queueRow({ id: 20, user_id: 7, source_type: "join_request", status: "expired", reactivation_requested_by: 7 }),
  queueRow({ id: 21, user_id: 7, source_type: "join_request", status: "accepted" }),
  queueRow({ id: 22, user_id: 8, source_type: "join_request", status: "pending" }),
]);
assert(grouped.length === 2, `grouper keeps B2 groups, got ${grouped.length} groups`);
assert(
  grouped.find((g) => g.userId === 7)?.requests.length === 1 &&
    grouped.find((g) => g.userId === 7)?.requests[0]?.id === 20,
  "B2 expired rows group; resolved rows excluded",
);

// 6. Vocabulary table contract (U-051 successor): eight origins by the
//    request made, verbatim qualifiers, U-053 outcomes, direction-aware
//    Expired rows, terminal-only blocked (absent), legacy fallback.
assert(
  qualifierFor("suspended") === "Appeal" &&
    qualifierFor("revoked") === "Review" &&
    qualifierFor("left") === "Rejoin" &&
    qualifierFor("rejected") === "Reconsideration" &&
    qualifierFor("cancelled") === "Reapplication" &&
    qualifierFor("expired-application") === "Application reactivation" &&
    qualifierFor("expired-invitation") === "Invitation reactivation" &&
    qualifierFor("withdrawn") === "Interest",
  "table carries all eight qualifiers verbatim",
);
assert(
  requestEventFor("suspended") === "Appeal requested" &&
    requestEventFor("withdrawn") === "Interest expressed" &&
    requestEventFor("cancelled") === "Reapplication submitted",
  "request events compose qualifier plus request verb",
);
assert(
  composeQualifierOutcome("suspended", "agency") === "Appeal reinstated" &&
    composeQualifierOutcome("revoked", "agency") === "Review reinstated" &&
    composeQualifierOutcome("left", "agency") === "Rejoin approved" &&
    composeQualifierOutcome("rejected", "agency") === "Reconsideration approved" &&
    composeQualifierOutcome("expired-application", "agency") === "Application reactivation approved" &&
    composeQualifierOutcome("expired-application", "seeker") === "Application reactivation accepted" &&
    composeQualifierOutcome("expired-invitation", "seeker") === "Invitation reactivation accepted" &&
    composeQualifierOutcome("left", "seeker") === "Rejoin approved",
  "outcomes follow U-053 with direction-aware Expired rows",
);
assert(
  composeQualifierDecline("revoked") === "Review rejected" &&
    composeQualifierDecline("expired-application") === "Application reactivation rejected" &&
    composeQualifierDecline("expired-invitation") === "Invitation reactivation rejected",
  "declines compose qualifier plus rejected (R4)",
);
assert(
  requesterCtaFor("suspended") === "Appeal suspension" &&
    requesterCtaFor("revoked") === "Request review" &&
    requesterCtaFor("left") === "Request to rejoin" &&
    requesterCtaFor("inactive") === "Request review" &&
    requesterCtaFor("rejected") === "Request reconsideration" &&
    requesterCtaFor("expired-application") === "Request reactivation" &&
    requesterCtaFor("expired-invitation") === "Request reactivation" &&
    requesterCtaFor("withdrawn") === "Express interest" &&
    !("cancelled" in REQUESTER_CTAS),
  "requester CTAs are table-fixed; cancelled held for lead",
);
assert(
  !("blocked" in REQUEST_QUALIFIERS) &&
    LEGACY_UNKNOWN_QUALIFIER === "Review" &&
    legacyUnknownRequestEvent() === "Review requested" &&
    membershipCloseWording("suspended") === "appeal" &&
    membershipCloseWording("revoked") === "review" &&
    membershipCloseWording("left") === "rejoin" &&
    membershipCloseWording("blocked") === "membership" &&
    membershipCloseWording(null) === "application",
  "blocked is terminal-only, fallback and close tokens fixed",
);

// Queue-row origin mapping (toast composer input): linked rows are
// reconsiderations; invitation rows split by origin; join legs by
// marker; membership reviews by prior standing; unlinked/unknown
// yield null (legacy fallback copy).
assert(
  queueRowOrigin(queueRow({ id: 1, source_type: "review_request", join_request_id: 40 })) === "rejected" &&
    queueRowOrigin(queueRow({ id: 2, source_type: "invitation", origin: "withdrawn_interest" })) === "withdrawn" &&
    queueRowOrigin(queueRow({ id: 3, source_type: "invitation", origin: "reactivation" })) === "expired-invitation" &&
    queueRowOrigin(queueRow({ id: 4, source_type: "join_request", reactivation_requested_by: 7 })) === "expired-application" &&
    queueRowOrigin(queueRow({ id: 5, source_type: "join_request", reapplied_from_request_id: 40 })) === "cancelled" &&
    queueRowOrigin(queueRow({ id: 6, source_type: "membership_review_request", prior_membership_status: "suspended" })) === "suspended" &&
    queueRowOrigin(queueRow({ id: 7, source_type: "membership_review_request", prior_membership_status: "revoked" })) === "revoked" &&
    queueRowOrigin(queueRow({ id: 8, source_type: "membership_review_request", prior_membership_status: "left" })) === "left" &&
    queueRowOrigin(queueRow({ id: 9, source_type: "review_request" })) === null &&
    queueRowOrigin(queueRow({ id: 10, source_type: "invitation" })) === null,
  "queue rows map to toast origins; unlinked/unknown yield null",
);

// Review-decision toasts (locked strings verbatim; decline composes
// qualifier + rejected + notified; unknown rows keep legacy copy;
// reinstated requires membership evidence, else created).
assert(
  resolveReviewDecisionToast({ origin: "rejected", decision: "accepted", decider: "agency", person: "Tertsea Apine", agency: "Apine Real Estate" }) ===
    "Reconsideration approved. Tertsea Apine is now a member of Apine Real Estate.",
  "reconsideration approval toast locked verbatim",
);
assert(
  resolveReviewDecisionToast({ origin: "revoked", decision: "accepted", decider: "agency", person: "Tertsea Apine", agency: "Apine Real Estate", hadMembership: true }) ===
    "Tertsea Apine's membership with Apine Real Estate has been reinstated.",
  "reinstatement toast locked verbatim (membership evidenced)",
);
assert(
  resolveReviewDecisionToast({ origin: "revoked", decision: "accepted", decider: "agency", person: "Tertsea Apine", agency: "Apine Real Estate", hadMembership: false }) ===
    "Tertsea Apine's membership with Apine Real Estate has been created." &&
    resolveReviewDecisionToast({ origin: "suspended", decision: "accepted", decider: "agency", agency: "Beta", hadMembership: false, personIsSelf: true }) ===
      "Your membership with Beta has been created.",
  "reinstated outcome without membership evidence reads created (third and second person)",
);
assert(
  resolveJoinApproveToast({ person: "Tertsea Apine", agency: "Apine Real Estate" }) ===
    "Join request approved. Tertsea Apine is now a member of Apine Real Estate.",
  "direct approve toast locked verbatim",
);
assert(
  resolveReviewDecisionToast({ origin: "rejected", decision: "declined", decider: "agency", person: "Tertsea Apine", agency: "Apine Real Estate" }) ===
    "Reconsideration rejected. Tertsea Apine has been notified.",
  "reconsideration decline composes qualifier + rejected + notified",
);
assert(
  resolveReviewDecisionToast({ origin: "expired-application", decision: "accepted", decider: "seeker", person: "Saater Apine", agency: "Beta", personIsSelf: true }) ===
    "Application reactivation accepted. You are now a member of Beta.",
  "self accept uses second person with seeker outcome verb",
);
assert(
  resolveReviewDecisionToast({ origin: null, decision: "accepted", decider: "agency", person: "Zed", agency: "Beta", hadMembership: true }) ===
    "Zed's membership with Beta has been reinstated." &&
    resolveReviewDecisionToast({ origin: null, decision: "accepted", decider: "agency", person: "Zed", agency: "Beta", hadMembership: false }) ===
      "Review request approved. Zed is now a member of Beta." &&
    resolveReviewDecisionToast({ origin: null, decision: "declined", decider: "agency", person: "Zed", agency: "Beta" }) ===
      "Review request rejected. The requester has been notified.",
  "unknown origins keep legacy fallback copy",
);
// Shared lifecycle toast copy (central-source sweep): request +
// submitted consts verbatim; offer-rejects qualify by artifact;
// offers share the await-response shape with the counterparty name.
assert(
  REQUEST_SUBMITTED_TOAST === "Your request has been submitted." &&
    REACTIVATION_REQUESTED_TOAST === "Reactivation requested. Awaiting the agency's response.",
  "shared toast consts verbatim",
);
assert(
  resolveSeekerReactivationRejectToast("expired-invitation") === "Invitation reactivation rejected." &&
    resolveSeekerReactivationRejectToast("expired-application") === "Application reactivation rejected.",
  "offer rejects qualify by artifact, never bare",
);
assert(
  resolveReactivationOfferedToast("invitation") === "Reactivation offered. Awaiting the invitee's response." &&
    resolveReactivationOfferedToast("application") === "Reactivation offered. Awaiting the applicant's response.",
  "offers share the await-response shape per counterparty",
);

if (failures > 0) {
  console.error(`\n${failures} assertion(s) failed`);
  process.exit(1);
}
console.log("\nAll queue tier-2 label checks passed.");
