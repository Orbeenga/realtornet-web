"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Badge, Button, Card, CardBody, EmptyState, ErrorState, LoadingState } from "@/components";
import { normalizeAppRole, parseDeepLinkTabs } from "@/features/auth/navigation";
import { useGatedAction } from "@/hooks/useGatedAction";
import { emptyGate1Context, pendingExistsMessage, type GateFieldValues } from "@/lib/gate-registry";
import { ApiError } from "@/lib/api/client";
import { useAuth } from "@/features/auth/AuthContext";
import { AgencyDirectoryClient } from "@/features/agencies/components/AgencyDirectoryClient";
import { MembershipTimeline, PairAmbientSkeleton, PairAmbientText, resolveAgencyHref, TimelineHeader } from "@/features/agencies/components/MembershipHistoryList";
import { ConfirmDestructiveDialog } from "@/components/ui/ConfirmDestructiveDialog";
import { isVerifiedAgency } from "@/features/agencies/lib/verification";
import {
  annotateCloseWording,
  annotateReactivationAcceptedJoins,
  countDistinctEntities,
  dedupeReapplyTwins,
  getApprovedDownstreamEvents,
  getApprovedRequestCycleHistory,
  getInvitationDecisionResults,
  getInvitationPostAnchorDownstreamEvents,
  getJoinPostAnchorDownstreamEvents,
  getMembershipHistoryByAction,
  getPairStandingDownstreamEvents,
  getRejectedAppealHistory,
  getRejectedDecisionHistory,
  getRevokedMembershipHistory,
  groupMyInvitationCycles,
  groupMyJoinRequestCycles,
  isMachineClosedInvitation,
  isMultipathSupersededReason,
  isPairActive,
  pairHasUnresolvedMembershipAppeal,
  resolveAcceptedInvitationTimeline,
  resolveActivePairAmbient,
  resolveApplicationMessage,
  resolveCardTerminalAnchor,
  resolveCancelledCardTerminalAnchor,
  resolveCumulativeRequestLifecycleTimeline,
  resolveCycleWindowEnd,
  resolveExpiredNarrativeTimeline,
  resolveExpiredPairBadgeStatus,
  resolveInvitationColumnTimeline,
  resolveInvitationDecided,
  resolveInvitationMultipathResolution,
  resolveJoinCardPairResolution,
  resolveJoinExpiredPairResolution,
  resolveDualLiveRoute,
  resolveMembershipPath,
  resolveMembershipStandingAmbient,
  resolveOpenPairItem,
  resolvePairWinScan,
  resolveRowAmbientResolution,
  scopeRejectedInvitationHistory,
  selectInvitationHistoryExtras,
  collectReactivationRejectedInvitationIds,
  compareTimelineEntriesDesc,
  formatMembershipDateTime,
  resolvePendingMembershipReview,
  resolveDeclinedMembershipReview,
  type ApprovalOriginRow,
  type ReactivationInvitationRef,
} from "./membershipHistory";
import type { AgencyInvitationResponse, MyAgencyMembershipResponse } from "@/types";
import {
  useAcceptAgencyInvitation,
  useAgencies,
  useAcceptInvitationReactivation,
  useAcceptJoinRequestReactivation,
  useCancelAgencyJoinRequest,
  useCreateAgencyMembershipReviewRequest,
  useCreateAgencyReviewRequest,
  useInvitationEventsBatch,
  useLeaveAgencyMembership,
  useMembershipHistory,
  useMyAgencyInvitations,
  useMyAgencyJoinRequests,
  useMyAgencyMemberships,
  useReapplyAgencyJoinRequest,
  useRejectAgencyInvitation,
  useRejectInvitationReactivation,
  useRejectJoinRequestReactivation,
  useRequestInvitationReactivation,
  useRequestJoinRequestReactivationAsApplicant,
} from "@/features/agencies/hooks";
import {
  composeRecordAmbient,
  isReactivationMarkerBlocking,
  resolveJoinRequestReactivationStage,
  resolvePairAmbient,
  resolvePairAmbientForRecords,
  splitRecordScan,
} from "@/lib/membership-lifecycle-messages";
import { declinedReviewSuggestionFor, membershipReviewBodyFor, pendingReviewSuggestionFor, qualifierFor, requesterCtaFor, resolveLiveStanding, resolveReviewDecisionToast, resolveSeekerReactivationRejectToast, standingSentenceFor, REACTIVATION_REQUESTED_TOAST, REQUEST_SUBMITTED_TOAST } from "@/lib/request-qualifier-vocabulary";
import {
  AGENCY_LEAVE_ACTIVE_LISTINGS_TOAST,
  AGENCY_LEAVE_FAILED_TOAST,
} from "@/lib/toast-vocabulary";

type MyAgenciesTab = "agencies" | "requests" | "invitations" | "memberships";

/* Runtime tab/sub id lists for the ?tab=/&sub= deep-link reader (the
   unions above are types, erased at runtime — these mirror them;
   tab-id-drift §4 pins the mirror). */
const MY_AGENCIES_TABS = ["agencies", "requests", "invitations", "memberships"] as const;
const SEEKER_SUB_TABS = {
  invitations: ["pending", "accepted", "rejected", "expired", "withdrawn"],
  requests: ["pending", "approved", "rejected", "expired", "cancelled"],
  memberships: ["active", "suspended", "left", "revoked", "blocked", "inactive", "history"],
} as const;
type SeekerSubTab<T extends keyof typeof SEEKER_SUB_TABS> = (typeof SEEKER_SUB_TABS)[T][number];

const COOLDOWN_WINDOW_DAYS = 30;
const COOLDOWN_LIMIT = 3;



/* DEF-U-COOLDOWN-UNLOCK-DATE-MISMATCH-001(a): the reapply unlock date is
   SERVER-COMPUTED — `cooldown_unlock_at` (ISO datetime | null) is returned on
   every /join-requests/mine/ row, per (user, agency) pair, computed unpaginated
   as max(decided_at among >=3 in-window cancellations) + 30d. That is the exact
   date the reapply 403 enforces (backend test:
   test_my_join_requests_cooldown_unlock_at_matches_server_gate). The former
   local 3rd-oldest-cancellation + 30d derivation is DELETED — the frontend no
   longer re-derives gate math (single source of truth: the backend gate).
   null = gate not tripped, reapply allowed. */



/* Seekers/Agency-history per-agency group (Rule 20/22 mirror of the agency
   side's AgencyMemberHistoryGroup): one cursor-paginated feed PER AGENCY
   (agency_id) via the canonical useMembershipHistory feed — never a per-tab
   aggregate. The agency group block is always visible; the 2-row cap + "View
   more" reveal, zebra banding, and the persona/header all come from the
   canonical MembershipTimeline rich tier. This makes the seeker History tab
   symmetric with the agency Membership history tab (grouped by agency_id here,
   user_id there), with per-entity disclosure-gated pagination (U-036/U-037). */
function SeekerAgencyHistoryGroup({
  agency,
  enabled,
  originRows,
  invitations,
}: {
  agency: { agency_id: number; agency_name: string; status?: string; verified?: boolean };
  enabled: boolean;
  originRows?: ApprovalOriginRow[];
  invitations?: ReactivationInvitationRef[];
}) {
  const feed = useMembershipHistory(enabled && Boolean(agency.agency_id), agency.agency_id);
  const [expanded, setExpanded] = useState(false);
  /* Disclosure sequencing (U-036): the FETCH control ("Load more events") only
     renders once the bounded reveal is expanded. Collapsed state exposes only
     the count-based "View N more events" reveal. Never both at once. */
  return (
    <div key={agency.agency_id} className="space-y-3">
      {/* Entity-scoped header (U-019 agency contract): the group is per AGENCY,
          so the canonical TimelineHeader renders the agency identity
          (name | verified | event-count) — never the seeker's person header. */}
      <MembershipTimeline
        tier="rich"
        entity="agency"
        verified={agency.verified}
        history={dedupeReapplyTwins(annotateCloseWording(annotateReactivationAcceptedJoins(feed.data ?? [], invitations ?? []), { memberStatus: agency.status }))}
        originRows={originRows}
        invitations={invitations}
        isLoading={feed.isLoading}
        isError={feed.isError}
        onRetry={() => {
          feed.refetch();
        }}
        defaultUserDisplayName={agency.agency_name}
        href={resolveAgencyHref(agency.agency_id)}
        expanded={expanded}
        onExpandedChange={setExpanded}
      />
      {expanded && feed.hasMore ? (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={feed.loadMore}
          disabled={feed.isFetchingNextPage}
        >
          {feed.isFetchingNextPage ? "Loading..." : "Load more events"}
        </Button>
      ) : null}
    </div>
  );
}

/* Merged agency-requested expired row on seeker Pending (contract): the
   invitee decides here — Accept creates membership at once, Reject is
   terminal. Pending state plus CTAs only (action-tab purity, no ambient,
   no history): the row reads as pending, mirroring fresh rows, while the
   "Reactivation requested" canonical row lives on Expired. Decided rows
   vanish here (the audit feed is the only decided signal); the row keeps
   living on Expired with its result row. Pure section of the U-054 pair
   card: visibility is decided by the caller. */
function SeekerPendingExpiredSection({
  invitation,
  acceptLoading,
  rejectLoading,
  onAccept,
  onReject,
}: {
  invitation: AgencyInvitationResponse;
  acceptLoading: boolean;
  rejectLoading: boolean;
  onAccept: () => void;
  onReject: () => void;
}) {
  const ambient = resolvePairAmbient({
    kind: "invitation-pending-reactivated",
    viewerIsApplicant: true,
    agencyName: invitation.agency_name,
  });
  return (
    <>
      <p className="text-sm text-gray-500 dark:text-gray-400">
        Reactivated {formatMembershipDateTime(invitation.reactivation_requested_at ?? invitation.created_at)}
      </p>
      {ambient != null ? <PairAmbientText text={ambient.text} tone={ambient.tone} size="sm" /> : null}
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" loading={acceptLoading} onClick={onAccept}>
          Accept
        </Button>
        <Button type="button" size="sm" variant="destructive" loading={rejectLoading} onClick={onReject}>
          Reject
        </Button>
      </div>
    </>
  );
}

interface MembershipReviewSeed {
  agencyId: number;
  membershipId: number;
  pendingReviewRequestId?: number | null;
  expectedStatus: "suspended" | "revoked" | "left" | "inactive";
}

export function MyJoinRequestsClient() {
  const [membershipSubTab, setMembershipSubTab] = useState<"active" | "suspended" | "left" | "revoked" | "blocked" | "inactive" | "history">("active");
  const [requestSubTab, setRequestSubTab] = useState<"pending" | "approved" | "rejected" | "expired" | "cancelled">("pending");
  const [invitationSubTab, setInvitationSubTab] = useState<"pending" | "accepted" | "rejected" | "expired" | "withdrawn">("pending");
  const [activeTab, setActiveTab] = useState<MyAgenciesTab>("memberships");
  /* Notification deep links (?tab=/&sub=): applied once on mount from
     the URL query. Mount effect (not render-time): no Suspense
     boundary wraps this page, and window.location keeps SSR and first
     client render identical (both default; the effect lands after
     hydration, so no mismatch and no navigation loop). The set-state
     below is a mount-once external sync (URL → state), idempotent
     with empty deps — no cascade by construction. */
  useEffect(() => {
    const deep = parseDeepLinkTabs(
      window.location.search,
      MY_AGENCIES_TABS,
      (tab) => SEEKER_SUB_TABS[tab as keyof typeof SEEKER_SUB_TABS],
    );
    if (deep === null) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- mount-once URL sync, see above
    setActiveTab(deep.tab as MyAgenciesTab);
    if (deep.sub === null) return;
    if (deep.tab === "invitations") setInvitationSubTab(deep.sub as SeekerSubTab<"invitations">);
    else if (deep.tab === "requests") setRequestSubTab(deep.sub as SeekerSubTab<"requests">);
    else if (deep.tab === "memberships") setMembershipSubTab(deep.sub as SeekerSubTab<"memberships">);
  }, []);
  /* Gate inputs come from the reactive auth context, never from imperative
     localStorage reads taken at render scope (FE-002). A one-shot
     `getStoredToken()` / `getStoredJwtRole()` pair evaluated here describes the
     *pre-bootstrap* auth state, so on the 401 -> refresh -> 200 path it could
     only ever be repaired by an incidental re-render from somewhere else in
     the tree. Subscribing to AuthContext makes the gate track the token and
     role that /auth/me actually resolved, and removes the server/client render
     divergence (the server has no localStorage, so it always evaluated the gate
     as false and rendered the signed-out surface).
     NOTE — this does NOT widen access: `admin` is still deliberately excluded,
     so an admin account still sees the "not available" state below. */
  const { user, token, loading: authLoading } = useAuth();
  const role = normalizeAppRole(user?.user_role);
  const canViewAgencyRequests =
    Boolean(token) && (role === "seeker" || role === "agent" || role === "agency_owner");
  const canViewAgencyInvitations = Boolean(token) && (role === "seeker" || role === "agent");
  const canViewAgencyMemberships = Boolean(token);
  const requestsQuery = useMyAgencyJoinRequests(canViewAgencyRequests);
  const membershipsQuery = useMyAgencyMemberships(canViewAgencyMemberships);
  const historyQuery = useMembershipHistory(canViewAgencyMemberships);
  const invitationsQuery = useMyAgencyInvitations(canViewAgencyInvitations);
  // Canonical verification source: agency payloads carry verification_status;
  // membership/join/invitation payloads only carry a legacy verification
  // boolean, so every agency header resolves through this public directory.
  const agenciesQuery = useAgencies(Boolean(token));
  const agenciesById = new Map(
    (agenciesQuery.data ?? []).map((agency) => [agency.agency_id, agency] as const),
  );
  const verifiedForAgency = (agencyId: number | null | undefined): boolean | undefined => {
    if (agencyId == null) return undefined;
    const agency = agenciesById.get(agencyId);
    return agency ? isVerifiedAgency(agency) : undefined;
  };
  const createReviewRequest = useCreateAgencyMembershipReviewRequest();
  const acceptInvitation = useAcceptAgencyInvitation();
  const rejectInvitation = useRejectAgencyInvitation();
  const requestReactivation = useRequestInvitationReactivation();
  const acceptInvitationReactivation = useAcceptInvitationReactivation();
  const rejectInvitationReactivation = useRejectInvitationReactivation();
  const cancelJoinRequest = useCancelAgencyJoinRequest();
  const acceptReactivation = useAcceptJoinRequestReactivation();
  const reapplyJoinRequest = useReapplyAgencyJoinRequest();
  const leaveMembership = useLeaveAgencyMembership();

  // Registry Profile B (reason, then confirm). Leave is not gated by
  // standing or pending-review state: any owned membership row can leave
  // (the server accepts active/suspended/blocked/revoked/inactive/pending).
  const leaveGate = useGatedAction<number>("leave_membership", {
    buildContext: () => emptyGate1Context(user?.user_id ?? null, false),
    invoke: (membershipId, values) =>
      leaveMembership.mutateAsync({ membershipId, reason: values.reason }),
    title: "Leave agency",
    description:
      "Are you sure you want to leave this agency? If you have active listings through this agency, you'll need to transfer or remove them first.",
    successToast: (membershipId) => {
      const agencyName =
        membershipsQuery.data?.find((membership) => membership.membership_id === membershipId)
          ?.agency_name ?? "the agency";
      return `You have left ${agencyName}.`;
    },
    errorFallback: AGENCY_LEAVE_FAILED_TOAST,
    onSuccess: (_seed, result) => {
      const response = result as MyAgencyMembershipResponse;
      if (response.role_changed && response.new_role === "seeker") {
        window.location.assign("/");
      }
    },
    mapError: (error) => {
      const detail = error instanceof ApiError ? error.detail : null;
      const text = typeof detail === "string" ? detail.toLowerCase() : "";
      if (
        error instanceof ApiError &&
        error.status === 409 &&
        (text.includes("active") || text.includes("listings"))
      ) {
        return AGENCY_LEAVE_ACTIVE_LISTINGS_TOAST;
      }
      return null;
    },
  });

  // Registry Profile B (U-052): optional reason, then confirm. No Gate 1.
  // Blank sends no body (self-directed withdrawal needs no justification).
  const cancelGate = useGatedAction<number>("cancel_join", {
    buildContext: () => emptyGate1Context(user?.user_id ?? null, true),
    invoke: (requestId, values) => {
      const reason = values.reason.trim();
      return cancelJoinRequest.mutateAsync(
        reason ? { requestId, reason } : { requestId },
      );
    },
    title: "Cancel join request",
    cancelLabel: "Keep",
    successToast: "Join request cancelled",
    errorFallback: "Could not cancel join request",
  });

  // Registry Profile C (U-052): Gate-1 ordered checks, then message, then confirm.
  const reapplyGate = useGatedAction<number>("reapply", {
    buildContext: (agencyId) => {
      const group = cancelledRequestGroups.find((g) => g.agencyId === agencyId);
      return {
        joinRequests: group?.requests ?? [],
        invitations: [],
        reviewRequests: [],
        viewerUserId: user?.user_id ?? null,
        viewerIsApplicant: true,
        counterpartyName: group?.agencyName ?? "the agency",
        includeCooldownCheck: true,
        membershipStatus: memberships.find((m) => m.agency_id === agencyId)?.status ?? null,
        actorRole: user?.user_role ?? null,
        agency: agenciesById.get(agencyId),
      };
    },
    invoke: (agencyId, values) =>
      reapplyJoinRequest.mutateAsync({ agencyId, message: values.message }),
    title: "Apply again",
    description: "Include a message for the agency owner with your reapplication.",
    successToast: (agencyId) => {
      const agency =
        cancelledRequestGroups.find((g) => g.agencyId === agencyId)?.agencyName ?? "the agency";
      return `Application submitted. It will appear in the Review Requests queue for ${agency}.`;
    },
    errorFallback: "Could not reapply",
  });

  const cooldownCutoff = useState(() => Date.now() - COOLDOWN_WINDOW_DAYS * 86_400_000)[0];

  // Registry Profile A with optional note (U-053): confirm + note on one
  // dialog, no gate. Blank note sends no body (backend backward compat).
  const inviteAcceptGate = useGatedAction<number>("invitation_accept", {
    buildContext: (invitationId) => {
      const target = invitations.find((i) => i.invitation_id === invitationId);
      const agencyId = target?.agency_id;
      return {
        ...emptyGate1Context(user?.user_id ?? null, true),
        membershipStatus:
          agencyId == null
            ? null
            : (memberships.find((m) => m.agency_id === agencyId)?.status ?? null),
        counterpartyName: target?.agency_name ?? "the agency",
        actorRole: user?.user_role ?? null,
        agency: agencyId == null ? null : agenciesById.get(agencyId),
      };
    },
    invoke: (invitationId, values) => {
      const note = values.note.trim();
      return acceptInvitation.mutateAsync(
        note ? { invitationId, message: note } : { invitationId },
      );
    },
    title: "Accept invitation",
    successToast: "Invitation accepted",
    errorFallback: "Could not accept invitation",
  });

  // Registry Profile B (plain-B mirror of invitation_reactivation_reject):
  // terminal reject takes an optional reason on step 1, echo plus
  // consequence line on step 2; blank sends no body.
  const inviteRejectGate = useGatedAction<number>("invitation_reject", {
    buildContext: () => emptyGate1Context(user?.user_id ?? null, true),
    invoke: (invitationId, values) => {
      const reason = values.reason.trim();
      return rejectInvitation.mutateAsync(
        reason ? { invitationId, message: reason } : { invitationId },
      );
    },
    title: "Reject invitation",
    successToast: "Invitation rejected",
    errorFallback: "Could not reject invitation",
  });

  // Registry Profile A with optional note: in-tab accept of an
  // agency-requested expired reactivation (seeker Pending merge). Single
  // act to membership; blank note sends no body (backend backward compat).
  const acceptInvitationReactivationGate = useGatedAction<number>("invitation_reactivation_accept", {
    buildContext: (invitationId) => {
      const target = invitations.find((i) => i.invitation_id === invitationId);
      const agencyId = target?.agency_id;
      return {
        ...emptyGate1Context(user?.user_id ?? null, true),
        membershipStatus:
          agencyId == null
            ? null
            : (memberships.find((m) => m.agency_id === agencyId)?.status ?? null),
        counterpartyName: target?.agency_name ?? "the agency",
        actorRole: user?.user_role ?? null,
        agency: agencyId == null ? null : agenciesById.get(agencyId),
      };
    },
    invoke: (invitationId, values) => {
      const note = values.note.trim();
      return acceptInvitationReactivation.mutateAsync(
        note ? { invitationId, message: note } : { invitationId },
      );
    },
    title: "Accept reactivation",
    successToast: (invitationId) =>
      resolveReviewDecisionToast({
        origin: "expired-invitation",
        decision: "accepted",
        decider: "seeker",
        agency: invitations.find((i) => i.invitation_id === invitationId)?.agency_name ?? "the agency",
        personIsSelf: true,
      }),
    errorFallback: "Could not accept reactivation",
  });

  // Registry Profile B (plain-B mirror of decline_review): in-tab reject
  // takes a required reason on step 1, echo plus consequence line on
  // step 2. Terminal for both sides.
  const rejectInvitationReactivationGate = useGatedAction<number>("invitation_reactivation_reject", {
    buildContext: () => emptyGate1Context(user?.user_id ?? null, true),
    invoke: (invitationId, values) =>
      rejectInvitationReactivation.mutateAsync({ invitationId, reason: values.reason }),
    title: "Reject reactivation",
    successToast: resolveSeekerReactivationRejectToast("expired-invitation"),
    errorFallback: "Could not reject reactivation",
  });

  // Registry Profile C, confirm-only variant (U-052 step 4): same-kind
  // Gate-1 over the TARGET invitation (server guards per-invitation; a
  // pair-wide check would false-block), then the dialog only confirms —
  // the endpoint takes no body.
  const inviteReactivationGate = useGatedAction<number>("invitation_reactivation_request", {
    buildContext: (invitationId) => {
      const target = invitations.find((i) => i.invitation_id === invitationId);
      return {
        joinRequests: [],
        invitations: target ? [target] : [],
        reviewRequests: [],
        viewerUserId: user?.user_id ?? null,
        viewerIsApplicant: true,
        counterpartyName: target?.agency_name ?? "the agency",
        includeCooldownCheck: false,
        membershipStatus:
          target?.agency_id == null
            ? null
            : (memberships.find((m) => m.agency_id === target.agency_id)?.status ?? null),
      };
    },
    invoke: (invitationId) => requestReactivation.mutateAsync(invitationId),
    title: requesterCtaFor("expired-invitation"),
    successToast: REACTIVATION_REQUESTED_TOAST,
    errorFallback: "Could not request reactivation",
  });

  // Cancel runs through cancelGate (registry Profile B) — no bespoke handler.

  // Registry Profile A (U-052 step 2, ruling 3): applicant consent accept
  // gains a confirm-only dialog (was direct-fire).
  const acceptReactivationGate = useGatedAction<number>("accept_reactivation", {
    buildContext: (requestId) => {
      const agencyId = requests.find((r) => r.join_request_id === requestId)?.agency_id;
      return {
        ...emptyGate1Context(user?.user_id ?? null, true),
        agency: agencyId == null ? null : agenciesById.get(agencyId),
      };
    },
    invoke: (requestId) => acceptReactivation.mutateAsync(requestId),
    title: "Accept reactivation",
    successToast: (requestId) =>
      resolveReviewDecisionToast({
        origin: "expired-application",
        decision: "accepted",
        decider: "seeker",
        agency: requests.find((r) => r.join_request_id === requestId)?.agency_name ?? "the agency",
        personIsSelf: true,
      }),
    errorFallback: "Could not accept reactivation",
  });

  // Reverse of accept_reactivation (item 5): confirm-only dialog (was direct-fire).
  const rejectJoinReactivationGate = useGatedAction<number>("join_reactivation_reject", {
    buildContext: () => emptyGate1Context(user?.user_id ?? null, true),
    invoke: (requestId) => rejectReactivation.mutateAsync({ requestId }),
    title: "Reject reactivation",
    successToast: resolveSeekerReactivationRejectToast("expired-application"),
    errorFallback: "Could not reject reactivation",
  });

  /* Reapply runs through reapplyGate (registry Profile C): Gate-1 standing
     check first, then the ordered checks (pending 1-2 + cooldown 3 with
     date) pre-dialog, message Gate 2 in-dialog, pending_exists stale-view
     mapping on the server path. Button stays clickable — never
     hard-disable (UI-008). */

  const requestJoinRequestReactivationAsApplicant = useRequestJoinRequestReactivationAsApplicant();
  const rejectReactivation = useRejectJoinRequestReactivation();

  // Registry Profile C, confirm-only variant (U-050): Expired reactivation
  // takes NO message (time-driven) — Gate 1, then the dialog only confirms.
  const reactivationGate = useGatedAction<number>("reactivation_request", {
    buildContext: (requestId) => {
      const group = expiredRequestGroups.find((g) =>
        g.requests.some((r) => r.join_request_id === requestId),
      );
      return {
        joinRequests: group?.requests ?? [],
        invitations: [],
        reviewRequests: [],
        viewerUserId: user?.user_id ?? null,
        viewerIsApplicant: true,
        counterpartyName: group?.agencyName ?? "the agency",
        includeCooldownCheck: false,
        membershipStatus:
          group == null
            ? null
            : (memberships.find((m) => m.agency_id === group.agencyId)?.status ?? null),
      };
    },
    invoke: (requestId) =>
      requestJoinRequestReactivationAsApplicant.mutateAsync({ requestId }),
    title: requesterCtaFor("expired-application"),
    successToast: REACTIVATION_REQUESTED_TOAST,
    errorFallback: "Could not request reactivation",
  });

  const createReconsiderationRequest = useCreateAgencyReviewRequest();
  // U-049/U-050 reconsideration flow (Rejected tab) on the registry
  // (Profile C): exactly one button per fresh card → Gate 1 → message dialog
  // → POST. No pre-rendered box, no Apply Again. The verbatim post-submit
  // ambient derives from the live pending_appeal row field (single source of
  // truth, survives reload). POSTs the EXISTING review-requests endpoint with
  // Q1b origin linkage (Q1d: no new endpoint); 409/400/404 stay server-side.
  const reconsiderGate = useGatedAction<{ agencyId: number; joinRequestId: number }>(
    "reconsideration_request",
    {
      buildContext: (seed) => {
        const group = rejectedRequestGroups.find((g) => g.agencyId === seed.agencyId);
        return {
          joinRequests: group?.requests ?? [],
          invitations: [],
          reviewRequests: [],
          viewerUserId: user?.user_id ?? null,
          viewerIsApplicant: true,
          counterpartyName: group?.agencyName ?? "the agency",
          includeCooldownCheck: false,
          membershipStatus:
            memberships.find((m) => m.agency_id === seed.agencyId)?.status ?? null,
        };
      },
      invoke: (seed, values) =>
        createReconsiderationRequest.mutateAsync({
          agencyId: seed.agencyId,
          payload: { message: values.message, join_request_id: seed.joinRequestId },
        }),
      title: requesterCtaFor("rejected"),
      successToast: (seed) => {
        const agency =
          rejectedRequestGroups.find((g) => g.agencyId === seed.agencyId)?.agencyName ?? "the agency";
        return `Reconsideration requested. It will appear in the Review Requests queue for ${agency}.`;
      },
      errorFallback: "Could not request reconsideration",
    },
  );

  // Membership review requests (Suspended/Left/Revoked/Inactive tabs) on
  // the registry (Profile C): exactly one button per card → Gate 1
  // (pending check) → message dialog → POST. Titles differ per tab
  // (organogram CTA labels); context, invoke, and the envelope backstop
  // are shared. No pre-rendered box: the dialog owns the message field.
  const buildMembershipReviewContext = (seed: MembershipReviewSeed) => {
    const membership = memberships.find((m) => m.membership_id === seed.membershipId) ?? null;
    return {
      joinRequests: [],
      invitations: [],
      reviewRequests: [],
      viewerUserId: user?.user_id ?? null,
      viewerIsApplicant: true,
      counterpartyName: membership?.agency_name ?? "",
      includeCooldownCheck: false,
      pendingMembershipReviewId: seed.pendingReviewRequestId ?? null,
      reviewCooldownUnlockAt: membership?.review_cooldown_unlock_at ?? null,
      membershipStatus: membership?.status ?? null,
      expectedMembershipStatus: seed.expectedStatus,
      hasUnresolvedMembershipAppeal: pairHasUnresolvedMembershipAppeal(historyQuery.data ?? [], {
        agency_id: seed.agencyId,
        user_id: user?.user_id ?? null,
      }),
    };
  };
  const invokeMembershipReviewRequest = (seed: MembershipReviewSeed, values: GateFieldValues) =>
    createReviewRequest.mutateAsync({
      agencyId: seed.agencyId,
      membershipId: seed.membershipId,
      reason: values.message,
    });
  // Structured-envelope passthrough (the 409/400 substring sniff is dead —
  // the endpoint emits pending_exists with destination-naming messages).
  // Reads the envelope, never string-matches; the kind noun would misname
  // these emits, so no stale-view noun mapping either.
  const mapMembershipReviewError = (error: unknown): string | null =>
    pendingExistsMessage(error);
  const membershipReviewGate = useGatedAction<MembershipReviewSeed>("membership_review_request", {
    buildContext: buildMembershipReviewContext,
    invoke: invokeMembershipReviewRequest,
    title: requesterCtaFor("revoked"),
    successToast: REQUEST_SUBMITTED_TOAST,
    errorFallback: "Could not submit review request",
    mapError: mapMembershipReviewError,
  });
  const appealGate = useGatedAction<MembershipReviewSeed>("membership_review_request", {
    buildContext: buildMembershipReviewContext,
    invoke: invokeMembershipReviewRequest,
    title: requesterCtaFor("suspended"),
    successToast: REQUEST_SUBMITTED_TOAST,
    errorFallback: "Could not submit review request",
    mapError: mapMembershipReviewError,
  });
  const rejoinGate = useGatedAction<MembershipReviewSeed>("membership_review_request", {
    buildContext: buildMembershipReviewContext,
    invoke: invokeMembershipReviewRequest,
    title: requesterCtaFor("left"),
    successToast: REQUEST_SUBMITTED_TOAST,
    errorFallback: "Could not submit review request",
    mapError: mapMembershipReviewError,
  });
  const inactiveReviewGate = useGatedAction<MembershipReviewSeed>("membership_review_request", {
    buildContext: buildMembershipReviewContext,
    invoke: invokeMembershipReviewRequest,
    title: requesterCtaFor("inactive"),
    successToast: REQUEST_SUBMITTED_TOAST,
    errorFallback: "Could not submit review request",
    mapError: mapMembershipReviewError,
  });

  const invitations = invitationsQuery.data ?? [];
  // U-054: one card per agency per invitation tab (pair groups); tab
  // counters read groups, never rows. The pending anchor merges
  // agency-requested expired rows per contract (the grouper owns the
  // viewer-relative predicate); decided rows hide per section below.
  const pendingInvitationGroups = groupMyInvitationCycles(invitations, "pending", user?.user_id ?? null);
  const acceptedInvitationGroups = groupMyInvitationCycles(invitations, "accepted");
  // Transition-state rule: reactivation rejections re-home their
  // invitation to Rejected (dual-listed; Expired/Withdrawn keep them).
  // Own feed carries the audits (invitation-scoped by the collector).
  const rejectedInvitationAdmitIds = collectReactivationRejectedInvitationIds(historyQuery.data ?? []);
  const rejectedInvitationGroups = groupMyInvitationCycles(
    invitations,
    "rejected",
    undefined,
    rejectedInvitationAdmitIds,
  );
  const expiredInvitationGroups = groupMyInvitationCycles(invitations, "expired-history");
  const withdrawnInvitationGroups = groupMyInvitationCycles(invitations, "withdrawn-history");
  // Pair-card event feeds (Expired/Withdrawn/Pending-expired rows):
  // batched so header totals cover every row's decision results. The
  // expired batch also feeds Pending's merged rows (shared keys).
  const expiredInvitationEventIds = expiredInvitationGroups.flatMap((group) =>
    group.invitations.map((invitation) => invitation.invitation_id),
  );
  const expiredInvitationEventQueries = useInvitationEventsBatch(
    expiredInvitationEventIds,
    activeTab === "invitations",
  );
  const expiredInvitationEventsById = new Map(
    expiredInvitationEventIds.map((invitationId, index) => [invitationId, expiredInvitationEventQueries[index]?.data ?? []] as const),
  );
  const expiredInvitationLoadingById = new Map(
    expiredInvitationEventIds.map((invitationId, index) => [invitationId, expiredInvitationEventQueries[index]?.isLoading ?? false] as const),
  );
  // Pending visibility (Saater counter finding): merged expired rows
  // vanish once decided or while their feed loads (the feed is the
  // only decided signal); live pendings always show. The counter,
  // empty guard, and cards below all read these visible groups, never
  // the raw pending groups — mirroring the Withdrawn tab.
  const visiblePendingInvitationGroups = pendingInvitationGroups
    .map((group) => ({
      ...group,
      invitations: group.invitations.filter((invitation) => {
        if (invitation.status !== "expired") return true;
        if (expiredInvitationLoadingById.get(invitation.invitation_id)) return false;
        // Widened: the pending anchor admits pendings and
        // expired rows only, but the decided rule stays
        // verbatim with the pre-grouping card.
        const status: string = invitation.status;
        const decided =
          status === "accepted" ||
          getInvitationDecisionResults(
            expiredInvitationEventsById.get(invitation.invitation_id) ?? [],
          ).some((entry) => entry.action === "reactivation_rejected");
        return !decided;
      }),
    }))
    .filter((group) => group.invitations.length > 0);
  const withdrawnInvitationEventIds = withdrawnInvitationGroups.flatMap((group) =>
    group.invitations.map((invitation) => invitation.invitation_id),
  );
  const withdrawnInvitationEventQueries = useInvitationEventsBatch(
    withdrawnInvitationEventIds,
    activeTab === "invitations",
  );
  const withdrawnInvitationEventsById = new Map(
    withdrawnInvitationEventIds.map((invitationId, index) => [invitationId, withdrawnInvitationEventQueries[index]?.data ?? []] as const),
  );
  // Withdrawn routing (staging finding b): machine closures are system
  // events, not human withdraws — the tab renders only invitations no
  // multipath marker closed (the auto-close appears in History only).
  // Feed-dependent: machine rows drop once their feed arrives. The
  // counter, empty guard, and cards below all read these visible
  // groups, never the raw withdrawn groups.
  const visibleWithdrawnInvitationGroups = withdrawnInvitationGroups
    .map((group) => ({
      ...group,
      invitations: group.invitations.filter(
        (invitation) => !isMachineClosedInvitation(withdrawnInvitationEventsById.get(invitation.invitation_id) ?? []),
      ),
    }))
    .filter((group) => group.invitations.length > 0);
  // Feed-ready gate (sweep #3): machine rows drop once their feed
  // arrives — rendering before that flashes them. Cards wait for the
  // initial feed load; background refetches never re-gate.
  const withdrawnFeedsReady = withdrawnInvitationEventQueries.every((query) => !query.isLoading);
  // Ambient hold (latency fix): every pair-card scan below also reads the
  // member history feed, which lands after the top-gated queries — cards
  // hold the ambient slot on a skeleton until it arrives, so the text
  // paints once instead of resolving progressively. First-load isLoading
  // only; background refetches never re-gate.
  const ambientHistoryPending = historyQuery.isLoading;

  if (authLoading) {
    return <LoadingState />;
  }

  if (!token) {
    return (
      <Card>
        <CardBody className="space-y-4 p-8">
          <h1 className="text-2xl font-semibold text-heading">
            Sign in to view requests
          </h1>
          <Link
            href="/login"
            className="inline-flex items-center justify-center rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/80"
          >
            Sign in
          </Link>
        </CardBody>
      </Card>
    );
  }

  if (!canViewAgencyRequests) {
    return (
      <EmptyState
        title="Agency requests are not available"
        description="Use a seeker, agent, or agency owner account to track agency join activity."
      />
    );
  }

  if (
    requestsQuery.isLoading ||
    membershipsQuery.isLoading ||
    invitationsQuery.isLoading ||
    agenciesQuery.isLoading
  ) {
    return <LoadingState />;
  }

  if (requestsQuery.isError) {
    return (
      <ErrorState
        title="Could not load join requests"
        message="There was a problem loading your agency join requests."
        onRetry={() => {
          void requestsQuery.refetch();
        }}
      />
    );
  }

  const requests = requestsQuery.data ?? [];
  /* Open-pair guide lives HERE ONLY (one derivation, item 3): for an
     agency, the pair's live route (fresh pending or undecided
     reactivation) or null. Full member history plus the invitation
     event batches bound rejection attribution to this pair; cards pass
     the result into the combiner, whose suggestion slot guides to it. */
  const openItemForAgency = (agencyId: number, foreignRecord?: "invitation" | "application" | null) => {
    const pairInvitations = invitations.filter((i) => i.agency_id === agencyId);
    return resolveOpenPairItem({
      invitations: pairInvitations,
      joinRequests: requests.filter((r) => r.agency_id === agencyId),
      downstream: [
        ...(historyQuery.data ?? []).filter((e) => e.agency_id == null || e.agency_id === agencyId),
        ...pairInvitations.flatMap((i) => [
          ...(expiredInvitationEventsById.get(i.invitation_id) ?? []),
          ...(withdrawnInvitationEventsById.get(i.invitation_id) ?? []),
        ]),
      ],
      viewerIsApplicant: true,
      foreignRecord: foreignRecord ?? null,
    });
  };
  const dualLiveForAgency = (agencyId: number) =>
    resolveDualLiveRoute({
      joinRequests: requests.filter((r) => r.agency_id === agencyId),
      invitations: invitations.filter((i) => i.agency_id === agencyId),
      userId: user?.user_id ?? null,
    });
  const cancelledRequestGroups = groupMyJoinRequestCycles(requests);
  // Expired sub-tab entity groups (grouped by agency_id) — one cumulative card
  // per agency, mirroring the Cancelled tab (answer 4: grouping global).
  const expiredRequestGroups = groupMyJoinRequestCycles(requests, "expired-history");
  // Rejected sub-tab entity groups (grouped by agency_id) — one cumulative card
  // per agency via the shared grouper, mirroring Cancelled/Expired (U-034b).
  // Settlement Invariant: evidence-admitted agencies — approved-settled
  // origins whose feed carries a rejected audit keep their card.
  const rejectedEvidenceAgencyIds = new Set(
    (historyQuery.data ?? [])
      .filter(
        (h) =>
          h.source_type === "audit_event" &&
          h.action === "rejected" &&
          h.invitation_id == null &&
          !isMultipathSupersededReason(h.reason) &&
          h.agency_id != null,
      )
      .map((h) => h.agency_id as number),
  );
  const rejectedRequestGroups = groupMyJoinRequestCycles(requests, "rejected", rejectedEvidenceAgencyIds);
  // Approved sub-tab entity groups (U-054 addendum): one card per agency
  // with a per-request section each, mirroring Expired.
  const approvedRequestGroups = groupMyJoinRequestCycles(requests, "approved");
  const memberships = membershipsQuery.data ?? [];
  const activeMemberships = memberships.filter(m => m.status === "active");
  const suspendedMemberships = memberships.filter(m => m.status === "suspended");
  const leftMemberships = memberships.filter(m => m.status === "left");
  const revokedMemberships = memberships.filter((m) =>
    (historyQuery.data ?? []).some(
      (h) =>
        (h.agency_id === m.agency_id || h.agency_name === m.agency_name) &&
        h.action === "revoked",
    ),
  );
  const blockedMemberships = memberships.filter(m => m.status === "blocked");
  const inactiveMemberships = memberships.filter(m => m.status === "inactive");
  // Any owned membership row except an already-left one can leave,
  // regardless of standing or pending review request.
  const leaveActionButton = (membership: MyAgencyMembershipResponse) =>
    membership.status === "left" ? null : (
      <Button
        type="button"
        size="sm"
        variant="destructive"
        onClick={() => leaveGate.attempt(membership.membership_id)}
      >
        Leave
      </Button>
    );
  // History renders one group per agency (the feed is agency-scoped), so
  // the tab dedupes membership rows by agency first — last row wins, the
  // same Map convention as the agency lifecycle lists. Invitation-only
  // pairs (no membership) append via the shared selector — keyed by
  // agency_id, mirroring the agency side's invited_user_id loop.
  // Counter, empty state, and body all read this set (agency_id keys
  // stay unique).
  const membershipAgencies = new Map(memberships.map((m) => [m.agency_id, m]));
  const invitationAgencyExtras = selectInvitationHistoryExtras(
    invitations,
    (invitation) => invitation.agency_id,
    (agencyId) => membershipAgencies.has(agencyId),
  ).map((invitation) => ({
    agency_id: invitation.agency_id,
    agency_name: invitation.agency_name ?? "Agency",
    status: undefined as string | undefined,
    verified: undefined as boolean | undefined,
  }));
  const historyAgencies = [...membershipAgencies.values(), ...invitationAgencyExtras];
  // Broad badges count distinct agencies (U-054 counters): invitees may
  // sit on several invitation sub-tabs, so the union counts each once.
  const availableTabs: Array<{ value: MyAgenciesTab; label: string; count?: number }> = [
    { value: "agencies" as const, label: "Find an Agency" },
    { value: "requests" as const, label: "Sent requests", count: countDistinctEntities(requests.map((r) => r.agency_id)) },
    ...(canViewAgencyInvitations
      ? [{
        value: "invitations" as const,
        label: "Invitations",
        count: withdrawnFeedsReady
          ? countDistinctEntities(
              [visiblePendingInvitationGroups, acceptedInvitationGroups, rejectedInvitationGroups, expiredInvitationGroups, visibleWithdrawnInvitationGroups].flatMap((groups) =>
                groups.map((group) => group.agencyId),
              ),
            )
          : undefined,
      }]
      : []),
    ...(canViewAgencyMemberships
      ? [{ value: "memberships" as const, label: "Memberships", count: countDistinctEntities(memberships.map((m) => m.agency_id)) }]
      : []),
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight text-heading">
          My Agencies
        </h1>
        <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">
          Track agencies you have joined and requests that are still under review.
        </p>
      </div>

      <div className="flex flex-wrap gap-2 rounded-xl border border-gray-200 bg-white p-2 dark:border-gray-800 dark:bg-gray-900">
        {availableTabs.map(({ value, label, count }) => (
          <Button
            key={value}
            type="button"
            variant={activeTab === value ? "primary" : "ghost"}
            size="sm"
            onClick={() => setActiveTab(value)}
          >
            {label}{count !== undefined ? ` (${count})` : null}
          </Button>
        ))}
      </div>

      {activeTab === "agencies" ? (
        <section className="space-y-4">
          <h2 className="text-xl font-semibold text-heading">
            Find an Agency
          </h2>
          <p className="text-sm text-gray-500 dark:text-gray-400">
            Browse verified agencies and request to join.
          </p>
          <AgencyDirectoryClient />
        </section>
      ) : null}

      {canViewAgencyInvitations && activeTab === "invitations" ? (
        <section className="space-y-4">
          <h2 className="text-xl font-semibold text-heading">
            Agency invitations
          </h2>

          <div className="flex flex-wrap gap-2 rounded-lg border border-gray-200 bg-white p-1.5 dark:border-gray-800 dark:bg-gray-900">
            {[
              { value: "pending" as const, label: `Pending (${visiblePendingInvitationGroups.length})` },
              { value: "accepted" as const, label: `Accepted (${acceptedInvitationGroups.length})` },
              { value: "rejected" as const, label: `Rejected (${rejectedInvitationGroups.length})` },
              { value: "expired" as const, label: `Expired (${expiredInvitationGroups.length})` },
              { value: "withdrawn" as const, label: withdrawnFeedsReady ? `Withdrawn (${visibleWithdrawnInvitationGroups.length})` : "Withdrawn" },
            ].map(({ value, label }) => (
              <Button key={value} type="button" variant={invitationSubTab === value ? "primary" : "ghost"} size="sm" onClick={() => setInvitationSubTab(value)}>
                {label}
              </Button>
            ))}
          </div>

          {invitationSubTab === "pending" ? (
            <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
              {visiblePendingInvitationGroups.length === 0 ? (
                <div className="md:col-span-2 xl:col-span-3">
                  <EmptyState title="No pending invitations" description="All invitations have been resolved." />
                </div>
              ) : (
                visiblePendingInvitationGroups.map((group) => {
                  // Rows arrive pre-filtered (visible groups above):
                  // merged expired rows already vanished once decided
                  // or while their feed loads; live pendings always show.
                  const visibleRows = group.invitations;
                  return (
                  <Card key={group.agencyId}>
                    <CardBody className="space-y-4">
                      <TimelineHeader entity="agency" name={group.agencyName} verified={verifiedForAgency(group.agencyId)} href={resolveAgencyHref(group.agencyId)} />
                      {visibleRows.map((invitation) =>
                        invitation.status === "expired" ? (
                          <div key={invitation.invitation_id} className="mt-3 space-y-2">
                            <SeekerPendingExpiredSection
                              invitation={invitation}
                              acceptLoading={
                                acceptInvitationReactivation.isPending &&
                                acceptInvitationReactivation.variables?.invitationId === invitation.invitation_id
                              }
                              rejectLoading={
                                rejectInvitationReactivation.isPending &&
                                rejectInvitationReactivation.variables?.invitationId === invitation.invitation_id
                              }
                              onAccept={() =>
                                acceptInvitationReactivationGate.attempt(invitation.invitation_id)
                              }
                              onReject={() =>
                                rejectInvitationReactivationGate.attempt(invitation.invitation_id)
                              }
                            />
                          </div>
                        ) : (
                          <div key={invitation.invitation_id} className="mt-3 space-y-2">
                            <p className="text-sm text-gray-500 dark:text-gray-400">
                              Invited {formatMembershipDateTime(invitation.created_at)}
                            </p>
                            {(() => {
                              const ambient = resolvePairAmbient({
                                kind: "invitation-pending",
                                viewerIsApplicant: true,
                                agencyName: invitation.agency_name,
                              });
                              return ambient != null ? (
                                <PairAmbientText text={ambient.text} tone={ambient.tone} size="sm" />
                              ) : null;
                            })()}
                            <div className="flex flex-wrap gap-2">
                              <Button
                                type="button"
                                size="sm"
                                loading={
                                  acceptInvitation.isPending &&
                                  acceptInvitation.variables?.invitationId === invitation.invitation_id
                                }
                                onClick={() =>
                                  inviteAcceptGate.attempt(invitation.invitation_id)
                                }
                              >
                                Accept
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="destructive"
                                loading={
                                  rejectInvitation.isPending &&
                                  rejectInvitation.variables?.invitationId === invitation.invitation_id
                                }
                                onClick={() =>
                                  inviteRejectGate.attempt(invitation.invitation_id)
                                }
                              >
                                Reject
                              </Button>
                            </div>
                          </div>
                        ),
                      )}
                    </CardBody>
                  </Card>
                  );
                })
              )}
            </div>
          ) : invitationSubTab === "accepted" ? (
            <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
              {acceptedInvitationGroups.length === 0 ? (
                <div className="md:col-span-2 xl:col-span-3">
                  <EmptyState title="No accepted invitations" description="Accepted invitations will appear here." />
                </div>
              ) : (
                acceptedInvitationGroups.map((group) => {
                  // U-054: one card per agency with a per-invitation
                  // section each; the count equals all rows.
                  const invitationTimelines = group.invitations.map((invitation) => ({
                    invitation,
                    history: resolveAcceptedInvitationTimeline(
                      invitation,
                      historyQuery.data ?? [],
                      { viewerUserId: user?.user_id ?? null, viewerIsApplicant: true },
                      resolveCycleWindowEnd(
                        group.invitations.map((row) => row.created_at),
                        invitation.created_at,
                      ),
                    ),
                  }));
                  const rowTotal = invitationTimelines.reduce((n, t) => n + t.history.length, 0);
                  // Accepted ambient: the post-anchor win (the routing
                  // win — an invitation-linked join proves the accept
                  // path) plus live standing, via the combiner.
                  const downstream = group.invitations.flatMap((invitation) =>
                    getInvitationPostAnchorDownstreamEvents(
                      historyQuery.data ?? [],
                      {
                        agency_id: invitation.agency_id,
                        invited_user_id: invitation.invited_user_id,
                        anchor_at: invitation.accepted_at,
                      },
                      { viewerUserId: user?.user_id ?? null, viewerIsApplicant: true },
                    ),
                  );
                  const standing = resolveLiveStanding({
                    row: memberships.find((m) => m.agency_id === group.agencyId) ?? null,
                    loaded: membershipsQuery.isSuccess,
                  });
                  const ambient = composeRecordAmbient({
                    scanned: resolvePairWinScan({
                      downstream,
                      rowKind: "invitation",
                      anchors: {
                        invitations,
                        joinRows: requests,
                        historyFeed: historyQuery.data ?? [],
                      },
                    }),
                    standing,
                    viewerIsApplicant: true,
                    agencyName: group.agencyName,
                    membershipPath: resolveMembershipPath(
                      historyQuery.data ?? [],
                      { agency_id: group.agencyId, user_id: user?.user_id ?? null },
                      requests,
                      invitations.filter((invitation) => invitation.agency_id === group.agencyId),
                    ),
                    openItem: openItemForAgency(group.agencyId, "application"),
                    pendingReview: resolvePendingMembershipReview(memberships.find((m) => m.agency_id === group.agencyId) ?? null),
                  });
                  return (
                  <Card key={group.agencyId}>
                    <CardBody className="space-y-4">
                      <TimelineHeader entity="agency" name={group.agencyName} verified={verifiedForAgency(group.agencyId)} eventCount={rowTotal} applicationStatus="accepted" href={resolveAgencyHref(group.agencyId)} />
                      {ambientHistoryPending ? (
                      <PairAmbientSkeleton size="sm" />
                      ) : ambient != null ? (
                      <PairAmbientText text={ambient.text} tone={ambient.tone} size="sm" />
                      ) : null}
                      {invitationTimelines.map(({ invitation, history }) => (
                        <div key={invitation.invitation_id} className="mt-3 space-y-2">
                          <MembershipTimeline
                            tier="simple"
                            history={history}
                            showHeader={false}
                            labelScope="invitation"
                          />
                        </div>
                      ))}
                    </CardBody>
                  </Card>
                  );
                })
              )}
            </div>
          ) : invitationSubTab === "rejected" ? (
            <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
              {rejectedInvitationGroups.length === 0 ? (
                <div className="md:col-span-2 xl:col-span-3">
                  <EmptyState title="No rejected invitations" description="Rejected invitations will appear here." />
                </div>
              ) : (
                rejectedInvitationGroups.map((group) => {
                  // U-054: one card per agency with a per-invitation
                  // section each; the count equals all rows. Sections
                  // render the rich tier: Rejected is message-bearing
                  // (Tier 2b), the join Rejected shape.
                  const invitationTimelines = group.invitations.map((invitation) => {
                    // Rejected downstream doubles as the resolve signal
                    // only: rows stay column-lifecycle, while a later
                    // membership flips the ambient to resolved wording.
                    // No marker arm (multipath never closes onto rejected)
                    // and no same-record arm (rejected is terminal).
                    const memberHistory = historyQuery.data ?? [];
                    const downstream = getInvitationPostAnchorDownstreamEvents(
                      memberHistory,
                      {
                        agency_id: invitation.agency_id,
                        invited_user_id: invitation.invited_user_id,
                        anchor_at: invitation.rejected_at,
                      },
                      { viewerUserId: user?.user_id ?? null, viewerIsApplicant: true },
                    );
                    // Rejected sections carry the rejection (column verdict
                    // for native declines, decision rows for transition
                    // admissions) plus the single most-recent origin
                    // column event — never the record's entire
                    // lifecycle. Scoped to this invitation so sibling
                    // records never leak in.
                    const decision = getInvitationDecisionResults(
                      memberHistory.filter((entry) => entry.invitation_id === invitation.invitation_id),
                      invitation,
                    );
                    return {
                      invitation,
                      history: scopeRejectedInvitationHistory(
                        resolveInvitationColumnTimeline(invitation),
                        decision,
                        invitation.rejected_at,
                      ),
                      ambientResolution: resolveRowAmbientResolution({
                        downstream,
                        anchors: {
                          invitations,
                          joinRows: requests,
                          historyFeed: memberHistory,
                        },
                      }),
                    };
                  });
                  const rowTotal = invitationTimelines.reduce((n, t) => n + t.history.length, 0);
                  const standing = resolveLiveStanding({
                    row: memberships.find((m) => m.agency_id === group.agencyId) ?? null,
                    loaded: membershipsQuery.isSuccess,
                  });
                  const resolved = resolvePairAmbientForRecords(
                    invitationTimelines,
                    ({ ambientResolution }) =>
                      ambientResolution
                        ? {
                            kind: "resolved",
                            viewerIsApplicant: true,
                            rowKind: "invitation",
                            resolution: ambientResolution,
                            agencyName: group.agencyName,
                            standing,
                          }
                        : null,
                  );
                  const ambient = composeRecordAmbient({
                    scanned: resolved?.ambient ?? null,
                    standing,
                    viewerIsApplicant: true,
                    agencyName: group.agencyName,
                    membershipPath: resolveMembershipPath(
                      historyQuery.data ?? [],
                      { agency_id: group.agencyId, user_id: user?.user_id ?? null },
                      requests,
                      invitations.filter((invitation) => invitation.agency_id === group.agencyId),
                    ),
                    openItem: openItemForAgency(group.agencyId, "application"),
                    // Own-verdict skip: the foreign join-rejection note
                    // would read as a self-pointer here. Invitations
                    // offer no reconsideration, so the pointer retires
                    // permanently and the slot stays silent when settled.
                    recordTab: "rejected",
                    reconsiderationClosed: true,
                    pendingReview: resolvePendingMembershipReview(memberships.find((m) => m.agency_id === group.agencyId) ?? null),
                  });
                  return (
                    <Card key={group.agencyId}>
                      <CardBody className="space-y-4">
                        <TimelineHeader entity="agency" name={group.agencyName} verified={verifiedForAgency(group.agencyId)} eventCount={rowTotal} applicationStatus="rejected" href={resolveAgencyHref(group.agencyId)} />
                        {ambientHistoryPending ? (
                        <PairAmbientSkeleton size="sm" />
                        ) : ambient != null ? (
                        <PairAmbientText text={ambient.text} tone={ambient.tone} size="sm" />
                        ) : null}
                        {invitationTimelines.map(({ invitation, history }) => (
                          <div key={invitation.invitation_id} className="mt-3 space-y-2">
                            <MembershipTimeline
                              tier="rich"
                              history={history}
                              showHeader={false}
                              labelScope="invitation"
                            />
                          </div>
                        ))}
                      </CardBody>
                    </Card>
                  );
                })
              )}
            </div>
          ) : invitationSubTab === "expired" ? (
            <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
              {expiredInvitationGroups.length === 0 ? (
                <div className="md:col-span-2 xl:col-span-3">
                  <EmptyState title="No expired invitations" description="Invitations that ever passed through the expired state will appear here." />
                </div>
              ) : (
                expiredInvitationGroups.map((group) => {
                  const pairActive = isPairActive(memberships.find((m) => m.agency_id === group.agencyId)?.status);
                  // U-054: one card per agency — header, one ambient plus
                  // one action slot from the latest record, then one
                  // timeline per invitation, all newest-first. The badge
                  // is the tab finality label (Expired); a later accept
                  // is downstream record, never the badge (finding 3).
                  const invitationHistories = group.invitations.map((invitation) => {
                    const feed = expiredInvitationEventsById.get(invitation.invitation_id) ?? [];
                    const decision = getInvitationDecisionResults(feed, invitation);
                    // Resolve rule: a later membership on the pair (sibling
                    // accept/approve after this row's expiry) flips the
                    // ambient to resolved wording instead of stale pending —
                    // and rides the card as downstream record, so the
                    // winning event renders beside the finality rows (the
                    // same-record twin already in the decision rows is
                    // excluded by key, never rendered twice).
                    const downstream = getInvitationPostAnchorDownstreamEvents(
                      historyQuery.data ?? [],
                      {
                        agency_id: invitation.agency_id,
                        invited_user_id: invitation.invited_user_id,
                        anchor_at: invitation.expires_at,
                      },
                      { viewerUserId: user?.user_id ?? null, viewerIsApplicant: true },
                    );
                    const history = [
                      ...resolveInvitationColumnTimeline(invitation),
                      ...decision,
                    ];
                    return {
                      invitation,
                      history,
                      ambientResolution: resolveRowAmbientResolution({
                        multipathResolution: resolveInvitationMultipathResolution(feed),
                        sameRecordResolution: invitation.status === "accepted" ? "accepted" : null,
                        downstream,
                        anchors: {
                          invitations,
                          joinRows: requests,
                          historyFeed: historyQuery.data ?? [],
                        },
                      }),
                      decided: resolveInvitationDecided(invitation, feed),
                    };
                  });
                  const rowTotal = invitationHistories.reduce((n, t) => n + t.history.length, 0);
                  const standing = resolveLiveStanding({
                    row: memberships.find((m) => m.agency_id === group.agencyId) ?? null,
                    loaded: membershipsQuery.isSuccess,
                  });
                  const resolved = resolvePairAmbientForRecords(
                    invitationHistories,
                    ({ invitation, ambientResolution, decided }) =>
                      ambientResolution
                        ? {
                            kind: "resolved",
                            viewerIsApplicant: true,
                            rowKind: "invitation",
                            resolution: ambientResolution,
                            agencyName: group.agencyName,
                            standing,
                          }
                        : pairActive
                          ? null
                          : {
                              kind: "invitation-expired",
                            viewerIsApplicant: true,
                            agencyName: group.agencyName,
                            requestedAt: invitation.reactivation_requested_at,
                            requestedBy: invitation.reactivation_requested_by,
                            inviteeId: invitation.invited_user_id,
                            reactivatedAt: invitation.reactivated_at,
                            expiresAt: invitation.expires_at,
                            decided,
                            actionable:
                              !decided &&
                              !isReactivationMarkerBlocking(invitation.reactivated_at, invitation.expires_at) &&
                              invitation.reactivation_requested_at == null &&
                              invitation.status === "expired",
                          },
                  );
                  const scanSplit = splitRecordScan(resolved);
                  const ambient = composeRecordAmbient({
                    scanned: scanSplit.scanned,
                    standing,
                    viewerIsApplicant: true,
                    agencyName: group.agencyName,
                    membershipPath: resolveMembershipPath(
                      historyQuery.data ?? [],
                      { agency_id: group.agencyId, user_id: user?.user_id ?? null },
                      requests,
                      invitations.filter((invitation) => invitation.agency_id === group.agencyId),
                    ),
                    tabContent: scanSplit.tabContent,
                    yieldRoute: scanSplit.yieldRoute,
                    openItem: openItemForAgency(group.agencyId, "application"),
                    pendingReview: resolvePendingMembershipReview(memberships.find((m) => m.agency_id === group.agencyId) ?? null),
                  });
                  return (
                  <Card key={group.agencyId}>
                    <CardBody className="space-y-4">
                      <TimelineHeader entity="agency" name={group.agencyName} verified={verifiedForAgency(group.agencyId)} eventCount={rowTotal} applicationStatus="expired" href={resolveAgencyHref(group.agencyId)} />
                      {ambientHistoryPending ||
                      group.invitations.some((invitation) => expiredInvitationLoadingById.get(invitation.invitation_id) ?? false) ? (
                      <PairAmbientSkeleton size="sm" />
                      ) : ambient != null ? (
                      <PairAmbientText text={ambient.text} tone={ambient.tone} size="sm" />
                      ) : null}
                      {invitationHistories.map(({ invitation, history }) => (
                        <div key={invitation.invitation_id} className="mt-3 space-y-2">
                          <MembershipTimeline tier="simple" history={history} showHeader={false} labelScope="invitation" />
                        </div>
                      ))}
                      {resolved != null && !pairActive &&
                      resolved.row.ambientResolution == null &&
                      !resolved.row.decided &&
                      !isReactivationMarkerBlocking(resolved.row.invitation.reactivated_at, resolved.row.invitation.expires_at) &&
                      resolved.row.invitation.reactivation_requested_at == null &&
                      resolved.row.invitation.status === "expired" ? (
                        <Button
                          type="button"
                          size="sm"
                          loading={
                            requestReactivation.isPending &&
                            requestReactivation.variables === resolved.row.invitation.invitation_id
                          }
                          onClick={() =>
                            inviteReactivationGate.attempt(resolved.row.invitation.invitation_id)
                          }
                        >
                          {requesterCtaFor("expired-invitation")}
                        </Button>
                      ) : null}
                    </CardBody>
                  </Card>
                  );
                })
              )}
            </div>
          ) : invitationSubTab === "withdrawn" ? (
            <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
              {!withdrawnFeedsReady ? (
                <div className="md:col-span-2 xl:col-span-3">
                  <LoadingState />
                </div>
              ) : visibleWithdrawnInvitationGroups.length === 0 ? (
                <div className="md:col-span-2 xl:col-span-3">
                  <EmptyState title="No withdrawn invitations" description="Invitations that ever passed through the withdrawn state will appear here." />
                </div>
              ) : (
                visibleWithdrawnInvitationGroups.map((group) => {
                  const pairActive = isPairActive(memberships.find((m) => m.agency_id === group.agencyId)?.status);
                  // U-054: one card per agency with a per-invitation
                  // section each; the count equals all rows. The badge is
                  // the literal tab label (Withdrawn) — live state such as
                  // a later expiry renders in the column-timeline rows and
                  // the ambient, never the badge (U-031 tab identity).
                  const invitationHistories = group.invitations.map((invitation) => {
                    const feed = withdrawnInvitationEventsById.get(invitation.invitation_id) ?? [];
                    const decision = getInvitationDecisionResults(feed, invitation);
                    // Resolve rule: a later membership on the pair (sibling
                    // accept/approve after this row's withdrawal) flips the
                    // ambient to resolved wording instead of stale standing —
                    // and rides the card as downstream record, so the
                    // winning event renders beside the lifecycle rows (the
                    // same-record twin already in the decision rows is
                    // excluded by key, never rendered twice).
                    const downstream = getInvitationPostAnchorDownstreamEvents(
                      historyQuery.data ?? [],
                      {
                        agency_id: invitation.agency_id,
                        invited_user_id: invitation.invited_user_id,
                        anchor_at: invitation.withdrawn_at,
                      },
                      { viewerUserId: user?.user_id ?? null, viewerIsApplicant: true },
                    );
                    const history = [
                      ...resolveInvitationColumnTimeline(invitation),
                      ...decision,
                    ];
                    return {
                      invitation,
                      history,
                      // No marker arm: machine-closed rows are filtered at
                      // the group level above, so only same-record and
                      // downstream signals reach this builder.
                      ambientResolution: resolveRowAmbientResolution({
                        sameRecordResolution: invitation.status === "accepted" ? "accepted" : null,
                        downstream,
                        anchors: {
                          invitations,
                          joinRows: requests,
                          historyFeed: historyQuery.data ?? [],
                        },
                      }),
                      decided: resolveInvitationDecided(invitation, feed),
                    };
                  });
                  const rowTotal = invitationHistories.reduce((n, t) => n + t.history.length, 0);
                  const standing = resolveLiveStanding({
                    row: memberships.find((m) => m.agency_id === group.agencyId) ?? null,
                    loaded: membershipsQuery.isSuccess,
                  });
                  const resolved = resolvePairAmbientForRecords(
                    invitationHistories,
                    ({ invitation, ambientResolution, decided }) =>
                      ambientResolution
                        ? {
                            kind: "resolved",
                            viewerIsApplicant: true,
                            rowKind: "invitation",
                            resolution: ambientResolution,
                            agencyName: group.agencyName,
                            standing,
                          }
                        : pairActive
                          ? null
                          : {
                              kind: "invitation-withdrawn",
                            viewerIsApplicant: true,
                            agencyName: group.agencyName,
                            interestAt: invitation.interest_expressed_at,
                            reactivatedAt: invitation.reactivated_at,
                            decided,
                            standing,
                            actionable:
                              !decided &&
                              !invitation.reactivated_at &&
                              !invitation.interest_expressed_at,
                          },
                  );
                  const scanSplit = splitRecordScan(resolved);
                  const ambient = composeRecordAmbient({
                    scanned: scanSplit.scanned,
                    standing,
                    viewerIsApplicant: true,
                    agencyName: group.agencyName,
                    membershipPath: resolveMembershipPath(
                      historyQuery.data ?? [],
                      { agency_id: group.agencyId, user_id: user?.user_id ?? null },
                      requests,
                      invitations.filter((invitation) => invitation.agency_id === group.agencyId),
                    ),
                    tabContent: scanSplit.tabContent,
                    yieldRoute: scanSplit.yieldRoute,
                    openItem: openItemForAgency(group.agencyId, "application"),
                    pendingReview: resolvePendingMembershipReview(memberships.find((m) => m.agency_id === group.agencyId) ?? null),
                  });
                  return (
                  <Card key={group.agencyId}>
                    <CardBody className="space-y-4">
                      <TimelineHeader entity="agency" name={group.agencyName} verified={verifiedForAgency(group.agencyId)} eventCount={rowTotal} applicationStatus="withdrawn" href={resolveAgencyHref(group.agencyId)} />
                      {ambientHistoryPending ? (
                      <PairAmbientSkeleton size="sm" />
                      ) : ambient != null ? (
                      <PairAmbientText text={ambient.text} tone={ambient.tone} size="sm" />
                      ) : null}
                      {invitationHistories.map(({ invitation, history }) => (
                        <div key={invitation.invitation_id} className="mt-3 space-y-2">
                          <MembershipTimeline tier="simple" history={history} showHeader={false} labelScope="invitation" />
                        </div>
                      ))}
                      {resolved != null && !pairActive &&
                      resolved.row.ambientResolution == null &&
                      !resolved.row.decided &&
                      !resolved.row.invitation.reactivated_at &&
                      !resolved.row.invitation.interest_expressed_at ? (
                        <Button
                          type="button"
                          size="sm"
                          loading={
                            requestReactivation.isPending &&
                            requestReactivation.variables === resolved.row.invitation.invitation_id
                          }
                          onClick={() =>
                            inviteReactivationGate.attempt(resolved.row.invitation.invitation_id)
                          }
                        >
                          {requesterCtaFor("withdrawn")}
                        </Button>
                      ) : null}
                    </CardBody>
                  </Card>
                  );
                })
              )}
            </div>
          ) : (
            <EmptyState
              title="No invitations"
              description="Invitations in other states will appear in their respective tabs."
            />
          )}
        </section>
      ) : null}

      {canViewAgencyMemberships && activeTab === "memberships" ? (
        <section className="space-y-4">
          <h2 className="text-xl font-semibold text-heading">
            Agency memberships
            {/* DEF-U-DEMOTED-SEEKER-DISC-001: persistent indicator for seekers
                who formerly held agent membership (membership ROWS — an
                invitation writes an audit row but creates no membership,
                so feed presence alone is not the signal). Preflight
                Rule 21 / U-015 disclosure. */}
            {role === "seeker" && memberships.length > 0 ? (
              <Badge variant="outline">Former Agent</Badge>
            ) : null}
          </h2>

          <div className="flex flex-wrap gap-2 rounded-lg border border-gray-200 bg-white p-1.5 dark:border-gray-800 dark:bg-gray-900">
            {[
              { value: "active" as const, label: `Active (${activeMemberships.length})` },
              { value: "suspended" as const, label: `Suspended (${suspendedMemberships.length})` },
              { value: "left" as const, label: `Left (${leftMemberships.length})` },
              { value: "revoked" as const, label: `Revoked (${revokedMemberships.length})` },
              { value: "blocked" as const, label: `Blocked (${blockedMemberships.length})` },
              { value: "inactive" as const, label: `Unblocked (${inactiveMemberships.length})` },
              { value: "history" as const, label: `History (${historyAgencies.length})` },
            ].filter(t => {
              if (t.value === "history") return memberships.length > 0 || membershipSubTab === "history";
              return true;
            }).map(({ value, label }) => (
              <Button key={value} type="button" variant={membershipSubTab === value ? "primary" : "ghost"} size="sm" onClick={() => setMembershipSubTab(value)}>
                {label}
              </Button>
            ))}
          </div>

          {membershipSubTab === "active" ? (
            <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
              {activeMemberships.length === 0 ? (
                <div className="md:col-span-2 xl:col-span-3">
                  <EmptyState title="No active memberships" description="You have no active agency memberships." />
                </div>
              ) : (
                activeMemberships.map((membership) => (
                  <Card key={membership.membership_id}>
                    <CardBody className="space-y-4">
                      <TimelineHeader entity="agency" name={membership.agency_name} verified={verifiedForAgency(membership.agency_id)} applicationStatus={membership.status} href={resolveAgencyHref(membership.agency_id)} />
                      <p className="text-sm text-gray-500 dark:text-gray-400">
                        {membership.listing_count} active listing{membership.listing_count !== 1 ? "s" : ""} under {membership.agency_name || "the agency"}.
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {leaveActionButton(membership)}
                      </div>
                    </CardBody>
                  </Card>
                ))
              )}
            </div>
          ) : membershipSubTab === "suspended" ? (
            <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
              {suspendedMemberships.length === 0 ? (
                <div className="md:col-span-2 xl:col-span-3">
                  <EmptyState title="No suspended memberships" description="You have no suspended memberships." />
                </div>
              ) : (
                suspendedMemberships.map((membership) => (
                  <Card key={membership.membership_id}>
                    <CardBody className="space-y-4">
                      {(() => {
                        // U-035-parity (lead decision, batch DEF-U-SUSPENDED-ACCORDION-001):
                        // suspended is a multi-event lifecycle like left/revoked; render via
                        // the shared scoped filter (SSOT) + canonical rich accordion.
                        // Lead decision (b): structured exactly like the Revoked tab —
                        // identity renders ONCE via the canonical TimelineHeader; the
                        // bespoke Link name/badge/date/reason chrome is removed (rows
                        // carry their own dates and reasons). Renders unconditionally
                        // so the agency name is always present.
                        const suspendedEvents = getMembershipHistoryByAction(
                          historyQuery.data ?? [],
                          { agency_id: membership.agency_id, agency_name: membership.agency_name },
                          "suspended",
                        );
                        return (
                          <MembershipTimeline
                            tier="rich"
                            history={suspendedEvents}
                            emptyTitle="No events"
                            emptyDescription=""
                            entity="agency"
                            defaultUserDisplayName={membership.agency_name}
                            verified={verifiedForAgency(membership.agency_id)}
                            href={resolveAgencyHref(membership.agency_id)}
                            headerAmbient={resolveMembershipStandingAmbient({
                              standing: resolveLiveStanding({
                              row: membership,
                              loaded: membershipsQuery.isSuccess,
                            }),
                              viewerIsApplicant: true,
                              agencyName: membership.agency_name,
                              membershipPath: resolveMembershipPath(
                                historyQuery.data ?? [],
                                { agency_id: membership.agency_id, user_id: user?.user_id ?? null },
                                requests,
                                invitations.filter((invitation) => invitation.agency_id === membership.agency_id),
                              ),
                              downstream: getPairStandingDownstreamEvents(historyQuery.data ?? [], {
                                agency_id: membership.agency_id,
                                user_id: user?.user_id ?? null,
                              }),
                              pendingReview: resolvePendingMembershipReview(membership),
                              declinedReview: resolveDeclinedMembershipReview(
                                historyQuery.data ?? [],
                                { agency_id: membership.agency_id, user_id: user?.user_id ?? null },
                                membership,
                              ),
                              anchors: {
                                invitations,
                                joinRows: requests,
                                historyFeed: historyQuery.data ?? [],
                              },
                            })}
                          />
                        );
                      })()}
                      <div className="flex flex-wrap gap-2">
                        <Button
                          type="button"
                          size="sm"
                          onClick={() =>
                            appealGate.attempt({
                              agencyId: membership.agency_id,
                              membershipId: membership.membership_id,
                              pendingReviewRequestId: membership.pending_review_request_id,
                              expectedStatus: "suspended",
                            })
                          }
                        >
                          {requesterCtaFor("suspended")}
                        </Button>
                        {leaveActionButton(membership)}
                      </div>
                    </CardBody>
                  </Card>
                ))
              )}
            </div>
          ) : membershipSubTab === "left" ? (
            <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
              {leftMemberships.length === 0 ? (
                <div className="md:col-span-2 xl:col-span-3">
                  <EmptyState title="No cancelled memberships" description="You have no cancelled or left memberships." />
                </div>
              ) : (
                leftMemberships.map((membership) => (
                  <Card key={membership.membership_id}>
                    <CardBody className="space-y-4">
                      {/* U-028: cumulative card — the relationship's own 'left'
                          events render inside the card via the shared scoped
                          filter (SSOT with the Revoked tabs), not scattered rows. */}
                      {(() => {
                        const leftEvents = getMembershipHistoryByAction(
                          historyQuery.data ?? [],
                          { agency_id: membership.agency_id, agency_name: membership.agency_name },
                          "left",
                        );
                        /* Lead decision (a), U-028 family: identity renders ONCE
                           via the canonical TimelineHeader (agency contract) —
                           the bespoke Link name is removed (U-018: no parallel
                           identity render paths). Timeline renders unconditionally
                           so the agency name is always present, even with no
                           scoped events; rows carry their own dates/reasons. */
                        return (
                          <MembershipTimeline
                            tier="rich"
                            history={leftEvents}
                            emptyTitle="No events"
                            emptyDescription=""
                            entity="agency"
                            defaultUserDisplayName={membership.agency_name}
                            verified={verifiedForAgency(membership.agency_id)}
                            href={resolveAgencyHref(membership.agency_id)}
                            headerAmbient={resolveMembershipStandingAmbient({
                              standing: resolveLiveStanding({
                              row: membership,
                              loaded: membershipsQuery.isSuccess,
                            }),
                              viewerIsApplicant: true,
                              agencyName: membership.agency_name,
                              membershipPath: resolveMembershipPath(
                                historyQuery.data ?? [],
                                { agency_id: membership.agency_id, user_id: user?.user_id ?? null },
                                requests,
                                invitations.filter((invitation) => invitation.agency_id === membership.agency_id),
                              ),
                              downstream: getPairStandingDownstreamEvents(historyQuery.data ?? [], {
                                agency_id: membership.agency_id,
                                user_id: user?.user_id ?? null,
                              }),
                              pendingReview: resolvePendingMembershipReview(membership),
                              declinedReview: resolveDeclinedMembershipReview(
                                historyQuery.data ?? [],
                                { agency_id: membership.agency_id, user_id: user?.user_id ?? null },
                                membership,
                              ),
                              anchors: {
                                invitations,
                                joinRows: requests,
                                historyFeed: historyQuery.data ?? [],
                              },
                            })}
                          />
                        );
                      })()}
                      <Button
                        type="button"
                        size="sm"
                        onClick={() =>
                          rejoinGate.attempt({
                            agencyId: membership.agency_id,
                            membershipId: membership.membership_id,
                            pendingReviewRequestId: membership.pending_review_request_id,
                            expectedStatus: "left",
                          })
                        }
                      >
                        {requesterCtaFor("left")}
                      </Button>
                    </CardBody>
                  </Card>
                ))
              )}
            </div>
          ) : membershipSubTab === "revoked" ? (
            <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
              {revokedMemberships.length === 0 ? (
                <div className="md:col-span-2 xl:col-span-3">
                  <EmptyState title="No revoked memberships" description="You have no revoked memberships." />
                </div>
              ) : (
                revokedMemberships.map((membership) => {
                  const fullAgencyHistory = (historyQuery.data ?? []).filter(
                    (h) => h.agency_id === membership.agency_id || h.agency_name === membership.agency_name,
                  );
                  // Rule 20 (SSOT): the rendered timeline consumes the SAME
                  // discriminator filter as the agency-side Revoked tab
                  // (getRevokedMembershipHistory) — not a parallel implementation.
                  // Full history is kept only for the reinstatement/CTA check below.
                  const revokedTimeline = getRevokedMembershipHistory(historyQuery.data ?? [], {
                    agency_id: membership.agency_id,
                    agency_name: membership.agency_name,
                  }, { includeReviewRequests: true });
                  // Reinstatement means: a `reinstated` audit event that happened
                  // AFTER the most recent `revoked`. The original `joined`
                  // approval from a prior cycle must not suppress the CTA
                  // (DEF-U-REVOKED-TAB-DISCRIMINATOR-001, CTA half).
                  const sortedHistory = [...fullAgencyHistory].sort(compareTimelineEntriesDesc);
                  const lastRevokedAt = sortedHistory.find((h) => h.action === "revoked")?.timestamp ?? null;
                  const reinstatementEvent = sortedHistory.find(
                    (h) =>
                      h.action === "reinstated" &&
                      (!lastRevokedAt || new Date(h.timestamp).getTime() > new Date(lastRevokedAt).getTime()),
                  );
                  return (
                    <Card key={membership.membership_id}>
                      <CardBody className="space-y-4">
                        {revokedTimeline.length > 0 ? (
                          <MembershipTimeline
                            tier="rich"
                            history={annotateCloseWording(revokedTimeline, { memberStatus: membership.status })}
                            entity="agency"
                            defaultUserDisplayName={membership.agency_name}
                            verified={verifiedForAgency(membership.agency_id)}
                            href={resolveAgencyHref(membership.agency_id)}
                            headerAmbient={resolveMembershipStandingAmbient({
                              standing: resolveLiveStanding({
                              row: membership,
                              loaded: membershipsQuery.isSuccess,
                            }),
                              viewerIsApplicant: true,
                              agencyName: membership.agency_name,
                              membershipPath: resolveMembershipPath(
                                historyQuery.data ?? [],
                                { agency_id: membership.agency_id, user_id: user?.user_id ?? null },
                                requests,
                                invitations.filter((invitation) => invitation.agency_id === membership.agency_id),
                              ),
                              downstream: getPairStandingDownstreamEvents(historyQuery.data ?? [], {
                                agency_id: membership.agency_id,
                                user_id: user?.user_id ?? null,
                              }),
                              pendingReview: resolvePendingMembershipReview(membership),
                              declinedReview: resolveDeclinedMembershipReview(
                                historyQuery.data ?? [],
                                { agency_id: membership.agency_id, user_id: user?.user_id ?? null },
                                membership,
                              ),
                              anchors: {
                                invitations,
                                joinRows: requests,
                                historyFeed: historyQuery.data ?? [],
                              },
                            })}
                          />
                        ) : null}
                        <div className="flex flex-wrap gap-2">
                          {!reinstatementEvent ? (
                            <Button
                              type="button"
                              size="sm"
                              onClick={() =>
                                membershipReviewGate.attempt({
                                  agencyId: membership.agency_id,
                                  membershipId: membership.membership_id,
                                  pendingReviewRequestId: membership.pending_review_request_id,
                                  expectedStatus: "revoked",
                                })
                              }
                            >
                              {requesterCtaFor("revoked")}
                            </Button>
                          ) : null}
                          {leaveActionButton(membership)}
                        </div>
                      </CardBody>
                    </Card>
                  );
                })
              )}
            </div>
          ) : membershipSubTab === "blocked" ? (
            <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
              {blockedMemberships.length === 0 ? (
                <div className="md:col-span-2 xl:col-span-3">
                  <EmptyState title="No blocked memberships" description="You have no blocked memberships." />
                </div>
              ) : (
                blockedMemberships.map((membership) => (
                  <Card key={membership.membership_id}>
                    <CardBody className="space-y-4">
                      {/* Lead decision (b), U-028 family: blocked joins the
                          Revoked-tab structure — scoped event timeline via the
                          shared SSOT filter (getMembershipHistoryByAction),
                          identity rendered ONCE through the canonical
                          TimelineHeader, accordion reveal included. Rows carry
                          their own dates/reasons; the terminal-path support
                          notice is retained below. */}
                      {(() => {
                        const blockedEvents = getMembershipHistoryByAction(
                          historyQuery.data ?? [],
                          { agency_id: membership.agency_id, agency_name: membership.agency_name },
                          "blocked",
                        );
                        return (
                          <MembershipTimeline
                            tier="rich"
                            history={blockedEvents}
                            emptyTitle="No events"
                            emptyDescription=""
                            entity="agency"
                            defaultUserDisplayName={membership.agency_name}
                            verified={verifiedForAgency(membership.agency_id)}
                            href={resolveAgencyHref(membership.agency_id)}
                          />
                        );
                      })()}
                      <PairAmbientText
                        text={`${membership.agency_name || "The agency"} has restricted your access. Contact platform support if you believe this is in error.`}
                        tone="danger"
                        size="xs"
                      />
                      <div className="flex flex-wrap gap-2">
                        {leaveActionButton(membership)}
                      </div>
                    </CardBody>
                  </Card>
                ))
              )}
            </div>
          ) : membershipSubTab === "inactive" ? (
            <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
              {inactiveMemberships.length === 0 ? (
                <div className="md:col-span-2 xl:col-span-3">
                  <EmptyState title="No unblocked memberships" description="You have no unblocked memberships." />
                </div>
              ) : (
                inactiveMemberships.map((membership) => (
                  <Card key={membership.membership_id}>
                    <CardBody className="space-y-4">
                      {/* No timeline: no "inactive" audit action exists
                          (unblock writes "reinstated"), so there is no event
                          list to scope — header plus action, like the
                          Pending action surfaces. The ambient carries the
                          standing sentence only: the locked inactive
                          suggestion ("apply any time") would contradict
                          this card's review action and the server's fresh-
                          apply refusal, so it stays out by design. The
                          interim pending line appends through the shared
                          composer when a review is in flight (not the
                          default — the interim truth). */}
                      <TimelineHeader
                        entity="agency"
                        name={membership.agency_name}
                        verified={verifiedForAgency(membership.agency_id)}
                        href={resolveAgencyHref(membership.agency_id)}
                      />
                      {(() => {
                        const sentence = standingSentenceFor(
                          resolveLiveStanding({
                            row: membership,
                            loaded: membershipsQuery.isSuccess,
                          }),
                          { viewerIsApplicant: true, agencyName: membership.agency_name },
                        );
                        const pending = resolvePendingMembershipReview(membership);
                        const declined =
                          pending == null
                            ? resolveDeclinedMembershipReview(
                                historyQuery.data ?? [],
                                { agency_id: membership.agency_id, user_id: user?.user_id ?? null },
                                membership,
                              )
                            : null;
                        const text =
                          sentence == null
                            ? null
                            : pending != null
                              ? `${sentence} ${pendingReviewSuggestionFor(true, pending.origin, membership.agency_name ?? "the agency", "")}`
                              : declined != null
                                ? `${sentence} ${declinedReviewSuggestionFor(true, membership.agency_name ?? "the agency", "", declined.unlockAt)}`
                                : sentence;
                        return text != null ? (
                          <PairAmbientText text={text} tone="neutral" size="sm" />
                        ) : null;
                      })()}
                      <div className="flex flex-wrap gap-2">
                        <Button
                          type="button"
                          size="sm"
                          onClick={() =>
                            inactiveReviewGate.attempt({
                              agencyId: membership.agency_id,
                              membershipId: membership.membership_id,
                              pendingReviewRequestId: membership.pending_review_request_id,
                              expectedStatus: "inactive",
                            })
                          }
                        >
                          {requesterCtaFor("inactive")}
                        </Button>
                        {leaveActionButton(membership)}
                      </div>
                    </CardBody>
                  </Card>
                ))
              )}
            </div>
          ) : membershipSubTab === "history" ? (
            /* Per-agency membership-history view (U-037 per-entity scoping):
               one cursor-paginated feed PER agency, mirroring the agency
               History tab's per-member groups. Each agency the user belongs to
               (across all statuses) renders its own block with a disclosure-
               gated "Load more" (U-036). The legacy merged historyQuery remains
               for the Approved/Revoked/Suspended/Left card consumers below. */
            <div className="space-y-4">
              {historyAgencies.length === 0 ? (
                <EmptyState
                  title="No membership history"
                  description="Agency membership events will appear here when they exist."
                />
              ) : (
                historyAgencies.map((membership) => (
                  <SeekerAgencyHistoryGroup
                    key={membership.agency_id}
                    agency={{
                      agency_id: membership.agency_id,
                      agency_name: membership.agency_name,
                      status: membership.status,
                      verified: verifiedForAgency(membership.agency_id),
                    }}
                    enabled={canViewAgencyMemberships}
                    originRows={requests}
                    invitations={invitations}
                  />
                ))
              )}
            </div>
          ) : null}
        </section>
      ) : null}

      {activeTab === "requests" ? (
      <section className="space-y-4">
        <h2 className="text-xl font-semibold text-heading">
          Agency requests
        </h2>

        <div className="flex flex-wrap gap-2 rounded-lg border border-gray-200 bg-white p-1.5 dark:border-gray-800 dark:bg-gray-900">
          {[
            { value: "pending" as const, label: `Pending (${requests.filter(r => r.status === "pending").length})` },
            { value: "approved" as const, label: `Approved (${approvedRequestGroups.length})` },
            { value: "rejected" as const, label: `Rejected (${rejectedRequestGroups.length})` },
            { value: "expired" as const, label: `Expired (${expiredRequestGroups.length})` },
            { value: "cancelled" as const, label: `Cancelled (${cancelledRequestGroups.length})` },
          ].map(({ value, label }) => (
            <Button key={value} type="button" variant={requestSubTab === value ? "primary" : "ghost"} size="sm" onClick={() => setRequestSubTab(value as "pending" | "approved" | "rejected" | "expired" | "cancelled")}>
              {label}
            </Button>
          ))}
        </div>

        {requestSubTab === "pending" ? (
          <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
            {requests.filter(r => r.status === "pending").length === 0 ? (
              <div className="md:col-span-2 xl:col-span-3">
                <EmptyState
                  title="No pending requests"
                  description="Open an agency profile and request to join its roster."
                />
              </div>
            ) : (
              requests.filter(r => r.status === "pending").map((request) => {
                const reactivationStage = resolveJoinRequestReactivationStage(request, user?.user_id ?? null, true);
                const applicationMessage = resolveApplicationMessage(request);
                const reactivatedAmbient =
                  reactivationStage === "agency_accepted"
                    ? resolvePairAmbient({
                        kind: "application-pending-reactivated",
                        viewerIsApplicant: true,
                        agencyName: request.agency_name,
                      })
                    : null;
                return (
                <Card key={request.join_request_id}>
                  <CardBody className="space-y-4">
                    <TimelineHeader entity="agency" name={request.agency_name} verified={verifiedForAgency(request.agency_id)} applicationStatus="pending" href={resolveAgencyHref(request.agency_id)} />
                    {/* DEF-U-REAPPLY-BADGE-001: surface reapplication lineage on pending cards (qualifier vocabulary) */}
                    {request.reapplied_from_request_id != null ? (
                      <Badge variant="outline">{qualifierFor("cancelled")}</Badge>
                    ) : null}
                    <p className="text-sm text-gray-500 dark:text-gray-400">
                      Submitted {formatMembershipDateTime(request.submitted_at)}
                    </p>
                    {applicationMessage ? (
                      <div className="rounded-lg bg-gray-100 p-3 text-sm dark:bg-gray-800/50">
                        <p className="text-gray-600 dark:text-gray-400 whitespace-pre-wrap">{applicationMessage.text}</p>
                      </div>
                    ) : null}
                    {request.portfolio_details ? (
                      <div className="rounded-lg bg-gray-100 p-3 text-sm dark:bg-gray-800/50">
                        <p className="font-medium text-gray-700 dark:text-gray-300">Portfolio details</p>
                        <p className="mt-1 text-gray-600 dark:text-gray-400 whitespace-pre-wrap">{request.portfolio_details}</p>
                      </div>
                    ) : null}
                    {reactivatedAmbient != null ? (
                      <PairAmbientText text={reactivatedAmbient.text} tone={reactivatedAmbient.tone} size="sm" />
                    ) : null}
                    <div className="pt-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="destructive"
                        loading={cancelJoinRequest.isPending && cancelJoinRequest.variables?.requestId === request.join_request_id}
                        onClick={() => cancelGate.attempt(request.join_request_id)}
                      >
                        Cancel
                      </Button>
                    </div>
                  </CardBody>
                </Card>
                );
              })
            )}
          </div>
        ) : requestSubTab === "approved" ? (
          <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
            {approvedRequestGroups.length === 0 ? (
              <div className="md:col-span-2 xl:col-span-3">
                <EmptyState title="No approved requests" description="Approved join requests will appear here." />
              </div>
            ) : (
              approvedRequestGroups.map((group) => {
                // U-054: one card per (user, agency) pair with a per-request
                // section each; the count equals all rows.
                const cycleMoments = group.requests.map((request) => request.submitted_at);
                const requestTimelines = group.requests.map((request) => ({
                  request,
                  history: getApprovedRequestCycleHistory(historyQuery.data ?? [], request, {
                    windowEnd: resolveCycleWindowEnd(cycleMoments, request.submitted_at),
                  }),
                }));
                const rowTotal = requestTimelines.reduce((n, t) => n + t.history.length, 0);
                return (
                    <Card key={group.agencyId}>
                      <CardBody className="space-y-4">
                        <TimelineHeader
                          entity="agency"
                          name={group.agencyName}
                          verified={verifiedForAgency(group.agencyId)}
                          applicationStatus="approved"
                          eventCount={rowTotal}
                          href={resolveAgencyHref(group.agencyId)}
                        />
                        {(() => {
                          const ambient = resolveActivePairAmbient({
                            standing: resolveLiveStanding({
                              row: memberships.find((m) => m.agency_id === group.agencyId) ?? null,
                              loaded: membershipsQuery.isSuccess,
                            }),
                            downstream: group.requests.flatMap((request) =>
                              getApprovedDownstreamEvents(
                                historyQuery.data ?? [],
                                request,
                                resolveCycleWindowEnd(cycleMoments, request.submitted_at),
                              ),
                            ),
                            pairResolution: resolveJoinCardPairResolution({
                              userId: user?.user_id ?? null,
                              agencyId: group.agencyId,
                              requests: group.requests,
                              joins: requests,
                              invitations,
                              viewer: { viewerUserId: user?.user_id ?? null, viewerIsApplicant: true },
                              historyFeed: historyQuery.data ?? [],
                            }),
                            anchors: {
                              invitations,
                              joinRows: requests,
                              historyFeed: historyQuery.data ?? [],
                            },
                            viewerIsApplicant: true,
                            agencyName: group.agencyName,
                            membershipPath: resolveMembershipPath(
                              historyQuery.data ?? [],
                              { agency_id: group.agencyId, user_id: user?.user_id ?? null },
                              requests,
                              invitations.filter((invitation) => invitation.agency_id === group.agencyId),
                            ),
                            openItem: openItemForAgency(group.agencyId, "invitation"),
                            pendingReview: resolvePendingMembershipReview(memberships.find((m) => m.agency_id === group.agencyId) ?? null),
                          });
                          return ambientHistoryPending ? (
                            <PairAmbientSkeleton size="sm" />
                          ) : ambient != null ? (
                            <PairAmbientText text={ambient.text} tone={ambient.tone} size="sm" />
                          ) : null;
                        })()}
                        {requestTimelines.map(({ request, history }) => (
                          <div key={request.join_request_id} className="mt-3 space-y-2">
                            <MembershipTimeline
                              tier="simple"
                              history={history}
                              showHeader={false}
                              labelScope="application"
                            />
                          </div>
                        ))}
                    </CardBody>
                  </Card>
                );
              })
            )}
          </div>
        ) : requestSubTab === "rejected" ? (
          <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
            {rejectedRequestGroups.length === 0 ? (
              <div className="md:col-span-2 xl:col-span-3">
                <EmptyState title="No rejected requests" description="You have no rejected join requests." />
              </div>
            ) : (
              rejectedRequestGroups.map((group) => {
                const pairActive = isPairActive(memberships.find((m) => m.agency_id === group.agencyId)?.status);
                const agencyId = group.agencyId;
                const groupRequests = group.requests;
                // U-028 / U-009: one cumulative card per (user, agency) pair —
                // every rejected cycle's decision stays visible inside the card.
                // U-034b: terminal groups (returning-appeal rejection, or a
                // second rejection) render no-op with no Apply Again link.
                const cumulative = resolveCumulativeRequestLifecycleTimeline(
                  groupRequests,
                  { kind: "rejected" },
                  {
                    historyFeed: historyQuery.data ?? [],
                    pair: { agency_id: group.agencyId, user_id: user?.user_id ?? null },
                  },
                );
                // U-055: superseded rows carry no actions — the reconsider
                // slot seeds from the latest live request, and vanishes
                // when none remains.
                const liveRequests = groupRequests.filter(
                  (request) => !isMultipathSupersededReason(request.rejection_reason),
                );
                const latestRequest = [...liveRequests].sort(
                  (a, b) =>
                    new Date(a.submitted_at).getTime() - new Date(b.submitted_at).getTime() ||
                    a.join_request_id - b.join_request_id,
                )[liveRequests.length - 1];
                // Live appeal state (A2 persistence fix): the ambient derives
                // from the row's pending_appeal, never ephemeral submit state,
                // so it survives reload and discharges on resolution.
                const hasLiveAppeal = groupRequests.some((request) => request.pending_appeal != null);
                // Single reconsideration gate: the CTA below and the
                // ambient's rejected-tab pointer share it, so copy and
                // button can never disagree about whether a request
                // is still possible. Any-row appeal liveness (not just
                // latest): the pair guide already narrates a pending
                // appeal wherever it sits, so the CTA must not offer
                // a second one while any appeal pends.
                const canReconsider =
                  !pairActive &&
                  !cumulative.terminal &&
                  !hasLiveAppeal &&
                  latestRequest != null &&
                  latestRequest.pending_appeal == null;
                // Rejected-tab appeal rows: real history rows (message +
                // timestamp inline, Revoked mechanism), filtered per agency.
                const appealRows = getRejectedAppealHistory(
                  historyQuery.data ?? [],
                  { agency_id: group.agencyId },
                  hasLiveAppeal,
                );
                // Settlement Invariant: the card's own rejection +
                // approval rows (audit-sourced, never synthesized).
                const decisionRows = getRejectedDecisionHistory(historyQuery.data ?? [], {
                  agency_id: group.agencyId,
                  user_id: user?.user_id ?? null,
                });
                const downstream = getJoinPostAnchorDownstreamEvents(
                  historyQuery.data ?? [],
                  {
                    agency_id: group.agencyId,
                    user_id: user?.user_id ?? null,
                    anchor_at: resolveCardTerminalAnchor(groupRequests),
                  },
                  { viewerUserId: user?.user_id ?? null, viewerIsApplicant: true },
                );
                return (
                <Card key={agencyId}>
                  <CardBody className="space-y-4">
                    {/* Agency header via the shared TimelineHeader SSOT. The
                        rejected application badge is the canonical
                        applicationStatus, not a hand-rolled Badge. */}
                    <TimelineHeader
                      entity="agency"
                      name={group.agencyName}
                      verified={verifiedForAgency(group.agencyId)}
                      applicationStatus="rejected"
                      eventCount={cumulative.entries.length + appealRows.length + decisionRows.length}
                      href={resolveAgencyHref(group.agencyId)}
                    />
                    {(() => {
                      // Path plus live standing, then triggered tab content:
                      // terminal pair-state first, else the latest live
                      // request's own appeal (a group-wide check is
                      // provably identical here — a live appeal beside a
                      // second real row is terminal, which suppresses this
                      // branch — but latest-only is the rule, so the rule
                      // is written plainly).
                      const standing = resolveLiveStanding({
                        row: memberships.find((m) => m.agency_id === group.agencyId) ?? null,
                        loaded: membershipsQuery.isSuccess,
                      });
                      const base = resolvePairWinScan({
                        downstream,
                        pairResolution: resolveJoinCardPairResolution({
                          userId: user?.user_id ?? null,
                          agencyId: group.agencyId,
                          requests: groupRequests,
                          joins: requests,
                          invitations,
                          viewer: { viewerUserId: user?.user_id ?? null, viewerIsApplicant: true },
                          historyFeed: historyQuery.data ?? [],
                        }),
                      });
                      const reconsiderationOpen = !cumulative.terminal && latestRequest?.pending_appeal != null;
                      const tabContent = cumulative.hasReturningAppealRejection
                        ? resolvePairAmbient({ kind: "terminal", viewerIsApplicant: true })
                        : reconsiderationOpen
                          ? resolvePairAmbient({
                              kind: "pending-awaiting",
                              viewerIsApplicant: true,
                              agencyName: group.agencyName,
                            })
                          : null;
                      const ambient = composeRecordAmbient({
                        scanned: base,
                        standing,
                        viewerIsApplicant: true,
                        agencyName: group.agencyName,
                        membershipPath: resolveMembershipPath(
                          historyQuery.data ?? [],
                          { agency_id: group.agencyId, user_id: user?.user_id ?? null },
                          requests,
                          invitations.filter((invitation) => invitation.agency_id === group.agencyId),
                        ),
                        tabContent,
                        openItem: openItemForAgency(group.agencyId, "invitation"),
                        recordTab: "rejected",
                        yieldRoute: reconsiderationOpen ? "reconsideration" : null,
                        reconsiderationClosed: !canReconsider,
                        pendingReview: resolvePendingMembershipReview(memberships.find((m) => m.agency_id === group.agencyId) ?? null),
                      });
                      return ambientHistoryPending ? (
                        <PairAmbientSkeleton size="sm" />
                      ) : ambient != null ? (
                        <PairAmbientText text={ambient.text} tone={ambient.tone} size="sm" />
                      ) : null;
                    })()}
                    <MembershipTimeline
                      tier="rich"
                      history={[...cumulative.entries, ...appealRows, ...decisionRows]}
                      showHeader={false}
                      labelScope="application"
                      multipathResolvedNotice={{
                        viewerIsApplicant: true,
                        agencyName: group.agencyName,
                      }}
                      emptyTitle="No rejected requests"
                      emptyDescription="You have no rejected join requests."
                    />
                    {canReconsider ? (
                      <div className="space-y-3 pt-2">
                        <Button
                          type="button" size="sm"
                          onClick={() => reconsiderGate.attempt({ agencyId, joinRequestId: latestRequest.join_request_id })}
                        >
                          {requesterCtaFor("rejected")}
                        </Button>
                      </div>
                    ) : null}
                  </CardBody>
                </Card>
                );
              })
            )}
          </div>
        ) : requestSubTab === "expired" ? (
          <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
            {expiredRequestGroups.length === 0 ? (
              <div className="md:col-span-2 xl:col-span-3">
                <EmptyState title="No expired requests" description="Requests that ever passed through the expired state will appear here." />
              </div>
            ) : (
              expiredRequestGroups.map((group) => {
                const pairActive = isPairActive(memberships.find((m) => m.agency_id === group.agencyId)?.status);
                // U-054: one card per agency — header, one ambient plus
                // one action slot from the latest record, then one
                // simple-tier timeline per request, all newest-first.
                // Mirrors the invitation Expired skeleton exactly
                // (lead E1); rows are expired-lifecycle scoped
                // (U-054 §2). Cover notes are not rendered here (the
                // simple tier carries no message slots); they surface
                // on the same request's other tabs.
                // Resolve rule: an approved-with-expired-history row
                // resolves the pair — older pending requests are moot
                // and must not render above it. (Rejected rows resolve
                // nothing: the pair is still open, so they fall through
                // to older actionable rows.) The pair verdict adds the
                // sibling-list scan plus History marker rows from the
                // pair's loaded records, including extension
                // terminations. It rides the row so the ambient scan
                // and the action slot read the same verdict.
                const requestHistories = group.requests.map((request) => ({
                  request,
                  stage: resolveJoinRequestReactivationStage(request, user?.user_id ?? null, true),
                  history: resolveExpiredNarrativeTimeline(
                    request,
                    { viewerUserId: user?.user_id ?? null, viewerIsApplicant: true },
                  ),
                  ambientResolution: resolveRowAmbientResolution({
                    sameRecordResolution: request.status === "approved" ? "approved" : null,
                    pairResolution: resolveJoinExpiredPairResolution(
                      request,
                      group.requests,
                      invitations,
                      { viewerUserId: user?.user_id ?? null, viewerIsApplicant: true },
                      historyQuery.data ?? [],
                    ),
                    anchors: {
                      invitations,
                      joinRows: requests,
                      historyFeed: historyQuery.data ?? [],
                    },
                  }),
                }));
                const rowTotal = requestHistories.reduce((n, t) => n + t.history.length, 0);
                const standing = resolveLiveStanding({
                  row: memberships.find((m) => m.agency_id === group.agencyId) ?? null,
                  loaded: membershipsQuery.isSuccess,
                });
                const resolved = resolvePairAmbientForRecords(requestHistories, ({ request, stage, ambientResolution }) => {
                  return ambientResolution
                    ? {
                        kind: "resolved",
                        viewerIsApplicant: true,
                        rowKind: "application",
                        resolution: ambientResolution,
                        agencyName: request.agency_name,
                        standing,
                      }
                    : pairActive
                      ? null
                      : {
                          kind: "reactivation",
                        viewerIsApplicant: true,
                        stage,
                        agencyName: request.agency_name,
                        standing,
                        reactivationConsumed:
                          request.status === "expired" && request.reactivation_accepted_at != null,
                      };
                });
                const ambient = composeRecordAmbient({
                  scanned: resolved?.ambient ?? null,
                  standing,
                  viewerIsApplicant: true,
                  agencyName: group.agencyName,
                  membershipPath: resolveMembershipPath(
                    historyQuery.data ?? [],
                    { agency_id: group.agencyId, user_id: user?.user_id ?? null },
                    requests,
                    invitations.filter((invitation) => invitation.agency_id === group.agencyId),
                  ),
                  openItem: openItemForAgency(group.agencyId, "invitation"),
                  dualLiveRoute: dualLiveForAgency(group.agencyId),
                  recordTab: "expired",
                  pendingReview: resolvePendingMembershipReview(memberships.find((m) => m.agency_id === group.agencyId) ?? null),
                });
                return (
                  <Card key={group.agencyId}>
                    <CardBody className="space-y-4">
                      {/* Agency header via the shared TimelineHeader SSOT. The
                          badge is the tab finality label (Expired); live
                          standing never replaces it. */}
                      <TimelineHeader
                        entity="agency"
                        name={group.agencyName}
                        verified={verifiedForAgency(group.agencyId)}
                        applicationStatus={resolveExpiredPairBadgeStatus()}
                        eventCount={rowTotal}
                        href={resolveAgencyHref(group.agencyId)}
                      />
                      {ambientHistoryPending ? (
                      <PairAmbientSkeleton size="sm" />
                      ) : ambient != null ? (
                      <PairAmbientText text={ambient.text} tone={ambient.tone} size="sm" />
                      ) : null}
                      {requestHistories.map(({ request, history }) => (
                        <div key={request.join_request_id} className="mt-3 space-y-2">
                          <MembershipTimeline tier="simple" history={history} showHeader={false} labelScope="application" />
                        </div>
                      ))}
                      {resolved != null && !pairActive && resolved.row.ambientResolution == null && resolved.row.stage === "agency_requested" && resolved.row.request.reactivation_accepted_at == null ? (
                        <div className="flex flex-wrap items-center gap-2">
                          <Button
                            type="button" size="sm"
                            loading={acceptReactivation.isPending && acceptReactivation.variables === resolved.row.request.join_request_id}
                            onClick={() => acceptReactivationGate.attempt(resolved.row.request.join_request_id)}
                          >
                            Accept Reactivation
                          </Button>
                          <Button
                            type="button" size="sm" variant="destructive"
                            loading={rejectReactivation.isPending && rejectReactivation.variables?.requestId === resolved.row.request.join_request_id}
                            onClick={() => rejectJoinReactivationGate.attempt(resolved.row.request.join_request_id)}
                          >
                            Reject
                          </Button>
                        </div>
                      ) : resolved != null && !pairActive && resolved.row.ambientResolution == null && resolved.row.stage === "initial" ? (
                        <Button
                          type="button" size="sm"
                          onClick={() => reactivationGate.attempt(resolved.row.request.join_request_id)}
                        >
                          {requesterCtaFor("expired-application")}
                        </Button>
                      ) : null}
                    </CardBody>
                  </Card>
                );
              })
            )}
          </div>
        ) : (
          <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
            {cancelledRequestGroups.length === 0 ? (
              <div className="md:col-span-2 xl:col-span-3">
                <EmptyState title="No cancelled requests" description="You have no cancelled join requests." />
              </div>
            ) : (
              cancelledRequestGroups.map((group) => {
                const pairActive = isPairActive(memberships.find((m) => m.agency_id === group.agencyId)?.status);
                // Server-computed unlock date per (user, agency) pair — null = no cooldown.
                const applyAgainDate = group.requests[0]?.cooldown_unlock_at
                  ? new Date(group.requests[0].cooldown_unlock_at)
                  : null;
                // Cumulative card content comes from the shared emitter:
                // lineage-filtered, chronologically ordered, canonical
                // entries — never a hand-rolled loop.
                const cumulative = resolveCumulativeRequestLifecycleTimeline(
                  group.requests,
                  { kind: "cancelled" },
                );
                const cancelledAnchor = resolveCancelledCardTerminalAnchor(group.requests);
                const downstream = getJoinPostAnchorDownstreamEvents(
                  historyQuery.data ?? [],
                  {
                    agency_id: group.agencyId,
                    user_id: user?.user_id ?? null,
                    anchor_at: cancelledAnchor,
                  },
                  { viewerUserId: user?.user_id ?? null, viewerIsApplicant: true },
                );
                return (
                <Card key={group.agencyId}>
                  <CardBody className="space-y-4">
                    {/* Agency entity header via the shared TimelineHeader SSOT
                        (name + verified + event count). The cancelled application
                        badge renders canonically via applicationStatus. */}
                    <TimelineHeader
                      entity="agency"
                      name={group.agencyName}
                      verified={verifiedForAgency(group.agencyId)}
                      eventCount={cumulative.entries.length}
                      applicationStatus="cancelled"
                      href={resolveAgencyHref(group.agencyId)}
                    />
                    {(() => {
                      const standing = resolveLiveStanding({
                        row: memberships.find((m) => m.agency_id === group.agencyId) ?? null,
                        loaded: membershipsQuery.isSuccess,
                      });
                      const base = resolvePairWinScan({
                        downstream,
                        pairResolution: resolveJoinCardPairResolution({
                          userId: user?.user_id ?? null,
                          agencyId: group.agencyId,
                          requests: group.requests,
                          joins: requests,
                          invitations,
                          viewer: { viewerUserId: user?.user_id ?? null, viewerIsApplicant: true },
                          historyFeed: historyQuery.data ?? [],
                          anchor_at: cancelledAnchor,
                        }),
                        anchors: {
                          invitations,
                          joinRows: requests,
                          historyFeed: historyQuery.data ?? [],
                        },
                      });
                      const ambient = composeRecordAmbient({
                        scanned: base,
                        standing,
                        viewerIsApplicant: true,
                        agencyName: group.agencyName,
                        membershipPath: resolveMembershipPath(
                          historyQuery.data ?? [],
                          { agency_id: group.agencyId, user_id: user?.user_id ?? null },
                          requests,
                          invitations.filter((invitation) => invitation.agency_id === group.agencyId),
                        ),
                        tabContent: resolvePairAmbient({
                          kind: "cancelled",
                          viewerIsApplicant: true,
                          agencyName: group.agencyName,
                          applyAgainDate,
                          standing,
                        }),
                        openItem: openItemForAgency(group.agencyId, "invitation"),
                        recordTab: "cancelled",
                        pendingReview: resolvePendingMembershipReview(memberships.find((m) => m.agency_id === group.agencyId) ?? null),
                      });
                      return ambientHistoryPending ? (
                        <PairAmbientSkeleton size="sm" />
                      ) : ambient != null ? (
                        <PairAmbientText text={ambient.text} tone={ambient.tone} size="sm" />
                      ) : null;
                    })()}
                    <div className="space-y-2">
                      <MembershipTimeline
                        tier="rich"
                        history={[...cumulative.entries]}
                        showHeader={false}
                        labelScope="application"
                        emptyTitle="No cancelled requests"
                        emptyDescription="You have no cancelled join requests."
                      />
                    </div>
                    {!pairActive ? (
                      <div className="space-y-2 pt-2">
                        <Button
                          type="button" size="sm"
                          onClick={() => reapplyGate.attempt(group.agencyId)}
                        >
                          Apply Again
                        </Button>
                      </div>
                    ) : null}
                  </CardBody>
                </Card>
                );
              })
            )}
          </div>
        )}
      </section>
      ) : null}

      {/* Registry-driven dialogs (U-052/U-053): one pure renderer. Seed-dependent
          descriptions and copy tokens compute here (data exists) from
          gate.seed and spread-override dialogProps (TDZ note in
          useGatedAction — never as opts closures). */}
      <ConfirmDestructiveDialog
        {...leaveGate.dialogProps}
        tokens={{}}
        title={`Leave ${
          memberships.find((membership) => membership.membership_id === leaveGate.seed)
            ?.agency_name ?? "agency"
        }`}
        description={(() => {
          const agency =
            memberships.find((membership) => membership.membership_id === leaveGate.seed)
              ?.agency_name ?? "the agency";
          return `Are you sure you want to leave ${agency}? If you have active listings through ${agency}, you'll need to transfer or remove them first.`;
        })()}
      />
      <ConfirmDestructiveDialog
        {...reactivationGate.dialogProps}
        tokens={{}}
        description={
          reactivationGate.seed === null
            ? undefined
            : `Ask ${requests.find((r) => r.join_request_id === reactivationGate.seed)?.agency_name ?? "the agency"} to reactivate your expired application.`
        }
      />
      <ConfirmDestructiveDialog
        {...reconsiderGate.dialogProps}
        tokens={{}}
        description={
          reconsiderGate.seed === null
            ? undefined
            : `Ask ${rejectedRequestGroups.find((g) => g.agencyId === reconsiderGate.seed?.agencyId)?.agencyName ?? "the agency"} to reconsider your rejected application. Include a message. They'll see it with your request.`
        }
        reviewDescription={(() => {
          const agency =
            reconsiderGate.seed === null
              ? "the agency"
              : (rejectedRequestGroups.find((g) => g.agencyId === reconsiderGate.seed?.agencyId)?.agencyName ?? "the agency");
          return `Your reconsideration request will be sent to ${agency}.`;
        })()}
      />
      <ConfirmDestructiveDialog
        {...membershipReviewGate.dialogProps}
        tokens={{ kind: "review" }}
        description={
          membershipReviewGate.seed === null
            ? undefined
            : membershipReviewBodyFor("revoked", memberships.find((m) => m.agency_id === membershipReviewGate.seed?.agencyId)?.agency_name ?? "the agency")
        }
      />
      <ConfirmDestructiveDialog
        {...appealGate.dialogProps}
        tokens={{ kind: "appeal" }}
        description={
          appealGate.seed === null
            ? undefined
            : membershipReviewBodyFor("suspended", memberships.find((m) => m.agency_id === appealGate.seed?.agencyId)?.agency_name ?? "the agency")
        }
      />
      <ConfirmDestructiveDialog
        {...rejoinGate.dialogProps}
        tokens={{ kind: "rejoin" }}
        description={
          rejoinGate.seed === null
            ? undefined
            : membershipReviewBodyFor("left", memberships.find((m) => m.agency_id === rejoinGate.seed?.agencyId)?.agency_name ?? "the agency")
        }
      />
      <ConfirmDestructiveDialog
        {...inactiveReviewGate.dialogProps}
        tokens={{ kind: "review" }}
        description={
          inactiveReviewGate.seed === null
            ? undefined
            : membershipReviewBodyFor("inactive", memberships.find((m) => m.agency_id === inactiveReviewGate.seed?.agencyId)?.agency_name ?? "the agency")
        }
      />
      <ConfirmDestructiveDialog
        {...cancelGate.dialogProps}
        tokens={{}}
        description={(() => {
          const target =
            cancelGate.seed === null
              ? null
              : (requests.find((r) => r.join_request_id === cancelGate.seed) ?? null);
          const recentCount = target
            ? requests.filter((request) => {
                if (request.agency_id !== target.agency_id) return false;
                if (request.status !== "cancelled" || !request.decided_at) return false;
                return new Date(request.decided_at).getTime() >= cooldownCutoff;
              }).length
            : 0;
          if (recentCount >= COOLDOWN_LIMIT - 1) {
            return `If you proceed, you will not be able to reapply to ${target?.agency_name ?? "the agency"} for 30 days.`;
          }
          if (recentCount >= COOLDOWN_LIMIT - 2) {
            return "If you proceed, you are close to exhausting the maximum allowed limit for reapplications.";
          }
          return "Are you sure you want to cancel this join request? This cannot be undone.";
        })()}
        reviewDescription={(() => {
          const target =
            cancelGate.seed === null
              ? null
              : (requests.find((r) => r.join_request_id === cancelGate.seed) ?? null);
          const agency = target?.agency_name ?? "the agency";
          const recentCount = target
            ? requests.filter((request) => {
                if (request.agency_id !== target.agency_id) return false;
                if (request.status !== "cancelled" || !request.decided_at) return false;
                return new Date(request.decided_at).getTime() >= cooldownCutoff;
              }).length
            : 0;
          if (recentCount >= COOLDOWN_LIMIT - 1) {
            return `Your reapplication to ${agency} will be canceled and reapplications will enter cooldown.`;
          }
          if (recentCount >= COOLDOWN_LIMIT - 2) {
            return `Your reapplication to ${agency} will be canceled.`;
          }
          return `Your request to ${agency} will be canceled.`;
        })()}
      />
      <ConfirmDestructiveDialog
        {...reapplyGate.dialogProps}
        tokens={{}}
        description={
          reapplyGate.seed === null
            ? undefined
            : `Include a message for ${cancelledRequestGroups.find((g) => g.agencyId === reapplyGate.seed)?.agencyName ?? "the agency"} with your reapplication.`
        }
        reviewDescription={(() => {
          const agency =
            reapplyGate.seed === null
              ? "the agency"
              : (cancelledRequestGroups.find((g) => g.agencyId === reapplyGate.seed)?.agencyName ?? "the agency");
          return `Your reapplication will be sent to ${agency}.`;
        })()}
      />
      <ConfirmDestructiveDialog
        {...acceptReactivationGate.dialogProps}
        tokens={
          acceptReactivationGate.seed === null
            ? {}
            : {
                name:
                  requests.find((r) => r.join_request_id === acceptReactivationGate.seed)
                    ?.agency_name ?? "the agency",
              }
        }
      />
      <ConfirmDestructiveDialog
        {...rejectJoinReactivationGate.dialogProps}
        tokens={
          rejectJoinReactivationGate.seed === null
            ? {}
            : {
                agency:
                  requests.find((r) => r.join_request_id === rejectJoinReactivationGate.seed)
                    ?.agency_name ?? "the agency",
              }
        }
      />
      <ConfirmDestructiveDialog
        {...inviteReactivationGate.dialogProps}
        tokens={{}}
        description={(() => {
          if (inviteReactivationGate.seed === null) return undefined;
          const target = invitations.find((i) => i.invitation_id === inviteReactivationGate.seed);
          const agency = target?.agency_name ?? "the agency";
          return target?.status === "withdrawn"
            ? `Express interest in the withdrawn invitation from ${agency}? They will be notified.`
            : `Ask ${agency} to reactivate your expired invitation.`;
        })()}
      />
      <ConfirmDestructiveDialog
        {...inviteAcceptGate.dialogProps}
        tokens={
          inviteAcceptGate.seed === null
            ? {}
            : {
                agency:
                  invitations.find((i) => i.invitation_id === inviteAcceptGate.seed)
                    ?.agency_name ?? "the agency",
              }
        }
      />
      <ConfirmDestructiveDialog
        {...inviteRejectGate.dialogProps}
        tokens={
          inviteRejectGate.seed === null
            ? {}
            : {
                agency:
                  invitations.find((i) => i.invitation_id === inviteRejectGate.seed)
                    ?.agency_name ?? "the agency",
              }
        }
      />
      <ConfirmDestructiveDialog
        {...acceptInvitationReactivationGate.dialogProps}
        tokens={
          acceptInvitationReactivationGate.seed === null
            ? {}
            : {
                agency:
                  invitations.find((i) => i.invitation_id === acceptInvitationReactivationGate.seed)
                    ?.agency_name ?? "the agency",
              }
        }
      />
      <ConfirmDestructiveDialog
        {...rejectInvitationReactivationGate.dialogProps}
        tokens={
          rejectInvitationReactivationGate.seed === null
            ? {}
            : {
                agency:
                  invitations.find((i) => i.invitation_id === rejectInvitationReactivationGate.seed)
                    ?.agency_name ?? "the agency",
              }
        }
      />
    </div>
  );
}