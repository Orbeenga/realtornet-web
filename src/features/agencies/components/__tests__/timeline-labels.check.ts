/**
 * Timeline label regression check (F2, U-017 extension; verb rule U-053;
 * two-word artifact addendum): lifecycle verbs carry their artifact
 * qualifier (Application submitted/expired/approved, Invitation sent/
 * expired/accepted). Join_request rows carrying reapplied_from_request_id
 * render "Application reapplied"; agency decisions render Application
 * approved (+ origin stem); restoration renders Reinstated; machine
 * closures render Invitation/Application/Appeal/Review/Rejoin/Membership auto-closed;
 * reactivation rows
 * qualify by artifact outside parent tabs (Invitation vs Application
 * reactivation offered/requested/accepted/rejected, Invitation vs
 * Application reactivated) and render bare under a scope; offered
 * vs requested follows the row's author_role (agency offers, everyone
 * else requests); legacy machine reasons
 * never render as messages. All other shapes keep canonical labels.
 *
 * Run: pnpm exec tsx src/features/agencies/components/__tests__/timeline-labels.check.ts
 */
import {
  resolveAgencyHref,
  resolveHistoryReasonText,
  resolvePersonProfileHref,
  resolveTimelineHeaderStatus,
  resolveTimelineLabel,
} from "../MembershipHistoryList";
import {
  annotateApprovalOrigins,
  annotateInvitationAcceptContext,
  resolveApprovalOrigin,
} from "../membershipHistory";
import { isLegacyMachineReason } from "@/lib/membership-lifecycle-messages";
import { offerEventFor } from "@/lib/request-qualifier-vocabulary";
import type { MembershipTimelineEntry } from "@/types";

let failures = 0;

function assert(condition: boolean, message: string) {
  if (!condition) {
    failures++;
    console.error(`FAIL: ${message}`);
  } else {
    console.log(`ok: ${message}`);
  }
}

function entry(partial: Record<string, unknown>): MembershipTimelineEntry {
  return {
    timestamp: "2026-09-12T10:00:00Z",
    ...partial,
  } as unknown as MembershipTimelineEntry;
}

assert(
  resolveTimelineLabel(entry({ source_type: "join_request" })) === "Application submitted",
  "first submission reads Application submitted",
);
assert(
  resolveTimelineLabel(entry({ source_type: "join_request", reapplied_from_request_id: null })) ===
    "Application submitted",
  "explicit null reapplied marker reads Application submitted",
);
assert(
  resolveTimelineLabel(entry({ source_type: "join_request", reapplied_from_request_id: 12 })) ===
    "Application reapplied",
  "reapply submission renders Application reapplied",
);
assert(
  resolveTimelineLabel(entry({ source_type: "join_request", reapplication_message: "Back soon" })) ===
    "Application reapplied",
  "message-marked reapply without lineage renders Application reapplied",
);
assert(
  resolveTimelineLabel(entry({ source_type: "join_request", action: "cancelled" })) === "Cancelled",
  "decision actions keep their mapped labels",
);
assert(
  resolveTimelineLabel(entry({ source_type: "review_request" })) === "Review requested",
  "review_request shape unchanged",
);
assert(
  resolveTimelineLabel(entry({ source_type: "review_request", join_request_id: 9 })) ===
    "Reconsideration requested",
  "linked appeal renders Reconsideration requested in every tab",
);
assert(
  resolveTimelineLabel(entry({ source_type: "audit_event" })) === "Event",
  "unknown shape still falls back to Event",
);

// U-053 verb rule: agency-decides renders Application approved (+ stem), never Accepted.
assert(
  resolveTimelineLabel(entry({ source_type: "audit_event", action: "joined" })) === "Application approved",
  "origin-less joined renders Application approved (fresh default)",
);
assert(
  resolveTimelineLabel(entry({ source_type: "audit_event", action: "approved" })) === "Application approved",
  "origin-less approved renders Application approved",
);
assert(
  resolveTimelineLabel(
    entry({ source_type: "audit_event", action: "joined", approvalOrigin: "reapplication" }),
  ) === "Reapplication approved",
  "reapply origin renders Reapplication approved",
);
assert(
  resolveTimelineLabel(
    entry({ source_type: "audit_event", action: "joined", approvalOrigin: "reactivation" }),
  ) === "Application reactivation approved",
  "reactivation origin renders Application reactivation approved",
);
assert(
  resolveTimelineLabel(
    entry({ source_type: "audit_event", action: "approved", approvalOrigin: "reconsideration" }),
  ) === "Reconsideration approved",
  "reconsideration origin renders Reconsideration approved",
);
assert(
  resolveTimelineLabel(
    entry({ source_type: "audit_event", action: "joined", invitation_id: 7 }),
  ) === "Invitation accepted",
  "invitation origin renders Invitation accepted",
);
assert(
  resolveTimelineLabel(entry({ source_type: "audit_event", action: "reinstated" })) ===
    "Reinstated",
  "restoration still renders Reinstated",
);
assert(
  resolveTimelineLabel(entry({ source_type: "audit_event", action: "reinstated", prior_role: null })) ===
    "Membership created",
  "fresh-member restoration reads Membership created",
);
assert(
  resolveTimelineLabel(entry({ source_type: "audit_event", action: "reinstated", prior_role: "revoked" })) ===
    "Reinstated",
  "prior role keeps legacy Reinstated",
);

// Origin derivation: U-051 split order on the anchor, reconsideration via
// own-id review linkage (C2).
const DECIDED = "2026-11-10T12:00:00Z";
function row(partial: Record<string, unknown>) {
  return {
    join_request_id: 41,
    user_id: 9,
    agency_id: 3,
    decided_at: DECIDED,
    ...partial,
  };
}
function histEntry(partial: Record<string, unknown>): MembershipTimelineEntry {
  return entry({ timestamp: DECIDED, user_id: 9, agency_id: 3, ...partial });
}
assert(
  resolveApprovalOrigin(row({ reactivation_requested_by: 9, reapplied_from_request_id: 40 }), []) ===
    "reactivation",
  "origin: reactivation_requested_by wins the split",
);
assert(
  resolveApprovalOrigin(row({ reapplied_from_request_id: 40 }), []) === "reapplication",
  "origin: reapplied_from_request_id resolves reapplication",
);
assert(
  resolveApprovalOrigin(row({}), [
    histEntry({ source_type: "review_request", join_request_id: 41 }),
  ]) === "reconsideration",
  "origin: own-id review linkage resolves reconsideration",
);
assert(
  resolveApprovalOrigin(row({ join_request_id: 42 }), [
    histEntry({ source_type: "review_request", join_request_id: 41 }),
  ]) === null,
  "origin: declined-then-fresh sibling linkage correctly misses",
);
assert(
  resolveApprovalOrigin(row({}), []) === null,
  "origin: fresh row resolves null (bare verb)",
);
assert(resolveApprovalOrigin(null, []) === null, "origin: missing anchor resolves null");

// Annotator: joined/approved entries gain origin; invitation entries skip;
// other actions pass through untouched (same refs).
const joinedEntry = histEntry({ source_type: "audit_event", action: "joined" });
const revokedEntry = histEntry({ source_type: "audit_event", action: "revoked" });
const annotated = annotateApprovalOrigins(
  [joinedEntry, revokedEntry],
  [row({ reapplied_from_request_id: 40 })],
  [],
);
assert(
  (annotated[0] as { approvalOrigin?: string }).approvalOrigin === "reapplication",
  "annotator tags joined entries",
);
assert(annotated[1] === revokedEntry, "annotator passes other actions through untouched");
const invitedAnnotated = annotateApprovalOrigins(
  [histEntry({ source_type: "audit_event", action: "joined", invitation_id: 7 })],
  [row({ reapplied_from_request_id: 40 })],
  [],
);
assert(
  !("approvalOrigin" in invitedAnnotated[0]),
  "annotator skips invitation-linked entries",
);

// Legacy machine reasons never render as messages (backstop for pre-fix rows).
assert(
  isLegacyMachineReason("Agency reapply approved"),
  "suppress: Agency reapply approved",
);
assert(
  isLegacyMachineReason("Agency invitation accepted"),
  "suppress: Agency invitation accepted",
);
assert(
  isLegacyMachineReason("Reactivation rejected by applicant"),
  "suppress: retired reactivation-reject client default",
);
assert(
  !isLegacyMachineReason("Welcome aboard — see you Monday"),
  "suppress: person text passes through",
);
assert(!isLegacyMachineReason(null), "suppress: null passes through");
assert(!isLegacyMachineReason(""), "suppress: empty passes through");
assert(
  !isLegacyMachineReason("agency reapply approved"),
  "suppress: matching is exact (case-sensitive)",
);

// Invitation lifecycle actions render through the generic verb mapping —
// the Withdrawn-tab column timeline and decision rows depend on these.
assert(
  resolveTimelineLabel(entry({ source_type: "audit_event", action: "sent" })) === "Invitation sent",
  "invitation sent renders Invitation sent",
);
assert(
  resolveTimelineLabel(entry({ source_type: "audit_event", action: "invited" })) === "Invitation sent",
  "backend invited audits read identically to their sent twin",
);
assert(
  resolveTimelineLabel(entry({ source_type: "audit_event", action: "withdrawn" })) === "Withdrawn",
  "invitation withdrawn renders Withdrawn",
);
assert(
  resolveTimelineLabel(entry({ source_type: "audit_event", action: "expired" })) === "Application expired",
  "expired without invitation context renders Application expired",
);
assert(
  resolveTimelineLabel(entry({ source_type: "audit_event", action: "expired", invitation_id: 7 })) ===
    "Invitation expired",
  "expired with invitation context renders Invitation expired",
);
assert(
  resolveTimelineLabel(entry({ source_type: "audit_event", action: "interest_expressed" })) ===
    "Interest expressed",
  "interest expressed renders Interest expressed",
);
assert(
  resolveTimelineLabel(entry({ source_type: "audit_event", action: "reactivation_requested" })) ===
    "Application reactivation requested",
  "request without invitation context renders Application reactivation requested",
);
assert(
  resolveTimelineLabel(entry({ source_type: "audit_event", action: "reactivation_requested", invitation_id: 9 })) ===
    "Invitation reactivation requested",
  "request with invitation context renders Invitation reactivation requested",
);
assert(
  offerEventFor("expired-application") === "Application reactivation offered" &&
    offerEventFor("expired-invitation") === "Invitation reactivation offered",
  "offered events compose qualifier plus offered",
);
assert(
  resolveTimelineLabel(
    entry({ source_type: "audit_event", action: "reactivation_requested", invitation_id: 9, author_role: "agency" }),
  ) === "Invitation reactivation offered",
  "agency-authored invitation row renders Invitation reactivation offered",
);
assert(
  resolveTimelineLabel(
    entry({ source_type: "audit_event", action: "reactivation_requested", author_role: "agency" }),
  ) === "Application reactivation offered",
  "agency-authored application row renders Application reactivation offered",
);
assert(
  resolveTimelineLabel(
    entry({ source_type: "audit_event", action: "reactivation_requested", invitation_id: 9, author_role: "seeker" }),
  ) === "Invitation reactivation requested",
  "seeker-authored row keeps Invitation reactivation requested",
);
assert(
  resolveTimelineLabel(entry({ source_type: "audit_event", action: "reactivation_accepted" })) ===
    "Application reactivation accepted",
  "accept row without invitation context renders Application reactivation accepted",
);
assert(
  resolveTimelineLabel(entry({ source_type: "audit_event", action: "reactivation_accepted", invitation_id: 9 })) ===
    "Invitation reactivation accepted",
  "accept row with invitation context renders Invitation reactivation accepted",
);
assert(
  resolveTimelineLabel(entry({ source_type: "audit_event", action: "reactivation_rejected" })) ===
    "Application reactivation rejected",
  "declined interest without invitation context renders Application reactivation rejected",
);
assert(
  resolveTimelineLabel(entry({ source_type: "audit_event", action: "reactivation_rejected", invitation_id: 9 })) ===
    "Invitation reactivation rejected",
  "declined interest with invitation context renders Invitation reactivation rejected",
);
assert(
  resolveTimelineLabel(entry({ source_type: "audit_event", action: "reactivated" })) ===
    "Application reactivated",
  "reactivated without invitation context renders Application reactivated",
);
assert(
  resolveTimelineLabel(entry({ source_type: "audit_event", action: "reactivated", invitation_id: 9 })) ===
    "Invitation reactivated",
  "reactivated with invitation context renders Invitation reactivated",
);
assert(
  resolveTimelineLabel(entry({ source_type: "audit_event", action: "reapplied" })) ===
    "Application reapplied",
  "reapplied renders Application reapplied",
);
assert(
  resolveTimelineLabel(entry({ source_type: "audit_event", action: "reactivated", reason: "Trying again" })) ===
    "Application reapplied",
  "legacy reapply audit (non-constant reason) renders Application reapplied",
);
assert(
  resolveTimelineLabel(
    entry({
      source_type: "audit_event",
      action: "reactivated",
      reason: "Agency owner reactivated invitation",
      invitation_id: 9,
    }),
  ) === "Invitation reactivated",
  "legacy invitation undo (retired withdrawn-path writer) reads Invitation reactivated, never an offer",
);
assert(
  resolveTimelineLabel(
    entry({
      source_type: "audit_event",
      action: "reactivated",
      reason: "Agency owner reactivated invitation",
      invitation_id: 9,
    }),
    "invitation",
  ) === "Reactivated",
  "scoped legacy invitation undo renders bare Reactivated",
);
assert(
  resolveTimelineLabel(
    entry({
      source_type: "audit_event",
      action: "reactivated",
      reason: "Agency owner reactivated invitation",
    }),
  ) === "Invitation reactivated",
  "unstamped invitation undo (frozen constant, no invitation_id) reads Invitation reactivated, never reapplied",
);
assert(
  resolveTimelineLabel(
    entry({
      source_type: "audit_event",
      action: "reactivated",
      reason: "Agency owner reactivated invitation",
    }),
    "invitation",
  ) === "Reactivated",
  "scoped unstamped invitation undo renders bare Reactivated",
);
assert(
  resolveTimelineLabel(entry({ source_type: "audit_event", action: "reactivated", reason: "Applicant accepted reactivation of expired join request" })) ===
    "Application reactivated",
  "genuine reactivation audit (constant reason) still renders Application reactivated",
);
assert(
  resolveTimelineLabel(entry({ source_type: "audit_event", action: "reactivated", reason: "Saater Apine accepted reactivation of expired application" })) ===
    "Application reactivated",
  "composer-era acceptance (named reason) renders Application reactivated, never reapplied",
);
// Header status (U-019): live standing only, never the newest
// event's label. Headers without standing render no status line.
assert(
  resolveTimelineHeaderStatus("Active member") === "Active member",
  "explicit standing passes through to the header",
);
assert(
  resolveTimelineHeaderStatus(undefined) === "" && resolveTimelineHeaderStatus(null) === "",
  "missing standing renders empty, never a history-derived label",
);
assert(
  resolveTimelineLabel(entry({ source_type: "audit_event", action: "rejected" })) === "Application rejected",
  "join-side rejected audit reads Application rejected",
);
assert(
  resolveTimelineLabel(entry({ source_type: "audit_event", action: "rejected", invitation_id: 9 })) === "Invitation rejected",
  "invitation-side rejected audit reads Invitation rejected",
);
assert(
  resolveTimelineLabel(entry({ source_type: "audit_event", action: "applied" })) === "Applied",
  "subsequent application renders Applied",
);

// Header link targets (Rule 20): one resolver per entity. Missing ids
// yield nothing (plain or mailto name), never a broken link.
assert(resolveAgencyHref(467) === "/agencies/467", "agency id resolves its page");
assert(resolveAgencyHref(null) === undefined, "missing agency id yields no link");
assert(resolvePersonProfileHref(11) === "/agents/11", "profile id resolves its page");
assert(resolvePersonProfileHref(undefined) === undefined, "missing profile yields no link");
assert(
  resolveTimelineLabel(
    entry({ source_type: "audit_event", action: "joined", invitation_id: 9, user_id: 7, actor_id: 2 }),
  ) === "Restored",
  "queue-accepted interest renders Restored",
);
assert(
  resolveTimelineLabel(
    entry({ source_type: "audit_event", action: "joined", invitation_id: 9, user_id: 7, actor_id: 7 }),
  ) === "Invitation accepted",
  "self-accepted invitation stays Invitation accepted",
);
assert(
  resolveTimelineLabel(entry({ source_type: "audit_event", action: "joined", invitation_id: 9 })) ===
    "Invitation accepted",
  "unknown actor falls through to Invitation accepted",
);
// Machine closures (U-055): close actions carrying the multipath
// marker render auto-closed, qualified by artifact — invitation
// closes withdraw, application closes reject or decline. Human
// closes keep their canonical labels.
assert(
  resolveTimelineLabel(entry({ source_type: "audit_event", action: "withdrawn", reason: "SYS_CLOSE:INVITE_ACCEPT" })) ===
    "Invitation auto-closed",
  "coded invitation close renders Invitation auto-closed",
);
assert(
  resolveTimelineLabel(entry({ source_type: "audit_event", action: "withdrawn", reason: "Auto-closed: membership resolved through another path." })) ===
    "Invitation auto-closed",
  "prose invitation close renders Invitation auto-closed",
);
assert(
  resolveTimelineLabel(entry({ source_type: "audit_event", action: "rejected", reason: "SYS_CLOSE:JOIN_APPROVE" })) ===
    "Application auto-closed",
  "coded application close renders Application auto-closed",
);
assert(
  resolveTimelineLabel(entry({ source_type: "audit_event", action: "declined", reason: "SYS_CLOSE:JOIN_APPROVE" })) ===
    "Declined",
  "bare declined renders the generic verb (no such audit action exists)",
);
assert(
  resolveTimelineLabel(entry({ source_type: "audit_event", action: "reactivation_rejected", invitation_id: 9, reason: "SYS_CLOSE:INVITE_ACCEPT" })) ===
    "Invitation auto-closed",
  "coded invitation reactivation decline renders Invitation auto-closed",
);
assert(
  resolveTimelineLabel(entry({ source_type: "audit_event", action: "reactivation_rejected", reason: "SYS_CLOSE:JOIN_APPROVE" })) ===
    "Application auto-closed",
  "coded join reactivation decline renders Application auto-closed",
);
assert(
  resolveTimelineLabel(entry({ source_type: "audit_event", action: "review_declined", reason: "SYS_CLOSE:BLOCK", closeWording: "appeal" })) ===
    "Appeal auto-closed",
  "suspended appeal close renders Appeal auto-closed",
);
assert(
  resolveTimelineLabel(entry({ source_type: "audit_event", action: "review_declined", reason: "SYS_CLOSE:BLOCK", closeWording: "review" })) ===
    "Review auto-closed",
  "revoked appeal close renders Review auto-closed",
);
assert(
  resolveTimelineLabel(entry({ source_type: "audit_event", action: "review_declined", reason: "SYS_CLOSE:BLOCK", closeWording: "rejoin" })) ===
    "Rejoin auto-closed",
  "left appeal close renders Rejoin auto-closed",
);
assert(
  resolveTimelineLabel(entry({ source_type: "audit_event", action: "review_declined", reason: "SYS_CLOSE:BLOCK", closeWording: "membership" })) ===
    "Membership auto-closed",
  "blocked appeal close keeps terminal Membership auto-closed",
);
assert(
  resolveTimelineLabel(entry({ source_type: "audit_event", action: "review_declined", reason: "SYS_CLOSE:JOIN_APPROVE" })) ===
    "Application auto-closed",
  "unannotated review close defaults to Application auto-closed",
);
assert(
  resolveTimelineLabel(entry({ source_type: "audit_event", action: "withdrawn", reason: "Agency withdrew the invitation" })) ===
    "Withdrawn",
  "human withdraw keeps Withdrawn",
);
assert(
  resolveTimelineLabel(entry({ source_type: "audit_event", action: "rejected", reason: "No fit" })) ===
    "Application rejected",
  "human rejection reads Application rejected (full qualifier, Settlement Invariant)",
);
// Reactivation accepted (staging findings a/c): an accept landing
// strictly after its invitation's reactivation request is named for
// the reactivation it resolves — whoever acted. Three words: two
// reactivation lifecycles share History, so the bare form is
// ambiguous outside its parent tab. Annotated upstream.
assert(
  resolveTimelineLabel(entry({ source_type: "audit_event", action: "joined", invitation_id: 9, reactivationAccepted: true })) ===
    "Invitation reactivation accepted",
  "accept after a reactivation request renders Invitation reactivation accepted",
);
assert(
  resolveTimelineLabel(entry({ source_type: "audit_event", action: "joined", invitation_id: 9, user_id: 7, actor_id: 2, reactivationAccepted: true })) ===
    "Invitation reactivation accepted",
  "reactivation naming beats the queue-accept Restored branch",
);
assert(
  resolveTimelineLabel(entry({ source_type: "audit_event", action: "approved", invitation_id: 9, reactivationAccepted: true })) ===
    "Invitation reactivation accepted",
  "approved-action accepts share the reactivation naming",
);
// Ambient label scope: reactivation rows render bare inside their
// parent tab and artifact-qualified outside it. Omitted scope means
// mixed (unknown surfaces stay unambiguous); every other label is
// scope-independent.
assert(
  resolveTimelineLabel(entry({ source_type: "audit_event", action: "reactivation_requested", invitation_id: 9 }), "invitation") ===
    "Reactivation requested",
  "scoped invitation request renders bare",
);
assert(
  resolveTimelineLabel(entry({ source_type: "audit_event", action: "reactivation_requested" }), "application") ===
    "Reactivation requested",
  "scoped application request renders bare",
);
assert(
  resolveTimelineLabel(
    entry({ source_type: "audit_event", action: "reactivation_requested", invitation_id: 9, author_role: "agency" }),
    "invitation",
  ) === "Reactivation offered",
  "scoped agency-authored invitation renders bare Reactivation offered",
);
assert(
  resolveTimelineLabel(
    entry({ source_type: "audit_event", action: "reactivation_requested", author_role: "agency" }),
    "application",
  ) === "Reactivation offered",
  "scoped agency-authored application renders bare Reactivation offered",
);
assert(
  resolveTimelineLabel(entry({ source_type: "audit_event", action: "reactivation_accepted", invitation_id: 9 }), "invitation") ===
    "Reactivation accepted",
  "scoped invitation accept renders bare",
);
assert(
  resolveTimelineLabel(entry({ source_type: "audit_event", action: "joined", invitation_id: 9, reactivationAccepted: true }), "invitation") ===
    "Reactivation accepted",
  "scoped annotated accept renders bare",
);
assert(
  resolveTimelineLabel(entry({ source_type: "audit_event", action: "reactivation_requested", invitation_id: 9 }), null) ===
    "Invitation reactivation requested",
  "explicit null scope qualifies like omitted scope",
);
assert(
  resolveTimelineLabel(entry({ source_type: "audit_event", action: "joined" }), "invitation") === "Application approved" &&
    resolveTimelineLabel(entry({ source_type: "audit_event", action: "expired", invitation_id: 7 }), "application") === "Invitation expired",
  "non-reactivation labels ignore scope",
);
assert(
  resolveTimelineLabel(entry({ source_type: "audit_event", action: "reactivation_rejected", invitation_id: 9 }), "invitation") ===
    "Reactivation rejected",
  "scoped declined interest renders bare",
);
assert(
  resolveTimelineLabel(entry({ source_type: "audit_event", action: "reapplied" }), "application") === "Reapplied" &&
    resolveTimelineLabel(entry({ source_type: "audit_event", action: "reactivated", reason: "Trying again" }), "application") === "Reapplied" &&
    resolveTimelineLabel(entry({ source_type: "audit_event", action: "reactivated" }), "application") === "Reactivated",
  "scoped reapply rows read bare Reapplied, genuine reactivation stays bare Reactivated",
);
assert(
  resolveTimelineLabel(entry({ source_type: "audit_event", action: "reactivated", invitation_id: 9 }), "invitation") ===
    "Reactivated",
  "scoped reactivated renders bare",
);
// History reason lines: markers map on close entries only; the same
// marker on human request rows suppresses (never merged); legacy
// suppresses; persons render raw.
const reasonFeed = [
  entry({ source_type: "audit_event", action: "withdrawn", reason: "SYS_CLOSE:INVITE_ACCEPT" }),
];
assert(
  resolveHistoryReasonText(reasonFeed[0] as MembershipTimelineEntry, reasonFeed as MembershipTimelineEntry[]) ===
    "Membership resolved through accepted invitation",
  "marker on a close entry maps to the resolving path",
);
assert(
  resolveHistoryReasonText(
    entry({ source_type: "review_request", action: "review_requested", reason: "SYS_CLOSE:JOIN_APPROVE" }),
    [],
  ) === null,
  "marker on a human request row suppresses",
);
assert(
  resolveHistoryReasonText(entry({ source_type: "audit_event", action: "joined", reason: "SYS_CLOSE:JOIN_APPROVE" }), []) ===
    null,
  "marker on a non-close audit row suppresses",
);
assert(
  resolveHistoryReasonText(entry({ source_type: "audit_event", action: "withdrawn", reason: "Agency withdrew" }), []) ===
    "Agency withdrew",
  "person reasons render raw",
);
assert(
  resolveHistoryReasonText(entry({ source_type: "audit_event", action: "withdrawn", reason: "Agency invitation accepted" }), []) ===
    null,
  "legacy machine reasons suppress",
);
assert(
  resolveHistoryReasonText(entry({ source_type: "audit_event", action: "withdrawn" }), []) === null,
  "missing reason suppresses",
);
// Linked-appeal decision notes (Settlement Invariant): the note leaves
// the request row only where a matching joined row carries it; older
// and unmatched notes stay, labelled Agency note.
const appealRow = (partial: Record<string, unknown>) =>
  entry({
    source_type: "review_request",
    timestamp: "2026-12-11T10:00:00Z",
    agency_id: 42,
    user_id: 7,
    id: 900,
    join_request_id: 500,
    review_message: "Please reconsider.",
    ...partial,
  });
const joinedRow = (partial: Record<string, unknown>) =>
  entry({
    source_type: "audit_event",
    action: "joined",
    timestamp: "2026-12-14T10:00:00Z",
    agency_id: 42,
    user_id: 7,
    ...partial,
  });
assert(
  resolveHistoryReasonText(appealRow({ reason: "Welcome to Apine Real Estate!" }), [
    appealRow({ reason: "Welcome to Apine Real Estate!" }),
    joinedRow({ reason: "Welcome to Apine Real Estate!" }),
  ]) === null,
  "appeal note suppresses where the matching joined row carries it",
);
assert(
  resolveHistoryReasonText(appealRow({ reason: "Welcome to Apine Real Estate!" }), [
    appealRow({ reason: "Welcome to Apine Real Estate!" }),
  ]) === "Agency note: Welcome to Apine Real Estate!",
  "appeal note without a decision row stays, labelled Agency note",
);
assert(
  resolveHistoryReasonText(appealRow({ reason: "First decision note." }), [
    appealRow({ reason: "First decision note." }),
    joinedRow({ reason: "Later approval note.", timestamp: "2026-12-20T10:00:00Z" }),
  ]) === "Agency note: First decision note.",
  "non-matching later joined row does not swallow the appeal note",
);
assert(
  resolveHistoryReasonText(appealRow({ reason: "Welcome back!", join_request_id: null }), [
    appealRow({ reason: "Welcome back!", join_request_id: null }),
    joinedRow({ action: "reinstated", reason: "Welcome back!", timestamp: "2026-12-14T10:00:00Z" }),
  ]) === null,
  "unlinked note suppresses where its reinstated row carries it",
);
const named = (reason: string) =>
  entry({
    source_type: "audit_event",
    action: "withdrawn",
    reason,
    user_display_name: "Saater Apine",
    agency_name: "Apine Real Estate",
  });
assert(
  resolveHistoryReasonText(named("User expressed interest in withdrawn invitation"), []) ===
    "Saater Apine expressed interest in withdrawn invitation" &&
    resolveHistoryReasonText(named("User requested reactivation of expired invitation"), []) ===
      "Saater Apine requested reactivation of expired invitation",
  "stored User reasons resolve to the row person",
);
assert(
  resolveHistoryReasonText(named("Agency withdrew the invitation"), []) ===
    "Apine Real Estate withdrew the invitation" &&
    resolveHistoryReasonText(named("Agency owner reactivated invitation"), []) ===
      "Apine Real Estate reactivated the invitation" &&
    resolveHistoryReasonText(named("Agency offered reactivation of expired invitation"), []) ===
      "Apine Real Estate offered reactivation of expired invitation",
  "stored Agency reasons resolve to the row agency",
);
assert(
  resolveHistoryReasonText(named("Agency requested reactivation of expired invitation"), []) ===
    "Apine Real Estate offered reactivation of expired invitation",
  "pre-dispatch requested reason normalizes to the locked offer verb",
);
assert(
  resolveHistoryReasonText(named("Applicant accepted reactivation of expired join request"), []) ===
    "Saater Apine accepted reactivation of expired application" &&
    resolveHistoryReasonText(named("Agency owner offered reactivation of expired join request"), []) ===
      "Apine Real Estate offered reactivation of expired application",
  "stored join-side reasons resolve with application vocabulary",
);
assert(
  resolveHistoryReasonText(
    entry({ source_type: "audit_event", action: "withdrawn", reason: "Agency withdrew the invitation" }),
    [],
  ) === "Agency withdrew the invitation" &&
    resolveHistoryReasonText(
      entry({
        source_type: "audit_event",
        action: "withdrawn",
        reason: "User expressed interest in withdrawn invitation",
        user_display_name: " ",
      }),
      [],
    ) === "User expressed interest in withdrawn invitation" &&
    resolveHistoryReasonText(named("Some future machine string"), []) === "Some future machine string",
  "missing or blank names and unknown strings fall back to verbatim",
);
// Transition-state Rejected rule: an admitted invitation's rejection
// decision row renders its human reason verbatim on the rich-tier card.
assert(
  resolveHistoryReasonText(
    entry({
      source_type: "audit_event",
      action: "reactivation_rejected",
      invitation_id: 9,
      reason: "We are full right now",
    }),
    [],
  ) === "We are full right now",
  "human reactivation rejection reason renders verbatim on Rejected cards",
);
// Native decline admission: a noted invitee decline renders its human
// reason verbatim on the Rejected card (same pipeline as transition
// rejections — every rejection records with its reason).
assert(
  resolveHistoryReasonText(
    entry({
      source_type: "audit_event",
      action: "rejected",
      invitation_id: 94,
      reason: "Timing is bad",
    }),
    [],
  ) === "Timing is bad",
  "human native decline reason renders verbatim on Rejected cards",
);

// Invitation-accept context fallback: bare legacy accepts (no
// invitation_id) in a proven invitation-only pair take the invitation
// arm; multipath and join-only pairs keep the default.
assert(
  resolveTimelineLabel(
    entry({ source_type: "audit_event", action: "joined", invitationContext: true }),
  ) === "Invitation accepted",
  "flagged legacy accept renders Invitation accepted",
);
assert(
  resolveTimelineLabel(
    entry({
      source_type: "audit_event",
      action: "joined",
      invitationContext: true,
      user_id: 7,
      actor_id: 2,
    }),
  ) === "Restored",
  "flagged queue-accept keeps the Restored rule",
);
assert(
  resolveTimelineLabel(entry({ source_type: "audit_event", action: "joined" })) ===
    "Application approved",
  "unflagged bare accept keeps the Application approved default",
);
const bareAccept = histEntry({ source_type: "audit_event", action: "joined" });
const inviteProof = histEntry({ source_type: "audit_event", action: "invited", invitation_id: 7 });
const joinProof = histEntry({ source_type: "join_request" });
const flagged = annotateInvitationAcceptContext([bareAccept, inviteProof]);
assert(
  flagged[0] === bareAccept && flagged[1] === inviteProof,
  "invite signal without an accepted-invitation anchor stays quiet (tightened rule)",
);
assert(
  annotateInvitationAcceptContext([bareAccept])[0] === bareAccept,
  "feeds without invitation lifecycle pass through untouched",
);
assert(
  annotateInvitationAcceptContext([bareAccept, inviteProof, joinProof])[0] === bareAccept,
  "multipath pairs stay unflagged (genuinely ambiguous)",
);
// Item 1 tightened rule: the legacy Naomi shape — invited + bare joined,
// zero stamps, zero join rows — is genuine ambiguity (invite signal, no
// Rule B proof), so it now stays quiet; a matching accepted-invitation
// anchor (Rule B) is the only proof that flags it.
const naomiInvited = histEntry({ source_type: "audit_event", action: "invited", timestamp: "2026-06-26T10:00:00Z" });
const naomiJoined = histEntry({ source_type: "audit_event", action: "joined", timestamp: "2026-06-27T10:00:00Z" });
assert(
  annotateInvitationAcceptContext([naomiInvited, naomiJoined])[1] === naomiJoined,
  "unstamped invited-then-joined without an anchor stays quiet (ambiguous)",
);
assert(
  annotateInvitationAcceptContext([naomiInvited, naomiJoined, joinProof])[1] === naomiJoined,
  "invite signal plus join rows stays unflagged (ambiguous)",
);
assert(
  (
    annotateInvitationAcceptContext([naomiInvited, naomiJoined], {
      invitations: [
        {
          invitation_id: 77,
          agency_id: 3,
          invited_user_id: 9,
          created_at: "2026-06-20T10:00:00Z",
          accepted_at: "2026-06-27T10:00:00Z",
        },
      ],
      joinRows: [],
    })[1] as { invitationContext?: boolean }
  ).invitationContext === true,
  "Rule B accepted-invitation anchor proves and flags a bare legacy accept",
);

// Live invite-audit machine reason suppresses (it restates the label).
assert(
  resolveHistoryReasonText(
    entry({ source_type: "audit_event", action: "invited", reason: "Agency invitation sent" }),
    [],
  ) === null,
  "agency invitation sent reason suppresses under Invitation sent",
);

if (failures > 0) {
  console.error(`${failures} assertion(s) failed`);
  process.exit(1);
}

console.log("timeline-labels check passed");
