"use client";

import { Fragment, useState, type ReactNode } from "react";
import Link from "next/link";
import { AlertCircle, CheckCircle2, Info, XCircle, type LucideIcon } from "lucide-react";
import { Badge, Button, EmptyState, ErrorState, LoadingState, PersonAvatar, Skeleton } from "@/components";
import {
  humanizeMachineReasonText,
  isLegacyMachineReason,
  resolveMachineCloseReasonText,
  resolveMultipathResolvedPath,
  resolveReapplyPendingNotice,
  resolveReapplyPendingSeekerAmbient,
  resolveReconsiderationPendingNotice,
  resolveRevokedReviewNotice,
  resolveStatusBadge,
  type AmbientTextTone,
} from "@/lib/membership-lifecycle-messages";
import {
  composeQualifierDecline,
  composeQualifierOutcome,
  legacyUnknownRequestEvent,
  offerEventFor,
  requestEventFor,
  type RequestOrigin,
} from "@/lib/request-qualifier-vocabulary";
import {
  annotateApprovalOrigins,
  annotateInvitationAcceptContext,
  compareTimelineEntriesDesc,
  formatMembershipDateTime,
  isGenuineReactivationAcceptance,
  isInvitationUndoAudit,
  isMultipathSupersededReason,
  isReactivationFlavoredClose,
  isReapplySubmission,
  resolveMultipathResolution,
  timelineEntryKey,
  type ApprovalOrigin,
  type ApprovalOriginRow,
  type AutoCloseWording,
  type CumulativeRequestLifecycleEntry,
  type ExpiredNarrativeEntry,
  type InvitationAcceptRow,
  type MembershipTimelineEntryWithResolution,
} from "./membershipHistory";
import type { MembershipTimelineEntry } from "@/types";
import { formatRoleLabel } from "@/lib/role-labels";

interface MembershipTimelineProps {
  history?: MembershipTimelineEntry[];
  tier: "simple" | "rich";
  isLoading?: boolean;
  isError?: boolean;
  onRetry?: () => void;
  emptyTitle?: string;
  emptyDescription?: string;
  defaultUserDisplayName?: string;
  showHeader?: boolean;
  /** Header contract discriminator (U-019): person = name|role|status|event_count|last_seen, agency = name|verified|event_count */
  entity?: "person" | "agency";
  /** Optional entity link for the header name, passed through. */
  href?: string;
  /** The member's own fixed role. Never derive from entry.author_role (event author ≠ member). */
  role?: string;
  status?: string;
  verified?: boolean;
  lastSeen?: string;
  /** Join rows for approval-origin annotation (U-053 verb rule): approved
      entries correlate to their anchoring row for origin stems composed
      from the request-qualifier vocabulary. Without rows the map renders
      the bare verb. (Replaces labelStage: origin decides, not the
      surface.) */
  originRows?: ApprovalOriginRow[];
  /** Invitation anchors for legacy grant inference (Rule B accept proof)
      and reactivation-accept annotation. Callers pass the pair's loaded
      invitation list; omitted means entries-only inference (Rule B only,
      ambiguity stays quiet). */
  invitations?: InvitationAcceptRow[];
  /** Ambient lifecycle scope for shared-concept labels (reactivation):
      a set scope renders them bare (the parent tab disambiguates),
      omitted scope renders them artifact-qualified (mixed surfaces
      like History need the origin). Join tabs pass "application",
      invitation tabs pass "invitation"; History and mixed surfaces
      omit it. Affects reactivation rows only — every other label is
      scope-independent. */
  labelScope?: TimelineLabelScope | null;
  /** Application-level status badge rendered top-right on the header, independent
      of the membership-status qualifier below. Used where application status and
      membership status need to coexist (e.g., Approved tab showing "approved"
      badge + "active" qualifier). */
  applicationStatus?: string;
  /** Person-entity contact line — forwarded to the canonical TimelineHeader. */
  email?: string;
  /** Person-entity phone line — forwarded to the canonical TimelineHeader. */
  phone?: string | null;
  /** Person-entity avatar — forwarded to the canonical TimelineHeader. */
  avatarUrl?: string | null;
  /** Extra person-entity qualifier lines — forwarded to the canonical TimelineHeader. */
  qualifiers?: string[];
  /** OPT-IN, agency Revoked tab ONLY: renders a sibling notice line below
      unresolved membership-scoped review_request rows (row itself stays
      canonical). All other consumers omit this — canonical rendering
      everywhere else. */
  pendingReviewHighlight?: boolean;
  /** Optional controlled reveal state (rich tier). When provided, the parent
      owns expanded/collapsed and internal state is bypassed — enabling parents
      to gate fetch-more controls behind the reveal (disclosure sequencing:
      never expose "fetch more" while the bounded reveal is still collapsed). */
  expanded?: boolean;
  onExpandedChange?: (expanded: boolean) => void;

  /** OPT-IN, cumulative Cancelled cards ONLY: renders the ephemeral "New"
      marker + reapply-pending ambient adjacent to the pending reapply's
      submission row (entries annotated `isPendingReapply` by the cumulative
      emitter, U-035 family). Agency renders above the row, seeker below —
      matching the migrated hand-rolled loops. All other consumers omit this. */
  pendingReapplyNotice?: {
    viewerIsApplicant: boolean;
    name?: string | null;
    position: "above" | "below";
  };

  /** OPT-IN, agency Rejected cards ONLY: renders the ephemeral "New"
      marker + reconsideration-pending ambient above the appeal's canonical
      event row (entries annotated `isPendingReconsideration` by the
      cumulative emitter, U-035 family, Revoked-mechanism reuse). Caller-gated:
      only the agency Rejected card passes this — never the seeker view. */
  pendingReconsiderationNotice?: {
    seekerName?: string | null;
  };
  /** OPT-IN, Rejected cards both sides: renders the resolved-elsewhere
      notice above decision rows the multipath closer retired (entries
      annotated `multipathResolution` by the cumulative emitter, U-055).
      Permanent (the row stays resolved), so no "New" marker — the copy
      names the resolving tab. */
  multipathResolvedNotice?: {
    viewerIsApplicant: boolean;
    agencyName?: string | null;
    seekerName?: string | null;
  };
  /** OPT-IN, membership cards (Suspended/Revoked/Left, both sides):
      dispatcher output rendered between the header and the rows —
      the same header/ambient/rows order as the join and invitation
      pair cards. Null renders nothing. Rich tier only. */
  headerAmbient?: { text: string; tone: AmbientTextTone } | null;
  /** Surface size for headerAmbient (agency xs, seeker sm). */
  headerAmbientSize?: "xs" | "sm";
}

/* Shared timeline row zebra-banding lives HERE ONLY (canonical MembershipHistoryList
   component). Alternating grey/white row banding by index; consumed by both timeline
   tiers and any surface rendering timeline rows. */
export function timelineRowBandClass(index: number): string {
  return index % 2 === 1 ? "bg-gray-100 dark:bg-gray-800/60" : "";
}

const REDUNDANT_ACTIONS = new Set(["joined", "submitted"]);

/* Canonical shared label map (U-017, verb rule U-053, two-word artifact
   addendum): the sole authority for timeline event labels across both
   tiers. Lifecycle verbs carry their artifact qualifier — Application
   for join-side rows, Invitation where invitation_id proves invitation
   context — so rows read "Application submitted" / "Invitation sent"
   instead of bare verbs. Multi-word labels (origin stems, reactivation
   moments, reviews) and non-lifecycle verbs are untouched. Extended:
   join_request rows carrying reapplied_from_request_id render
   "Application reapplied" (U-017 amendment owed in backend
   DECISIONS.md). Verb rule: agency-decides renders Application approved
   (+ origin stem), invitation self-accept renders Invitation accepted,
   invitation queue-accept renders Restored (owner acted for invitee),
   restoration renders Reinstated, machine closures render Invitation/
   Application auto-closed (artifact by close action). Reactivation
   rows render bare inside their parent tab (the tab's lifecycle
   disambiguates) and artifact-qualified outside it (History and
   other mixed surfaces need the origin): the labelScope param
   carries the ambient lifecycle, and omitted scope means mixed, so
   unknown surfaces stay unambiguous. Requested/accepted/rejected
   rows read Invitation vs Application reactivation by invitation
   context when unscoped (reactivated reads Invitation vs Application
   reactivated); annotated accepts render Invitation reactivation
   accepted. Origin arrives annotated on the entry
   (annotateApprovalOrigins); invitation origin derives from invitation_id
   (C2); fresh/origin-less renders the qualified verb. The audit action
   enum is unchanged (U-014 pattern). Never render "Invitation accepted"
   for an agency decision. labelStage was removed: origin decides, not the
   surface. */
/* Ambient label scope: the lifecycle a timeline is rendered under.
   Parent tabs declare it ("application" on join tabs, "invitation" on
   invitation tabs); mixed surfaces (History, review queues) omit it.
   Lifecycle-shared concepts (reactivation) render bare under a scope
   and artifact-qualified without one. */
export type TimelineLabelScope = "application" | "invitation";

/* History reason-line resolver lives HERE ONLY (one rule). Legacy machine
   text suppresses; multipath markers on CLOSE entries map to the resolving
   path in words (with reactivation flavor from the winning row); the same
   marker anywhere else (a human request row the closer stamped) suppresses
   — machine copy never merges into human rows. Appeal decision notes
   suppress only where their own decision row carries them, else
   render labelled Agency note. Persons render raw. Returns null to
   suppress the line. */
/* Appeal decision-row scan (Settlement Invariant): a generic appeal
   row's decision note leaves the request row only where its own
   decision row carries it — same pair, strictly later, identical
   text (the decision note is copied verbatim, so text equality is
   the correlator; a later fresh-cycle approval never matches).
   Decisions are joined (one-step acceptance) or reinstated
   (unlinked rejoin acceptance). */
function appealDecisionRowExists(
  entry: MembershipTimelineEntry,
  entries: MembershipTimelineEntry[],
): boolean {
  if (entry.reason == null) return false;
  const requestTime = new Date(entry.timestamp).getTime();
  return entries.some(
    (candidate) =>
      candidate !== entry &&
      candidate.source_type === "audit_event" &&
      (candidate.action === "joined" || candidate.action === "reinstated") &&
      candidate.reason === entry.reason &&
      (candidate.agency_id ?? null) === (entry.agency_id ?? null) &&
      (candidate.user_id ?? null) === (entry.user_id ?? null) &&
      new Date(candidate.timestamp).getTime() > requestTime,
  );
}

export function resolveHistoryReasonText(
  entry: MembershipTimelineEntry,
  entries: MembershipTimelineEntry[],
): string | null {
  if (entry.reason == null || isLegacyMachineReason(entry.reason)) return null;
  const resolution = resolveMultipathResolution(entry.reason);
  if (resolution == null) {
    // Generic appeals (human message present — membership rows keep
    // their own response path): the decision note renders labelled
    // unless its decision row carries it. Pending appeals carry no
    // reason and never reach here.
    if (entry.source_type === "review_request" && entry.review_message != null) {
      if (appealDecisionRowExists(entry, entries)) return null;
      return `Agency note: ${entry.reason}`;
    }
    return (
      humanizeMachineReasonText(entry.reason, {
        person: entry.user_display_name,
        agency: entry.agency_name,
      }) ?? entry.reason
    );
  }
  if (
    entry.source_type !== "audit_event" ||
    (entry.action !== "withdrawn" &&
      entry.action !== "rejected" &&
      entry.action !== "reactivation_rejected" &&
      entry.action !== "review_declined")
  ) {
    return null;
  }
  return resolveMachineCloseReasonText(resolution, {
    reactivated: isReactivationFlavoredClose(entries, entry),
  });
}

export function resolveTimelineLabel(
  entry: MembershipTimelineEntry & {
    reapplied_from_request_id?: number | null;
    approvalOrigin?: ApprovalOrigin | null;
    reactivationAccepted?: boolean;
    invitationContext?: boolean;
    closeWording?: AutoCloseWording;
  },
  labelScope?: TimelineLabelScope | null,
): string {
  if (entry.action) {
    // Machine closures (U-055) are system events, never human verdicts:
    // a close action carrying the multipath marker (code or transitional
    // prose) renders auto-closed. Invitation closes withdraw; join closes
    // reject; reactivation closes qualify by invitation context; review
    // closes read the annotated qualifier token (appeal/review/rejoin
    // from the shared vocabulary, membership for blocked-terminal,
    // application for generic appeals — default application when
    // unannotated).
    // NOTE: no bare "declined" action exists anywhere (backend closes
    // write review_declined; verified across app code and migrations),
    // so none is matched here.
    if (
      (entry.action === "withdrawn" ||
        entry.action === "rejected" ||
        entry.action === "reactivation_rejected" ||
        entry.action === "review_declined") &&
      isMultipathSupersededReason(entry.reason)
    ) {
      if (entry.action === "reactivation_rejected") {
        return entry.invitation_id != null ? "Invitation auto-closed" : "Application auto-closed";
      }
      if (entry.action === "review_declined") {
        const wording = entry.closeWording ?? "application";
        return `${wording.charAt(0).toUpperCase() + wording.slice(1)} auto-closed`;
      }
      return entry.action === "withdrawn" ? "Invitation auto-closed" : "Application auto-closed";
    }
    if (entry.action === "joined" || entry.action === "approved") {
      // invitationContext (annotated upstream): a bare accept in a proven
      // invitation-only pair — legacy pre-stamping row or deleted-invitation
      // SET NULL — takes the invitation arm exactly like a stamped row.
      if (entry.invitation_id != null || entry.invitationContext === true) {
        // Reactivation accepted (staging findings a/c): an accept landing
        // strictly after its invitation's reactivation request resolves
        // the reactivation — name it, whoever acted. Three words outside
        // the parent tab (two reactivation lifecycles share History, so
        // the bare form is ambiguous there); bare under a scope.
        // Annotated upstream (decision filter, Accepted synthesis,
        // History feeds).
        if (entry.reactivationAccepted === true) {
          return labelScope == null ? composeQualifierOutcome("expired-invitation", "seeker") : "Reactivation accepted";
        }
        // Queue-accepted interest restores the membership: someone else
        // (the agency owner) acted for the invitee. Self-accepts stay
        // Invitation accepted. Unknown actors fall through to Invitation accepted.
        if (
          entry.actor_id != null &&
          entry.user_id != null &&
          entry.actor_id !== entry.user_id
        ) {
          return "Restored";
        }
        return "Invitation accepted";
      }
      // Origin stems compose qualifier + agency outcome from the shared
      // vocabulary (approval origins are join-side and agency-decided).
      switch (entry.approvalOrigin) {
        case "reapplication":
          return composeQualifierOutcome("cancelled", "agency");
        case "reactivation":
          return composeQualifierOutcome("expired-application", "agency");
        case "reconsideration":
          return composeQualifierOutcome("rejected", "agency");
        default:
          return "Application approved";
      }
    }
    if (entry.action === "sent") return "Invitation sent";
    // Backend "invited" audits read identically to their synthesized
    // "sent" twin: same event, same label on every surface.
    if (entry.action === "invited") return "Invitation sent";
    if (entry.action === "expired") {
      return entry.invitation_id != null ? "Invitation expired" : "Application expired";
    }
    // Rejected audits qualify by artifact on every surface (machine
    // closes already returned above): the join reject and the
    // invitee-note reject both carry their artifact's name.
    if (entry.action === "rejected") {
      return entry.invitation_id != null ? "Invitation rejected" : "Application rejected";
    }
    // Reactivation rows render bare inside their parent tab (the tab's
    // lifecycle disambiguates) and artifact-qualified outside it
    // (History and other mixed surfaces need the origin). The scope is
    // ambient to the render, never stored on the row; omitted scope
    // means mixed, so unknown surfaces stay unambiguous. Unscoped rows
    // read Invitation vs Application by invitation context, like
    // expired rows.
    if (entry.action === "reapplied") {
      if (labelScope != null) return "Reapplied";
      return "Application reapplied";
    }
    if (entry.action === "reactivated") {
      // Genuine acceptances (shared predicate: retired constant or
      // composer-era named form) skip to the qualified verb below.
      // Legacy reapply audits (written as "reactivated" before the
      // split) are everything else join-side: a reapply artifact.
      // Null reads genuine (both writers always set reason, so null
      // is synthetic, never legacy). Invitation context flips the
      // legacy reading: the retired invitation path wrote direct
      // undos as "reactivated" (withdrawn back to pending — never
      // offers, never reapplies; no live writer stamps this action
      // with invitation_id), so those rows read reactivated. The
      // undo rows carry no stamp, so the stamp alone cannot flip
      // them — the frozen undo constant flips them (shared
      // predicate; the stored string names its own artifact).
      if (entry.reason != null && !isGenuineReactivationAcceptance(entry.reason)) {
        if (entry.invitation_id != null || isInvitationUndoAudit(entry.reason)) {
          if (labelScope != null) return "Reactivated";
          return "Invitation reactivated";
        }
        if (labelScope != null) return "Reapplied";
        return "Application reapplied";
      }
      if (labelScope != null) return "Reactivated";
      return entry.invitation_id != null ? "Invitation reactivated" : "Application reactivated";
    }
    if (
      entry.action === "reactivation_requested" ||
      entry.action === "reactivation_accepted" ||
      entry.action === "reactivation_rejected"
    ) {
      // Unscoped rows compose through the vocabulary (invitation context
      // picks the origin); scoped rows stay bare — the parent tab
      // disambiguates. Accepts name the agreement (the join accept is
      // always applicant-side; invitation accepts resolve the
      // reactivation whoever acted), declines compose rejected (R4).
      // Locked offer/request rule: agency-initiated reactivations read
      // "offered", seeker-initiated "requested" (the emitters stamp
      // author_role from requested_by). Missing role stays "requested"
      // (legacy default — never guess an offer).
      const offered = entry.action === "reactivation_requested" && entry.author_role === "agency";
      if (labelScope == null) {
        const origin: RequestOrigin =
          entry.invitation_id != null ? "expired-invitation" : "expired-application";
        if (entry.action === "reactivation_requested") {
          return offered
            ? offerEventFor(origin as "expired-application" | "expired-invitation")
            : requestEventFor(origin);
        }
        if (entry.action === "reactivation_accepted") return composeQualifierOutcome(origin, "seeker");
        return composeQualifierDecline(origin);
      }
      const verb =
        entry.action === "reactivation_requested" ? (offered ? "offered" : "requested")
        : entry.action === "reactivation_accepted" ? "accepted"
        : "rejected";
      return `Reactivation ${verb}`;
    }
    // Fresh-member restoration (lead ruling): a reinstated audit with
    // explicitly null prior_role means the accept created the
    // membership (backend stamps None only when no membership row
    // predated it) — reads created, never reinstated. Absent field
    // keeps legacy Reinstated (old rows predate the stamp).
    if (entry.action === "reinstated" && entry.prior_role === null) return "Membership created";
    const raw = entry.action.replace(/_/g, " ");
    if (entry.action === "review_requested") return legacyUnknownRequestEvent();
    return raw.charAt(0).toUpperCase() + raw.slice(1);
  }
  if (entry.source_type === "join_request") {
    return isReapplySubmission(entry) ? "Application reapplied" : "Application submitted";
  }
  // Linked review rows ARE reconsideration appeals: the reconsideration POST is
  // the sole flow creating join-linked review rows (it 400s non-rejected
  // origins), so linkage presence alone determines origin — identically in
  // History, Rejected, and every other consumer. Unlinked rows keep the
  // generic membership-appeal label.
  if (entry.source_type === "review_request") {
    return entry.join_request_id != null ? requestEventFor("rejected") : legacyUnknownRequestEvent();
  }
  return "Event";
}

// Keyed off the same action/source_type shapes resolveTimelineLabel consumes (U-019).
export function timelineActionBadgeVariant(entry: MembershipTimelineEntry) {
  const action = entry.action;
  if (!action) return "outline" as const;
  if (action === "joined" || action === "reinstated" || action === "approved") return "success" as const;
  if (action === "revoked" || action === "blocked") return "danger" as const;
  if (action === "suspended") return "warning" as const;
  return "outline" as const;
}

function isRedundant(entry: MembershipTimelineEntry, siblings: MembershipTimelineEntry[]): boolean {
  const action = entry.action;
  if (!action || !REDUNDANT_ACTIONS.has(action)) return false;
  const sameDay = siblings.filter(
    (s) =>
      s.id !== entry.id &&
      s.action &&
      new Date(s.timestamp).toDateString() === new Date(entry.timestamp).toDateString(),
  );
  if (action === "joined") return sameDay.some((s) => s.action === "approved");
  if (action === "submitted") return sameDay.some((s) => s.action === "submitted" && s.id !== entry.id);
  return false;
}

/* Timeline header status lives HERE ONLY (U-019: deriving header
   fields from history entries is prohibited). The slot carries live
   standing passed by the caller — never the newest event's label.
   Headers without standing render no status line (the slot is
   conditional, so empty leaves no blank line). Both tiers share it. */
export function resolveTimelineHeaderStatus(status?: string | null): string {
  return status ?? "";
}

// Text-colour counterparts of the shared Badge variant palette (resolveStatusBadge variants)
function statusTextClass(variant: "default" | "warning" | "success" | "danger" | "outline") {
  if (variant === "success") return "text-green-700 dark:text-green-300";
  if (variant === "danger") return "text-red-700 dark:text-red-300";
  if (variant === "warning") return "text-amber-700 dark:text-amber-300";
  return "text-gray-500 dark:text-gray-400";
}

/* Header link targets live HERE ONLY (Rule 20 — one resolver per
   entity, beside their consumer). Agency headers link the agency page;
   person headers link the public agent profile where one exists, else
   nothing (TimelineHeader then falls back to a mailto name link when the
   header carries an email). Every header on every tab calls these —
   nothing builds profile links inline. */
export function resolveAgencyHref(agencyId?: number | null): string | undefined {
  if (agencyId == null) return undefined;
  return `/agencies/${agencyId}`;
}

export function resolvePersonProfileHref(profileId?: number | null): string | undefined {
  if (profileId == null) return undefined;
  return `/agents/${profileId}`;
}

export function TimelineHeader({
  entity = "person",
  name,
  role,
  status,
  verified,
  personVerified,
  eventCount,
  lastSeen,
  applicationStatus,
  email,
  phone,
  avatarUrl,
  qualifiers,
  href,
  layout = "card",
  dormant,
}: {
  entity?: "person" | "agency";
  name: string;
  role?: string;
  status?: string;
  /** Agency verification text slot (agency entities only — person-entity
      callers must not read agency verification into a person badge). */
  verified?: boolean;
  /** Person verification badge (person entities only, e.g. public
      profiles). Renders nothing when false/undefined, so existing
      person headers without it are untouched. */
  personVerified?: boolean;
  /** Optional — member-card headers without a timeline render without a
      count; timeline tiers always pass the computed count. */
  eventCount?: number;
  lastSeen?: string;
  applicationStatus?: string;
  /** Person-entity contact line, rendered directly under the name/role row
      (agency-side member cards) before the status/event-count qualifiers. */
  email?: string;
  /** Person-entity phone line, rendered directly under email (private
      roster surfaces only — never on public cards). Renders nothing
      when null/undefined. */
  phone?: string | null;
  /** Person-entity avatar (profile photo or name initials). Canonical avatar
      block shared by all member-card headers that opt in. */
  avatarUrl?: string | null;
  /** Extra person-entity qualifier lines (specialization, listing count,
      decision reason, ...). Rendered as small gray lines after the
      status/event-count row, before Last seen. */
  qualifiers?: string[];
  /** Optional entity link for the name (agency page, public agent
      profile). Person names without one render plain text — contact
      actions live on the email/phone lines, never on the name. */
  href?: string;
  /** Card (compact member headers) or hero (page-title identity block:
      larger avatar, h1 name — public profile scale, same slots). */
  layout?: "card" | "hero";
  /** Dormant-activity label (person entities only): a highlighted
      warning-tone badge in the status row, fed by the shared isDormant
      rule — never a hand-rolled marker. Renders nothing when
      false/undefined, so existing headers without it are untouched. */
  dormant?: boolean;
}) {
  // Contact actions (industry convention): the email line opens the
  // mailer, the phone line opens the dialer. Both stay platform grey
  // with an underline on hover — never blue links. The name links to
  // the public profile when one resolves, else plain text.
  const emailHref =
    entity === "person" && email?.includes("@") ? `mailto:${email.trim()}` : undefined;
  const telHref = entity === "person" && phone ? `tel:${phone.replace(/\s+/g, "")}` : undefined;
  /* CANONICAL SEPARATION (two distinct items, deliberately not merged):
     1. ENTITY HEADER  — name/role|verified, email, membership status,
        event count, qualifiers, last seen. Describes WHO the record is.
        Rendered in normal flow below.
     2. APPLICATION STATUS — a card-level canonical status of its own
        (approved/rejected/expired/...). It is NOT part of the header
        identity block; it is pinned to the TOP-RIGHT CORNER of the whole
        card via absolute positioning so it reads as belonging to the
        entire card, never bundled inline with the header row. */
  return (
    <div className="relative flex min-w-0 items-center gap-3">
      {/* --- Canonical item 2: application status, card top-right corner --- */}
      {applicationStatus ? (
        (() => {
          const appBadge = resolveStatusBadge(applicationStatus);
          return (
            <Badge variant={appBadge.variant} className="absolute right-0 top-0">
              {appBadge.label}
            </Badge>
          );
        })()
      ) : null}
      {/* --- Canonical item 1: entity header (normal flow) --- */}
      {entity === "person" ? (
        <PersonAvatar name={name} avatarUrl={avatarUrl} size={layout === "hero" ? "xl" : "md"} />
      ) : null}
      <div className={`min-w-0 space-y-1 text-sm text-gray-600 dark:text-gray-400${applicationStatus ? " pr-24" : ""}`}>
        <div className="flex flex-wrap items-start gap-x-2 gap-y-1">
          <div className="flex flex-wrap items-center gap-x-2">
            {layout === "hero" ? (
              <h1 className="text-3xl font-bold tracking-tight text-gray-900 dark:text-white">
                {name}
              </h1>
            ) : href ? (
              <Link href={href} className="font-medium text-gray-900 hover:underline dark:text-white">
                {name}
              </Link>
            ) : (
              <span className="font-medium text-gray-900 dark:text-white">{name}</span>
            )}
            {entity === "person" && personVerified ? <Badge>Verified</Badge> : null}
            {entity === "person" && role ? (
              <span className="text-xs lowercase text-primary ">{formatRoleLabel(role)}</span>
            ) : null}
            {entity === "agency" && verified !== undefined ? (
              <span className={`text-xs ${verified ? "text-green-700 dark:text-green-300" : "text-red-700 dark:text-red-300"}`}>
                {verified ? "Verified" : "Unverified"}
              </span>
            ) : null}
          </div>
        </div>
        {entity === "person" && email ? (
          emailHref ? (
            <a href={emailHref} className="block truncate text-xs text-gray-500 hover:underline dark:text-gray-400">
              {email}
            </a>
          ) : (
            <div className="truncate text-xs text-gray-500 dark:text-gray-400">{email}</div>
          )
        ) : null}
        {entity === "person" && phone ? (
          telHref ? (
            <a href={telHref} className="block truncate text-xs text-gray-500 hover:underline dark:text-gray-400">
              {phone}
            </a>
          ) : (
            <div className="truncate text-xs text-gray-500 dark:text-gray-400">{phone}</div>
          )
        ) : null}
        <div className="flex flex-wrap items-center gap-x-2 text-xs text-gray-400">
          {/* U-019 contract: the status qualifier slot exists on person-entity
              headers ONLY — agency entities are name | verified | event_count.
              Gated here at the shared component so no consumer can reintroduce
              a status qualifier on an agency-entity header. */}
          {entity === "person" && status ? (
            <span className={`lowercase ${statusTextClass(resolveStatusBadge(status).variant)}`}>{status}</span>
          ) : null}
          {entity === "person" && dormant ? <Badge variant="warning">Dormant</Badge> : null}
          {eventCount != null ? (
            <span className="lowercase">{eventCount} event{eventCount === 1 ? "" : "s"}</span>
          ) : null}
        </div>
        {(qualifiers ?? []).filter(Boolean).map((line) => (
          <div key={line} className="text-xs text-gray-500 dark:text-gray-400">{line}</div>
        ))}
        {entity === "person" && lastSeen ? (
          <div className="flex items-center gap-x-2 text-xs text-gray-400">
            <span>Last seen: {lastSeen}</span>
          </div>
        ) : null}
      </div>
    </div>
  );
}

/* Shared ambient callout lives HERE ONLY (canonical component, UI-007).
   Every notification-style ambient on the platform renders through this
   slot: tone-colored padded box with a leading icon, sized per surface
   (agency xs, seeker sm). Recipes unify the pre-flatten callout boxes,
   the Blocked notice, and the dashboard boxes; both color modes ship
   per tone. Callers pass dispatcher output or plain strings plus an
   optional title; no ambient copy, tone, icon, or styling branches
   inline. Children (rare, structured bodies only) replace the text. */
const PAIR_AMBIENT_TONE_STYLE: Record<
  AmbientTextTone,
  { box: string; text: string; icon: LucideIcon }
> = {
  neutral: {
    box: "border-gray-200 bg-gray-50 dark:border-gray-700 dark:bg-gray-950/40",
    text: "text-gray-600 dark:text-gray-300",
    icon: Info,
  },
  info: {
    box: "border-blue-200 bg-blue-50 dark:border-blue-900 dark:bg-blue-950/40",
    text: "text-blue-800 dark:text-blue-200",
    icon: Info,
  },
  caution: {
    // DESIGN.md Amber Warning (#d97706, i.e. amber-600): pending/attention
    // surfaces read orange, not brown. Wash + border unchanged by design.
    box: "border-amber-200 bg-amber-50 dark:border-amber-900 dark:bg-amber-950/40",
    text: "text-amber-600 dark:text-amber-400",
    icon: AlertCircle,
  },
  success: {
    box: "border-green-200 bg-green-50 dark:border-green-900 dark:bg-green-950/40",
    text: "text-green-800 dark:text-green-200",
    icon: CheckCircle2,
  },
  danger: {
    box: "border-red-200 bg-red-50 dark:border-red-900 dark:bg-red-950/40",
    text: "text-red-700 dark:text-red-300",
    icon: XCircle,
  },
};

const PAIR_AMBIENT_TEXT_SIZE = {
  xs: "text-xs",
  sm: "text-sm",
} as const;

export function PairAmbientText({
  text,
  tone,
  size,
  title,
  children,
  role,
}: {
  text?: string;
  tone: AmbientTextTone;
  size: "xs" | "sm";
  title?: string;
  children?: ReactNode;
  /* Live-region role, passed through only where the pre-fold box already
     carried one (login guard alerts, profile status line) — never added
     silently, so assistive-tech behavior is preserved exactly. */
  role?: "alert" | "status";
}) {
  const body = children ?? text ?? null;
  if (body == null && title == null) return null;
  const style = PAIR_AMBIENT_TONE_STYLE[tone];
  const Icon = style.icon;
  return (
    <div role={role} className={`flex gap-2.5 rounded-lg border p-3 ${style.box} ${style.text}`}>
      <Icon aria-hidden className="mt-0.5 h-4 w-4 shrink-0" />
      <div className="min-w-0 flex-1 space-y-1">
        {title != null ? <p className={`font-medium ${PAIR_AMBIENT_TEXT_SIZE[size]}`}>{title}</p> : null}
        {typeof body === "string" ? (
          <p className={PAIR_AMBIENT_TEXT_SIZE[size]}>{body}</p>
        ) : (
          body
        )}
      </div>
    </div>
  );
}

/* Ambient loading placeholder lives HERE ONLY (canonical component).
   Same callout footprint as PairAmbientText (border, padding, icon dot,
   two text lines) so the card does not jump when the text lands. Ambient
   scans read cross-tab feeds that land after the tab's own query, so each
   pair-card ambient holds this slot while its feeds load — first-load
   isLoading only, never background refetches. Tone-neutral by design:
   the tone is unknown until the text resolves. */
export function PairAmbientSkeleton({ size }: { size: "xs" | "sm" }) {
  const line = size === "xs" ? "h-3" : "h-4";
  return (
    <div
      aria-hidden
      className="flex gap-2.5 rounded-lg border border-gray-200 bg-gray-50 p-3 dark:border-gray-700 dark:bg-gray-950/40"
    >
      <Skeleton className="mt-0.5 h-4 w-4 shrink-0 rounded-full" />
      <div className="min-w-0 flex-1 space-y-1.5">
        <Skeleton className={`${line} w-11/12`} />
        <Skeleton className={`${line} w-2/3`} />
      </div>
    </div>
  );
}

export function MembershipTimeline({
  history,
  tier,
  isLoading,
  isError,
  onRetry,
  emptyTitle = tier === "rich" ? "No membership history" : "No events",
  emptyDescription = tier === "rich" ? "Agency membership events will appear here when they exist." : "Events will appear here when they exist.",
  defaultUserDisplayName,
  showHeader = true,
  entity = "person",
  role,
  status,
  verified,
  lastSeen,
  originRows,
  invitations,
  labelScope,
  applicationStatus,
  email,
  phone,
  avatarUrl,
  qualifiers,
  href,
  pendingReviewHighlight,
  expanded: expandedProp,
  onExpandedChange,
  pendingReapplyNotice,
  pendingReconsiderationNotice,
  multipathResolvedNotice,
  headerAmbient,
  headerAmbientSize = "sm",
}: MembershipTimelineProps) {
  const [internalExpanded, setInternalExpanded] = useState(false);
  const isExpanded = expandedProp ?? internalExpanded;

  if (isLoading) {
    if (tier === "rich") {
      return <LoadingState message="Loading membership history..." />;
    }
    return null;
  }

  if (isError) {
    if (tier === "rich") {
      return (
        <ErrorState
          title="Could not load membership history"
          message="There was a problem loading agency membership history."
          onRetry={onRetry}
        />
      );
    }
    return null;
  }

  if (!history || history.length === 0) {
    return <EmptyState title={emptyTitle} description={emptyDescription} />;
  }

  // Invitation-accept context annotates here (shared choke point, both
  // tiers): bare legacy accepts in invitation-only pairs take the
  // invitation arm on every surface, not just the History tab.
  const entries = annotateInvitationAcceptContext(
    originRows == null ? history : annotateApprovalOrigins(history, originRows, history),
    { joinRows: originRows, invitations },
  );

  if (tier === "simple") {
    // Newest-first like the rich tier (U-054 §3: all timelines render
    // newest-first). Emitters still build ascending; display sorts here.
    const sorted = [...entries].sort(compareTimelineEntriesDesc);

    const visible = sorted.filter((entry) => !isRedundant(entry, sorted));

    const headerName = defaultUserDisplayName ?? sorted[0]?.user_display_name ?? sorted[0]?.agency_name ?? "Unknown";
    const headerStatus = resolveTimelineHeaderStatus(status);
    const eventCount = sorted.length;

    return (
      <div className="space-y-2">
        {showHeader ? (
          <TimelineHeader
            entity={entity}
            name={headerName}
            role={role}
            status={headerStatus}
            verified={verified}
            eventCount={eventCount}
            lastSeen={lastSeen}
            applicationStatus={applicationStatus}
            email={email}
            phone={phone}
            avatarUrl={avatarUrl}
            qualifiers={qualifiers}
            href={href}
          />
        ) : null}
        {visible.map((entry, index) => (
          <p
            key={timelineEntryKey(entry)}
            className={`text-sm leading-6 text-gray-700 dark:text-gray-300 ${
              timelineRowBandClass(index)
            }`}
          >
            {/* Shared zebra banding lives HERE ONLY (canonical timeline component).
                Light pair: transparent / gray-50. Dark pair: transparent / white/5. */}

            {resolveTimelineLabel(entry, labelScope)} - {formatMembershipDateTime(entry.timestamp)}
          </p>
        ))}
      </div>
    );
  }

  // Single uniform chronological sort by each row's OWN timestamp — U-035:
  // request and resolution are independent entries with genuine timestamps;
  // no resolvedAt substitution, identical to History. Direction is always
  // descending (newest first); no per-consumer direction.
  // Canonical newest-first order (lead answer 2): the shared tier always
  // sorts descending with the PK tiebreak. No per-consumer direction.
  const sortedHistory = [...entries].sort(compareTimelineEntriesDesc);

  const showAllEntries = isExpanded;
  const visibleEntries = showAllEntries ? sortedHistory : sortedHistory.slice(0, 2);
  const hasMoreEntries = sortedHistory.length > 2;

  const headerName = defaultUserDisplayName ?? sortedHistory[0]?.user_display_name ?? sortedHistory[0]?.agency_name ?? "Unknown";
  const headerStatus = resolveTimelineHeaderStatus(status);
  const eventCount = sortedHistory.length;

  return (
    <div className="space-y-3">
      {showHeader ? (
        <TimelineHeader
          entity={entity}
          name={headerName}
          role={role}
          status={headerStatus}
          verified={verified}
          eventCount={eventCount}
          lastSeen={lastSeen}
          applicationStatus={applicationStatus}
          email={email}
          phone={phone}
          avatarUrl={avatarUrl}
          qualifiers={qualifiers}
          href={href}
        />
      ) : null}
      {headerAmbient ? (
        <PairAmbientText text={headerAmbient.text} tone={headerAmbient.tone} size={headerAmbientSize} />
      ) : null}
      {visibleEntries.map((entry, index) => {
        const entryId = timelineEntryKey(entry);
        const label = resolveTimelineLabel(entry, labelScope);
        const reasonText = resolveHistoryReasonText(entry, entries);
        /* Pending-review NOTICE — OPT-IN (pendingReviewHighlight, consumed
           only by the agency Revoked tab). Per the locked design spec: the
           event row is ALWAYS canonical — same zebra banding, same neutral
           outline badge treatment (U-019 variant map) — the row itself
           never changes. The only conditional element is a SIBLING notice
           line rendered below the row (canonical ambient text style, no
           background block) while the membership-scoped review_request is
           unresolved; on resolution the notice unmounts and nothing else
           ever differed. Derived from live row data per O-002 — no stored
           seen/resolved flag.
           Resolution derivation (Fix 3, post phase_u_011): the backend no
           longer grafts `review_response` onto the request row — a decline
           is its OWN audit_event (`review_declined`), accept writes
           `reinstated`. So "unresolved" = no resolution audit event for
           the same agency+user with a timestamp AFTER this request's.
           Both resolution actions reach this component via
           getRevokedMembershipHistory's resolutionRows (single SSOT
           filter). `review_message == null` still excludes generic
           (ReviewRequest-table) rows, whose pending state is tracked by
           their own `review_response` column. */
        const isMembershipReviewRow =
          entry.source_type === "review_request" && entry.review_message == null;
        /* U-035 (supersedes the single-row fold): the request row and its
           resolution row are ALWAYS two distinct, permanent, canonical rows.
           The request row keeps its "Review requested" badge permanently —
           the badge never mutates in place. The `reviewResolution` annotation
           from getRevokedMembershipHistory is used ONLY to decide whether the
           ephemeral "New" marker + ambient notice is shown on the UNRESOLVED
           request row (discharges when a resolution row exists). An
           unresolved-but-audit-less row (legacy pre-phase_u_011 decline)
           yields undefined -> renders as unresolved
           (DEF-U-LEGACY-DECLINE-BACKFILL-001). Resolution audit events render
           as their own rows via the generic badge path below (reinstated ->
           success "Reinstated", review_declined -> outline "Review declined").
           The "New" marker + ambient notice are gated to the agency tab via
           pendingReviewHighlight (entity-gate — never leaked to the seeker
           view). */
        const resolutionAction: MembershipTimelineEntryWithResolution["reviewResolution"] =
          isMembershipReviewRow
            ? (entry as MembershipTimelineEntryWithResolution).reviewResolution
            : undefined;
        const isPendingReviewRow =
          isMembershipReviewRow &&
          !resolutionAction &&
          Boolean(pendingReviewHighlight);
        /* Hoist the sibling-notice computation (instead of an IIFE-in-JSX, which
           Turbopack's JSX parser rejects when nested in a ternary) so the
           render below is a plain conditional. The notice + "New" marker are
           agency-gated via pendingReviewHighlight (entity-gate — never leaked
           to the seeker view. */
        const pendingNotice =
          isPendingReviewRow
            ? resolveRevokedReviewNotice({ seekerName: entry.user_display_name })
            : null;
        // Ephemeral reapply-pending notice (U-035 family, cumulative Cancelled
        // cards only): discharges when the pending reapply resolves (the
        // emitter stops annotating the row). Text derives in the canonical
        // ambient family; this component only positions it.
        const reapplyNotice =
          pendingReapplyNotice != null &&
          (entry as CumulativeRequestLifecycleEntry).isPendingReapply === true
            ? pendingReapplyNotice.viewerIsApplicant
              ? resolveReapplyPendingSeekerAmbient({ agencyName: pendingReapplyNotice.name })
              : resolveReapplyPendingNotice({ seekerName: pendingReapplyNotice.name })
            : null;
        const reapplyNoticeBlock = reapplyNotice ? (
          <div className="mb-2 space-y-1">
            <Badge variant="default">New</Badge>
            <PairAmbientText text={reapplyNotice.text} tone={reapplyNotice.tone} size="xs" />
          </div>
        ) : null;
        // Ephemeral reconsideration-pending notice (U-035 family, agency
        // Rejected cards only): discharges when the appeal resolves (the
        // emitter stops annotating the row). Text derives in the canonical
        // ambient family; this component only positions it, above the row.
        const reconsiderNotice =
          pendingReconsiderationNotice != null &&
          (entry as CumulativeRequestLifecycleEntry).isPendingReconsideration === true
            ? resolveReconsiderationPendingNotice({ seekerName: pendingReconsiderationNotice.seekerName })
            : null;
        const reconsiderNoticeBlock = reconsiderNotice ? (
          <div className="mb-2 space-y-1">
            <Badge variant="default">New</Badge>
            <PairAmbientText text={reconsiderNotice.text} tone={reconsiderNotice.tone} size="xs" />
          </div>
        ) : null;
        // Multipath resolved-elsewhere notice (U-055): superseded decision
        // rows keep their row (audit trail) with the machine reason
        // suppressed; this sibling line names where the pair resolved.
        // Path only — the card above carries live standing. Permanent —
        // no "New" marker (resolved, not pending).
        const multipathResolution = (entry as CumulativeRequestLifecycleEntry).multipathResolution;
        const multipathNoticeBlock =
          multipathResolvedNotice != null && multipathResolution != null ? (
            <div className="mb-2 space-y-1">
              <PairAmbientText
                text={resolveMultipathResolvedPath({
                  kind: "application",
                  resolution: multipathResolution,
                })}
                tone="neutral"
                size="sm"
              />
            </div>
          ) : null;

        return (
          <Fragment key={entryId}>
            {/* New-review notice + emphasis marker. Placed ABOVE the pending
                request row it introduces (operator request): it leads the entry
                as a pointer to Review Requests. Gating + computation unchanged
                (isPendingReviewRow); only the render position moved. */}
            {pendingNotice ? (
              <div className="mb-2 space-y-1">
                <Badge variant="default">New</Badge>
                <PairAmbientText text={pendingNotice.text} tone={pendingNotice.tone} size="xs" />
              </div>
            ) : null}
            {reapplyNoticeBlock != null && pendingReapplyNotice?.position === "above"
              ? reapplyNoticeBlock
              : null}
            {reconsiderNoticeBlock}
            {multipathNoticeBlock}
            <div
              // Shared zebra banding (grey/white alternating), no borders — same
              // pairing as the simple tier, defined here only (canonical component).
              className={`px-4 py-3 text-sm ${timelineRowBandClass(index)}`}
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="text-xs text-gray-500 dark:text-gray-400">
                  {formatMembershipDateTime(entry.timestamp)}
                </div>
                {label !== "Event" ? (
                  /* U-035: every row renders its OWN canonical badge —
                     "Review requested" stays on the request row permanently
                     (never mutated in place); resolution audit rows render
                     their own badge via the shared variant map (reinstated ->
                     success "Reinstated", review_declined -> outline
                     "Review declined"). */
                  <Badge variant={timelineActionBadgeVariant(entry)}>
                    {label}
                  </Badge>
                ) : null}
              </div>
              {/* U-054 Expired conversion: the U-022d narrative wording rides
                  narrative_text verbatim as the row's primary text, beside
                  the canonical badge. */}
              {(entry as ExpiredNarrativeEntry).narrative_text ? (
                <p className="mt-2 whitespace-pre-wrap text-gray-600 dark:text-gray-400">{(entry as ExpiredNarrativeEntry).narrative_text}</p>
              ) : null}
              {reasonText != null ? (
                <p className="mt-2 whitespace-pre-wrap text-gray-600 dark:text-gray-400">{reasonText}</p>
              ) : null}
            {entry.cover_note ? (
              <p className="mt-2 whitespace-pre-wrap text-gray-600 dark:text-gray-400">{entry.cover_note}</p>
            ) : null}
            {/* U-032 reapply artifact: the reapplication message renders verbatim
                on its own cycle's submit row (canonical surface — both History
                tabs consume this component). Optional field; null = no message. */}
            {entry.reapplication_message ? (
              <p className="mt-2 whitespace-pre-wrap text-gray-600 dark:text-gray-400">{entry.reapplication_message}</p>
            ) : null}
            {entry.portfolio_details ? (
              <p className="mt-2 whitespace-pre-wrap text-gray-600 dark:text-gray-400">{entry.portfolio_details}</p>
            ) : null}
                        {entry.review_message ? (
              <p className="mt-2 whitespace-pre-wrap text-gray-600 dark:text-gray-400">{entry.review_message}</p>
            ) : null}
            {entry.review_response ? (
              <p className="mt-2 whitespace-pre-wrap text-gray-600 dark:text-gray-400">{entry.review_response}</p>
            ) : null}
            {(entry as CumulativeRequestLifecycleEntry).cycle_number != null ? (
              <p className="mt-0.5 text-xs text-gray-400">
                Cycle: {(entry as CumulativeRequestLifecycleEntry).cycle_number}
              </p>
            ) : null}
            {/* U-035: resolution messages belong to the resolution's OWN row
                (its own reason/review_message fields render above). Nothing is
                merged into the request row. */}
            </div>
            {reapplyNoticeBlock != null && pendingReapplyNotice?.position === "below"
              ? reapplyNoticeBlock
              : null}
          </Fragment>
        );
      })}
      {hasMoreEntries ? (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={() =>
            onExpandedChange ? onExpandedChange(!isExpanded) : setInternalExpanded(!isExpanded)
          }
        >
          {isExpanded ? "Hide" : `View ${sortedHistory.length - 2} more events`}
        </Button>
      ) : null}
    </div>
  );
}
