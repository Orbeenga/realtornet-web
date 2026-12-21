import {
  pendingResponseFrom,
  qualifierFor,
  REACTIVATION_OFFER_SUBJECT,
  REACTIVATION_REQUEST_SUBJECT,
  standingSentenceFor,
  standingSuggestionFor,
  type DeclinedMembershipReview,
  type LiveStanding,
  type MembershipPath,
  type MembershipReviewOrigin,
  type OpenPairItem,
} from "./request-qualifier-vocabulary";
import { formatMembershipDate, formatMembershipDateTime } from "./membership-dates";

interface JoinRequestIdentity {
  status?: string | null;
  user_id?: number | null;
  agency_name?: string | null;
  reactivation_requested_at?: string | null;
  reactivation_requested_by?: number | null;
  reactivation_accepted_at?: string | null;
  seeker_name?: string | null;
  reapplication_message?: string | null;
  pending_appeal?: { review_request_id: number; created_at: string } | null;
  cooldown_unlock_at?: string | null;
}

/* Legacy machine-written audit reasons (U-053 §4). The backend stopped
   emitting them (person-written-or-null since c691854); the renderer
   suppresses these exact strings as a backstop for pre-fix rows only, so
   machine text never renders as if a person wrote it. Exact match —
   substring matching would risk hiding person text. */
const LEGACY_MACHINE_REASONS: ReadonlySet<string> = new Set([
  "Agency reapply approved",
  "Agency invitation accepted",
  // Retired client default: the reactivation-reject hook filled this before
  // the applicant direction went reason-optional. Pre-fix rows only.
  "Reactivation rejected by applicant",
  // Live writer, not legacy: the invite endpoint stamps this on every
  // invited audit. It restates the "Invitation sent" label verbatim, so
  // it suppresses exactly like the legacy machine strings.
  "Agency invitation sent",
]);

/* Stored machine-reason humanizer lives HERE ONLY (one table). Audit
   reasons are stored verbatim and immutable — old rows keep machine
   subjects ("User", "Agency", "Agency owner", "Applicant") forever, so
   History resolves them at render against the row's own names (the
   feed stamps user_display_name and agency_name on every row).
   Unknown strings return null (caller keeps verbatim); missing or
   blank names fall back to verbatim too — never a half-mapped
   sentence. Subjects are absolute actor roles, never viewer-relative,
   so both sides read the same line. The "Agency requested ..." stored
   reason normalizes to "offered" per the locked offer rule (matching
   its V6b label); "join request" renders as "application" per UI
   vocabulary. New rows should arrive personable from the backend
   reason composer — this covers history. */
const PERSON_MACHINE_REASONS: Readonly<Record<string, string>> = {
  "User requested reactivation of expired invitation":
    "{person} requested reactivation of expired invitation",
  "User expressed interest in withdrawn invitation": "{person} expressed interest in withdrawn invitation",
  "Applicant requested reactivation of expired join request":
    "{person} requested reactivation of expired application",
  "Applicant accepted reactivation of expired join request":
    "{person} accepted reactivation of expired application",
};
const AGENCY_MACHINE_REASONS: Readonly<Record<string, string>> = {
  "Agency requested reactivation of expired invitation":
    "{agency} offered reactivation of expired invitation",
  "Agency offered reactivation of expired invitation":
    "{agency} offered reactivation of expired invitation",
  "Agency withdrew the invitation": "{agency} withdrew the invitation",
  "Agency owner reactivated invitation": "{agency} reactivated the invitation",
  "Agency owner offered reactivation of expired join request":
    "{agency} offered reactivation of expired application",
};

export function humanizeMachineReasonText(
  reason: string,
  names: { person?: string | null; agency?: string | null },
): string | null {
  const personTemplate = PERSON_MACHINE_REASONS[reason];
  if (personTemplate !== undefined) {
    const person = names.person?.trim();
    if (!person) return null;
    return personTemplate.replace("{person}", () => person);
  }
  const agencyTemplate = AGENCY_MACHINE_REASONS[reason];
  if (agencyTemplate !== undefined) {
    const agency = names.agency?.trim();
    if (!agency) return null;
    return agencyTemplate.replace("{agency}", () => agency);
  }
  return null;
}

export function isLegacyMachineReason(text: string | null | undefined): boolean {
  return text != null && LEGACY_MACHINE_REASONS.has(text);
}

export type JoinRequestReactivationStage =
  | "initial"
  | "agency_requested"
  | "agency_accepted"
  | "seeker_requested"
  | "terminal";

export function resolveJoinRequestReactivationStage(
  request: JoinRequestIdentity,
  viewerUserId: number | null,
  viewerIsApplicant: boolean,
): JoinRequestReactivationStage {
  if (request.status === "approved" || request.status === "rejected") {
    return "terminal";
  }
  if (!request.reactivation_requested_at) return "initial";

  const applicantId = viewerIsApplicant ? viewerUserId : (request.user_id ?? null);
  const seekerInitiated =
    request.reactivation_requested_by != null &&
    applicantId != null &&
    request.reactivation_requested_by === applicantId;

  if (seekerInitiated) return "seeker_requested";
  if (request.status === "pending" && request.reactivation_accepted_at) {
    return "agency_accepted";
  }
  return "agency_requested";
}

interface StatusBadge {
  label: string;
  variant: "default" | "success" | "warning" | "danger" | "outline";
}

/**
 * "Has this record ever passed through `expired`?" — the historical-view
 * predicate for the Expired tabs (workbook §2.1, O-002 pattern). A record
 * that was expired and later reactivated is back to `pending` but still
 * carries the origin-specific trace of having passed through `expired`:
 * `reactivation_requested_at` (invitations, expired-origin) or
 * `reactivation_requested_at`/`reactivation_accepted_at` (join requests).
 * `reactivated_at` is deliberately NOT used here — the agency writes it on
 * BOTH the expired-origin and withdrawn-origin invitation paths, so it cannot
 * distinguish which historical tab a reactivated invitation belongs to.
 */
export function hasExpiredHistory(
  entry: {
    status?: string | null;
    reactivation_requested_at?: string | null;
    reactivation_accepted_at?: string | null;
  },
): boolean {
  return (
    entry.status === "expired" ||
    Boolean(entry.reactivation_requested_at) ||
    Boolean(entry.reactivation_accepted_at)
  );
}

/**
 * "Has this invitation ever passed through `withdrawn`?" — withdrawn-origin
 * trace is carried by `interest_expressed_at` (mutually exclusive with the
 * expired-origin `reactivation_requested_at` per the backend semantics).
 */
export function hasWithdrawnHistory(
  entry: { status?: string | null; interest_expressed_at?: string | null },
): boolean {
  return entry.status === "withdrawn" || Boolean(entry.interest_expressed_at);
}

/**
 * "Is this an agency-requested expired invitation awaiting THIS viewer's
 * decision?" — the seeker-Pending merge predicate. The row stays expired
 * (single-shot request model); the invitee accepts (membership at once)
 * or rejects (terminal) from Pending. Requester must be someone other
 * than the invitee; invitee defaults to the viewer (legacy NULL rows are
 * list-attested). No viewer, no merge.
 */
/* Expired-reactivation new-cycle rule (U-001, lead ruling): "reactivated,
   then expired again" is a NEW cycle, not a blocked one. The stale
   reactivated_at marker blocks another request only when it postdates
   (or matches) the row's current expiry; a marker older than expires_at
   belongs to a consumed cycle from the retired August flow (no live path
   writes it). Absent expiry fails closed — legacy rows keep the bound.
   Expired-invitation cards read this, never the raw marker. */
export function isReactivationMarkerBlocking(
  reactivatedAt: string | null | undefined,
  expiresAt: string | null | undefined,
): boolean {
  if (reactivatedAt == null) return false;
  if (expiresAt == null) return true;
  return new Date(reactivatedAt).getTime() >= new Date(expiresAt).getTime();
}

export function isAgencyRequestedExpiredInvitation(
  invitation: {
    status?: string | null;
    reactivation_requested_at?: string | null;
    reactivation_requested_by?: number | null;
    invited_user_id?: number | null;
  },
  viewerUserId: number | null,
): boolean {
  if (invitation.status !== "expired") return false;
  if (invitation.reactivation_requested_at == null) return false;
  if (invitation.reactivation_requested_by == null) return false;
  if (viewerUserId == null) return false;
  const inviteeId = invitation.invited_user_id ?? viewerUserId;
  if (inviteeId !== viewerUserId) return false;
  return invitation.reactivation_requested_by !== inviteeId;
}

/**
 * Badge label + variant derived from the record's LIVE status (O-002: label
 * always derives from live status, never a cached resolved flag). A record
 * that was reactivated is `pending` and so shows a `pending` badge even in
 * the Expired/Withdrawn history tabs.
 */
export function resolveStatusBadge(status: string | null | undefined): StatusBadge {
  switch (status) {
    case "pending":
      return { label: "pending", variant: "warning" };
    case "approved":
    case "accepted":
    case "active":
      return { label: status, variant: "success" };
    case "rejected":
    case "revoked":
    case "blocked":
      return { label: status, variant: "danger" };
    case "suspended":
      return { label: status, variant: "warning" };
    case "cancelled":
    case "expired":
    case "withdrawn":
    case "inactive":
    case "left":
      return { label: status, variant: "outline" };
    default:
      return { label: status ?? "unknown", variant: "outline" };
  }
}

/* Invitee display name (invitation contract): the served display name
   wins; registered accounts without one render as Invitee and
   unregistered ones as their email. Every agency-side {name} /
   {seeker_name} matrix slot and identity header resolves through here. */
export function resolveInviteeName(params: {
  email: string;
  invited_user_id?: number | null;
  invitee_display_name?: string | null;
}): string {
  if (params.invitee_display_name) return params.invitee_display_name;
  return params.invited_user_id != null ? "Invitee" : params.email;
}

/* Invitation per-tab contract ambients (Tier-1 invitations crossover).
   Pending (both viewers) and Withdrawn-seeker strings, verbatim per the
   locked contract table. The agency Withdrawn card carries no ambient —
   timeline rows plus the Review Requests decision surface only. Events
   and dates never appear inside ambient strings. Text derives here only. */
export function resolveInvitationPendingAgencyText(params: {
  name?: string | null;
}): string {
  const name = params.name ?? "the invitee";
  return pendingResponseFrom("Invitation", name);
}

/* Seeker Pending description (invitation contract): the event restated
   with its direction — who invited whom. Trimmed canonical form, no
   trailing pointer. Text derives here only. */
export function resolveInvitationPendingSeekerText(params: {
  agencyName?: string | null;
}): string {
  const agency = params.agencyName ?? "The agency";
  return `${agency} has invited you to join their agency.`;
}

/* Seeker Pending description for reactivated rows (Rule 21): the pending
   state restated — the agency reactivated, the invitee decides here with
   the row CTAs. The "Reactivation requested" history row lives on Expired
   only; this text never echoes it. Text derives here only. */
export function resolveReactivatedPendingSeekerText(params: {
  agencyName?: string | null;
}): string {
  const agency = params.agencyName ?? "The agency";
  return `${agency} has reactivated your expired invitation.`;
}

/* Seeker Pending description for reactivated applications (item 6):
   the application twin of the Rule-21 invitation text — the pending
   state restated, no cross-tab pointer (the row lives ON Pending).
   Text derives here only. */
export function resolveReactivatedPendingApplicationSeekerText(params: {
  agencyName?: string | null;
}): string {
  const agency = params.agencyName ?? "The agency";
  return `${agency} has reactivated your expired application.`;
}

export function resolveInvitationWithdrawnSeekerText(params: {
  agencyName?: string | null;
}): string {
  const agency = params.agencyName ?? "The agency";
  return `${agency} has withdrawn their invitation to you. You can express interest.`;
}

export function resolveInvitationWithdrawnAgencyText(params: {
  name?: string | null;
}): string {
  const name = params.name ?? "the invitee";
  return `${name} can see their withdrawn invitation. They can express interest.`;
}

export function resolveInvitationWithdrawnInterestAgencyText(params: {
  name?: string | null;
}): string {
  const name = params.name ?? "the invitee";
  return `${name} has expressed interest in their withdrawn invitation. Respond to it in Review Requests.`;
}

export function resolveInvitationWithdrawnInterestSeekerText(params: {
  agencyName?: string | null;
}): string {
  const agency = params.agencyName ?? "The agency";
  return pendingResponseFrom("Your expression of interest", agency);
}

/* Expired matrix ambients (invitation contract): initial, requested
   (own request outstanding), and offered (counterparty requested)
   states per viewer, verbatim. Decided rows render no ambient — the
   result row speaks. Text derives here only. */
export function resolveInvitationExpiredSeekerText(params: {
  agencyName?: string | null;
}): string {
  const agency = params.agencyName ?? "The agency";
  return `Your invitation from ${agency} has expired. You can request reactivation, or wait for them to reach out.`;
}

export function resolveInvitationExpiredAgencyText(params: {
  name?: string | null;
}): string {
  const name = params.name ?? "the invitee";
  return `Invitation to ${name} has expired. Reactivation can be offered.`;
}

export function resolveInvitationExpiredRequestedSeekerText(params: {
  agencyName?: string | null;
}): string {
  const agency = params.agencyName ?? "The agency";
  return pendingResponseFrom(REACTIVATION_REQUEST_SUBJECT, agency);
}

export function resolveInvitationExpiredRequestedAgencyText(params: {
  name?: string | null;
}): string {
  const name = params.name ?? "the invitee";
  return `${name} has requested to reactivate their expired invitation. Respond to it in Review Requests.`;
}

export function resolveInvitationExpiredOfferedSeekerText(params: {
  agencyName?: string | null;
}): string {
  const agency = params.agencyName ?? "The agency";
  return `${agency} has offered to reactivate your expired invitation. Respond to it in Pending.`;
}

export function resolveInvitationExpiredOfferedAgencyText(params: {
  name?: string | null;
}): string {
  const name = params.name ?? "the invitee";
  return pendingResponseFrom(REACTIVATION_OFFER_SUBJECT, name);
}

/* Prior-outreach context line (rejected-then-apply, item 2): a derived
   line on the agency Pending card, read from the served prior_invitation
   — never stored on the application. The application stays a fresh first
   application; this line is context only, never an origin stem. */
export function resolvePriorInvitationContextLine(params: {
  sent_at: string;
  rejected_at?: string | null;
}): string {
  const sent = formatMembershipDateTime(params.sent_at);
  if (!params.rejected_at) return `Previously invited ${sent}`;
  return `Previously invited ${sent}, declined ${formatMembershipDateTime(params.rejected_at)}`;
}

/**
 * Terminal-state message for rejected reactivation attempts. A rejected
 * reactivation is a terminal outcome (U-010, U-013) — the row ends in `rejected`
 * status but carries `reactivation_requested_at` as the discriminator that this
 * was a reactivation decline, not a fresh-application decline. This message
 * replaces the reconsideration CTA on such rows.
 */
export function resolveTerminalReactivationRejectionMessage(): string {
  return "This application was declined after a reactivation attempt and is now closed.";
}

/* --- Cancelled-application ambient text (canonical source) -------------------
   Single source for the seeker Cancelled tab's ambient line under the
   "Apply Again" CTA: both the normal (visible-to-agency) state and the
   gated (reapply-cooldown) state, plus the tone each ships with. Copy
   and tone MUST derive from here only — no local hardcoded copies in
   components. Rendering lives in PairAmbientText (canonical component);
   this file owns text + tone only, never classes. */

export type AmbientTextTone = "neutral" | "caution" | "success" | "danger" | "info";

/* Cooler standing gate lives HERE ONLY (one predicate). Cooldown
   text renders only for none/inactive standings with a live date —
   members never see it, unknown fails closed. */
function isCoolerStanding(standing: LiveStanding | undefined): boolean {
  if (standing == null) return false;
  if (standing.kind === "none") return true;
  return standing.kind === "known" && standing.standing === "inactive";
}

export function resolveCancelledApplicationAmbient(params: {
  agencyName?: string | null;
  applyAgainDate: Date | string;
}): { text: string; tone: AmbientTextTone } {
  const date =
    typeof params.applyAgainDate === "string"
      ? params.applyAgainDate
      : params.applyAgainDate.toISOString();
  return {
    text: `You have reached the reapplication limit for ${
      params.agencyName ?? "this agency"
    }. You can apply again on ${formatMembershipDate(date)}.`,
    tone: "caution",
  };
}

/* Revoked-tab review-request notice (canonical ambient family). Rendered by
   the agency Revoked tab below the canonical event row while the appeal is
   unresolved. Same tone system as every other ambient text — caution, matching
   the cancelled-tab action cue. Text derives here only. */
export function resolveRevokedReviewNotice(params: {
  seekerName?: string | null;
}): { text: string; tone: AmbientTextTone } {
  return {
    text: `${params.seekerName ?? "This member"} has requested a review of their revoked membership. Find it in Review Requests.`,
    tone: "caution",
  };
}

/* Agency-side cancelled-tab cooldown ambient (canonical source). Ambient
   state, NOT a timeline event: renders as a plain ambient paragraph (caution
   tone) below the banded event rows — never inside the banding. */
/* Reapply-pending NOTICE — canonical ambient family. Two surfaces, one source:
   - Agency Cancelled tab: "New" marker + "{seeker} has reapplied their cancelled
     application. Respond to it in Review Requests." rendered ABOVE the pending
     reapply's "Application submitted" row (mirrors the Revoked-tab review notice).
   - Seeker Cancelled tab: "Your reapplication is pending a response from
     {agency}." rendered BELOW the pending reapply's "Application submitted" row.
   Both discharge when the pending request resolves (no pending row → no notice).
   Text derives here only — components render, never hardcode. */
export function resolveReapplyPendingNotice(params: {
  seekerName?: string | null;
}): { text: string; tone: AmbientTextTone } {
  return {
    text: `${params.seekerName ?? "This seeker"} has reapplied their cancelled application. Respond to it in Review Requests.`,
    tone: "caution",
  };
}

export function resolveReapplyPendingSeekerAmbient(params: {
  agencyName?: string | null;
}): { text: string; tone: AmbientTextTone } {
  return {
    text: pendingResponseFrom("Your reapplication", params.agencyName ?? "this agency"),
    tone: "caution",
  };
}

/* Reconsideration-pending NOTICE — canonical ambient family. Agency Rejected
   tab ONLY: "New" marker + "{seeker} requested reconsideration of their
   rejected application. Respond to it in Review Requests." rendered ABOVE
   the appeal's canonical event row (mirrors the Revoked-tab review notice).
   Discharges when the appeal resolves (pending_appeal clears, the emitter
   stops annotating the row). Text derives here only. */
export function resolveReconsiderationPendingNotice(params: {
  seekerName?: string | null;
}): { text: string; tone: AmbientTextTone } {
  return {
    text: `${params.seekerName ?? "This seeker"} requested reconsideration of their rejected application. Respond to it in Review Requests.`,
    tone: "caution",
  };
}

export function resolveCooldownAmbient(params: {
  applicantName?: string | null;
  cooldownDate: string | Date;
}): { text: string; tone: AmbientTextTone } {
  const date =
    typeof params.cooldownDate === "string"
      ? params.cooldownDate
      : params.cooldownDate.toISOString();
  return {
    text: `Cooldown period active. ${
      params.applicantName ?? "The applicant"
    } can apply again on ${formatMembershipDate(date)}.`,
    tone: "caution",
  };
}

/* Canonical U-050 ordered-check copy + predicates live HERE ONLY
   (NudgeActionNoun, resolvePendingDuplicateToast, resolveNudgePendingSides,
   runNudgeGateChecks, validateDoubleGateMessage). Consumed by the shared
   ConfirmDestructiveDialog (message-required + confirm-only variants).
   Gate 1 runs checks 1→2→3 before the dialog opens and toasts the exact
   copy below (dialog never opens on block); Gate 2 (message validation)
   blocks submit client-side on blank in the message-required variant. The
   server stays authoritative for both. */
export type NudgeActionNoun = "reapplication" | "reactivation" | "reconsideration";

/* Pending-duplicate nouns live HERE ONLY (one table). Backend
   pending_exists kinds map straight to nouns — never re-derived from
   frontend state (no second classifier). The invitation arm is dormant
   (the invite endpoint's standing/withdrawn guards are plain 400s per
   the U-052 clarification); it exists so the lead's noun list stays
   complete if a producer lands. */
export type PendingDuplicateNoun =
  | "application"
  | "reactivation request"
  | "reactivation offer"
  | "reactivation"
  | "reconsideration"
  | "invitation";

export function pendingDuplicateNounForKind(kind: string): PendingDuplicateNoun | null {
  switch (kind) {
    case "join_request":
      return "application";
    case "review_request":
      return "reconsideration";
    case "reactivation":
      // Kind-only: the backend kind carries no initiator, so the noun
      // stays neutral ("a pending reactivation") rather than guessing
      // offer or request. Direction-aware call sites pass the noun
      // explicitly instead of routing through here.
      return "reactivation";
    case "invitation":
      return "invitation";
    default:
      return null;
  }
}

/* Pending-duplicate toast lives HERE ONLY (U-055 copy, verbatim with
   trailing periods). One viewer-aware sentence: the seeker is told what
   pends with their agency, the agency side is told what pends for the
   named counterparty. Consumed by Gate-1 client toasts and the
   pending_exists stale-view path alike. */
export function resolvePendingDuplicateToast(
  viewerIsApplicant: boolean,
  noun: PendingDuplicateNoun,
  counterpartyName: string,
): string {
  return viewerIsApplicant
    ? `You already have a pending ${noun} with ${counterpartyName}.`
    : `${counterpartyName} already has a pending ${noun}.`;
}

/* Resolved-elsewhere copy lives HERE ONLY (U-055, extended). Rows the
   multipath closer retired render this instead of any ambient or CTA.
   Accept/approve resolutions name their tab (never parsed text); the
   seeker sentence names the created membership with no resolved verb
   (lead staging correction). Reinstatement and block have no
   resolution tab, so they read as plain what-happened plus current
   state — a blocked pair is terminal, so its sentence also closes the
   next step ("no further action"). Every sentence states what
   happened, the current state, and any next step — never generic. */
export type MultipathResolvedKind = "application" | "invitation" | "reconsideration";
export type MultipathCopyResolution = "accepted" | "approved" | "reinstated" | "blocked";

const MULTIPATH_RESOLUTION_TAB: Record<
  Exclude<MultipathCopyResolution, "reinstated" | "blocked">,
  string
> = {
  accepted: "Accepted",
  approved: "Approved",
};

/* Resolved-path sentence lives HERE ONLY (one composer). The fixed
   fact — where the pair resolved — with NO current-state claim
   (viewer-independent by construction). The card combiner appends
   the live standing sentence; row-level resolved notices render the
   path alone (the card above carries standing). */
export function resolveMultipathResolvedPath(params: {
  kind: MultipathResolvedKind;
  resolution: MultipathCopyResolution;
}): string {
  if (params.resolution === "reinstated") {
    return `This ${params.kind} was reinstated.`;
  }
  if (params.resolution === "blocked") {
    return `This ${params.kind} was blocked.`;
  }
  const tab = MULTIPATH_RESOLUTION_TAB[params.resolution];
  return `This ${params.kind} was resolved in ${tab}.`;
}

/* Machine-close reason text lives HERE ONLY (one mapping). History rows
   retired by the multipath closer carry the machine marker as their
   reason; rendering it raw leaks backend copy ("Auto-closed: ...") and
   codes ("SYS_CLOSE:...") to users. This names the resolving path in
   words instead: an accept that followed a reactivation request reads
   "reactivated invitation" (derived from the winning row — the marker
   never changes). Null resolution (a person-written reason) passes
   through — callers fall back with ??. No trailing period: renders as
   row text beside the auto-closed badge, quoted verbatim. */
export function resolveMachineCloseReasonText(
  resolution: MultipathCopyResolution | null,
  opts?: { reactivated?: boolean },
): string | null {
  if (resolution == null) return null;
  if (resolution === "accepted") {
    return opts?.reactivated === true
      ? "Membership resolved through reactivated invitation"
      : "Membership resolved through accepted invitation";
  }
  if (resolution === "reinstated") return "Membership reinstated and active";
  if (resolution === "blocked") return "Membership blocked. No further action is available";
  return "Membership resolved through approved application";
}

/* Central pair-ambient dispatcher lives HERE ONLY (Rule 20 SSOT — one
   module). Every pair card ambient resolves through this function as
   data: kind + viewer role + latest-record fields in, one {text, tone}
   (or null) out. Tabs render the result in the single pair-ambient slot
   and never hardcode ambient copy or branch it inline. Tones: neutral
   for plain status, caution for awaiting-action, success for resolved.
   (In-tab Pending rows resolve here too (item 6) but render direct
   into <PairAmbientText/> — never composed, so no standing sentence
   or cross-tab pointer lands on an action tab.)
   (Row-level tier notices, e.g. multipath supersession marks, call
   their resolvers directly — they annotate rows, not the pair slot.) */
export type PairAmbientKind =
  | "cancelled"
  | "cooldown"
  | "terminal"
  | "pending-awaiting"
  | "invitation-pending"
  | "invitation-pending-reactivated"
  | "application-pending-reactivated"
  | "reactivation"
  | "invitation-expired"
  | "invitation-withdrawn"
  | "resolved"
  | "membership-resolved";

export interface PairAmbientInput {
  kind: PairAmbientKind;
  viewerIsApplicant: boolean;
  agencyName?: string | null;
  seekerName?: string | null;
  inviteeName?: string | null;
  applyAgainDate?: Date | string | null;
  cooldownDate?: Date | string | null;
  stage?: JoinRequestReactivationStage | null;
  invitationStatus?: string | null;
  requestedAt?: string | null;
  requestedBy?: number | null;
  inviteeId?: number | null;
  reactivatedAt?: string | null;
  expiresAt?: string | null;
  interestAt?: string | null;
  /** Consumed reactivation cycle (lead ruling): status expired with
      accepted_at set — expired AGAIN after consent. The agency_requested
      arm then states the closed truth instead of pending wording. */
  reactivationConsumed?: boolean;
  decided?: boolean;
  rowKind?: MultipathResolvedKind;
  resolution?: MultipathCopyResolution | null;
  /** Live standing for cooler gating (Rule 14: row-derived via
      resolveLiveStanding). Absent fails closed (no cooler text). */
  standing?: LiveStanding;
  /** Whether the row is CTA-eligible (lifecycle kinds only):
      mirrors the card's action-slot conditions minus pair-active
      (builder-nulled) and win (resolved-kind) rows. Gates initial
      prose only — pending arms are state-describing and render
      regardless. Absent defaults true; cards without a CTA slot
      omit it (their prose is state-describing). */
  actionable?: boolean;
}

/* Latest-actionable fallback lives HERE ONLY (one scan). Callers pass
   their rows newest-first with a per-row input builder; the builder
   returns null for rows with nothing scannable (active-no-win rows:
   standing rides the combiner, never the scan), and the first row
   that resolves an ambient wins, its row coming back with it so the
   action slot derives from the same record. A quiet latest therefore
   falls back to older actionable rows instead of silencing the pair —
   while a pair with nothing to say still resolves null (one ambient
   per pair holds: exactly one value comes back). */
export function resolvePairAmbientForRecords<T>(
  rows: T[],
  buildInput: (row: T) => PairAmbientInput | null,
): { ambient: PairAmbientResult; row: T } | null {
  for (const row of rows) {
    const built = buildInput(row);
    if (built == null) continue;
    const ambient = resolvePairAmbient(built);
    if (ambient != null) return { ambient, row };
  }
  return null;
}

/* Scan/narrative slot split lives HERE ONLY (one splitter). Expired
   and withdrawn invitation cards lead with standing: a resolved
   verdict stays in the scan slot (first), while the kind narrative
   moves to tab content (last) with its route preserved for guide
   yield. Null stays null on every slot. */
export function splitRecordScan(resolved: {
  ambient: PairAmbientResult;
  row: { ambientResolution?: string | null };
} | null): {
  scanned: PairAmbientResult | null;
  tabContent: { text: string; tone: AmbientTextTone } | null;
  yieldRoute: PairAmbientRouteKind | null;
} {
  if (resolved == null) return { scanned: null, tabContent: null, yieldRoute: null };
  if (resolved.row.ambientResolution != null) {
    return { scanned: resolved.ambient, tabContent: null, yieldRoute: null };
  }
  return {
    scanned: null,
    tabContent: { text: resolved.ambient.text, tone: resolved.ambient.tone },
    yieldRoute: resolved.ambient.routeKind ?? null,
  };
}

/* Live-route kind a scan narrates (subset of OpenPairItem kinds): set
   only where the scan text names a pending route, so the combiner can
   yield the same-kind guide instead of restating it. */
export type PairAmbientRouteKind = "invitation" | "application" | "reactivation" | "reconsideration";

export interface PairAmbientResult {
  text: string;
  tone: AmbientTextTone;
  routeKind?: PairAmbientRouteKind;
}

export function resolvePairAmbient(input: PairAmbientInput): PairAmbientResult | null {
  const agency = input.agencyName ?? "The agency";
  const seeker = input.seekerName ?? "Seeker";
  switch (input.kind) {
    case "cancelled": {
      // Gate line: cooldown text only while a limit date runs AND
      // standing is none/inactive (a member never sees cooldown).
      // The old event-state filler is gone (non-actionable prose).
      if (input.applyAgainDate == null || !isCoolerStanding(input.standing)) return null;
      return resolveCancelledApplicationAmbient({
        agencyName: input.agencyName,
        applyAgainDate: input.applyAgainDate,
      });
    }
    case "cooldown": {
      if (input.cooldownDate == null || !isCoolerStanding(input.standing)) return null;
      return resolveCooldownAmbient({
        applicantName: input.seekerName ?? input.agencyName,
        cooldownDate: input.cooldownDate,
      });
    }
    case "terminal":
      return { text: resolveTerminalReactivationRejectionMessage(), tone: "danger" };
    case "pending-awaiting":
      if (!input.viewerIsApplicant) return null;
      return {
        text: `Your reconsideration request is pending a decision from ${agency}.`,
        tone: "caution",
        routeKind: "reconsideration" as const,
      };
    case "invitation-pending": {
      // In-tab Pending rows (item 6): rendered ON the Pending tab
      // beside their row CTAs, so no cross-tab pointer and no
      // routeKind — direct render, never composed (action-tab purity).
      const text = input.viewerIsApplicant
        ? resolveInvitationPendingSeekerText({ agencyName: input.agencyName })
        : resolveInvitationPendingAgencyText({ name: input.seekerName });
      return { text, tone: "caution" };
    }
    case "invitation-pending-reactivated": {
      // Agency arm reuses the fresh-pending text: an undecided
      // reactivation IS a pending invitation from the agency's side.
      const text = input.viewerIsApplicant
        ? resolveReactivatedPendingSeekerText({ agencyName: input.agencyName })
        : resolveInvitationPendingAgencyText({ name: input.seekerName });
      return { text, tone: "caution" };
    }
    case "application-pending-reactivated": {
      // Seeker-only (pending-awaiting precedent): no agency in-tab
      // twin exists — the agency decides from Review Requests instead.
      if (!input.viewerIsApplicant) return null;
      return {
        text: resolveReactivatedPendingApplicationSeekerText({ agencyName: input.agencyName }),
        tone: "caution",
      };
    }
    case "reactivation": {
      if (input.stage == null || input.stage === "terminal") return null;
      // Actionable gates the initial arm only: its prose is
      // CTA-coupled ("you can request..."), while pending arms
      // describe state and render regardless.
      if (input.actionable === false && input.stage === "initial") return null;
      let base: PairAmbientResult | null = null;
      if (input.viewerIsApplicant) {
        switch (input.stage) {
          case "agency_accepted":
            base = { text: "Request is pending. Find it in the Pending tab.", tone: "caution" };
            break;
          case "agency_requested":
            base = input.reactivationConsumed === true
              ? { text: "Your reactivation request has expired again and is now closed.", tone: "danger" }
              : { text: `${agency} has offered to reactivate your expired application.`, tone: "caution" };
            break;
          case "seeker_requested":
            base = { text: pendingResponseFrom(REACTIVATION_REQUEST_SUBJECT, input.agencyName ?? "the agency"), tone: "caution" };
            break;
          default:
            base = {
              text: `This application has expired. You can request reactivation, or wait for ${agency} to reach out.`,
              tone: "caution",
            };
            break;
        }
      } else {
        switch (input.stage) {
          case "agency_accepted":
            base = { text: "Request is pending. Approve in Review Requests.", tone: "caution" };
            break;
          case "agency_requested":
            base = input.reactivationConsumed === true
              ? { text: "This reactivation has expired again and is closed.", tone: "danger" }
              : { text: pendingResponseFrom(REACTIVATION_OFFER_SUBJECT, input.seekerName ?? "the applicant"), tone: "caution" };
            break;
          case "seeker_requested":
            base = { text: `${qualifierFor("expired-application")} request from ${seeker} is pending in review requests for a decision.`, tone: "caution" };
            break;
          default:
            base = {
              text: `Application from ${input.seekerName ?? "the applicant"} has expired. Reactivation can be offered.`,
              tone: "caution",
            };
            break;
        }
      }
      if (base == null) return null;
      return { ...base, routeKind: "reactivation" as const };
    }
    case "invitation-expired": {
      if (input.decided || isReactivationMarkerBlocking(input.reactivatedAt, input.expiresAt)) return null;
      // Actionable gates the initial arm only (no outstanding
      // request): pending arms describe state and render regardless.
      if (input.actionable === false && input.requestedAt == null) return null;
      const name = input.inviteeName ?? "the invitee";
      let base: string | null = null;
      if (input.viewerIsApplicant) {
        const agencyRequested =
          input.requestedAt != null && input.requestedBy != null && input.inviteeId != null && input.requestedBy !== input.inviteeId;
        if (agencyRequested) {
          base = resolveInvitationExpiredOfferedSeekerText({ agencyName: input.agencyName });
        } else if (input.requestedAt != null) {
          base = resolveInvitationExpiredRequestedSeekerText({ agencyName: input.agencyName });
        } else {
          base = resolveInvitationExpiredSeekerText({ agencyName: input.agencyName });
        }
      } else {
        const seekerRequested =
          input.requestedAt != null && input.requestedBy != null && input.inviteeId != null && input.requestedBy === input.inviteeId;
        if (seekerRequested) {
          base = resolveInvitationExpiredRequestedAgencyText({ name });
        } else if (input.requestedAt != null) {
          base = resolveInvitationExpiredOfferedAgencyText({ name });
        } else if (input.invitationStatus === "expired") {
          base = resolveInvitationExpiredAgencyText({ name });
        }
      }
      if (base == null) return null;
      /* Narration arms (an outstanding request) carry the reactivation
         route, so the combiner yields the same-kind guide instead of
         restating the pending state. The initial arm names no pending
         route and carries none, so a live route on another row still
         guides instead of wrongly yielding. */
      if (input.requestedAt == null) return { text: base, tone: "caution" };
      return { text: base, tone: "caution", routeKind: "reactivation" as const };
    }
    case "invitation-withdrawn": {
      if (input.decided || input.reactivatedAt) return null;
      // Actionable gates the initial arm only (no expressed
      // interest): the interest arm describes state and renders
      // regardless.
      if (input.actionable === false && input.interestAt == null) return null;
      let base: PairAmbientResult | null = null;
      if (input.viewerIsApplicant) {
        base = input.interestAt
          ? {
              text: resolveInvitationWithdrawnInterestSeekerText({ agencyName: input.agencyName }),
              tone: "caution",
              routeKind: "invitation" as const,
            }
          : { text: resolveInvitationWithdrawnSeekerText({ agencyName: input.agencyName }), tone: "neutral" };
      } else {
        const name = input.inviteeName ?? "the invitee";
        base = input.interestAt
          ? {
              text: resolveInvitationWithdrawnInterestAgencyText({ name }),
              tone: "caution",
              routeKind: "invitation" as const,
            }
          : { text: resolveInvitationWithdrawnAgencyText({ name }), tone: "neutral" };
      }
      return base;
    }
    case "resolved": {
      if (input.resolution == null) return null;
      return {
        text: resolveMultipathResolvedPath({
          kind: input.rowKind ?? "application",
          resolution: input.resolution,
        }),
        tone: "neutral",
      };
    }
    case "membership-resolved": {
      // Membership-framed win path: the locked machine-close reason,
      // no state claim (the combiner appends live standing).
      // No reactivation flavor: card-level wins never carry close
      // context. Blocked reasons already end stopped.
      if (input.resolution == null) return null;
      const path = resolveMachineCloseReasonText(input.resolution);
      if (path == null) return null;
      return { text: path.endsWith(".") ? path : `${path}.`, tone: "neutral" };
    }
  }
}

/* Record-ambient combiner lives HERE ONLY (one composer — path
   first, standing second). The card paragraph assembles four slots
   in fixed order: the scanned path (win or actionable lifecycle
   prose, or nothing), the live standing sentence (quiet while
   unknown — never a guess, never none), the standing-gated
   suggestion (only actions the server permits), and triggered tab
   content last. Every slot is optional; all-quiet resolves null and
   the paragraph does not render. Tone rides the scan. Expired and
   withdrawn invitation cards split verdict scans from kind narratives
   (splitRecordScan): verdicts lead in scan, narratives close in tab
   content with the route preserved for guide yield. */
/* Combiner tone precedence lives HERE ONLY (one rule). The paragraph
   tone is the max severity across its contributors — scan tone,
   tab-content tone, and standing-derived tone — so a cooler caution or
   a terminal danger is never flattened to gray by a neutral sibling.
   Text assembly is untouched (same four slots, same order). */
const TONE_SEVERITY: Record<AmbientTextTone, number> = {
  neutral: 0,
  info: 1,
  success: 1,
  caution: 2,
  danger: 3,
};

function standingToneFor(standing: LiveStanding): AmbientTextTone | null {
  if (standing.kind !== "known") return null;
  if (standing.standing === "revoked" || standing.standing === "blocked") return "danger";
  if (standing.standing === "suspended") return "caution";
  return null;
}

export function composeRecordAmbient(input: {
  scanned: PairAmbientResult | null;
  standing: LiveStanding;
  viewerIsApplicant: boolean;
  agencyName?: string | null;
  seekerName?: string | null;
  tabContent?: string | { text: string; tone: AmbientTextTone } | null;
  /* Membership path (resolver-resolved, never hardcoded): invitation
     cards pass the resolveMembershipPath verdict so an active member
     sentence names its channel. Flows into standingSentenceFor via the
     shared viewer bag; gates and cards without a pair feed leave it
     unset. */
  membershipPath?: MembershipPath | null;
  /* Live route for the pair (item 3): when set, the suggestion slot
     guides to it instead of the standing default. Resolved per card by
     resolveOpenPairItem; gates leave it unset (no pair context). */
  openItem?: OpenPairItem | null;
  /* Dual-live route (item 7): convergence guidance replaces the
     guide. Computed per card by resolveDualLiveRoute; unset
     everywhere else. */
  dualLiveRoute?: { direction: "request" | "offer"; record: "application" | "invitation" } | null;
  /* Record-tab context for the suggestion slot (see standingSuggestionFor):
     lets record tabs redirect or suppress the generic apply-any-time
     default. Unset everywhere else; default behavior preserved. */
  recordTab?: "cancelled" | "rejected" | "expired" | null;
  /* Yield route without scan text (record-tab slot split): when a card
     moves kind narrative to tab content, it passes the narrative's
     route here so the same-kind guide still yields. Unset everywhere
     else; scan-carried routes take precedence. */
  yieldRoute?: PairAmbientRouteKind | null;
  /* Reconsideration closed (Rejected cards only): flows into
     standingSuggestionFor so the rejected-tab pointer retires when
     the pair can no longer appeal. Unset everywhere else. */
  reconsiderationClosed?: boolean;
  /* Membership-review interim (any pair with an undecided review):
     flows into standingSuggestionFor so the suggestion narrates the
     in-flight request while the standing sentence stays. Derived per
     card by resolvePendingMembershipReview; unset everywhere else. */
  pendingReview?: { origin: MembershipReviewOrigin } | null;
  /* Declined membership-review memory (below-interim, feed-derived):
     flows into standingSuggestionFor when no review is pending.
     Derived per card by resolveDeclinedMembershipReview. */
  declinedReview?: DeclinedMembershipReview | null;
}): { text: string; tone: AmbientTextTone } | null {
  const tabText = typeof input.tabContent === "string" ? input.tabContent : (input.tabContent?.text ?? null);
  /* Same-kind yield: when the scan already narrates the pair's live
     route, the guide stands down instead of restating the pending
     state (the card's own record needs no pointer to itself). */
  const narratedRoute = input.scanned?.routeKind ?? input.yieldRoute ?? null;
  const guideYielded = narratedRoute != null && narratedRoute === input.openItem?.kind;
  const parts = [
    input.scanned?.text ?? null,
    standingSentenceFor(input.standing, input),
    standingSuggestionFor(input.standing, input.viewerIsApplicant, {
      agencyName: input.agencyName,
      seekerName: input.seekerName,
      openItem: input.openItem ?? null,
      guideYielded,
      dual: input.dualLiveRoute ?? null,
      recordTab: input.recordTab ?? null,
      reconsiderationClosed: input.reconsiderationClosed ?? false,
      pendingReview: input.pendingReview ?? null,
      declinedReview: input.declinedReview ?? null,
    }),
    tabText,
  ].filter((part): part is string => part != null);
  if (parts.length === 0) return null;
  const tones = [
    input.scanned?.tone ?? null,
    typeof input.tabContent === "string" ? null : (input.tabContent?.tone ?? null),
    standingToneFor(input.standing),
  ].filter((tone): tone is AmbientTextTone => tone != null);
  const tone = tones.length === 0
    ? "neutral"
    : tones.reduce((a, b) => (TONE_SEVERITY[b] > TONE_SEVERITY[a] ? b : a));
  return { text: parts.join(" "), tone };
}

// Check 3 core (shared): UI-008 requires the known unblock date in the
// message. Extends the UI-008 example copy verbatim with the date. Lives
// HERE ONLY — the nudge runner and the fresh-apply Gate-1 both read it,
// so cooler-active users meet the same refusal on both submit paths.
// Presence-based (served unlocks are freshly computed; no client clock).
export function resolveCoolerGateToast(
  requests: ReadonlyArray<{ cooldown_unlock_at?: string | null }>,
): string | null {
  const unlocks = requests
    .map((r) => r.cooldown_unlock_at)
    .filter((v): v is string => v != null);
  if (unlocks.length === 0) return null;
  return cooldownGateToast(formatGateDate(unlocks.sort().at(-1)!));
}

function cooldownGateToast(unlockLabel: string): string {
  return `Limit exceeded. Apply again after ${unlockLabel}.`;
}

function formatGateDate(iso: string): string {
  return new Intl.DateTimeFormat("en-NG", { dateStyle: "medium" }).format(new Date(iso));
}

export interface NudgePendingSides {
  otherSide: boolean;
  thisSide: boolean;
}

// U-050 checks 1-2 per action, evaluated over already-fetched rows (never
// fetches). Reactivation pending sides derive from the lifecycle stage;
// reconsideration pends only with the agency (pending_appeal); reapply pends
// only with the agency (pending reapply row) — cooldown is check 3, not here.
export function resolveNudgePendingSides(
  action: NudgeActionNoun,
  requests: JoinRequestIdentity[],
  viewerUserId: number | null,
  viewerIsApplicant: boolean,
): NudgePendingSides {
  if (action === "reconsideration") {
    return { otherSide: requests.some((r) => r.pending_appeal != null), thisSide: false };
  }
  if (action === "reapplication") {
    return {
      otherSide: requests.some((r) => r.status === "pending" && r.reapplication_message != null),
      thisSide: false,
    };
  }
  let otherSide = false;
  let thisSide = false;
  for (const request of requests) {
    const stage = resolveJoinRequestReactivationStage(request, viewerUserId, viewerIsApplicant);
    if (stage === "agency_requested") {
      if (viewerIsApplicant) thisSide = true;
      else otherSide = true;
    } else if (stage === "seeker_requested" || stage === "agency_accepted") {
      if (viewerIsApplicant) otherSide = true;
      else thisSide = true;
    }
  }
  return { otherSide, thisSide };
}

/* Locked offer/request noun for the Gate-1 reactivation block: the
   pending row's initiator names the artifact ("reactivation offer" when
   the agency offered, "reactivation request" when the seeker asked).
   Side placement mirrors resolveNudgePendingSides exactly and mixed
   sides resolve other-side-first (the documented block precedence);
   unknown initiators (legacy rows without requested_by) read "request"
   — the noun never guesses an offer. */
export function pendingReactivationNoun(
  requests: JoinRequestIdentity[],
  viewerUserId: number | null,
  viewerIsApplicant: boolean,
): "reactivation offer" | "reactivation request" {
  let otherSide: "agency" | "seeker" | null = null;
  let thisSide: "agency" | "seeker" | null = null;
  for (const request of requests) {
    const stage = resolveJoinRequestReactivationStage(request, viewerUserId, viewerIsApplicant);
    if (stage !== "agency_requested" && stage !== "seeker_requested" && stage !== "agency_accepted") {
      continue;
    }
    let initiator: "agency" | "seeker" | null = null;
    const applicantId = viewerIsApplicant ? viewerUserId : (request.user_id ?? null);
    if (request.reactivation_requested_by != null && applicantId != null) {
      initiator = request.reactivation_requested_by === applicantId ? "seeker" : "agency";
    }
    if (stage === "agency_requested") {
      if (viewerIsApplicant) {
        if (thisSide == null) thisSide = initiator;
      } else if (otherSide == null) otherSide = initiator;
    } else if (viewerIsApplicant) {
      if (otherSide == null) otherSide = initiator;
    } else if (thisSide == null) thisSide = initiator;
  }
  const winner = otherSide ?? thisSide;
  return winner === "agency" ? "reactivation offer" : "reactivation request";
}

// U-050 Gate 1 runner: checks 1→2→3 in order, first block wins. Returns the
// exact toast copy when blocked, else null (dialog may open).
// counterpartyName is the agency name (seeker view) or seeker name (agency
// view); this-side blocks address the viewer as "you".
export function runNudgeGateChecks(params: {
  action: NudgeActionNoun;
  requests: JoinRequestIdentity[];
  viewerUserId: number | null;
  viewerIsApplicant: boolean;
  counterpartyName: string;
  includeCooldownCheck: boolean;
}): string | null {
  const sides = resolveNudgePendingSides(
    params.action,
    params.requests,
    params.viewerUserId,
    params.viewerIsApplicant,
  );
  // U-055 copy: one viewer-aware sentence regardless of side (the
  // side checks still order other-side-first for block precedence; only
  // the rendered sentence unified). Action nouns align to duplicate
  // nouns here — vocabulary, not classification (Gate-1 actions carry
  // no backend kind).
  if (sides.otherSide || sides.thisSide) {
    const noun: PendingDuplicateNoun =
      params.action === "reapplication"
        ? "application"
        : params.action === "reactivation"
          ? pendingReactivationNoun(params.requests, params.viewerUserId, params.viewerIsApplicant)
          : "reconsideration";
    return resolvePendingDuplicateToast(params.viewerIsApplicant, noun, params.counterpartyName);
  }
  if (params.includeCooldownCheck) {
    const hit = resolveCoolerGateToast(params.requests);
    if (hit !== null) return hit;
  }
  return null;
}

export function validateDoubleGateMessage(message: string): string | null {
  return message.trim() ? null : "Enter a message before continuing.";
}


