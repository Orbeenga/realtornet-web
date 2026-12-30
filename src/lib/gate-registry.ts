/* Gate registry SSOT (U-052, step model + copy rule U-053). Policy as data, not
   code in callers: each action declares ordered steps[], per-action copy
   templates, and Gate-1 checks; one runner enforces the sequence; the dialog
   renders step N of M as a pure renderer. Profiles: A = single confirm
   (+optional note, no gate); B plain = reason, then final; B severe
   (block/revoke/suspend) = intent, reason, final; C = message, then confirm
   (no-message variants are confirm-only); D = intent, reason, type-the-name
   with Confirm disabled until exact match. Reason vs message vs note stay
   distinct field kinds: reason is backend-required and persisted, message is
   an applicant note on a request, note is an optional acceptance annotation,
   and date is an optional expiry value (admin verification only).
   Gate-1 copy/predicates for nudges stay canonical in
   membership-lifecycle-messages; this module references them, never copies.
   Copy templates use {name} {agency} {target} tokens resolved with
   caller-supplied values (callers own data; the registry owns words). */

import { ApiError } from "@/lib/api/client";
import {
  AGENCY_APPLICATION_ADMIN_REFUSAL,
  AGENCY_APPLICATION_OWNER_REFUSAL,
  composeAgencyApplicationMembershipBlock,
} from "@/lib/agency-application-eligibility";
import { REVIEW_REQUEST_CONFLICT_TOAST } from "@/lib/toast-vocabulary";
import {
  pendingDuplicateNounForKind,
  resolveCoolerGateToast,
  resolvePendingDuplicateToast,
  runNudgeGateChecks,
  validateDoubleGateMessage,
  type NudgeActionNoun,
  type PendingDuplicateNoun,
} from "@/lib/membership-lifecycle-messages";
import {
  resolveReviewCooldownToast,
  standingSentenceFor,
  standingSuggestionFor,
  type LiveStanding,
} from "@/lib/request-qualifier-vocabulary";
import {
  agencyInoperativeReason,
  isAgencyOperative,
} from "@/features/agencies/lib/verification";
import type { Agency } from "@/types";

export type GateProfile = "A" | "B" | "C" | "D";
export type GateFieldKind = "message" | "reason" | "typename" | "note" | "date";
export type PendingExistsKind = "join_request" | "review_request" | "reactivation" | "invitation";
export type GateStepId = "intent" | "fields" | "review" | "confirm";

/* Structural screen-state slices for Gate 1. JoinRequestIdentity in
   membership-lifecycle-messages is not exported, so the join shape is
   restated here field-for-field (the spec asserts assignability by use). */
export interface GateJoinRequest {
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

export interface GateInvitation {
  status?: string | null;
  reactivation_requested_at?: string | null;
  reactivation_requested_by?: number | null;
  agency_name?: string | null;
}

export interface GateReviewRequest {
  status?: string | null;
}

export interface GateAgencyMembership {
  agency_id?: number | null;
  agency_name?: string | null;
  status?: string | null;
}

export interface Gate1Context {
  joinRequests: GateJoinRequest[];
  invitations: GateInvitation[];
  reviewRequests: GateReviewRequest[];
  viewerUserId: number | null;
  viewerIsApplicant: boolean;
  counterpartyName: string;
  includeCooldownCheck: boolean;
  pendingMembershipReviewId?: number | null;
  reviewCooldownUnlockAt?: string | null;
  membershipStatus?: string | null;
  expectedMembershipStatus?: string | null;
  hasUnresolvedMembershipAppeal?: boolean;
  /* Role of the person the action concerns (acceptor for accepts):
     applicant specs pass the viewer's own role, agency specs the target's
     roster role. Null/unknown passes — the server decides. */
  actorRole?: string | null;
  /* The viewer's own agency memberships for agency-application eligibility
     (active and suspended memberships block; blocked/revoked/left/none pass). */
  agencyMemberships?: GateAgencyMembership[];
  agency?: Agency | null;
}

/* Empty context for actions without Gate-1 checks (profiles A/B/D).
   Values are never read (no checks run); stale-view mapping only applies to
   profile C. Provided to keep call sites to one line. */
export function emptyGate1Context(
  viewerUserId: number | null = null,
  viewerIsApplicant = false,
): Gate1Context {
  return {
    joinRequests: [],
    invitations: [],
    reviewRequests: [],
    viewerUserId,
    viewerIsApplicant,
    counterpartyName: "",
    includeCooldownCheck: false,
    pendingMembershipReviewId: null,
  };
}

export interface Gate1Check {
  id: string;
  run: (ctx: Gate1Context) => string | null;
}

export interface GateFieldSpec {
  kind: GateFieldKind;
  label: string;
  placeholder?: string;
  required: boolean;
  blankError: string;
}

/* One sequenced step. Title/body templates resolve {name} {agency} {target}
   with caller tokens; absent title falls back to the action title, absent
   body to the caller description. echo renders drafted values read-only
   (the final-step review point). primaryLabel is "Proceed" except on the
   final step, which carries the action confirm label. */
export interface GateStepSpec {
  id: GateStepId;
  titleTemplate?: string;
  bodyTemplate?: string;
  fields: GateFieldSpec[];
  echo?: ("reason" | "message")[];
  primaryLabel: string;
}

export interface GateCopyTokens {
  name?: string;
  agency?: string;
  target?: string;
  kind?: string;
}

const COPY_TOKENS = ["name", "agency", "target", "kind"] as const;

export const KNOWN_COPY_TOKENS: readonly string[] = COPY_TOKENS;

/* Resolve copy templates. Supplied tokens substitute; missing tokens stay
   literal (loud in screenshots — callers must supply what templates use;
   the spec asserts sample renders leave no braces). */
export function resolveCopyTemplate(template: string, tokens: GateCopyTokens): string {
  let out = template;
  for (const key of COPY_TOKENS) {
    const value = tokens[key];
    if (value != null) out = out.split(`{${key}}`).join(value);
  }
  return out;
}

export function templateTokens(template: string): string[] {
  const found: string[] = [];
  for (const match of template.matchAll(/\{([a-z]+)\}/g)) {
    if (!found.includes(match[1])) found.push(match[1]);
  }
  return found;
}

export type GateActionKind =
  | "accept_reactivation"
  | "approve_join"
  | "accept_review"
  | "withdraw_invitation"
  | "invitation_accept"
  | "invitation_reject"
  | "invitation_reactivation_accept"
  | "invitation_reactivation_reject"
  | "invitation_reactivation_offer"
  | "join_reactivation_reject"
  | "reject_join"
  | "decline_review"
  | "cancel_join"
  | "leave_membership"
  | "suspend_membership"
  | "revoke_membership"
  | "apply"
  | "reapply"
  | "reconsideration_request"
  | "reactivation_request"
  | "invitation_reactivation_request"
  | "membership_review_request"
  | "block_membership"
  | "unblock_membership"
  | "property_submit_for_review"
  | "property_submit_to_admin"
  | "property_withdraw_from_review"
  | "property_resubmit"
  | "property_recall_from_admin"
  | "property_agency_approve"
  | "property_image_delete"
  | "saved_search_delete"
  | "member_nudge"
  | "agency_application"
  | "request_verification"
  | "admin_approve_agency"
  | "admin_reject_agency"
  | "admin_revoke_agency"
  | "admin_suspend_agency"
  | "admin_verify_agency"
  | "admin_mark_agency_action_needed"
  | "admin_verify_property"
  | "admin_reject_property"
  | "admin_revoke_property"
  | "admin_reinstate_property"
  | "admin_reject_permanent_property"
  | "admin_deactivate_user"
  | "admin_reactivate_user"
  | "request_account_deletion"
  | "admin_log_account_deletion_request"
  | "admin_delete_account";

export interface ActionGateSpec {
  action: GateActionKind;
  profile: GateProfile;
  hooks: string[];
  endpoint: string;
  gate1: Gate1Check[];
  steps: GateStepSpec[];
  nudgeNoun?: NudgeActionNoun;
  dialog: boolean;
  destructive?: boolean;
  confirmLabel: string;
  migrated: boolean;
  note?: string;
}

/* U-050 ordered Gate-1 unit (checks 1-2-3, first block wins), one entry per
   nudge noun. The checks run as a unit by lock; the registry does not split
   them. */
function nudgeOrderedCheck(noun: NudgeActionNoun): Gate1Check {
  return {
    id: `nudge-ordered:${noun}`,
    run: (ctx) =>
      runNudgeGateChecks({
        action: noun,
        requests: ctx.joinRequests,
        viewerUserId: ctx.viewerUserId,
        viewerIsApplicant: ctx.viewerIsApplicant,
        counterpartyName: ctx.counterpartyName,
        includeCooldownCheck: ctx.includeCooldownCheck,
      }),
  };
}

/* Same-kind pending check for invitation reactivation: the target invitation
   already requested blocks a second request. Copy reuses the locked
   reactivation noun toast. Callers pass ctx.invitations: [target] only. */
const invitationReactivationPendingCheck: Gate1Check = {
  id: "invitation-reactivation-pending",
  run: (ctx) => {
    const pending = ctx.invitations.find((i) => i.reactivation_requested_at != null);
    if (pending == null) return null;
    // Locked offer/request noun: a reactivation is an offer when the
    // agency initiated it and a request when the seeker did (two-party
    // closed world — the invitee is the seeker side). Legacy rows
    // without requested_by read "request", never a guessed offer.
    let initiator: "agency" | "seeker" | null = null;
    if (pending.reactivation_requested_by != null && ctx.viewerUserId != null) {
      const viewerInitiated = pending.reactivation_requested_by === ctx.viewerUserId;
      initiator =
        viewerInitiated === ctx.viewerIsApplicant
          ? "seeker"
          : "agency";
    }
    const noun: PendingDuplicateNoun = initiator === "agency" ? "reactivation offer" : "reactivation request";
    return resolvePendingDuplicateToast(ctx.viewerIsApplicant, noun, ctx.counterpartyName);
  },
};

/* Membership-review Gate 1 runs in click order: current standing
   first (stale tabs list memberships that moved on — the Revoked tab
   lists by past events, not live status), then pending state (the
   served id plus feed-derived unresolved appeals). Either block
   toasts and the dialog never opens. Absent inputs pass (no signal). */
const membershipReviewStatusCheck: Gate1Check = {
  id: "membership-review-status",
  run: (ctx) => {
    if (ctx.expectedMembershipStatus == null || ctx.membershipStatus === ctx.expectedMembershipStatus) {
      return null;
    }
    // Copy rule: first person with the agency named, then the live
    // standing — never the stale state alone. An active landing reads
    // the member sentence; other standings read neutrally; a missing
    // row honestly reports unverifiable standing instead of guessing.
    // All three derive from the same context (live lookup).
    const agency = ctx.counterpartyName.trim() === "" ? "" : ` with ${ctx.counterpartyName}`;
    const head = `Your membership${agency} is no longer ${ctx.expectedMembershipStatus}.`;
    if (ctx.membershipStatus == null) {
      return `${head} Its current standing could not be verified.`;
    }
    if (ctx.membershipStatus === "active") {
      return `${head} You are now an active member.`;
    }
    return `${head} It is now ${ctx.membershipStatus}.`;
  },
};

const membershipReviewPendingCheck: Gate1Check = {
  id: "membership-review-pending",
  run: (ctx) =>
    ctx.pendingMembershipReviewId != null || ctx.hasUnresolvedMembershipAppeal === true
      ? REVIEW_REQUEST_CONFLICT_TOAST
      : null,
};

const membershipReviewCooldownCheck: Gate1Check = {
  id: "membership-review-cooldown",
  run: (ctx) =>
    ctx.reviewCooldownUnlockAt != null
      ? resolveReviewCooldownToast(ctx.reviewCooldownUnlockAt)
      : null,
};

/* Resolve-time standing check (item 4): approving a join row or accepting
   an invitation refuses revoked/suspended/blocked pairs pre-dialog (the
   server's resolve guard, mirrored — resolution must not silently restore
   past a return path). Copy composes the locked sentence + suggestion per
   viewer; blocked takes the backend's own unblock pointer per viewer (the
   suggestion table stays silent for blocked by design). Left/none/inactive/
   active/unknown pass — the return path stays open and missing signal
   defers to the server. */
const resolveStandingCheck: Gate1Check = {
  id: "resolve-standing",
  run: (ctx) => {
    const standing = ctx.membershipStatus;
    if (standing !== "revoked" && standing !== "suspended" && standing !== "blocked") {
      return null;
    }
    const name = ctx.counterpartyName.trim() === "" ? undefined : ctx.counterpartyName;
    const live: LiveStanding = { kind: "known", standing };
    const sentence = ctx.viewerIsApplicant
      ? standingSentenceFor(live, { viewerIsApplicant: true, agencyName: name })
      : standingSentenceFor(live, { viewerIsApplicant: false, seekerName: name });
    if (standing === "blocked") {
      const pointer = ctx.viewerIsApplicant
        ? `${name ?? "The agency"} must unblock it first.`
        : "Unblock them first.";
      return [sentence, pointer]
        .filter((part): part is string => part != null)
        .join(" ");
    }
    return [sentence, standingSuggestionFor(live, ctx.viewerIsApplicant)]
      .filter((part): part is string => part != null)
      .join(" ");
  },
};

/* Agency Operative Gate-1: the predicate is canonical in verification.ts.
   Missing standing fields defer to the server rather than guessing. */
const agencyOperativeCheck: Gate1Check = {
  id: "agency-operative",
  run: (ctx) => {
    const agency = ctx.agency;
    if (
      agency == null ||
      !("status" in agency) ||
      !("verification_status" in agency) ||
      !("verification_expires_at" in agency)
    ) {
      return null;
    }
    return isAgencyOperative(agency)
      ? null
      : agencyInoperativeReason(agency);
  },
};

/* Blocked-terminal filing check (lead ruling, Phase Q addendum):
   blocked members file nothing — reconsideration appeals and both
   reactivation requests refuse pre-dialog ("permanent" means no
   member-initiated route; the agency may still unblock). Copy composes
   the locked sentence plus the backend's own unblock pointer per viewer
   (the suggestion table stays silent for blocked by design). Every
   other standing passes — only blocked is terminal here. */
/* Invite-path role copy lives HERE ONLY (one resolver). Mirrors the
   server's _refuse_invite_for_role verbatim across its six arms: admins
   are platform governance, never agency members; owners hold one agency
   by invariant. Identity outranks pair state, so role checks run before
   standing checks everywhere they appear. Consumed by the invite-role
   Gate-1 check (accept specs), the invite-target verdict (creation), and
   the legacy token accept page. Unknown/other roles pass — the server
   decides what the client cannot see (e.g. unknown invite emails). */
export function resolveInviteRoleRefusalMessage(
  role: string | null | undefined,
  viewer: { viewerIsApplicant: boolean; action: "invite" | "accept" },
): string | null {
  if (role !== "admin" && role !== "agency_owner") return null;
  if (viewer.viewerIsApplicant) {
    return role === "admin"
      ? "Administrators cannot accept agency invitations."
      : "Agency owners cannot accept agency invitations.";
  }
  if (viewer.action === "invite") {
    return role === "admin"
      ? "Users with the admin role cannot be invited to agencies."
      : "Agency owners cannot be invited to agencies.";
  }
  return role === "admin"
    ? "Cannot accept: administrators cannot join agencies."
    : "Cannot accept: agency owners cannot join agencies.";
}

const inviteRoleCheck: Gate1Check = {
  id: "invite-role",
  run: (ctx) =>
    resolveInviteRoleRefusalMessage(ctx.actorRole, {
      viewerIsApplicant: ctx.viewerIsApplicant,
      action: "accept",
    }),
};

const blockedTerminalCheck: Gate1Check = {
  id: "blocked-terminal",
  run: (ctx) => {
    if (ctx.membershipStatus !== "blocked") {
      return null;
    }
    const name = ctx.counterpartyName.trim() === "" ? undefined : ctx.counterpartyName;
    const live: LiveStanding = { kind: "known", standing: "blocked" };
    const sentence = ctx.viewerIsApplicant
      ? standingSentenceFor(live, { viewerIsApplicant: true, agencyName: name })
      : standingSentenceFor(live, { viewerIsApplicant: false, seekerName: name });
    const pointer = ctx.viewerIsApplicant
      ? `${name ?? "The agency"} must unblock it first.`
      : "Unblock them first.";
    return [sentence, pointer]
      .filter((part): part is string => part != null)
      .join(" ");
  },
};

/* Submit-path Gate-1 role checks: both submit endpoints refuse
   non-seeker/agent roles before anything else (create: before agency
   lookup; reapply: before agency lookup) — admins govern, owners hold
   one agency, neither applies. Unknown/null roles pass (the server
   decides). Copy names the gate in plain words, never a status code. */
const applyRoleCheck: Gate1Check = {
  id: "apply-role",
  run: (ctx) => {
    if (ctx.actorRole === "admin") return "Admins cannot apply to join agencies.";
    if (ctx.actorRole === "agency_owner") return "Agency owners cannot apply to join agencies.";
    return null;
  },
};

const reapplyRoleCheck: Gate1Check = {
  id: "reapply-role",
  run: (ctx) => {
    if (ctx.actorRole === "admin") return "Admins cannot reapply to agencies.";
    if (ctx.actorRole === "agency_owner") return "Agency owners cannot reapply to agencies.";
    return null;
  },
};

/* Agency-application Gate-1 role check: the public intake refuses
   logged-in admins and owners before anything else — same position
   as the join/reapply submit guards. Unknown/null roles pass (the
   server decides, including the anonymous owner_email arm the client
   cannot resolve). Copy comes from the shared eligibility module. */
const agencyApplicationRoleCheck: Gate1Check = {
  id: "agency-application-role",
  run: (ctx) => {
    if (ctx.actorRole === "admin") return AGENCY_APPLICATION_ADMIN_REFUSAL;
    if (ctx.actorRole === "agency_owner") return AGENCY_APPLICATION_OWNER_REFUSAL;
    return null;
  },
};

/* Agency-application membership eligibility check: the applicant's active
   and suspended agency memberships block a fresh agency application, grouped
   as distinct messages per standing (never combined or dropped via active
   precedence). Blocked/revoked/left/inactive/none pass. */
const agencyApplicationMembershipCheck: Gate1Check = {
  id: "agency-application-membership",
  run: (ctx) => composeAgencyApplicationMembershipBlock(ctx.agencyMemberships),
};

/* Reapply Gate-1 standing check: the pair's live membership standing
   refuses after role (server order: role, then standing, then cooldown,
   then row guards). Active/suspended/blocked/revoked members never reach
   the dialog; left/none/inactive pass (the return path); unknown or
   missing standing passes (no signal — the server decides). Copy composes
   the locked standing vocabulary (sentence + suggestion) so the toast
   always matches what the tabs say; active reads its own line (the member
   sentence's "now" misleads as a refusal). */
const reapplyStandingCheck: Gate1Check = {
  id: "reapply-standing",
  run: (ctx) => {
    const standing = ctx.membershipStatus;
    if (
      standing !== "active" &&
      standing !== "suspended" &&
      standing !== "blocked" &&
      standing !== "revoked"
    ) {
      return null;
    }
    const agencyName = ctx.counterpartyName.trim() === "" ? undefined : ctx.counterpartyName;
    if (standing === "active") {
      return `You are already an active member of ${agencyName ?? "the agency"}.`;
    }
    const live: LiveStanding = { kind: "known", standing };
    return [standingSentenceFor(live, { viewerIsApplicant: true, agencyName }), standingSuggestionFor(live, true)]
      .filter((part): part is string => part != null)
      .join(" ");
  },
};

/* Fresh-apply Gate-1 cooler check: the create endpoint enforces the
   3-strike cooler right after agency lookup (same SSOT as reapply), so
   cooler runs second here, after role — unlike reapply, where standing
   runs second. Each endpoint's order is mirrored faithfully; do not
   "align" them. Copy is the shared check-3 sentence, so both submit
   paths refuse identically. Reads served unlocks off the agency's rows. */
const applyCoolerCheck: Gate1Check = {
  id: "apply-cooler",
  run: (ctx) => resolveCoolerGateToast(ctx.joinRequests),
};

/* Fresh-apply Gate-1 standing check: the create endpoint refuses ANY
   existing membership row (active 409 affiliated; blocked 403; anything
   else 409 review-instead), so unlike reapply there is no return-path
   pass set — only none/unknown pass (no row, or no signal with the
   server deciding). Copy composes the locked standing vocabulary; the
   active line reuses the reapply sentence verbatim (same situation).
   Two deviations are deliberate: blocked takes the backend's own
   applicant pointer (the suggestion table stays silent for blocked by
   design), and inactive points at the Unblocked membership tab (whose
   review action is the return path — the locked "apply any time"
   suggestion would contradict the fresh-apply refusal, so the check
   carries its own pointer instead of composing it). */
const applyStandingCheck: Gate1Check = {
  id: "apply-standing",
  run: (ctx) => {
    const standing = ctx.membershipStatus;
    if (standing == null) {
      return null;
    }
    const agencyName = ctx.counterpartyName.trim() === "" ? undefined : ctx.counterpartyName;
    if (standing === "active") {
      return `You are already an active member of ${agencyName ?? "the agency"}.`;
    }
    const live: LiveStanding = { kind: "known", standing };
    const sentence = standingSentenceFor(live, { viewerIsApplicant: true, agencyName });
    if (standing === "blocked") {
      return [sentence, `${agencyName ?? "The agency"} must unblock it first.`]
        .filter((part): part is string => part != null)
        .join(" ");
    }
    if (standing === "inactive") {
      return [sentence, "You can request a review from the Unblocked tab."]
        .filter((part): part is string => part != null)
        .join(" ");
    }
    return [sentence, standingSuggestionFor(live, true)]
      .filter((part): part is string => part != null)
      .join(" ");
  },
};

const applyCancelledRequestCheck: Gate1Check = {
  id: "apply-cancelled-request",
  run: (ctx) => {
    if (!ctx.joinRequests.some((request) => request.status === "cancelled")) {
      return null;
    }
    const agencyName = ctx.counterpartyName.trim() === "" ? undefined : ctx.counterpartyName;
    return `You have a cancelled join request for ${agencyName ?? "the agency"}. Reapply from the Cancelled tab.`;
  },
};

const messageField = (label: string, placeholder: string, required = true): GateFieldSpec => ({
  kind: "message",
  label,
  placeholder,
  required,
  blankError: "Enter a message before continuing.",
});

const reasonField = (label: string, placeholder: string, required = true): GateFieldSpec => ({
  kind: "reason",
  label,
  placeholder,
  required,
  blankError: "Enter a reason before continuing.",
});

const typenameField: GateFieldSpec = {
  kind: "typename",
  label: "",
  required: true,
  blankError: "",
};

const noteField: GateFieldSpec = {
  kind: "note",
  label: "Note",
  placeholder: "Optional note (visible in history)",
  required: false,
  blankError: "",
};

const verificationExpiryField: GateFieldSpec = {
  kind: "date",
  label: "Verification expiry (optional)",
  required: false,
  blankError: "",
};

const PROCEED = "Proceed";

function confirmStep(primaryLabel: string, fields: GateFieldSpec[] = [], bodyTemplate?: string): GateStepSpec {
  return { id: "confirm", fields, primaryLabel, ...(bodyTemplate ? { bodyTemplate } : {}) };
}

function fieldsStep(fields: GateFieldSpec[]): GateStepSpec {
  return { id: "fields", fields, primaryLabel: PROCEED };
}

function reviewStep(primaryLabel: string, echo: ("reason" | "message")[], fields: GateFieldSpec[] = [], bodyTemplate?: string): GateStepSpec {
  return { id: "review", fields, echo, primaryLabel, ...(bodyTemplate ? { bodyTemplate } : {}) };
}

function intentStep(titleTemplate: string | undefined, bodyTemplate: string): GateStepSpec {
  return {
    id: "intent",
    fields: [],
    primaryLabel: PROCEED,
    ...(titleTemplate ? { titleTemplate } : {}),
    bodyTemplate,
  };
}

export const GATE_REGISTRY: Record<GateActionKind, ActionGateSpec> = {
  accept_reactivation: {
    action: "accept_reactivation",
    profile: "A",
    hooks: ["useAcceptJoinRequestReactivation"],
    endpoint: "PATCH /api/v1/join-requests/{requestId}/accept-reactivation/",
    gate1: [agencyOperativeCheck],
    steps: [confirmStep("Accept", [], "Confirm reactivation for {name}. Your application will be pending again.")],
    dialog: true,
    confirmLabel: "Accept",
    migrated: true,
    note: "No note field: endpoint takes no body.",
  },
  approve_join: {
    action: "approve_join",
    profile: "A",
    hooks: ["useApproveAgencyJoinRequest"],
    endpoint: "PATCH /api/v1/agencies/{agencyId}/join-requests/{requestId}/approve",
    gate1: [agencyOperativeCheck, resolveStandingCheck],
    steps: [confirmStep("Approve", [noteField], "Confirm membership for {name}.")],
    dialog: true,
    confirmLabel: "Approve",
    migrated: true,
    note: "Note persists via the optional approve body; blank sends no body.",
  },
  accept_review: {
    action: "accept_review",
    profile: "A",
    hooks: ["useAcceptAgencyReviewRequest"],
    endpoint: "PATCH /api/v1/agencies/{agencyId}/review-requests/{requestId}/accept",
    gate1: [agencyOperativeCheck, inviteRoleCheck, resolveStandingCheck],
    steps: [
      {
        id: "confirm",
        titleTemplate: "Accept {kind}",
        fields: [noteField],
        bodyTemplate: "Confirm membership for {name}.",
        primaryLabel: "Accept",
      },
    ],
    dialog: true,
    confirmLabel: "Accept",
    migrated: true,
  },
  withdraw_invitation: {
    action: "withdraw_invitation",
    profile: "A",
    hooks: ["useWithdrawAgencyInvitation"],
    endpoint: "PATCH /api/v1/agencies/{agencyId}/invitations/{invitationId}/withdraw",
    gate1: [],
    steps: [
      intentStep(undefined, "Withdrawing invitations is permanent. Confirm withdrawal to proceed."),
      confirmStep("Withdraw", [], "Invitations to {name} will not be possible anymore. {target} can see their withdrawn invitation and can express interest."),
    ],
    dialog: true,
    destructive: true,
    confirmLabel: "Withdraw",
    migrated: true,
    note: "No note field: endpoint takes no body. {name} resolves to the invitee email; {target} to their display name (email fallback). Two-step permanent warning per the invitation contract (U-041 addendum); Cancel abandons from both steps. Final body also states the invitee keeps a return path (ruling e).",
  },
  invitation_accept: {
    action: "invitation_accept",
    profile: "A",
    hooks: ["useAcceptAgencyInvitation"],
    endpoint: "PATCH /api/v1/agency-invitations/{invitationId}/accept/",
    gate1: [agencyOperativeCheck, inviteRoleCheck, resolveStandingCheck],
    steps: [confirmStep("Accept", [noteField], "Accept the invitation from {agency}?")],
    dialog: true,
    confirmLabel: "Accept",
    migrated: true,
    note: "Note persists via the optional invitation-accept body (c691854); blank sends no body.",
  },
  invitation_reject: {
    action: "invitation_reject",
    profile: "B",
    hooks: ["useRejectAgencyInvitation"],
    endpoint: "PATCH /api/v1/agency-invitations/{invitationId}/reject/",
    gate1: [],
    steps: [
      {
        id: "fields",
        fields: [reasonField("Reason", "Reason for rejecting (optional)", false)],
        bodyTemplate: "Rejecting ends the invitation. Enter a reason for rejecting your invitation for {agency}.",
        primaryLabel: "Proceed",
      },
      {
        id: "review",
        fields: [],
        echo: ["reason"],
        bodyTemplate: "Invitation from {agency} will be rejected.",
        primaryLabel: "Reject",
      },
    ],
    dialog: true,
    destructive: true,
    confirmLabel: "Reject",
    migrated: true,
    note: "Invitee-only inbox decision, terminal per U-041. Plain-B mirror of invitation_reactivation_reject: optional reason on step 1 (blank sends no body), echo plus consequence line on step 2. Caller title carries (no titleTemplate).",
  },
  invitation_reactivation_offer: {
    action: "invitation_reactivation_offer",
    profile: "A",
    hooks: ["useReactivateInvitation"],
    endpoint: "PATCH /api/v1/agency-invitations/{invitationId}/reactivate/",
    gate1: [],
    steps: [confirmStep("Reactivate", [], "Invitation to {name} will be reactivated.")],
    dialog: true,
    confirmLabel: "Reactivate",
    migrated: true,
    note: "No note field: endpoint takes no body. Agency offer direction (item 5 migration, was direct-fire).",
  },
  join_reactivation_reject: {
    action: "join_reactivation_reject",
    profile: "A",
    hooks: ["useRejectJoinRequestReactivation"],
    endpoint: "PATCH /api/v1/join-requests/{requestId}/reject-reactivation/",
    gate1: [],
    steps: [confirmStep("Reject", [], "The reactivation offer from {agency} will be rejected.")],
    dialog: true,
    destructive: true,
    confirmLabel: "Reject",
    migrated: true,
    note: "Applicant direction is reason-optional (blank sends no body — no machine default since the uniformity fix); the owner direction still requires a reason server-side. Profile A confirm-only. Reverse of accept_reactivation (item 5 migration, was direct-fire).",
  },
  invitation_reactivation_accept: {
    action: "invitation_reactivation_accept",
    profile: "A",
    hooks: ["useAcceptInvitationReactivation"],
    endpoint: "PATCH /api/v1/agency-invitations/{invitationId}/accept-reactivation/",
    gate1: [agencyOperativeCheck, inviteRoleCheck, resolveStandingCheck],
    steps: [confirmStep("Accept", [noteField], "Accept the reactivation offer from {agency}?")],
    dialog: true,
    confirmLabel: "Accept",
    migrated: true,
    note: "Invitee-only in-tab decision on agency-requested expired rows (seeker Pending). Note persists via the optional body; blank sends no body. Single act to membership.",
  },
  invitation_reactivation_reject: {
    action: "invitation_reactivation_reject",
    profile: "B",
    hooks: ["useRejectInvitationReactivation"],
    endpoint: "PATCH /api/v1/agency-invitations/{invitationId}/reject-reactivation/",
    gate1: [],
    steps: [
      {
        id: "fields",
        fields: [reasonField("Reason", "Reason for rejecting (optional)", false)],
        bodyTemplate: "Rejecting ends the invitation. Enter a reason for rejecting your invitation for {agency}.",
        primaryLabel: "Proceed",
      },
      {
        id: "review",
        fields: [],
        echo: ["reason"],
        bodyTemplate: "Invitation from {agency} will be rejected.",
        primaryLabel: "Reject",
      },
    ],
    dialog: true,
    destructive: true,
    confirmLabel: "Reject",
    migrated: true,
    note: "Invitee-only in-tab decision, terminal for both sides. Plain-B mirror of decline_review with an optional reason (invitation-refusal exception: the invitee was solicited, so justification stays voluntary). Caller title carries (no titleTemplate).",
  },
  reject_join: {
    action: "reject_join",
    profile: "B",
    hooks: ["useRejectAgencyJoinRequest"],
    endpoint: "PATCH /api/v1/agencies/{agencyId}/join-requests/{requestId}/reject",
    gate1: [],
    steps: [
      {
        id: "fields",
        fields: [reasonField("Reason", "Reason for rejecting (required)")],
        bodyTemplate:
          "Confirm application rejection for {name}. A reason is required and will be visible to {name}.",
        primaryLabel: "Proceed",
      },
      {
        id: "review",
        fields: [],
        echo: ["reason"],
        bodyTemplate: "The application from {name} will be rejected.",
        primaryLabel: "Reject",
      },
    ],
    dialog: true,
    destructive: true,
    confirmLabel: "Reject",
    migrated: true,
  },
  decline_review: {
    action: "decline_review",
    profile: "B",
    hooks: ["useDeclineAgencyReviewRequest"],
    endpoint: "PATCH /api/v1/agencies/{agencyId}/review-requests/{requestId}/decline",
    gate1: [],
    steps: [
      {
        id: "fields",
        titleTemplate: "Decline {kind}",
        fields: [reasonField("Reason", "Reason for declining (required)")],
        bodyTemplate: "Confirm decline for {name}'s {kind}. A reason is required for decline and will be visible in membership history.",
        primaryLabel: "Proceed",
      },
      {
        id: "review",
        titleTemplate: "Decline {kind}",
        fields: [],
        echo: ["reason"],
        bodyTemplate: "{name}'s {kind} will be declined.",
        primaryLabel: "Decline",
      },
    ],
    dialog: true,
    destructive: true,
    confirmLabel: "Decline",
    migrated: true,
  },
  cancel_join: {
    action: "cancel_join",
    profile: "B",
    hooks: ["useCancelAgencyJoinRequest"],
    endpoint: "PATCH /api/v1/join-requests/{requestId}/cancel/",
    gate1: [],
    steps: [
      fieldsStep([reasonField("Reason", "Reason for cancelling (optional)", false)]),
      reviewStep("Cancel request", ["reason"]),
    ],
    dialog: true,
    destructive: true,
    confirmLabel: "Cancel request",
    migrated: true,
    note: "Self-directed withdrawal: optional reason on step 1 (blank sends no body), echo plus consequence line on step 2. Leave stays required — it severs a live membership.",
  },
  leave_membership: {
    action: "leave_membership",
    profile: "B",
    hooks: ["useLeaveAgencyMembership"],
    endpoint: "PATCH /api/v1/agency-memberships/{membershipId}/leave",
    gate1: [],
    steps: [
      fieldsStep([reasonField("Reason", "Reason for leaving (required, shared with the agency)")]),
      reviewStep("Leave", ["reason"]),
    ],
    dialog: true,
    destructive: true,
    confirmLabel: "Leave",
    migrated: true,
  },
  suspend_membership: {
    action: "suspend_membership",
    profile: "B",
    hooks: ["useSuspendAgencyMembership"],
    endpoint: "PATCH /api/v1/agencies/{agencyId}/agents/{membershipId}/suspend",
    gate1: [],
    steps: [
      intentStep("Suspend {name}?", "This pauses the membership. {name} keeps their role and can return through review."),
      {
        id: "fields",
        fields: [reasonField("Reason", "Reason for suspending (required)")],
        bodyTemplate: "Confirm suspension for {name}. A reason is required and will be visible in membership history.",
        primaryLabel: "Proceed",
      },
      reviewStep("Suspend agent", ["reason"], [], "{name} will be suspended from {agency}."),
    ],
    dialog: true,
    destructive: true,
    confirmLabel: "Suspend agent",
    migrated: true,
  },
  revoke_membership: {
    action: "revoke_membership",
    profile: "B",
    hooks: ["useRevokeAgencyMembership"],
    endpoint: "PATCH /api/v1/agencies/{agencyId}/agents/{membershipId}/revoke",
    gate1: [],
    steps: [
      intentStep("Revoke {name}'s membership?", "This ends the membership permanently. Any future return starts as a fresh decision."),
      {
        id: "fields",
        fields: [reasonField("Reason", "Reason for revoking (required)")],
        bodyTemplate: "Confirm revocation of {name}'s membership. A reason is required and will be visible in membership history.",
        primaryLabel: "Proceed",
      },
      reviewStep("Revoke membership", ["reason"], [], "{name}'s membership will be revoked from {agency}."),
    ],
    dialog: true,
    destructive: true,
    confirmLabel: "Revoke membership",
    migrated: true,
  },
  apply: {
    action: "apply",
    profile: "C",
    hooks: ["useCreateAgencyJoinRequest"],
    endpoint: "POST /api/v1/agencies/{agencyId}/join-request",
    gate1: [
      applyRoleCheck,
      agencyOperativeCheck,
      applyCoolerCheck,
      applyStandingCheck,
      applyCancelledRequestCheck,
    ],
    steps: [],
    dialog: false,
    confirmLabel: "Submit application",
    migrated: true,
    note: "Form owns its UI (no dialog): AgencyJoinRequestForm runs this Gate-1 pre-submit and toasts on block (dialog never opens). Cooler-then-standing-then-cancelled per server order; pending and appealable-rejection guards stay server-side.",
  },
  reapply: {
    action: "reapply",
    profile: "C",
    hooks: ["useReapplyAgencyJoinRequest"],
    endpoint: "POST /api/v1/agencies/{agencyId}/join-requests/reapply/",
    gate1: [reapplyRoleCheck, agencyOperativeCheck, reapplyStandingCheck],
    steps: [
      fieldsStep([messageField("Message", "Reapplication message (optional)", false)]),
      reviewStep("Submit application", ["message"]),
    ],
    nudgeNoun: "reapplication",
    dialog: true,
    confirmLabel: "Submit application",
    migrated: true,
    note: "Reapplication message is applicant payload, not an appeal — optional (backend accepts omitted body and null). Reconsideration after rejection stays required.",
  },
  agency_application: {
    action: "agency_application",
    profile: "A",
    hooks: ["useApplyForAgency"],
    endpoint: "POST /api/v1/agencies/apply",
    gate1: [agencyApplicationRoleCheck, agencyApplicationMembershipCheck],
    steps: [
      intentStep(
        "Before you apply",
        "Application will be reviewed by an admin and if approved, owner account will be promoted to agency owner for managing the agency.",
      ),
      confirmStep("Submit application", [], "Application for {agency} will be submitted for review."),
    ],
    dialog: true,
    confirmLabel: "Submit application",
    migrated: true,
    note: "Two-step Profile A: Gate-1 refuses admins, agency owners, and active/suspended agency memberships pre-submit (blocked/revoked/left/none pass); step 1 discloses admin review and promotion to agency owner, step 2 confirms the drafted agency submission.",
  },
  reconsideration_request: {
    action: "reconsideration_request",
    profile: "C",
    hooks: ["useCreateAgencyReviewRequest"],
    endpoint: "POST /api/v1/agencies/{agencyId}/review-requests",
    gate1: [blockedTerminalCheck],
    steps: [
      fieldsStep([messageField("Message", "Message for the agency owner (required)")]),
      reviewStep("Send request", ["message"]),
    ],
    nudgeNoun: "reconsideration",
    dialog: true,
    confirmLabel: "Send request",
    migrated: true,
  },
  reactivation_request: {
    action: "reactivation_request",
    profile: "C",
    hooks: ["useRequestJoinRequestReactivation", "useRequestJoinRequestReactivationAsApplicant"],
    endpoint: "PATCH /api/v1/.../join-requests/{requestId}/request-reactivation/",
    gate1: [blockedTerminalCheck],
    steps: [confirmStep("Send request")],
    nudgeNoun: "reactivation",
    dialog: true,
    confirmLabel: "Send request",
    migrated: true,
    note: "Two hooks (agency path + applicant path), one action. Expired reactivation takes no message (U-050); confirm-only after Gate 1.",
  },
  invitation_reactivation_request: {
    action: "invitation_reactivation_request",
    profile: "C",
    hooks: ["useRequestInvitationReactivation"],
    endpoint: "POST /api/v1/agency-invitations/{invitationId}/request-reactivation/",
    gate1: [blockedTerminalCheck, invitationReactivationPendingCheck],
    steps: [confirmStep("Send request")],
    nudgeNoun: "reactivation",
    dialog: true,
    confirmLabel: "Send request",
    migrated: true,
    note: "Same-kind pending check over the TARGET invitation only (callers pass ctx.invitations: [target]): the server guards per-invitation, so a pair-wide check would false-block legitimate requests (UI-008). No message — the endpoint takes no body.",
  },
  membership_review_request: {
    action: "membership_review_request",
    profile: "C",
    hooks: ["useCreateAgencyMembershipReviewRequest"],
    endpoint: "POST /api/v1/agencies/{agencyId}/agents/{membershipId}/review-request/",
    gate1: [membershipReviewStatusCheck, membershipReviewPendingCheck, membershipReviewCooldownCheck],
    steps: [
      {
        id: "fields",
        fields: [messageField("Message", "Make your case")],
        primaryLabel: "Proceed",
      },
      {
        id: "review",
        fields: [],
        echo: ["message"],
        bodyTemplate: "Your {kind} will be sent.",
        primaryLabel: "Send request",
      },
    ],
    dialog: true,
    confirmLabel: "Send request",
    migrated: true,
    note: "Seeker review requests on Suspended/Left/Revoked/Inactive tabs (Profile C per lead ruling; mirrors reconsideration_request). Gate-1 runs standing-then-pending: live status must still equal the tab, and the served pending id plus feed-derived unresolved appeals block with one toast. Server emits structured pending_exists (pending duplicate + active/blocked refuses, kind=review_request); the caller mapError reads the envelope message verbatim — the kind noun would misname all three, so no stale-view noun mapping here. Step 1 carries no static body: one spec serves four origins, so each dialog passes its origin-aware line (membershipReviewBodyFor) as the seed-dependent description; the placeholder stays frame-neutral and never repeats it.",
  },
  block_membership: {
    action: "block_membership",
    profile: "D",
    hooks: ["useBlockAgencyMembership"],
    endpoint: "PATCH /api/v1/agencies/{agencyId}/agents/{membershipId}/block",
    gate1: [],
    steps: [
      intentStep(undefined, "This will block {name}. This action cannot be undone."),
      {
        id: "fields",
        fields: [reasonField("Reason", "Reason for blocking (required)")],
        bodyTemplate: "Confirm blocking {name}. A reason is required and will be visible in membership history.",
        primaryLabel: "Proceed",
      },
      {
        id: "review",
        fields: [typenameField],
        echo: ["reason"],
        bodyTemplate: "Confirm blocking {name}. Membership with {agency} will be blocked with no path to appeal.",
        primaryLabel: "Block agent",
      },
    ],
    dialog: true,
    destructive: true,
    confirmLabel: "Block agent",
    migrated: true,
  },
  unblock_membership: {
    action: "unblock_membership",
    profile: "B",
    hooks: ["useUnblockAgencyMembership"],
    endpoint: "PATCH /api/v1/agencies/{agencyId}/agents/{membershipId}/unblock",
    gate1: [],
    steps: [
      {
        id: "fields",
        fields: [reasonField("Reason", "Reason for unblocking (required)")],
        bodyTemplate:
          "Confirm unblock for {name}. A reason is required and will be visible in membership history.",
        primaryLabel: "Proceed",
      },
      {
        id: "review",
        fields: [],
        echo: ["reason"],
        bodyTemplate: "{name} will be unblocked.",
        primaryLabel: "Unblock",
      },
    ],
    dialog: true,
    confirmLabel: "Unblock",
    migrated: true,
    note: "Restorative plain-B mirror of reject_join (no intent, no typename): reason stays required per the bespoke predecessor. Caller title carries (no titleTemplate).",
  },
  property_submit_for_review: {
    action: "property_submit_for_review",
    profile: "A",
    hooks: ["useSubmitPropertyForReview"],
    endpoint: "PATCH /api/v1/properties/{propertyId}/submit-for-review",
    gate1: [agencyOperativeCheck],
    steps: [confirmStep("Submit", [], "{name} will be submitted for agency review.")],
    dialog: true,
    confirmLabel: "Submit",
    migrated: true,
    note: "No note field: endpoint takes no body. Item 5 migration (was direct-fire).",
  },
  property_submit_to_admin: {
    action: "property_submit_to_admin",
    profile: "A",
    hooks: ["useSubmitPropertyToAdmin"],
    endpoint: "PATCH /api/v1/properties/{propertyId}/submit-to-admin",
    gate1: [agencyOperativeCheck],
    steps: [confirmStep("Submit", [], "{name} will be submitted to admin review.")],
    dialog: true,
    confirmLabel: "Submit",
    migrated: true,
    note: "No note field: endpoint takes no body. Item 5 migration (was direct-fire).",
  },
  property_withdraw_from_review: {
    action: "property_withdraw_from_review",
    profile: "A",
    hooks: ["useWithdrawPropertyFromReview"],
    endpoint: "PATCH /api/v1/properties/{propertyId}/withdraw",
    gate1: [],
    steps: [confirmStep("Withdraw", [], "{name} will be withdrawn to draft.")],
    dialog: true,
    confirmLabel: "Withdraw",
    migrated: true,
    note: "No note field: endpoint takes no body. Item 5 migration (was direct-fire).",
  },
  property_resubmit: {
    action: "property_resubmit",
    profile: "A",
    hooks: ["useResubmitProperty"],
    endpoint: "PATCH /api/v1/properties/{propertyId}/resubmit",
    gate1: [agencyOperativeCheck],
    steps: [confirmStep("Resubmit", [], "{name} will be resubmitted for agency review.")],
    dialog: true,
    confirmLabel: "Resubmit",
    migrated: true,
    note: "No note field: endpoint takes no body. Item 5 migration (was direct-fire).",
  },
  property_recall_from_admin: {
    action: "property_recall_from_admin",
    profile: "A",
    hooks: ["useRecallPropertyFromAdminReview"],
    endpoint: "PATCH /api/v1/properties/{propertyId}/recall",
    gate1: [],
    steps: [confirmStep("Recall", [], "{name} will be recalled to agency review.")],
    dialog: true,
    confirmLabel: "Recall",
    migrated: true,
    note: "No note field: endpoint takes no body. Item 5 migration (was direct-fire).",
  },
  property_agency_approve: {
    action: "property_agency_approve",
    profile: "A",
    hooks: ["useAgencyApproveProperty"],
    endpoint: "PATCH /api/v1/properties/{propertyId}/agency-approve",
    gate1: [agencyOperativeCheck],
    steps: [confirmStep("Approve", [], "{name} will be approved and sent to admin.")],
    dialog: true,
    confirmLabel: "Approve",
    migrated: true,
    note: "No note field: endpoint takes no body. Item 5 migration (was direct-fire). Reverse of the reason-dialog agency reject.",
  },
  property_image_delete: {
    action: "property_image_delete",
    profile: "A",
    hooks: ["useDeletePropertyImage"],
    endpoint: "DELETE /api/v1/property-images/{imageId}",
    gate1: [],
    steps: [confirmStep("Delete", [], "This image will be permanently deleted.")],
    dialog: true,
    destructive: true,
    confirmLabel: "Delete",
    migrated: true,
    note: "No note field: endpoint takes no body. Item 5 migration (was direct-fire).",
  },
  saved_search_delete: {
    action: "saved_search_delete",
    profile: "A",
    hooks: ["useDeleteSavedSearch"],
    endpoint: "DELETE /api/v1/saved-searches/{searchId}",
    gate1: [],
    steps: [confirmStep("Delete", [], "{name} will be permanently deleted.")],
    dialog: true,
    destructive: true,
    confirmLabel: "Delete",
    migrated: true,
    note: "No note field: endpoint takes no body. Item 5 migration (was direct-fire).",
  },
  member_nudge: {
    action: "member_nudge",
    profile: "A",
    hooks: ["useNudgeAgencyAgentMembership"],
    endpoint: "POST /api/v1/agencies/{agencyId}/agents/{membershipId}/nudge/",
    gate1: [],
    steps: [confirmStep("Send nudge", [], "{name} will receive a reminder to log back in.")],
    dialog: true,
    confirmLabel: "Send nudge",
    migrated: true,
    note: "No note field: endpoint takes no body. Budget-gated by visibility (dormant rows with nudges_remaining); the terminal no-op returns 200 nudged=false and the caller toasts it honestly. Not destructive: a bell ping, grey final.",
  },
  request_verification: {
    action: "request_verification",
    profile: "A",
    hooks: ["useRequestVerification"],
    endpoint: "POST /api/v1/agencies/{agencyId}/request-verification/",
    gate1: [],
    steps: [
      confirmStep(
        "Request verification",
        [],
        "Verification is granted by an admin. Your request will be added to the admin review queue and admins will be notified.",
      ),
    ],
    dialog: true,
    confirmLabel: "Request verification",
    migrated: true,
    note: "Available when verification_status is unverified or action_needed. The endpoint moves the agency to needs_review, records one event, and notifies admins; repeats are server-authoritative no-ops.",
  },
  admin_approve_agency: {
    action: "admin_approve_agency",
    profile: "A",
    hooks: ["useApproveAgencyApplication"],
    endpoint: "PATCH /api/v1/admin/agencies/{agencyId}/approve",
    gate1: [],
    steps: [confirmStep("Approve", [noteField], "Approve {name}'s agency application.")],
    dialog: true,
    confirmLabel: "Approve",
    migrated: true,
    note: "Admin console action: optional approval note persists as the decision reason; blank falls back to 'Approved by admin.' (backend requires a non-blank reason).",
  },
  admin_reject_agency: {
    action: "admin_reject_agency",
    profile: "B",
    hooks: ["useRejectAgencyApplication"],
    endpoint: "PATCH /api/v1/admin/agencies/{agencyId}/reject",
    gate1: [],
    steps: [
      {
        id: "fields",
        fields: [reasonField("Reason", "Reason for rejecting (required)")],
        bodyTemplate:
          "Rejecting {name}'s agency application requires a reason. The owner will see it.",
        primaryLabel: PROCEED,
      },
      {
        id: "review",
        fields: [],
        echo: ["reason"],
        bodyTemplate: "{name}'s agency application will be rejected.",
        primaryLabel: "Reject",
      },
    ],
    dialog: true,
    destructive: true,
    confirmLabel: "Reject",
    migrated: true,
    note: "Admin console decision: reason is backend-required and emailed to the owner.",
  },
  admin_revoke_agency: {
    action: "admin_revoke_agency",
    profile: "B",
    hooks: ["useRevokeAgencyApproval"],
    endpoint: "PATCH /api/v1/admin/agencies/{agencyId}/revoke",
    gate1: [],
    steps: [
      intentStep(
        "Revoke {name}'s approval?",
        "Revoking ends {name}'s agency ownership. They can request a review.",
      ),
      {
        id: "fields",
        fields: [reasonField("Reason", "Reason for revoking approval (required)")],
        bodyTemplate:
          "Confirm revocation of {name}'s approval. A reason is required and will be visible to the agency owner.",
        primaryLabel: PROCEED,
      },
      reviewStep("Revoke", ["reason"], [], "{name}'s approval will be revoked."),
    ],
    dialog: true,
    destructive: true,
    confirmLabel: "Revoke",
    migrated: true,
    note: "Admin console severe decision (intent + required reason + review echo).",
  },
  admin_suspend_agency: {
    action: "admin_suspend_agency",
    profile: "B",
    hooks: ["useSuspendAgency"],
    endpoint: "PATCH /api/v1/admin/agencies/{agencyId}/suspend",
    gate1: [],
    steps: [
      intentStep(
        "Suspend {name}?",
        "Suspending {name} blocks full agency ownership capabilities. They can appeal the suspension.",
      ),
      {
        id: "fields",
        fields: [reasonField("Reason", "Reason for suspending (required)")],
        bodyTemplate:
          "Confirm suspension of {name}. A reason is required and will be visible to the agency owner.",
        primaryLabel: PROCEED,
      },
      reviewStep("Suspend", ["reason"], [], "{name} will be suspended."),
    ],
    dialog: true,
    destructive: true,
    confirmLabel: "Suspend",
    migrated: true,
    note: "Admin console severe decision (intent + required reason + review echo).",
  },
  admin_verify_agency: {
    action: "admin_verify_agency",
    profile: "A",
    hooks: ["useVerifyAgency"],
    endpoint: "POST /api/v1/agencies/{agencyId}/verify/",
    gate1: [],
    steps: [confirmStep("Verify", [verificationExpiryField], "Mark {name} as verified.")],
    dialog: true,
    confirmLabel: "Verify",
    migrated: true,
    note: "Admin manual verification writer. Optional expiry date lives in the dialog (click-to-open); blank verifies with no expiry.",
  },
  admin_mark_agency_action_needed: {
    action: "admin_mark_agency_action_needed",
    profile: "B",
    hooks: ["useMarkAgencyVerificationActionNeeded"],
    endpoint: "PATCH /api/v1/admin/agencies/{agencyId}/verification/action-needed/",
    gate1: [],
    steps: [
      {
        id: "fields",
        fields: [reasonField("Reason", "Reason action is needed (required)")],
        bodyTemplate:
          "Confirm marking {name} as action needed. A reason is required and will be visible to the agency owner.",
        primaryLabel: PROCEED,
      },
      {
        id: "review",
        fields: [],
        echo: ["reason"],
        bodyTemplate: "{name} will be marked as action needed.",
        primaryLabel: "Mark action needed",
      },
    ],
    dialog: true,
    destructive: true,
    confirmLabel: "Mark action needed",
    migrated: true,
    note: "Admin verification queue decision: reason is backend-required; the agency owner sees it.",
  },
  admin_verify_property: {
    action: "admin_verify_property",
    profile: "A",
    hooks: ["useAdminApproveProperty"],
    endpoint: "PATCH /api/v1/properties/{propertyId}/verify",
    gate1: [],
    steps: [confirmStep("Verify", [], "Approve and publish {name}.")],
    dialog: true,
    confirmLabel: "Verify",
    migrated: true,
    note: "Admin listing moderation: confirms before publishing (was direct-fire). No body fields.",
  },
  admin_reject_property: {
    action: "admin_reject_property",
    profile: "B",
    hooks: ["useAdminRejectProperty"],
    endpoint: "PATCH /api/v1/properties/{propertyId}/admin-reject",
    gate1: [],
    steps: [
      {
        id: "fields",
        fields: [reasonField("Reason", "Reason for rejecting (required)")],
        bodyTemplate:
          "Confirm rejection for {name}. A reason is required and will be visible to the agent.",
        primaryLabel: PROCEED,
      },
      {
        id: "review",
        fields: [],
        echo: ["reason"],
        bodyTemplate: "{name} will be rejected and returned to the agent.",
        primaryLabel: "Reject",
      },
    ],
    dialog: true,
    destructive: true,
    confirmLabel: "Reject",
    migrated: true,
  },
  admin_revoke_property: {
    action: "admin_revoke_property",
    profile: "B",
    hooks: ["useRevokeProperty"],
    endpoint: "PATCH /api/v1/properties/{propertyId}/revoke",
    gate1: [],
    steps: [
      intentStep(
        "Revoke {name}?",
        "This removes the listing from live. The agent and agency can see the revocation reason.",
      ),
      {
        id: "fields",
        fields: [reasonField("Reason", "Reason for revoking (required)")],
        bodyTemplate:
          "Confirm revocation for {name}. A reason is required and will be visible to the agent and agency.",
        primaryLabel: PROCEED,
      },
      reviewStep("Revoke", ["reason"], [], "{name} will be revoked."),
    ],
    dialog: true,
    destructive: true,
    confirmLabel: "Revoke",
    migrated: true,
    note: "Admin listing moderation severe decision (intent + required reason + review echo).",
  },
  admin_reinstate_property: {
    action: "admin_reinstate_property",
    profile: "A",
    hooks: ["useReinstateProperty"],
    endpoint: "PATCH /api/v1/properties/{propertyId}/reinstate",
    gate1: [],
    steps: [confirmStep("Reinstate", [], "{name} will be reinstated to admin review.")],
    dialog: true,
    confirmLabel: "Reinstate",
    migrated: true,
    note: "Admin listing moderation restorative action: confirms before returning to admin review (was direct-fire).",
  },
  admin_reject_permanent_property: {
    action: "admin_reject_permanent_property",
    profile: "B",
    hooks: ["useRejectPermanent"],
    endpoint: "PATCH /api/v1/properties/{propertyId}/reject-permanent",
    gate1: [],
    steps: [
      intentStep(
        "Permanently reject {name}?",
        "This permanently rejects the listing. The agent cannot resubmit it.",
      ),
      {
        id: "fields",
        fields: [reasonField("Reason", "Reason for permanent rejection (required)")],
        bodyTemplate:
          "Confirm permanent rejection of {name}. A reason is required and will be visible to the agent.",
        primaryLabel: PROCEED,
      },
      reviewStep("Reject permanently", ["reason"], [], "{name} will be permanently rejected."),
    ],
    dialog: true,
    destructive: true,
    confirmLabel: "Reject permanently",
    migrated: true,
    note: "Replaces the bespoke permanent-reject dialog (intent + required reason + review echo).",
  },
  admin_deactivate_user: {
    action: "admin_deactivate_user",
    profile: "B",
    hooks: ["useDeactivateAdminUser"],
    endpoint: "POST /api/v1/admin/users/{userId}/deactivate",
    gate1: [],
    steps: [
      intentStep(
        "Deactivate {name}?",
        "Deactivating {name} will block their platform access until they are reactivated.",
      ),
      {
        id: "fields",
        fields: [reasonField("Reason", "Reason for deactivation (required)")],
        bodyTemplate:
          "Confirm deactivation of {name}. A reason is required and is recorded in the audit trail.",
        primaryLabel: PROCEED,
      },
      reviewStep("Deactivate user", ["reason"], [], "{name} will be deactivated."),
    ],
    dialog: true,
    destructive: true,
    confirmLabel: "Deactivate user",
    migrated: true,
    note: "Replaces the bespoke deactivate dialog. Reason is backend-required and recorded in the audit trail.",
  },
  admin_reactivate_user: {
    action: "admin_reactivate_user",
    profile: "A",
    hooks: ["useActivateAdminUser"],
    endpoint: "POST /api/v1/admin/users/{userId}/activate",
    gate1: [],
    steps: [
      confirmStep(
        "Reactivate user",
        [],
        "Restore API access for {name}? They will be able to log in and use the platform again.",
      ),
    ],
    dialog: true,
    confirmLabel: "Reactivate user",
    migrated: true,
    note: "Replaces the bespoke reactivate dialog; endpoint takes no body.",
  },
  request_account_deletion: {
    action: "request_account_deletion",
    profile: "C",
    hooks: ["useRequestMyAccountDeletion"],
    endpoint: "POST /api/v1/users/me/account-deletion-request/",
    gate1: [],
    steps: [],
    dialog: false,
    confirmLabel: "Request deletion",
    migrated: true,
    note: "Dialog-less: AccountDeletionDialog owns the multi-step UI, exact backend blockers, retention copy, type-to-confirm email, and pending status.",
  },
  admin_log_account_deletion_request: {
    action: "admin_log_account_deletion_request",
    profile: "C",
    hooks: ["useCreateAdminAccountDeletionRequest"],
    endpoint: "POST /api/v1/admin/users/{userId}/account-deletion-requests/",
    gate1: [],
    steps: [],
    dialog: false,
    confirmLabel: "Log request",
    migrated: true,
    note: "Dialog-less: LogDeletionRequestDialog owns the required note and optional requester email form.",
  },
  admin_delete_account: {
    action: "admin_delete_account",
    profile: "C",
    hooks: ["useDeleteAdminAccount"],
    endpoint: "POST /api/v1/admin/users/{userId}/account-deletion/",
    gate1: [],
    steps: [],
    dialog: false,
    confirmLabel: "Delete account",
    migrated: true,
    note: "Dialog-less: AdminDeletionRequestsClient confirmation names exact email/id and tombstone effects and renders result counts plus best-effort flags.",
  },
};

/* Attach the U-050 ordered Gate-1 unit to noun-bearing join actions. Kept as
   attachment (not inline) so the unit stays visibly shared, not per-action
   invented. Invitation reactivation keeps its own same-kind check above. */
for (const spec of Object.values(GATE_REGISTRY)) {
  if (spec.nudgeNoun && spec.action !== "invitation_reactivation_request") {
    // Literal checks run first (standing before pending/cooldown, mirroring
    // server order); the nudge unit appends as one locked block.
    spec.gate1 = [...spec.gate1, nudgeOrderedCheck(spec.nudgeNoun)];
  }
}

/* Decline kind word for event-aware copy: what is being declined, in the
   row's own terms. Linked review rows are reconsideration appeals;
   invitation rows resolve by served origin (the lifecycle word matters —
   an invitation reactivation is not a review request); join rows split
   by their markers; everything else is a review request (the decision
   frame — always safe, never wrong). */
export interface DeclineKindRow {
  source_type?: string | null;
  origin?: string | null;
  join_request_id?: number | null;
  reapplied_from_request_id?: number | null;
  reactivation_requested_by?: number | null;
}

export function declineRequestKind(row: DeclineKindRow): string {
  if (row.source_type === "review_request" && row.join_request_id != null) {
    return "reconsideration request";
  }
  if (row.source_type === "invitation") {
    if (row.origin === "withdrawn_interest") return "interest request";
    if (row.origin === "reactivation") return "invitation reactivation request";
    return "review request";
  }
  if (row.reactivation_requested_by != null) return "reactivation";
  if (row.reapplied_from_request_id != null) return "reapplication";
  return "review request";
}

export function resolveActionSpec(action: GateActionKind): ActionGateSpec {
  return GATE_REGISTRY[action];
}

/* Gate 1: first block wins. Pure over screen state; never fetches. */
export function runGate1Checks(spec: ActionGateSpec, ctx: Gate1Context): string | null {
  for (const check of spec.gate1) {
    const toast = check.run(ctx);
    if (toast !== null) return toast;
  }
  return null;
}

export type GateFieldValues = Record<GateFieldKind, string>;

/* Profile D type-the-name copy, resolved from the target name at render and
   validate time (single code path; the field spec carries no copy). Match is
   exact after trim, case-sensitive (GitHub convention). */
export function typenameLabel(target: string): string {
  return `Type "${target}" to confirm`;
}

export function typenameBlankError(target: string): string {
  return `Type "${target}" to continue.`;
}

export function typenameMismatchError(target: string): string {
  return `Type "${target}" exactly to confirm.`;
}

/* Gate 2: blank/invalid per declared field on ONE step. Values arrive
   trimmed. Message blank copy stays canonical via validateDoubleGateMessage
   (asserted in the enforcement spec, not copied). Optional fields (note)
   never error. */
export function validateStepFields(
  fields: GateFieldSpec[],
  values: GateFieldValues,
  typenameTarget?: string,
): Partial<Record<GateFieldKind, string>> {
  const errors: Partial<Record<GateFieldKind, string>> = {};
  for (const field of fields) {
    if (!field.required) continue;
    const value = values[field.kind];
    if (!value) {
      errors[field.kind] =
        field.kind === "message"
          ? (validateDoubleGateMessage(value) ?? field.blankError)
          : field.kind === "typename"
            ? typenameBlankError(typenameTarget ?? "")
            : field.blankError;
      continue;
    }
    if (field.kind === "typename" && value !== (typenameTarget ?? "")) {
      errors[field.kind] = typenameMismatchError(typenameTarget ?? "");
    }
  }
  return errors;
}

export interface PendingExistsSignal {
  kind: PendingExistsKind;
  message: string;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/* Envelope-tolerant pending_exists reader. Production deterministically emits
   capital Detail for dict envelopes while the test transport reads lowercase
   (U-052), and ApiError.detail unwraps lowercase detail only — so the signal
   may sit at detail, detail.Detail, or detail.Detail. Unknown shapes and
   unknown kinds return null (caller falls back to server-verbatim). */
export function extractPendingExists(error: unknown): PendingExistsSignal | null {
  if (!(error instanceof ApiError)) return null;
  const layers: unknown[] = [error.detail];
  const top = asRecord(error.detail);
  if (top) {
    if ("Detail" in top) layers.push(top.Detail);
    if ("detail" in top) layers.push(top.detail);
  }
  for (const layer of layers) {
    const rec = asRecord(layer);
    if (rec?.code !== "pending_exists") continue;
    if (
      rec.kind !== "join_request" &&
      rec.kind !== "review_request" &&
      rec.kind !== "reactivation" &&
      rec.kind !== "invitation"
    ) {
      return null;
    }
    return {
      kind: rec.kind,
      message: typeof rec.message === "string" ? rec.message : "",
    };
  }
  return null;
}

/* Structured-envelope message reader: the human sentence the backend
   attached to a pending_exists signal (stale-view conflicts with
   destination-naming messages). Callers preferring server-verbatim over
   the kind-noun toast read through here — envelope-based, never string
   sniffing. Returns null when no signal (or no message) rides the error. */
export function pendingExistsMessage(error: unknown): string | null {
  const signal = extractPendingExists(error);
  return signal && signal.message !== "" ? signal.message : null;
}

/* Stale-view mapping: a pending_exists from a Gate-1-guarded create resolves
   to the action's Gate-1 toast. Copy follows the backend kind straight to
   its noun (no second classifier); the sentence is viewer-aware. Returns
   null when no locked copy exists (caller surfaces server-verbatim). */
export function resolveStaleViewToast(
  spec: ActionGateSpec,
  kind: PendingExistsKind,
  counterpartyName: string,
  viewerIsApplicant: boolean,
): string | null {
  if (spec.profile !== "C" || !spec.migrated) return null;
  const noun = pendingDuplicateNounForKind(kind);
  if (noun == null) return null;
  return resolvePendingDuplicateToast(viewerIsApplicant, noun, counterpartyName);
}

/* Flat hook-name index for the enforcement spec. */
export const REGISTRY_HOOK_NAMES: ReadonlySet<string> = new Set(
  Object.values(GATE_REGISTRY).flatMap((spec) => spec.hooks),
);
