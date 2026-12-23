/**
 * Request-qualifier vocabulary lives HERE ONLY (one table — the U-051
 * successor). Every request the platform names — Pending badges,
 * Review Requests queue rows, History origin/close labels, ambient
 * subjects — reads its qualifier from this table, never a local
 * string. Mapping is by the request the person made (origin state),
 * never by live membership standing, so the same event reads the
 * same in History, Review Requests, Pending, and either party's
 * tabs. Blocked is deliberately absent: it is terminal-only
 * ("Membership blocked") and generates no request. Unknown/legacy
 * rows fall back to LEGACY_UNKNOWN_* (conforming rows always
 * resolve). Outcome verbs follow U-053 (agency decides → approved,
 * seeker agrees → accepted, restoration → reinstated); both Expired
 * rows are direction-aware because reactivation has two deciders.
 */

import { formatMembershipDate } from "./membership-dates";

export type RequestOrigin =
  | "suspended"
  | "revoked"
  | "left"
  | "inactive"
  | "rejected"
  | "cancelled"
  | "expired-application"
  | "expired-invitation"
  | "withdrawn";

export type QualifierDecider = "agency" | "seeker";

export type QualifierOutcome = "approved" | "accepted" | "reinstated";

export interface RequestQualifierEntry {
  qualifier: string;
  requestVerb: "requested" | "expressed" | "submitted";
  agencyDecides: QualifierOutcome;
  seekerAgrees: QualifierOutcome | null;
}

export const REQUEST_QUALIFIERS: Record<RequestOrigin, RequestQualifierEntry> = {
  suspended: { qualifier: "Appeal", requestVerb: "requested", agencyDecides: "reinstated", seekerAgrees: null },
  revoked: { qualifier: "Review", requestVerb: "requested", agencyDecides: "reinstated", seekerAgrees: null },
  left: { qualifier: "Rejoin", requestVerb: "requested", agencyDecides: "approved", seekerAgrees: null },
  inactive: { qualifier: "Review", requestVerb: "requested", agencyDecides: "reinstated", seekerAgrees: null },
  rejected: { qualifier: "Reconsideration", requestVerb: "requested", agencyDecides: "approved", seekerAgrees: null },
  cancelled: { qualifier: "Reapplication", requestVerb: "submitted", agencyDecides: "approved", seekerAgrees: null },
  "expired-application": { qualifier: "Application reactivation", requestVerb: "requested", agencyDecides: "approved", seekerAgrees: "accepted" },
  "expired-invitation": { qualifier: "Invitation reactivation", requestVerb: "requested", agencyDecides: "approved", seekerAgrees: "accepted" },
  withdrawn: { qualifier: "Interest", requestVerb: "expressed", agencyDecides: "approved", seekerAgrees: null },
};

export function qualifierFor(origin: RequestOrigin): string {
  return REQUEST_QUALIFIERS[origin].qualifier;
}

/** "{Qualifier} offered" — agency-initiated reactivation events (the
    locked offer/request rule: the agency offers, the seeker requests).
    Only expired origins ever offer. */
export function offerEventFor(origin: "expired-application" | "expired-invitation"): string {
  return `${REQUEST_QUALIFIERS[origin].qualifier} offered`;
}

/** "{Qualifier} {requested|expressed|submitted}" — queue narrative events. */
export function requestEventFor(origin: RequestOrigin): string {
  const entry = REQUEST_QUALIFIERS[origin];
  return `${entry.qualifier} ${entry.requestVerb}`;
}

/** "{Qualifier} {outcome}" — the same composition on every surface.
    Seeker deciders fall back to the agency outcome where the seeker
    can never decide (single-decider rows). */
export function composeQualifierOutcome(origin: RequestOrigin, decider: QualifierDecider): string {
  const entry = REQUEST_QUALIFIERS[origin];
  const outcome = decider === "seeker" ? (entry.seekerAgrees ?? entry.agencyDecides) : entry.agencyDecides;
  return `${entry.qualifier} ${outcome}`;
}

/** "{Qualifier} rejected" — declines read Rejected on every surface
    (R4), composed here so no caller hardcodes the pairing. The
    agency is the only request decliner; the seeker's in-tab
    reactivation reject is action chrome around the same outcome. */
export function composeQualifierDecline(origin: RequestOrigin): string {
  return `${REQUEST_QUALIFIERS[origin].qualifier} rejected`;
}

/* Queue-row origin mapping lives HERE ONLY (one mapping — the toast
   composer reads origin here, never inline). Precedence mirrors
   declineRequestKind exactly: linked review rows are
   reconsiderations; invitation rows split by origin; join legs by
   marker; membership reviews by prior standing. Unlinked generic
   appeals and unknown rows yield null (the composer falls back to
   legacy copy). */
export interface QueueRowOriginInput {
  source_type?: string | null;
  origin?: string | null;
  join_request_id?: number | null;
  reapplied_from_request_id?: number | null;
  reactivation_requested_by?: number | null;
  prior_membership_status?: string | null;
}

export function queueRowOrigin(row: QueueRowOriginInput): RequestOrigin | null {
  if (row.source_type === "review_request" && row.join_request_id != null) return "rejected";
  if (row.source_type === "invitation") {
    if (row.origin === "withdrawn_interest") return "withdrawn";
    if (row.origin === "reactivation") return "expired-invitation";
    return null;
  }
  if (row.reactivation_requested_by != null) return "expired-application";
  if (row.reapplied_from_request_id != null) return "cancelled";
  if (row.source_type === "membership_review_request") {
    if (row.prior_membership_status === "suspended") return "suspended";
    if (row.prior_membership_status === "revoked") return "revoked";
    if (row.prior_membership_status === "left") return "left";
    if (row.prior_membership_status === "inactive") return "inactive";
    return null;
  }
  return null;
}

/* Review-decision toast copy lives HERE ONLY (one composer — queue
   accept/decline success toasts, both deciders). Accepts compose
   qualifier + U-053 outcome + membership consequence; declines
   compose qualifier + rejected + notified. Unknown rows keep the
   legacy generic copy verbatim. Locked: reconsideration approval
   ("...now a member of...") and reinstatement. */
/* Shared lifecycle toast copy lives HERE ONLY (with the review
   composer above — every successToast below is a reference, never a
   retyped string). Single-use surface confirmations stay inline at
   their call sites; anything rendered twice or parameterized lives
   here. */
// Generic request-submission confirmation (join apply, reapply,
// reconsideration, membership reviews, revocation rejoin).
export const REQUEST_SUBMITTED_TOAST = "Your request has been submitted.";
// Seeker reactivation request (both artifacts await the agency).
export const REACTIVATION_REQUESTED_TOAST = "Reactivation requested. Awaiting the agency's response.";

/* Seeker offer-reject toasts (one composer): an offer refused reads
   the offer's qualifier + rejected (R4), artifact-qualified on both
   paths — never the bare "Reactivation rejected". */
export function resolveSeekerReactivationRejectToast(
  origin: "expired-invitation" | "expired-application",
): string {
  return `${composeQualifierDecline(origin)}.`;
}

/* Agency offer toasts (one composer): both artifacts await the
   counterparty's decision in Pending/Expired, so both read the
   await-response shape with the counterparty's name. */
export function resolveReactivationOfferedToast(artifact: "invitation" | "application"): string {
  const counterparty = artifact === "invitation" ? "invitee" : "applicant";
  return `Reactivation offered. Awaiting the ${counterparty}'s response.`;
}

export type ReviewToastDecision = "accepted" | "declined";

export function resolveReviewDecisionToast(input: {
  origin: RequestOrigin | null;
  decision: ReviewToastDecision;
  decider: QualifierDecider;
  person?: string;
  agency: string;
  hadMembership?: boolean;
  personIsSelf?: boolean;
}): string {
  const { origin, decision, decider, person, agency } = input;
  // personIsSelf branches never read person (second person throughout).
  if (decision === "declined") {
    if (origin == null) return "Review request rejected. The requester has been notified.";
    return `${composeQualifierDecline(origin)}. ${person} has been notified.`;
  }
  if (origin == null) {
    if (input.hadMembership === true) return `${person}'s membership with ${agency} has been reinstated.`;
    const memberLine =
      input.personIsSelf === true ? `You are now a member of ${agency}.` : `${person} is now a member of ${agency}.`;
    return `Review request approved. ${memberLine}`;
  }
  const entry = REQUEST_QUALIFIERS[origin];
  const outcome = decider === "seeker" ? (entry.seekerAgrees ?? entry.agencyDecides) : entry.agencyDecides;
  // Reinstated requires membership evidence (lead ruling): a reinstated
  // outcome for someone with no prior membership reads created, never
  // reinstated — parallel single-sentence shape, self-aware like the
  // member line. Both reinstated emissions (here and the unlinked arm)
  // gate on hadMembership identically.
  if (outcome === "reinstated" && input.hadMembership === true)
    return `${person}'s membership with ${agency} has been reinstated.`;
  if (outcome === "reinstated") {
    return input.personIsSelf === true
      ? `Your membership with ${agency} has been created.`
      : `${person}'s membership with ${agency} has been created.`;
  }
  const memberLine =
    input.personIsSelf === true ? `You are now a member of ${agency}.` : `${person} is now a member of ${agency}.`;
  return `${entry.qualifier} ${outcome}. ${memberLine}`;
}

/* Direct join-approve toast (one composer, locked wording): the
   Pending-tab approve names the new member and the agency. Owner
   surface only — third person throughout; direct approves always
   create (pending join rows have no membership yet), so no
   hadMembership arm. */
export function resolveJoinApproveToast(input: { person: string; agency: string }): string {
  return `Join request approved. ${input.person} is now a member of ${input.agency}.`;
}

/** Requester CTA labels per origin (Title Case render). Shapes follow
    the action, not the qualifier noun: suspended appeals its
    suspension, left asks to rejoin, expired rows stay scope-bare
    (their tabs disambiguate), withdrawn expresses. Cancelled is
    deliberately absent — "Apply Again" stays until the lead rules on
    the "Reapply" reframe (locked CTA, cooldown-integrated). Agency
    offer-side labels ("Reactivate Application/Invitation") live
    outside this table: the agency offers, it does not request. */
export type CtaOrigin = Exclude<RequestOrigin, "cancelled">;

export const REQUESTER_CTAS: Record<CtaOrigin, string> = {
  suspended: "Appeal suspension",
  revoked: "Request review",
  left: "Request to rejoin",
  inactive: "Request review",
  rejected: "Request reconsideration",
  "expired-application": "Request reactivation",
  "expired-invitation": "Request reactivation",
  withdrawn: "Express interest",
};

export function requesterCtaFor(origin: CtaOrigin): string {
  return REQUESTER_CTAS[origin];
}

/** Membership-review step-1 body per origin (one spec, four gates —
    the static spec cannot hold origin-varying words, so the four
    dialogs pass these as seed-dependent descriptions). Each names
    the decision and the agency; left frames no decision (self-action)
    and inactive seeks reinstatement (the unblock holding state). */
export type MembershipReviewOrigin = "revoked" | "suspended" | "left" | "inactive";

export function membershipReviewBodyFor(origin: MembershipReviewOrigin, agencyName: string): string {
  switch (origin) {
    case "revoked":
      return `Explain why the decision to revoke your membership with ${agencyName} should be reviewed. This will make your case to ${agencyName} for the review.`;
    case "suspended":
      return `Explain why the decision to suspend your membership with ${agencyName} should be reviewed. This will make your case to ${agencyName} for the appeal.`;
    case "left":
      return `Explain why you want to rejoin ${agencyName}. This will make your case to ${agencyName} for the rejoin.`;
    case "inactive":
      return `Explain why your inactive membership with ${agencyName} should be reinstated. This will make your case to ${agencyName} for the review.`;
  }
}

/** Live membership standing (tri-state — Rule 14: the membership row
    is the standing authority, never audit events). Known carries the
    served status; none means a loaded lookup found no membership;
    unknown means the row was never loaded. Tabs must resolve through
    resolveLiveStanding (which forces the loaded question) — never
    default an unloaded pair to none. */
export type LiveStanding =
  | { kind: "known"; standing: string }
  | { kind: "none" }
  | { kind: "unknown" };

export const UNKNOWN_STANDING: LiveStanding = { kind: "unknown" };

export function resolveLiveStanding(input: {
  row?: { status?: string | null } | null;
  loaded: boolean;
}): LiveStanding {
  if (!input.loaded) return { kind: "unknown" };
  if (input.row == null) return { kind: "none" };
  if (input.row.status == null) return { kind: "unknown" };
  return { kind: "known", standing: input.row.status };
}

/* Membership-path vocabulary lives HERE ONLY (one table). Every active
   member sentence that names its channel reads the fragment from this
   table, never a local string. Nouns follow the U-051 qualifier words
   (invitation, request, reapplication, reactivation, reconsideration,
   reinstatement) so the channel reads the same everywhere; the table
   owns the exact fragment so wording cannot drift per card. */
export type MembershipPath =
  | "accepted-invitation"
  | "approved-request"
  | "approved-reapplication"
  | "approved-reactivation"
  | "approved-reconsideration"
  | "reinstated";

const MEMBERSHIP_PATH_PHRASES: Record<MembershipPath, string> = {
  "accepted-invitation": "through accepted invitation",
  "approved-request": "through approved request",
  "approved-reapplication": "through approved reapplication",
  "approved-reactivation": "through approved reactivation",
  "approved-reconsideration": "through approved reconsideration",
  "reinstated": "through reinstatement",
};

/** Standing sentence per standing per viewer (second ambient line).
    Active keeps the existing member sentence verbatim; every other
    known standing names itself; unknown returns null (quiet while
    unloaded — never a guess, never none). */
/* Locked reactivation subjects (one source — same-tab resolvers and the
   cross-tab standingSuggestionFor guide share them, so Expired and
   Withdrawn can never drift apart again): agency-offered waits name the
   offer, seeker-requested waits name the request, for both expired
   applications and expired invitations. */
export const REACTIVATION_OFFER_SUBJECT = "Reactivation offer";
export const REACTIVATION_REQUEST_SUBJECT = "Your reactivation request";

/** Canonical pending-counterparty predicate: every wait-for-the-other-side
   line renders as "{subject} is pending a response from {counterparty}." —
   never alternating with "awaiting a response from" or "is waiting for". */
export function pendingResponseFrom(subject: string, counterparty: string): string {
  return `${subject} is pending a response from ${counterparty}.`;
}

/** Membership-review interim line (one composer): the standing sentence
    stays (still true), the suggestion narrates the in-flight request.
    Seeker waits on the agency; the agency holds the decision in Review
    Requests (reconsideration precedent). Artifact nouns follow the
    review/appeal/rejoin kinds. */
export type MembershipReviewArtifact = "review request" | "appeal" | "rejoin request";

export function reviewArtifactFor(origin: MembershipReviewOrigin): MembershipReviewArtifact {
  if (origin === "suspended") return "appeal";
  if (origin === "left") return "rejoin request";
  return "review request";
}

export function pendingReviewSuggestionFor(
  viewerIsApplicant: boolean,
  origin: MembershipReviewOrigin,
  agencyName: string,
  seekerName: string,
): string {
  const artifact = reviewArtifactFor(origin);
  if (viewerIsApplicant) return pendingResponseFrom(`Your ${artifact}`, agencyName);
  return `${seekerName}'s ${artifact} is pending a decision. Respond to it in Review Requests.`;
}

/** Membership-review cooldown toast (Gate 1 pre-check, mirroring the
    server 403 copy with the platform's central en-NG medium date). */
export function resolveReviewCooldownToast(unlockAt: string): string {
  return `You can request another review of this membership on ${formatMembershipDate(unlockAt)}.`;
}

/** Declined membership-review memory line (below the pending interim,
    feed-derived, both viewers). Seeker includes the server-served
    review_cooldown_unlock_at when present (never client-side math);
    agency stays date-free. */
export interface DeclinedMembershipReview {
  origin: MembershipReviewOrigin;
  unlockAt?: string | null;
}

export function declinedReviewSuggestionFor(
  viewerIsApplicant: boolean,
  agencyName: string,
  seekerName: string,
  unlockAt?: string | null,
): string {
  if (viewerIsApplicant) {
    const tail =
      unlockAt != null
        ? `You can request again on ${formatMembershipDate(unlockAt)}.`
        : "You can request again.";
    return `Your last review request was declined by ${agencyName}. ${tail}`;
  }
  return `${seekerName}'s last review request was declined. They can request again.`;
}

export function standingSentenceFor(
  standing: LiveStanding,
  viewer: {
    viewerIsApplicant: boolean;
    agencyName?: string | null;
    seekerName?: string | null;
    /* Membership path (resolver-resolved, never hardcoded): cards pass
       the resolveMembershipPath verdict for the pair, so the active
       member sentence names its channel. Null (legacy rows, feed not
       ready) renders the bare sentence — never a guess. Gates
       especially leave this unset — a Gate-1 toast never names a card
       path. */
    membershipPath?: MembershipPath | null;
  },
): string | null {
  const agency = viewer.agencyName ?? "the agency";
  const seeker = viewer.seekerName ?? "The seeker";
  if (standing.kind === "unknown") return null;
  if (standing.kind === "none") {
    return viewer.viewerIsApplicant
      ? `You have no membership with ${agency}.`
      : `${seeker} has no membership with ${agency}.`;
  }
  if (standing.standing === "active") {
    const phrase =
      viewer.membershipPath == null ? "" : (MEMBERSHIP_PATH_PHRASES[viewer.membershipPath] ?? "");
    const path = phrase === "" ? "" : ` ${phrase}`;
    return viewer.viewerIsApplicant
      ? `You are now a member of ${agency}${path}.`
      : `${seeker} is now a member${path}.`;
  }
  if (standing.standing === "left") {
    return viewer.viewerIsApplicant
      ? `You have left ${agency}.`
      : `${seeker} has left ${agency}.`;
  }
  return viewer.viewerIsApplicant
    ? `Your membership with ${agency} is currently ${standing.standing}.`
    : `${seeker} is currently ${standing.standing}.`;
}

/** A route for the pair, resolved by resolveOpenPairItem: a fresh
    pending invitation or application, an undecided reactivation, a
    pending reconsideration appeal, or the cancelled-return route
    (re-entry rule B: after a cancellation, reapply from the Cancelled
    tab is the pair's only fresh return path). `awaitingViewer` marks the
    viewer as the decider (offers and fresh pendings for seekers;
    requests, fresh pendings, and appeals for agencies); otherwise the
    counterparty holds it. Cancelled routes await nobody. */
export type RejectionDecliner = "seeker" | "agency";
export type RejectionKind =
  | "initial"
  | "reactivation-offer"
  | "reactivation-request"
  | "interest";

export interface OpenPairItem {
  kind:
    | "invitation"
    | "application"
    | "reactivation"
    | "reconsideration"
    | "rejection"
    | "cancelled";
  record: "invitation" | "application";
  awaitingViewer: boolean;
  /* Direction-aware rejection metadata (kind === "rejection" only): derived
     from the pair's latest rejection evidence. Omitted when the decliner is
     unknown (legacy passive fallback). */
  rejectedBy?: RejectionDecliner;
  rejectionKind?: RejectionKind;
}

/** Cross-tab rejection sentence (one composer): direction-aware — the
    decliner and artifact determine the verb/noun, and agency-side copy stays
    neutral about the agency's own actions. Shared by the non-record
    replacement arm and the record-tab append arm. */
function rejectionReport(
  viewerIsApplicant: boolean,
  item: OpenPairItem,
  seekerName?: string | null,
): string {
  const seeker = seekerName ?? "The seeker";
  const pointer = " Find it in the Rejected tab.";
  if (item.rejectedBy === "seeker" && item.rejectionKind === "initial" && item.record === "invitation") {
    return (
      (viewerIsApplicant
        ? "You declined the invitation."
        : `${seeker} declined the invitation.`) + pointer
    );
  }
  if (item.rejectedBy === "seeker" && item.rejectionKind === "reactivation-offer") {
    return (
      (viewerIsApplicant
        ? "You declined the reactivation offer."
        : `${seeker} declined the reactivation offer.`) + pointer
    );
  }
  if (item.rejectedBy === "agency" && item.rejectionKind === "reactivation-request") {
    return (
      (viewerIsApplicant
        ? "Your reactivation request was declined."
        : `${seeker}'s reactivation request was declined.`) + pointer
    );
  }
  if (item.rejectedBy === "agency" && item.rejectionKind === "interest") {
    return (
      (viewerIsApplicant
        ? "Your expression of interest was declined."
        : `${seeker}'s expression of interest was declined.`) + pointer
    );
  }
  if (item.rejectedBy === "agency" && item.rejectionKind === "initial" && item.record === "application") {
    return (
      (viewerIsApplicant
        ? "Your application was rejected."
        : `${seeker}'s application was rejected.`) + pointer
    );
  }
  // Legacy/unknown fallback: passive voice the decider varies on.
  const noun = item.record === "invitation" ? "invitation" : "application";
  return (
    (viewerIsApplicant
      ? `Your ${noun} was rejected.`
      : `${seeker}'s ${noun} was rejected.`) + pointer
  );
}

/** Standing-gated suggestion (CTA vocabulary, terminal/buttonless
    surfaces only): only actions the server permits for the standing.
    Active, blocked, and unknown suggest nothing. When the pair holds a
    live route, the guide names it instead of the standing default —
    the in-flight item is hotter than any standing route (ruling: guide
    with truth, never a stale "apply any time"). Gates omit the item
    (no pair context there) and keep standing-only copy. */
export function standingSuggestionFor(
  standing: LiveStanding,
  viewerIsApplicant: boolean,
  options?: {
    agencyName?: string | null;
    seekerName?: string | null;
    openItem?: OpenPairItem | null;
    /* The scan already narrates this live route (same-kind match in the
       combiner): the guide yields so the card never restates the pending
       state. Yielding drops the guide AND the apply-anytime defaults
       (a live route exists, so they would be stale); review/appeal/
       rejoin pointers still return below. */
    guideYielded?: boolean;
    /* Dual-live route (item 7): an undecided reactivation plus a live
       application — the convergence guidance replaces the guide.
       Direction and record drive the copy matrix. */
    dual?: { direction: "request" | "offer"; record: "application" | "invitation" } | null;
    /* Record-tab context: on request-lifecycle record tabs (cancelled /
       rejected / expired), the generic apply-any-time default would point
       past the record's own return path, so record tabs redirect
       (cancelled / rejected) or suppress (expired) it. Unset
       everywhere else. */
    recordTab?: "cancelled" | "rejected" | "expired" | null;
    /* Reconsideration closed (Rejected cards only): the pair can no
       longer appeal (live appeal, terminal closure, or active
       membership — mirrors the card CTA gate), so the rejected-tab
       pointer retires instead of inviting a request the server
       would refuse. Unset everywhere else. */
    reconsiderationClosed?: boolean;
    /* Membership-review interim (any pair with an undecided review):
       the standing sentence stays (still true) while the suggestion
       narrates the in-flight request. Same-pair interim outranks
       cross-record guides — the pair's own newest action first. */
    pendingReview?: { origin: MembershipReviewOrigin } | null;
    /* Declined membership-review memory (below-interim, feed-derived):
       fires when no interim is pending and the pair's latest unlinked
       membership review was declined. Seeker renders server-served
       unlockAt when present; agency stays date-free. */
    declinedReview?: DeclinedMembershipReview | null;
  },
): string | null {
  const openItem = options?.openItem ?? null;
  const guideYielded = options?.guideYielded === true;
  // Guide replaces the standing default only where a default exists
  // (none/inactive/revoked/left/suspended below) — active, blocked, and
  // unknown stay silent exactly as today.
  const suggestsToday =
    standing.kind === "none" ||
    (standing.kind === "known" &&
      (standing.standing === "inactive" ||
        standing.standing === "revoked" ||
        standing.standing === "left" ||
        standing.standing === "suspended"));
  if (options?.pendingReview != null && suggestsToday) {
    return pendingReviewSuggestionFor(
      viewerIsApplicant,
      options.pendingReview.origin,
      options?.agencyName ?? "the agency",
      options?.seekerName ?? "The seeker",
    );
  }
  if (options?.declinedReview != null && suggestsToday) {
    return declinedReviewSuggestionFor(
      viewerIsApplicant,
      options?.agencyName ?? "the agency",
      options?.seekerName ?? "The seeker",
      options.declinedReview.unlockAt,
    );
  }
  if (openItem != null && suggestsToday && options?.dual != null) {
    const dual = options.dual;
    const agency = options?.agencyName ?? "the agency";
    const seeker = options?.seekerName ?? "The seeker";
    const seekerMid = options?.seekerName ?? "the seeker";
    if (viewerIsApplicant) {
      return dual.direction === "request"
        ? `Your application and reactivation request are now both pending a response from ${agency}. Whichever resolves first closes the other.`
        : `You have a pending application with ${agency} and a reactivation offer for your expired ${dual.record} awaiting your decision. Whichever resolves first closes the other.`;
    }
    return dual.direction === "request"
      ? `${seeker} has requested to reactivate their expired ${dual.record}. ${seeker} also has a pending application. Whichever resolves first closes the other.`
      : `The reactivation offer for ${seekerMid}'s expired ${dual.record} is pending a decision. ${seeker} also has a pending application. Whichever resolves first closes the other.`;
  }
  if (openItem != null && suggestsToday && !guideYielded) {
    const agency = options?.agencyName ?? "the agency";
    const seeker = options?.seekerName ?? "The seeker";
    const noun = openItem.record === "invitation" ? "invitation" : "application";
    if (openItem.kind === "invitation") {
      return viewerIsApplicant
        ? `You have a pending invitation from ${agency}. Find it in the Pending tab.`
        : `${seeker} has a pending invitation awaiting a decision.`;
    }
    if (openItem.kind === "application") {
      return viewerIsApplicant
        ? `You have a pending application with ${agency}. Find it in the Pending tab.`
        : `${seeker} has a pending application awaiting a decision.`;
    }
    if (openItem.kind === "reconsideration") {
      return viewerIsApplicant
        ? `Your reconsideration request is pending a decision from ${agency}.`
        : `${seeker} requested reconsideration of their rejected application. Respond to it in Review Requests.`;
    }
    // Cancelled-return route (re-entry rule B): a cancelled join row is
    // the pair's only fresh return path, so narration points to reapply
    // from the Cancelled tab. Record-tab contexts keep their own
    // pointer/silence below (Rejected stays silent when closed).
    if (openItem.kind === "cancelled" && options?.recordTab == null) {
      return viewerIsApplicant
        ? `You can reapply to ${agency} from the Cancelled tab.`
        : `${seeker} can reapply from the Cancelled tab.`;
    }
    // Cross-tab rejection report (terminal, never a pointer to action):
    // a foreign-lifecycle rejection the pair would otherwise never see
    // from this card. Non-record cards replace the generic default
    // with it; record-tab cards append it to their own pointer
    // below (dual-live two-sentence precedent) — except the Rejected
    // tab itself, where the card's own verdict dominates and a
    // same-kind note would read as a self-pointer. The reactivation
    // arm below is kind-guarded, so skipped kinds fall past safely.
    if (openItem.kind === "rejection" && options?.recordTab == null) {
      return rejectionReport(viewerIsApplicant, openItem, options?.seekerName);
    }
    // Kind-guarded (never a bare fallthrough): later kinds must fall
    // past to the recordTab/standing defaults below, never inherit
    // reactivation copy.
    if (openItem.kind === "reactivation") {
      if (viewerIsApplicant) {
        return openItem.awaitingViewer
          ? `You have a pending reactivation from ${agency}. Find it in the Pending tab.`
          : pendingResponseFrom(REACTIVATION_REQUEST_SUBJECT, agency);
      }
      return openItem.awaitingViewer
        ? `${seeker} reactivated their expired ${noun}. Find it in the Review Requests tab.`
        : pendingResponseFrom(REACTIVATION_OFFER_SUBJECT, seeker);
    }
  }
  if (
    guideYielded &&
    (standing.kind === "none" || (standing.kind === "known" && standing.standing === "inactive"))
  ) {
    return null;
  }
  if (
    options?.recordTab != null &&
    (standing.kind === "none" || (standing.kind === "known" && standing.standing === "inactive"))
  ) {
    if (options.recordTab === "cancelled") {
      const agency = options?.agencyName ?? "the agency";
      const seeker = options?.seekerName ?? "The seeker";
      const pointer = viewerIsApplicant
        ? `You can reapply to ${agency} from the Cancelled tab.`
        : `${seeker} can reapply from the Cancelled tab.`;
      // Foreign rejection appends (return path first — the card's own
      // business dominates; the outside verdict rides second).
      if (openItem?.kind !== "rejection") return pointer;
      return `${pointer} ${rejectionReport(viewerIsApplicant, openItem, options?.seekerName)}`;
    }
    if (options.recordTab === "rejected") {
      if (options.reconsiderationClosed === true) return null;
      const seeker = options?.seekerName ?? "The seeker";
      return viewerIsApplicant
        ? "You can request reconsideration from the Rejected tab."
        : `${seeker} can request reconsideration from the Rejected tab.`;
    }
    // Expired record tabs suppress the generic default; a foreign
    // rejection still reports (the card is otherwise quiet).
    if (openItem?.kind !== "rejection") return null;
    return rejectionReport(viewerIsApplicant, openItem, options?.seekerName);
  }
  if (standing.kind !== "known") {
    if (standing.kind === "none") {
      return viewerIsApplicant
        ? "You can apply to join them any time from Find an Agency."
        : "They can still apply to join any time.";
    }
    return null;
  }
  switch (standing.standing) {
    case "inactive":
      return viewerIsApplicant
        ? "You can apply to join them any time from Find an Agency."
        : "They can still apply to join any time.";
    case "revoked":
      return viewerIsApplicant
        ? "You can request a review from the Revoked tab."
        : "They can request a review.";
    case "left":
      return viewerIsApplicant
        ? "You can rejoin from the Left tab."
        : "They can rejoin.";
    case "suspended":
      return viewerIsApplicant
        ? "You can appeal from the Suspended tab."
        : "They can appeal.";
    default:
      return null;
  }
}

/** Legacy fallback (unresolvable origin only). "Review" is the family
    word every queue fallback shared before the table existed. */
export const LEGACY_UNKNOWN_QUALIFIER = "Review";

export function legacyUnknownRequestEvent(): string {
  return "Review requested";
}

/** Machine-close wording token per prior membership standing: the
    three membership qualifiers lowercase, plus the two non-request
    wordings (blocked keeps the terminal membership wording — no
    qualifier exists; unknown standings read the generic application
    wording). */
export type RequestCloseWording = "appeal" | "review" | "rejoin" | "membership" | "application";

export function membershipCloseWording(
  priorStatus: string | null | undefined,
): RequestCloseWording {
  if (priorStatus === "suspended") return "appeal";
  if (priorStatus === "revoked") return "review";
  if (priorStatus === "left") return "rejoin";
  if (priorStatus === "blocked") return "membership";
  return "application";
}
