"use client";

import { Fragment, useEffect, useState } from "react";
import Link from "next/link";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  Badge,
  Button,
  Card,
  CardBody,
  EmptyState,
  ErrorState,
  FormError,
  Input,
  LoadingState,
} from "@/components";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { useAuth } from "@/features/auth/AuthContext";
import { parseDeepLinkTabs } from "@/features/auth/navigation";
import { useAgentRoleGate } from "@/hooks/useAgentRoleGate";
import { isAgencyOperative, agencyInoperativeReason } from "@/features/agencies/lib/verification";
import { notify } from "@/lib/toast";
import { ApiError } from "@/lib/api/client";
import { isDormant } from "@/lib/dormancy";
import {
  useAgencyProfile,
  useAgencyAgents,
  useAgencyInvitations,
  useAgencyJoinRequests,
  useAgencyMembershipHistories,
  useAgencyMembershipHistory,
  useAgencyReviewRequests,
  useAcceptAgencyReviewRequest,
  useApproveAgencyJoinRequest,
  useBlockAgencyMembership,
  useDeclineAgencyReviewRequest,
  useInvitationEventsBatch,
  useInviteAgencyAgent,
  useNudgeAgencyAgentMembership,
  useReactivateInvitation,
  useRejectAgencyJoinRequest,
  useRequestJoinRequestReactivation,
  useRevokeAgencyMembership,
  useSuspendAgencyMembership,
  useUnblockAgencyMembership,
  useWithdrawAgencyInvitation,
} from "@/features/agencies/hooks";
import { ConfirmDestructiveDialog } from "@/components/ui/ConfirmDestructiveDialog";
import { useGatedAction } from "@/hooks/useGatedAction";
import { declineRequestKind, emptyGate1Context, pendingExistsMessage } from "@/lib/gate-registry";
import {
  hasExpiredHistory,
  isReactivationMarkerBlocking,
  resolveInviteeName,
  resolveJoinRequestReactivationStage,
  composeRecordAmbient,
  resolvePairAmbient,
  resolvePairAmbientForRecords,
  resolvePriorInvitationContextLine,
  splitRecordScan,
} from "@/lib/membership-lifecycle-messages";
import {
  LEGACY_UNKNOWN_QUALIFIER,
  legacyUnknownRequestEvent,
  qualifierFor,
  queueRowOrigin,
  requestEventFor,
  resolveLiveStanding,
  resolveJoinApproveToast,
  resolveReactivationOfferedToast,
  resolveReviewDecisionToast,
  type RequestOrigin,
} from "@/lib/request-qualifier-vocabulary";
import {
  annotateCloseWording,
  annotateReactivationAcceptedJoins,
  collectReactivationRejectedInvitationIds,
  countDistinctEntities,
  dedupeReapplyTwins,
  formatMembershipDateTime,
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
  groupAgencyInvitationCycles,
  groupAgencyRequestCycles,
  isMachineClosedInvitation,
  isPairActive,
  resolveAcceptedInvitationTimeline,
  resolveActivePairAmbient,
  resolveAgencyStandingRow,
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
  resolveInviteTargetVerdict,
  resolveInviteeHeaderQualifiers,
  resolveJoinCardPairResolution,
  resolveJoinExpiredPairResolution,
  resolveMembershipDecisionToast,
  resolveMembershipPath,
  resolveDualLiveRoute,
  resolveMembershipStandingAmbient,
  resolveOpenPairItem,
  resolvePairWinScan,
  resolveRowAmbientResolution,
  scopeRejectedInvitationHistory,
  selectInvitationHistoryExtras,
  resolvePendingMembershipReview,
  resolveDeclinedMembershipReview,
  type ApprovalOriginRow,
  type ReactivationInvitationRef,
} from "./membershipHistory";
import {
  MembershipTimeline,
  PairAmbientSkeleton,
  PairAmbientText,
  resolvePersonProfileHref,
  TimelineHeader,
  timelineRowBandClass,
} from "@/features/agencies/components/MembershipHistoryList";
import type {
  AgencyAgentRosterMember,
  AgencyReviewRequestResponse,
  MemberNudgeResponse,
} from "@/types";
import {
  AgencyOwnerRosterSkeleton,
  AgencyOwnerTabListSkeleton,
} from "./AgencyOwnerDashboardSkeleton";

const inviteSchema = z.object({
  email: z.email("Use a valid email address"),
});

type InviteFormValues = z.infer<typeof inviteSchema>;
type AgencyOwnerTab = "joinRequests" | "invitations" | "reviewRequests" | "agents" | "inactive" | "suspended" | "revoked" | "leftCancelled" | "unblocked" | "blocked" | "history";
type MembershipDecisionAction = "suspend" | "revoke" | "block" | "unblock";

/* Registry seed for review-queue decisions. sourceType is non-nullable here:
   the U-033 contract guard in attemptReviewDecision rejects missing
   discriminators before any gate runs, rather than guessing a source table. */
type ReviewDecisionSeed = {
  requestId: number;
  sourceType: string;
  requesterName: string;
  kind: string;
  userId: number;
  // Toast inputs, resolved at attempt time (never at toast time — the
  // post-decision refetch would already have moved standing/rows).
  origin: RequestOrigin | null;
  hadMembership: boolean;
};

/* Registry seed for roster lifecycle decisions. agentName feeds dialog copy
   and the Profile D type-the-name target. */
type MembershipDecisionSeed = {
  membershipId: number;
  agentName: string;
};

interface AgencyReviewRequestGroup {
  userId: number;
  requesterName: string;
  requesterEmail?: string | null;
  requests: AgencyReviewRequestResponse[];
}

const AGENCY_OWNER_TABS: Array<{ value: AgencyOwnerTab; label: string }> = [
  { value: "joinRequests", label: "Join requests" },
  { value: "invitations", label: "Invitations" },
  { value: "reviewRequests", label: "Review requests" },
  { value: "agents", label: "Agent roster" },
  { value: "inactive", label: "Inactive" },
  { value: "suspended", label: "Suspended" },
  { value: "revoked", label: "Revoked" },
  { value: "leftCancelled", label: "Left" },
  { value: "unblocked", label: "Unblocked" },
  { value: "blocked", label: "Blocked" },
  { value: "history", label: "Membership history" },
];

/* Runtime sub-tab id lists for the ?sub= deep-link reader (the
   useState unions below are types, erased at runtime — these mirror
   them; tab-id-drift §4 pins the mirror). Tabs without sub-tabs
   (reviewRequests and the lifecycle tabs) take no sub. */
const AGENCY_SUB_TABS = {
  invitations: ["pending", "accepted", "rejected", "expired", "withdrawn"],
  joinRequests: ["pending", "approved", "rejected", "cancelled", "expired"],
} as const;
type AgencySubTab<T extends keyof typeof AGENCY_SUB_TABS> = (typeof AGENCY_SUB_TABS)[T][number];

function formatOptionalDateTime(value?: string | null) {
  return value ? formatMembershipDateTime(value) : "Not recorded";
}

function formatMembershipStatus(status: string) {
  return status;
}

function fmtTimeAgo(dateStr: string): string {
  const diffMs = Date.now() - new Date(dateStr).getTime();
  const diffMinutes = Math.floor(diffMs / 60_000);
  const diffHours = Math.floor(diffMs / 3_600_000);
  const days = Math.floor(diffMs / 86_400_000);
  if (diffMinutes < 1) return "Just now";
  if (diffMinutes < 60) return `${diffMinutes}m ago`;
  if (diffHours < 24) return `${diffHours}h ago`;
  if (days < 7) return `${days}d ago`;
  if (days < 30) return `${Math.floor(days / 7)}w ago`;
  if (days < 365) return `${Math.floor(days / 30)}mo ago`;
  return `${Math.floor(days / 365)}y ago`;
}

/* Agency dormancy adapter lives HERE ONLY (one feed). Status gate plus
   the shared rule: actives only, instants into isDormant. The NULL arm
   reads the ACCOUNT instant (user_created_at), never the membership
   row's created_at — that was the divergence. */
function isRosterDormant(agent: AgencyAgentRosterMember): boolean {
  if (agent.membership_status !== "active") return false;
  return isDormant({ lastLogin: agent.last_login, accountCreatedAt: agent.user_created_at });
}

function getMembershipDecisionLabel(action: MembershipDecisionAction) {
  const labels = {
    suspend: "Suspend agent",
    revoke: "Revoke membership",
    block: "Block agent",
    unblock: "Unblock agent",
  } as const;
  return labels[action];
}

/* DEF-U-REVIEWQUEUE-SOURCE-LABEL-001 (tier 2, origin precision — the
   2026-11-19 one-word lock is SUPERSEDED by the request-qualifier
   vocabulary, U-051 amended): badges render the table qualifier
   verbatim (some span two words), narrative events render the
   table's qualifier-plus-request-verb. review_request rows resolve
   by Q1b origin; join_request rows by the split rule
   (reactivation_requested_by set wins over reapplied_from);
   membership rows by served prior status (blocked generates no
   request, so no badge); invitation rows by served origin
   (withdrawn_interest or reactivation). No local strings: every arm
   reads the shared module, and unlinked/unknown rows take the
   module's legacy fallback — legacy data only, since conforming
   rows always link. */
export interface ReviewQueuePresentation {
  label: string | null;
  narrativeEvent: string | null;
}

/* The Review Requests card and its prior rows deliberately share this resolver:
   a row's compact source label and its lifecycle sentence are one presentation
   contract. Keeping them together prevents a primary-only event regression. */
export function resolveReviewQueuePresentation(
  row: AgencyReviewRequestResponse,
): ReviewQueuePresentation {
  let label: string | null = null;
  if (row.source_type === "review_request") {
    label = row.origin_status === "rejected"
      ? qualifierFor("rejected")
      : row.origin_status === "expired"
        ? qualifierFor("expired-application")
        : LEGACY_UNKNOWN_QUALIFIER;
  } else if (row.source_type === "join_request") {
    label = row.reactivation_requested_by != null ? qualifierFor("expired-application") : qualifierFor("cancelled");
  } else if (row.source_type === "membership_review_request") {
    label = row.prior_membership_status === "revoked"
      ? qualifierFor("revoked")
      : row.prior_membership_status === "suspended"
        ? qualifierFor("suspended")
        : row.prior_membership_status === "left"
          ? qualifierFor("left")
          : row.prior_membership_status === "blocked"
            ? null
            : LEGACY_UNKNOWN_QUALIFIER;
  } else if (row.source_type === "invitation") {
    label = row.origin === "withdrawn_interest"
      ? qualifierFor("withdrawn")
      : row.origin === "reactivation"
        ? qualifierFor("expired-invitation")
        : LEGACY_UNKNOWN_QUALIFIER;
  }

  /* Narrative events mirror the badge arms one for one (null badge ⟺
     null event), each composed from the same table row as its badge. */
  let narrativeEvent: string | null = null;
  if (row.source_type === "invitation") {
    if (row.origin === "withdrawn_interest") narrativeEvent = requestEventFor("withdrawn");
    else if (row.origin === "reactivation") narrativeEvent = requestEventFor("expired-invitation");
    else narrativeEvent = legacyUnknownRequestEvent();
  } else if (row.source_type === "join_request") {
    narrativeEvent =
      row.reactivation_requested_by != null
        ? requestEventFor("expired-application")
        : requestEventFor("cancelled");
  } else if (row.source_type === "review_request") {
    if (row.origin_status === "rejected") narrativeEvent = requestEventFor("rejected");
    else if (row.origin_status === "expired") narrativeEvent = requestEventFor("expired-application");
    else narrativeEvent = legacyUnknownRequestEvent();
  } else if (row.source_type === "membership_review_request") {
    if (row.prior_membership_status === "suspended") narrativeEvent = requestEventFor("suspended");
    else if (row.prior_membership_status === "left") narrativeEvent = requestEventFor("left");
    else if (row.prior_membership_status === "revoked") narrativeEvent = requestEventFor("revoked");
    else if (row.prior_membership_status !== "blocked") narrativeEvent = legacyUnknownRequestEvent();
  }

  return { label, narrativeEvent };
}

export function reviewQueueSourceLabel(row: AgencyReviewRequestResponse): string | null {
  return resolveReviewQueuePresentation(row).label;
}

export function reviewQueueNarrativeEvent(row: AgencyReviewRequestResponse): string | null {
  return resolveReviewQueuePresentation(row).narrativeEvent;
}

/* Merged queue event line lives HERE ONLY. One self-explanatory row per
   queue entry: "{narrative} {actionable date}" for actionable rows, the
   decision line for decided rows (the decision is the latest event), and
   the legacy Requested line only where no event exists (null event rows
   are legacy-only, since conforming rows always resolve). */
export function reviewQueueEventLine(row: AgencyReviewRequestResponse): string {
  const when = formatMembershipDateTime(queueRowActionableAt(row));
  if (!isQueueActionableRequest(row)) {
    return `${row.status === "accepted" ? "Accepted" : "Rejected"} ${when}`;
  }
  const event = reviewQueueNarrativeEvent(row);
  return `${event ?? "Requested"} ${when}`;
}

/* Queue invitation rows are actionable at the request moment, not the send
   date: the payload's created_at is the invitation's send time, while the
   request the queue decides was created when interest was expressed or
   reactivation was requested. Every queue date render and recency
   comparison for invitation rows must use this — never created_at
   directly. */
export function queueRowActionableAt(row: AgencyReviewRequestResponse): string {
  if (row.source_type === "invitation") {
    return (
      row.reactivation_requested_at ?? row.interest_expressed_at ?? row.created_at
    );
  }
  return row.created_at;
}

/* B2 queue actionability: pending rows decide as before; expired join_request
   rows are actionable exactly when the backend surfaced them (the queue query
   admits only applicant-requested reactivations). Agency-requested
   pre-consent rows never reach the queue (U-012 consent gate). */
export function isQueueActionableRequest(row: AgencyReviewRequestResponse): boolean {
  if (row.status === "pending") return true;
  return (
    row.source_type === "join_request" &&
    row.status === "expired" &&
    row.reactivation_requested_by != null
  );
}

export function groupAgencyReviewRequests(
  reviewRequests: AgencyReviewRequestResponse[],
): AgencyReviewRequestGroup[] {
  const groups = new Map<number, AgencyReviewRequestGroup>();

  /* Rule 21 action-queue discipline (Fix 2, belt-and-suspenders): this tab
     renders ONLY actionable rows. Filtering here — not just in the cache
     mutation — guarantees a stale resolved entry (30s staleTime or any
     race) can never surface as an actionable card. Actionable means pending
     rows plus B2 expired-plus-requested rows (same predicate the cards use);
     resolved rows stay excluded as the staleness defense. */
  const actionableRequests = reviewRequests.filter(isQueueActionableRequest);

  for (const request of actionableRequests) {
    const current = groups.get(request.user_id);
    if (current) {
      current.requests.push(request);
      current.requesterName = current.requesterName === "Applicant"
        ? request.requester_name ?? request.requester_email ?? "Applicant"
        : current.requesterName;
      current.requesterEmail = current.requesterEmail ?? request.requester_email;
      continue;
    }

    groups.set(request.user_id, {
      userId: request.user_id,
      requesterName: request.requester_name ?? request.requester_email ?? "Applicant",
      requesterEmail: request.requester_email,
      requests: [request],
    });
  }

  return [...groups.values()]
    .map((group) => ({
      ...group,
      requests: [...group.requests].sort(
        (first, second) =>
          new Date(first.created_at).getTime() - new Date(second.created_at).getTime() ||
          (first.join_request_id ?? 0) - (second.join_request_id ?? 0),
      ),
    }))
    .sort((first, second) => first.requesterName.localeCompare(second.requesterName));
}



interface AgencyHistoryMember {
  userId: number;
  displayName: string;
  role?: string;
  status?: string;
  email?: string;
  avatarUrl?: string | null;
  lastSeen?: string;
  /* Canonical person-header qualifier lines (experience, license, listing
     count) — derived here from the roster record and passed through the
     shared MembershipTimeline/TimelineHeader SSOT. Phone and
     specialization render on the roster tab only (it owns its own
     header builder); every other tab reads this map. */
  qualifiers?: string[];
  profileId?: number | null;
}

/* Per-member history group for the agency Membership history tab (Rule 20/22):
   one cursor-paginated feed PER MEMBER (user_id) — never a per-tab aggregate —
   via the canonical useAgencyMembershipHistory feed. The member block is always
   visible; the 2-row cap + "View more" reveal, the zebra banding, and the full
   person header (name/role/status/qualifiers/event count) all come from the
   canonical MembershipTimeline rich tier rendering the shared TimelineHeader
   SSOT — so seeker and agency sides share the exact same group rendering
   (grouped by agency_id there, user_id here). */
function AgencyMemberHistoryGroup({
  agencyId,
  member,
  enabled,
  originRows,
  invitations,
  reviews,
}: {
  agencyId?: number;
  member: AgencyHistoryMember;
  enabled: boolean;
  originRows?: ApprovalOriginRow[];
  invitations?: ReactivationInvitationRef[];
  reviews?: AgencyReviewRequestResponse[];
}) {
  const feed = useAgencyMembershipHistory(agencyId, member.userId, Boolean(agencyId) && enabled);
  const [expanded, setExpanded] = useState(false);
  /* Disclosure sequencing (lead decision): "Load more events" — the FETCH
     control — only renders once the bounded reveal is expanded, i.e. every
     already-fetched page is visible. Collapsed state exposes only the
     count-based "View N more events" reveal. Never both at once. */
  return (
    <div className="space-y-3">
      <MembershipTimeline
        tier="rich"
        entity="person"
        history={dedupeReapplyTwins(annotateCloseWording(annotateReactivationAcceptedJoins(feed.data ?? [], invitations ?? []), { memberStatus: member.status, reviews }))}
        originRows={originRows}
        invitations={invitations}
        isLoading={feed.isLoading}
        isError={feed.isError}
        onRetry={() => { feed.refetch(); }}
        defaultUserDisplayName={member.displayName}
        href={resolvePersonProfileHref(member.profileId)}
        role={member.role}
        status={member.status}
        email={member.email}
        avatarUrl={member.avatarUrl}
        lastSeen={member.lastSeen}
        qualifiers={member.qualifiers}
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


export function AgencyMembersClient() {
  const gate = useAgentRoleGate();
  const { user } = useAuth();
  const [activeTab, setActiveTab] = useState<AgencyOwnerTab>("joinRequests");
  const [invitationSubTab, setInvitationSubTab] = useState<"pending" | "accepted" | "rejected" | "expired" | "withdrawn">("pending");
  const [requestSubTab, setRequestSubTab] = useState<"pending" | "approved" | "rejected" | "cancelled" | "expired">("pending");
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
      AGENCY_OWNER_TABS.map((t) => t.value),
      (tab) => AGENCY_SUB_TABS[tab as keyof typeof AGENCY_SUB_TABS],
    );
    if (deep === null) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- mount-once URL sync, see above
    setActiveTab(deep.tab as AgencyOwnerTab);
    if (deep.sub === null) return;
    if (deep.tab === "invitations") setInvitationSubTab(deep.sub as AgencySubTab<"invitations">);
    else if (deep.tab === "joinRequests") setRequestSubTab(deep.sub as AgencySubTab<"joinRequests">);
  }, []);
  const [expandedApplicationUserId, setExpandedApplicationUserId] = useState<number | null>(null);
  const [inviteDialogOpen, setInviteDialogOpen] = useState(false);
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors },
  } = useForm<InviteFormValues>({
    resolver: zodResolver(inviteSchema),
    defaultValues: { email: "" },
  });

  const agencyId = user?.agency_id;
  const agencyProfileQuery = useAgencyProfile(agencyId ?? "");
  const agentsQuery = useAgencyAgents(agencyId ?? "", "all", Boolean(agencyId));
  const joinRequestsQuery = useAgencyJoinRequests(agencyId, Boolean(agencyId));
  const reviewRequestsQuery = useAgencyReviewRequests(agencyId, Boolean(agencyId));
  const invitationsQuery = useAgencyInvitations(agencyId, Boolean(agencyId));

  const agency = agencyProfileQuery.data;
  const operative = !agency || isAgencyOperative(agency);
  const inoperativeReason = agency ? agencyInoperativeReason(agency) : null;

  const approvedRequests = joinRequestsQuery.data?.filter((r) => r.status === "approved") ?? [];
  const approvedHistoryQueries = useAgencyMembershipHistories(
    agencyId,
    approvedRequests.map((r) => r.user_id),
    Boolean(agencyId) && approvedRequests.length > 0,
  );
  const approvedHistoryByRequestId = new Map(
    approvedRequests.map((request, index) => [request.join_request_id, approvedHistoryQueries[index]?.data ?? []] as const),
  );
  // Settlement Invariant: evidence-anchored Rejected users — approved-
  // settled origins whose feed carries a rejected audit keep their
  // Rejected card. Reuses the Approved tab's per-user feeds (same
  // React Query keys, no new fan-out).
  const approvedHistoryByUserId = new Map();
  approvedRequests.forEach((request, index) => {
    if (!approvedHistoryByUserId.has(request.user_id)) {
      approvedHistoryByUserId.set(request.user_id, approvedHistoryQueries[index]?.data ?? []);
    }
  });
  const rejectedEvidenceUserIds = [...approvedHistoryByUserId.entries()]
    .filter(([, feed]) =>
      getRejectedDecisionHistory(feed, {}).some((entry) => entry.action === "rejected"),
    )
    .map(([userId]) => userId);

  // U-028 + DEF-U-AGENCY-HISTORY-TAB-001 fix: the Revoked tab's card list uses
  // a HISTORICAL-FACT predicate (has ever had a revoked audit event), not a
  // current-status predicate. This ensures a reinstated member's full lifecycle
  // (original Revoked event + resolved appeal) remains visible on the Revoked
  // tab even after membership_status flips to "active". All agents are included
  // here; the render-time check below filters by history data.
  const revokedAgents = [
    ...new Map(
      (agentsQuery.data ?? []).map((a) => [a.user_id, a]),
    ).values(),
  ];
  const revokedHistoryQueries = useAgencyMembershipHistories(
    agencyId,
    revokedAgents.map((a) => a.user_id),
    Boolean(agencyId) && revokedAgents.length > 0,
  );
  // U-028 (parity with the render-time historical-fact predicate): the Revoked
  // tab counter derives from the SAME rendered set as the body — any agent whose
  // history contains a revoked audit event, regardless of current
  // membership_status (a reinstated member keeps their revoked history visible).
  // NOT the current-status count, which silently undercounts reinstated members.
  const revokedRenderedAgents = revokedAgents
    .map((agent, index) => ({ agent, index }))
    .filter(({ agent, index }) =>
      (revokedHistoryQueries[index]?.data ?? []).some(
        (h) => h.source_type === "audit_event" && h.action === "revoked" && h.user_id === agent.user_id,
      ),
    );
  // U-028: Left tab joins the same cumulative-card model, scoped to 'left' events.
  const leftAgents = [
    ...new Map(
      (agentsQuery.data?.filter((a) => a.membership_status === "left") ?? []).map((a) => [a.user_id, a]),
    ).values(),
  ];
  const leftHistoryQueries = useAgencyMembershipHistories(
    agencyId,
    leftAgents.map((a) => a.user_id),
    Boolean(agencyId) && leftAgents.length > 0,
  );

  // U-035-parity (lead decision, batch DEF-U-SUSPENDED-ACCORDION-001): the
  // Suspended tab is a multi-event append-only lifecycle (suspend -> reinstate ->
  // suspend), same shape as Left/Revoked, so it joins the cumulative-card model
  // via the exact Left/Revoked SSOT pattern (per-member feed + scoped filter).
  const suspendedAgents = [
    ...new Map(
      (agentsQuery.data?.filter((a) => a.membership_status === "suspended") ?? []).map((a) => [a.user_id, a]),
    ).values(),
  ];
  const suspendedHistoryQueries = useAgencyMembershipHistories(
    agencyId,
    suspendedAgents.map((a) => a.user_id),
    Boolean(agencyId) && suspendedAgents.length > 0,
  );

  // U-028 family (lead decision): the Blocked tab is an append-only lifecycle
  // (block -> unblock -> re-block), same shape as Suspended/Left/Revoked, so it
  // joins the cumulative-card model via the same per-member feed + scoped filter.
  const blockedAgents = [
    ...new Map(
      (agentsQuery.data?.filter((a) => a.membership_status === "blocked") ?? []).map((a) => [a.user_id, a]),
    ).values(),
  ];
  const blockedHistoryQueries = useAgencyMembershipHistories(
    agencyId,
    blockedAgents.map((a) => a.user_id),
    Boolean(agencyId) && blockedAgents.length > 0,
  );

  // Rejected-tab appeal rows (Revoked mechanism): per-member history for
  // rejected applicants, mirroring every sibling tab. User set matches the
  // rejected anchor exactly (users with >=1 rejected row); keyed by user id
  // so each grouped card resolves its own appeal rows. Shares React Query
  // cache keys with the History tab feeds — no duplicate infra, same known
  // per-member fan-out cost (DEF-U-MEMBER-HISTORY-PERF-001).
  const rejectedHistoryUserIds = [
    ...new Set(
      (joinRequestsQuery.data ?? [])
        .filter((request) => request.status === "rejected")
        .map((request) => request.user_id),
    ),
  ];
  const rejectedHistoryQueries = useAgencyMembershipHistories(
    agencyId,
    rejectedHistoryUserIds,
    Boolean(agencyId) && rejectedHistoryUserIds.length > 0,
  );
  const rejectedHistoryByUserId = new Map([
    ...rejectedEvidenceUserIds.map(
      (userId) => [userId, approvedHistoryByUserId.get(userId) ?? []] as const,
    ),
    ...rejectedHistoryUserIds.map(
      (userId, index) => [userId, rejectedHistoryQueries[index]?.data ?? []] as const,
    ),
  ]);
  // Rejected/Cancelled downstream: per-user member history for cancelled
  // users (rejected users reuse the batch above), so winning downstream
  // events ride both cards. Same batch shape throughout this file.
  const cancelledJoinHistoryUserIds = [
    ...new Set(
      (joinRequestsQuery.data ?? [])
        .filter((request) => request.status === "cancelled")
        .map((request) => request.user_id),
    ),
  ];
  const cancelledJoinHistoryQueries = useAgencyMembershipHistories(
    agencyId,
    cancelledJoinHistoryUserIds,
    Boolean(agencyId) && cancelledJoinHistoryUserIds.length > 0,
  );
  const cancelledJoinHistoryByUserId = new Map(
    cancelledJoinHistoryUserIds.map((userId, index) => [userId, cancelledJoinHistoryQueries[index]?.data ?? []] as const),
  );
  // Extension terminality: per-user member history for the join-Expired
  // tab, so marker-carrying reactivation declines terminate the row's
  // ambient and action slot (same batch shape as the rejected tab).
  const expiredJoinHistoryUserIds = [
    ...new Set(
      (joinRequestsQuery.data ?? [])
        .filter((request) => hasExpiredHistory(request))
        .map((request) => request.user_id),
    ),
  ];
  const expiredJoinHistoryQueries = useAgencyMembershipHistories(
    agencyId,
    expiredJoinHistoryUserIds,
    Boolean(agencyId) && expiredJoinHistoryUserIds.length > 0,
  );
  const expiredJoinHistoryByUserId = new Map(
    expiredJoinHistoryUserIds.map((userId, index) => [userId, expiredJoinHistoryQueries[index]?.data ?? []] as const),
  );

  // U-030: per-invitee history for the Accepted invitations tab (same
  // per-member feed + scoped filter shape as Approved/Revoked/Left/...).
  const acceptedInvitations = invitationsQuery.data?.filter((i) => i.status === "accepted") ?? [];
  const acceptedHistoryQueries = useAgencyMembershipHistories(
    agencyId,
    acceptedInvitations.map((i) => i.invited_user_id),
    Boolean(agencyId) && acceptedInvitations.length > 0,
  );
  const acceptedHistoryByInvitationId = new Map(
    acceptedInvitations.map((invitation, index) => [invitation.invitation_id, acceptedHistoryQueries[index]?.data ?? []] as const),
  );

  const invitations = invitationsQuery.data ?? [];
  // Dashboard agency name for ambient sentences (one derivation, every
  // pair card): person-entity headers never show it, so none/left
  // standings would otherwise read the generic "the agency". Falls back
  // to undefined (resolver default) when no invitation row carries it.
  const dashboardAgencyName = invitations.find((i) => i.agency_name)?.agency_name;
  const agencyLabel = dashboardAgencyName ?? "the agency";
  // U-054: one card per invitee per invitation tab (pair groups); tab
  // counters read groups, never rows.
  const pendingInvitationGroups = groupAgencyInvitationCycles(invitations, "pending");
  const acceptedInvitationGroups = groupAgencyInvitationCycles(invitations, "accepted");
  // Rejected groups compute below (after the event batches): transition-
  // state admission reads reactivation-rejection evidence from them.
  const expiredInvitationGroups = groupAgencyInvitationCycles(invitations, "expired-history");
  const withdrawnInvitationGroups = groupAgencyInvitationCycles(invitations, "withdrawn-history");
  // Pair-card event feeds (Expired/Withdrawn rows): batched per tab so the
  // header total covers every row's decision results. Fires with the tab.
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
  // Transition-state rule: reactivation rejections re-home their
  // invitation to Rejected (dual-listed; Expired/Withdrawn keep them).
  // Every reactivation decline lands on an expired or withdrawn row, so
  // the two event batches above already cover all candidates — zero new
  // queries. Batches are per-invitation scoped, so the union needs no
  // further scoping.
  const rejectedInvitationAdmitIds = new Set<number>();
  for (const eventsById of [expiredInvitationEventsById, withdrawnInvitationEventsById]) {
    for (const events of eventsById.values()) {
      for (const admitted of collectReactivationRejectedInvitationIds(events)) {
        rejectedInvitationAdmitIds.add(admitted);
      }
    }
  }
  const rejectedInvitationGroups = groupAgencyInvitationCycles(
    invitations,
    "rejected",
    rejectedInvitationAdmitIds,
  );
  // Resolve rule: per-invitee member history for the Expired/Withdrawn
  // tabs, so a later membership (sibling accept/approve) flips the
  // row's ambient to resolved wording. Same per-member feed shape as
  // the Accepted tab; tab-gated like the event batches. Parallel
  // arrays align with the event-id lists above (same group order).
  const expiredMemberHistoryQueries = useAgencyMembershipHistories(
    agencyId,
    expiredInvitationGroups.flatMap((group) =>
      group.invitations.map((invitation) => invitation.invited_user_id),
    ),
    activeTab === "invitations" && Boolean(agencyId) && expiredInvitationEventIds.length > 0,
  );
  const expiredMemberHistoryByInvitationId = new Map(
    expiredInvitationEventIds.map((invitationId, index) => [invitationId, expiredMemberHistoryQueries[index]?.data ?? []] as const),
  );
  const withdrawnMemberHistoryQueries = useAgencyMembershipHistories(
    agencyId,
    withdrawnInvitationGroups.flatMap((group) =>
      group.invitations.map((invitation) => invitation.invited_user_id),
    ),
    activeTab === "invitations" && Boolean(agencyId) && withdrawnInvitationEventIds.length > 0,
  );
  const withdrawnMemberHistoryByInvitationId = new Map(
    withdrawnInvitationEventIds.map((invitationId, index) => [invitationId, withdrawnMemberHistoryQueries[index]?.data ?? []] as const),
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
  // Rejected downstream (U-030 pattern): per-invitee member history so
  // later membership events ride the card and flip resolved rows.
  // Tab-gated like the sibling batches above.
  const rejectedMemberHistoryIds = rejectedInvitationGroups.flatMap((group) =>
    group.invitations.map((invitation) => invitation.invitation_id),
  );
  const rejectedMemberHistoryQueries = useAgencyMembershipHistories(
    agencyId,
    rejectedInvitationGroups.flatMap((group) =>
      group.invitations.map((invitation) => invitation.invited_user_id),
    ),
    activeTab === "invitations" && Boolean(agencyId) && rejectedMemberHistoryIds.length > 0,
  );
  const rejectedMemberHistoryByInvitationId = new Map(
    rejectedMemberHistoryIds.map((invitationId, index) => [invitationId, rejectedMemberHistoryQueries[index]?.data ?? []] as const),
  );
  // Ambient holds (latency fix): each pair-card ambient scans cross-tab
  // feeds that land after the tab's own query — cards hold the ambient
  // slot on a skeleton until every feed their scan reads has loaded, so
  // the text paints once instead of resolving progressively. First-load
  // isLoading only; background refetches never re-gate. Batches cover the
  // tab's own history/event feeds; the roster and sibling lists are the
  // shared standing inputs (invitation tabs already gate rows on the
  // sibling list, and Withdrawn section-gates on its event feeds).
  const ambientPendingJoinApproved =
    agentsQuery.isLoading || invitationsQuery.isLoading || approvedHistoryQueries.some((query) => query.isLoading);
  const ambientPendingJoinRejected =
    agentsQuery.isLoading ||
    invitationsQuery.isLoading ||
    rejectedHistoryQueries.some((query) => query.isLoading) ||
    approvedHistoryQueries.some((query) => query.isLoading);
  const ambientPendingJoinExpired =
    agentsQuery.isLoading || invitationsQuery.isLoading || expiredJoinHistoryQueries.some((query) => query.isLoading);
  const ambientPendingJoinCancelled =
    agentsQuery.isLoading || invitationsQuery.isLoading || cancelledJoinHistoryQueries.some((query) => query.isLoading);
  const ambientPendingInvitationAccepted =
    agentsQuery.isLoading || acceptedHistoryQueries.some((query) => query.isLoading);
  const ambientPendingInvitationRejected =
    agentsQuery.isLoading || rejectedMemberHistoryQueries.some((query) => query.isLoading);
  const ambientPendingInvitationExpired =
    agentsQuery.isLoading ||
    expiredInvitationEventQueries.some((query) => query.isLoading) ||
    expiredMemberHistoryQueries.some((query) => query.isLoading);
  const ambientPendingInvitationWithdrawn =
    agentsQuery.isLoading || withdrawnMemberHistoryQueries.some((query) => query.isLoading);

  const approveJoinRequest = useApproveAgencyJoinRequest(agencyId);
  const rejectJoinRequest = useRejectAgencyJoinRequest(agencyId);

  const suspendMembership = useSuspendAgencyMembership(agencyId);
  const revokeMembership = useRevokeAgencyMembership(agencyId);
  const blockMembership = useBlockAgencyMembership(agencyId);
  const unblockMembership = useUnblockAgencyMembership(agencyId);
  const acceptReview = useAcceptAgencyReviewRequest(agencyId);
  const declineReview = useDeclineAgencyReviewRequest(agencyId);
  const inviteAgent = useInviteAgencyAgent(agencyId);
  const withdrawInvitation = useWithdrawAgencyInvitation(agencyId);
  const reactivateInvitation = useReactivateInvitation();
  const nudgeMember = useNudgeAgencyAgentMembership(agencyId);
  const requestJoinRequestReactivation = useRequestJoinRequestReactivation(agencyId);

  // Registry Profile A (U-052 step 4): withdraw gains a confirm-only dialog
  // (was direct-fire). Error mapping also improves: verbatim-or-fallback
  // replaces the old error.message ("API error 403").
  const withdrawGate = useGatedAction<number>("withdraw_invitation", {
    buildContext: () => emptyGate1Context(user?.user_id ?? null),
    invoke: (invitationId) => withdrawInvitation.mutateAsync(invitationId),
    title: "Withdraw invitation",
    successToast: "Invitation withdrawn.",
    errorFallback: "Could not withdraw invitation",
  });

  // Registry review-queue decisions run through gates (U-052 step 2).
  // Review accept drops its formerly-optional reason (Profile A renders no
  // fields; backend accepts null). Decline keeps required reason with
  // inline Gate-2.
  const acceptReviewGate = useGatedAction<ReviewDecisionSeed>("accept_review", {
    buildContext: (seed) => ({
      ...emptyGate1Context(user?.user_id ?? null),
      // Membership-review rows ARE the return path — standing never
      // refuses them; join/invitation rows resolve against the roster.
      membershipStatus:
        seed.sourceType === "membership_review_request"
          ? null
          : (agents.find((a) => a.user_id === seed.userId)?.membership_status ?? null),
      counterpartyName: seed.requesterName,
      actorRole: agents.find((a) => a.user_id === seed.userId)?.user_role ?? null,
    }),
    invoke: (seed, values) =>
      acceptReview.mutateAsync({
        requestId: seed.requestId,
        payload: { reason: values.note.trim() || null },
        sourceType: seed.sourceType,
      }),
    title: "Accept review request",
    successToast: (seed) =>
      resolveReviewDecisionToast({
        origin: seed.origin,
        decision: "accepted",
        decider: "agency",
        person: seed.requesterName,
        agency: invitations.find((i) => i.agency_name)?.agency_name ?? "the agency",
        hadMembership: seed.hadMembership,
      }),
    errorFallback: "Could not update review request.",
  });
  const declineReviewGate = useGatedAction<ReviewDecisionSeed>("decline_review", {
    buildContext: () => emptyGate1Context(user?.user_id ?? null),
    invoke: (seed, values) =>
      declineReview.mutateAsync({
        requestId: seed.requestId,
        payload: { reason: values.reason },
        sourceType: seed.sourceType,
      }),
    title: "Decline review request",
    successToast: (seed) =>
      resolveReviewDecisionToast({
        origin: seed.origin,
        decision: "declined",
        decider: "agency",
        person: seed.requesterName,
        agency: invitations.find((i) => i.agency_name)?.agency_name ?? "the agency",
        hadMembership: seed.hadMembership,
      }),
    errorFallback: "Could not update review request.",
  });
  /* U-033 contract guard (not a gate): the queue discriminator must be echoed
     back — the backend routes strictly by source_type. Fail loudly on a
     missing value rather than guessing a table. Shared by all four queue
     buttons (primary + priors × accept/decline). */
  const attemptReviewDecision = (
    action: "accept" | "decline",
    request: {
      id: number;
      source_type?: string | null;
      origin?: string | null;
      join_request_id?: number | null;
      reapplied_from_request_id?: number | null;
      reactivation_requested_by?: number | null;
      prior_membership_status?: string | null;
      user_id: number;
    },
    requesterName: string,
  ) => {
    if (!request.source_type) {
      notify.error("Review request is missing its source type. Refresh and try again.");
      return;
    }
    const seed: ReviewDecisionSeed = {
      requestId: request.id,
      sourceType: request.source_type,
      requesterName,
      kind: declineRequestKind(request),
      userId: request.user_id,
      origin: queueRowOrigin(request),
      hadMembership: agents.some((a) => a.user_id === request.user_id),
    };
    if (action === "accept") acceptReviewGate.attempt(seed);
    else declineReviewGate.attempt(seed);
  };

  // Pending-tab decisions run through gates (U-052 step 2). Approve gains a
  // confirm dialog (ruling 3: accepts confirm); reject replaces its inline
  // reason input with the shared reason dialog.
  const approveGate = useGatedAction<number>("approve_join", {
    buildContext: (requestId) => {
      const request = joinRequests.find((r) => r.join_request_id === requestId);
      return {
        ...emptyGate1Context(user?.user_id ?? null),
        membershipStatus:
          request == null
            ? null
            : (agents.find((a) => a.user_id === request.user_id)?.membership_status ?? null),
        counterpartyName: request?.seeker_name ?? "the applicant",
      };
    },
    invoke: (requestId, values) =>
      approveJoinRequest.mutateAsync({ requestId, note: values.note }),
    title: "Approve join request",
    successToast: (requestId) =>
      resolveJoinApproveToast({
        person: joinRequests.find((r) => r.join_request_id === requestId)?.seeker_name ?? "the applicant",
        agency: invitations.find((i) => i.agency_name)?.agency_name ?? "the agency",
      }),
    errorFallback: "Could not approve join request",
  });
  const rejectGate = useGatedAction<number>("reject_join", {
    buildContext: () => emptyGate1Context(user?.user_id ?? null),
    invoke: (requestId, values) =>
      rejectJoinRequest.mutateAsync({ requestId, payload: { reason: values.reason } }),
    title: "Reject join request",
    successToast: (requestId) => {
      const seekerName = joinRequests.find((r) => r.join_request_id === requestId)?.seeker_name;
      return `Join request rejected. ${seekerName ?? "The applicant"} can see the reason in My Agencies.`;
    },
    errorFallback: "Could not reject join request",
  });

  // Roster lifecycle decisions run through gates (U-052 step 3). Block adds
  // the Profile D type-the-name second gate; suspend/revoke keep required
  // reason with inline Gate-2. Titles/confirm copy preserved verbatim.
  const suspendGate = useGatedAction<MembershipDecisionSeed>("suspend_membership", {
    buildContext: () => emptyGate1Context(user?.user_id ?? null),
    invoke: (seed, values) =>
      suspendMembership.mutateAsync({ membershipId: seed.membershipId, payload: { reason: values.reason } }),
    title: getMembershipDecisionLabel("suspend"),
    successToast: (seed) => resolveMembershipDecisionToast("suspend", seed.agentName),
    errorFallback: "Could not update agent membership.",
  });
  const revokeGate = useGatedAction<MembershipDecisionSeed>("revoke_membership", {
    buildContext: () => emptyGate1Context(user?.user_id ?? null),
    invoke: (seed, values) =>
      revokeMembership.mutateAsync({ membershipId: seed.membershipId, payload: { reason: values.reason } }),
    title: getMembershipDecisionLabel("revoke"),
    successToast: (seed) => resolveMembershipDecisionToast("revoke", seed.agentName),
    errorFallback: "Could not update agent membership.",
  });
  const blockGate = useGatedAction<MembershipDecisionSeed>("block_membership", {
    buildContext: () => emptyGate1Context(user?.user_id ?? null),
    invoke: (seed, values) =>
      blockMembership.mutateAsync({ membershipId: seed.membershipId, payload: { reason: values.reason } }),
    title: getMembershipDecisionLabel("block"),
    typenameTarget: (seed) => seed.agentName,
    successToast: (seed) => resolveMembershipDecisionToast("block", seed.agentName),
    errorFallback: "Could not update agent membership.",
  });
  const unblockGate = useGatedAction<MembershipDecisionSeed>("unblock_membership", {
    buildContext: () => emptyGate1Context(user?.user_id ?? null),
    invoke: (seed, values) =>
      unblockMembership.mutateAsync({ membershipId: seed.membershipId, payload: { reason: values.reason } }),
    title: getMembershipDecisionLabel("unblock"),
    successToast: (seed) => resolveMembershipDecisionToast("unblock", seed.agentName),
    errorFallback: "Could not update agent membership.",
  });



  const handleInvite = async (values: InviteFormValues) => {
    const verdict = resolveInviteTargetVerdict({
      email: values.email.trim(),
      agencyName: agencyLabel,
      roster: agents,
      invitations,
    });
    if (!verdict.proceed) {
      setError("root", { type: "server", message: verdict.message });
      return;
    }
    // Native confirm (delete-listing precedent): the only neutral
    // confirm surface — the gated dialog is destructive-toned. A styled
    // Tier-2 dialog can replace this call without touching the verdict.
    if (verdict.confirm != null && !window.confirm(verdict.confirm)) {
      return;
    }
    try {
      await inviteAgent.mutateAsync({ email: values.email.trim() });
      notify.success(
        verdict.refreshed
          ? "Invitation refreshed and email delivery queued."
          : "Invite saved and email delivery queued.",
      );
      reset();
      setInviteDialogOpen(false);
    } catch (error) {
      const message =
        pendingExistsMessage(error) ??
        (error instanceof ApiError && typeof error.detail === "string"
          ? error.detail
          : "Could not create invite. Please try again.");
      setError("root", { type: "server", message });
    }
  };

  // Roster lifecycle decisions run through gates (U-052 step 3 + unblock
  // migration) — no bespoke handler. Restore deleted per U.9.3.

  // Agency offer direction (item 5): confirm-only dialog (was direct-fire).
  const offerInvitationReactivationGate = useGatedAction<number>("invitation_reactivation_offer", {
    buildContext: () => emptyGate1Context(user?.user_id ?? null),
    invoke: (invitationId) => reactivateInvitation.mutateAsync(invitationId),
    title: "Reactivate invitation",
    successToast: resolveReactivationOfferedToast("invitation"),
    errorFallback: "Could not reactivate invitation.",
  });

  // Dormant-member nudge (bell ping, twice per episode): confirm-only
  // dialog, then POST. Visibility is the budget gate (dormant rows with
  // remaining budget); the terminal 200 no-op toasts honestly via the
  // result-aware success form instead of a false "sent".
  const nudgeGate = useGatedAction<number>("member_nudge", {
    buildContext: () => emptyGate1Context(user?.user_id ?? null),
    invoke: (membershipId) => nudgeMember.mutateAsync({ membershipId }),
    title: "Send nudge",
    successToast: (_membershipId, result) =>
      (result as MemberNudgeResponse | undefined)?.nudged === false
        ? "Nudge budget already spent for this episode."
        : "Nudge sent",
    errorFallback: "Could not send nudge.",
  });

  // Registry Profile C, confirm-only variant (U-050): Expired reactivation
  // takes NO message (time-driven) — Gate 1, then the dialog only confirms.
  const reactivationGate = useGatedAction<number>("reactivation_request", {
    buildContext: (requestId) => {
      const group = expiredCycleGroups.find((g) =>
        g.requests.some((r) => r.join_request_id === requestId),
      );
      return {
        joinRequests: group?.requests ?? [],
        invitations: [],
        reviewRequests: [],
        viewerUserId: user?.user_id ?? null,
        viewerIsApplicant: false,
        counterpartyName: group
          ? (historyMemberById.get(group.userId)?.displayName ?? group.seekerName)
          : "the applicant",
        includeCooldownCheck: false,
      };
    },
    invoke: (requestId) =>
      requestJoinRequestReactivation.mutateAsync({ requestId }),
    title: "Reactivate application",
    successToast: resolveReactivationOfferedToast("application"),
    errorFallback: "Could not offer reactivation.",
  });

  // Review decisions run through acceptReviewGate/declineReviewGate
  // (registry step 2) — no bespoke handler.

  /* Three distinct states were previously collapsed into one branch. Because
     `gate.isChecking` is true during SSR and first paint, every viewer - of any
     role - was shown the definitive "No agency profile found" empty state for
     the resolving window, and a viewer holding no agency role at all was told
     their "agency owner account is active". Each state now renders its own
     truth, and each is distinguishable from the others: still resolving,
     not permitted, and genuinely no agency linked. A page that fails closed
     silently is indistinguishable from a hang - the viewer gets no error, no
     retry, and no page-data request at all. */
  if (gate.isChecking) {
    return <LoadingState />;
  }

  if (!gate.isAllowed) {
    return (
      <div className="space-y-6">
        <div><p className="text-sm font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-300">Membership management</p></div>
        <Card>
          <CardBody>
            <EmptyState
              title="Membership management is not available"
              description="Use an agent, agency owner, or admin account to manage agency membership."
            />
          </CardBody>
        </Card>
      </div>
    );
  }

  if (!agencyId) {
    return (
      <div className="space-y-6">
        <div><p className="text-sm font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-300">Membership management</p></div>
        <Card>
          <CardBody>
            <EmptyState
              title="No agency profile found"
              description={
                gate.isAgencyOwner
                  ? "Agency owner account is active, but no agency could be resolved."
                  : "No agency is linked to this account, so there is no membership roster to manage."
              }
            />
          </CardBody>
        </Card>
      </div>
    );
  }

  const joinRequests = joinRequestsQuery.data ?? [];
  const agents = agentsQuery.data ?? [];
  /* Open-pair guide lives HERE ONLY (one derivation, item 3): for a user,
     the pair's live route (fresh pending or undecided reactivation) or
     null. Member-history batches plus the invitation event batches bound
     rejection attribution to this pair; cards pass the result into the
     combiner, whose suggestion slot guides to it. Batch-gated feeds load
     with their tabs — an unloadable rejection reads open until its tab
     loads (transient, self-correcting; the skeleton holds cover first
     paint for each card's own batch). */
  const openItemForUser = (userId: number | null, foreignRecord?: "invitation" | "application" | null) => {
    if (userId == null) return null;
    const pairInvitations = invitations.filter((i) => i.invited_user_id === userId);
    return resolveOpenPairItem({
      invitations: pairInvitations,
      joinRequests: joinRequests.filter((r) => r.user_id === userId),
      downstream: [
        ...[
          approvedHistoryQueries,
          revokedHistoryQueries,
          leftHistoryQueries,
          suspendedHistoryQueries,
          blockedHistoryQueries,
          rejectedHistoryQueries,
          cancelledJoinHistoryQueries,
          expiredJoinHistoryQueries,
          acceptedHistoryQueries,
          expiredMemberHistoryQueries,
          withdrawnMemberHistoryQueries,
          rejectedMemberHistoryQueries,
        ]
          .flatMap((batch) => batch.flatMap((query) => query.data ?? []))
          .filter((e) => e.user_id == null || e.user_id === userId),
        ...pairInvitations.flatMap((i) => [
          ...(expiredInvitationEventsById.get(i.invitation_id) ?? []),
          ...(withdrawnInvitationEventsById.get(i.invitation_id) ?? []),
        ]),
      ],
      viewerIsApplicant: false,
      foreignRecord: foreignRecord ?? null,
    });
  };
  const dualLiveForUser = (userId: number | null) => {
    if (userId == null) return null;
    return resolveDualLiveRoute({
      joinRequests: joinRequests.filter((r) => r.user_id === userId),
      invitations: invitations.filter((i) => i.invited_user_id === userId),
      userId,
    });
  };
  // Pending join rows for this surface (reapplied rows route to Review
  // Requests instead; reactivation-accepted rows settle to approved at
  // accept, so the accepted_at arm below is dead-but-harmless). Shared
  // by the broad badge, the Pending sub-tab counter, and its body —
  // one predicate, one set.
  const pendingJoinRows = joinRequests.filter(r => r.status === "pending" && !(r.reactivation_accepted_at || r.reapplied_from_request_id));
  // Membership history tab: PER-MEMBER cursor pagination (lead decision — not
  // per-tab). Grouped by user_id; every member block is always visible and each
  // runs its own cursor feed via useAgencyMembershipHistory inside
  // AgencyMemberHistoryGroup. Member set = roster ∪ join-request applicants
  // ∪ invitation pairs with audit events (shared selector below — keyed by
  // invited_user_id, never email).
  const historyMembers = (() => {
    const byId = new Map<number, AgencyHistoryMember>();
    for (const a of agents) {
      byId.set(a.user_id, {
        userId: a.user_id,
        displayName: a.display_name || a.company_name || `User ${a.user_id}`,
        role: a.user_role,
        status: formatMembershipStatus(a.membership_status),
        email: a.email,
        avatarUrl: a.profile_image_url,
        lastSeen: a.last_login ? fmtTimeAgo(a.last_login) : "Never logged in",
        profileId: a.profile_id ?? null,
        qualifiers: [
          // Profile context only. Role/status already render in TimelineHeader's
          // identity slots; decision metadata (status_reason / status_decided_at)
          // is intentionally NOT repeated here — the history events carry it, and
          // an acceptance/restore carries a message, not a "Decision reason".
          // Phone and specialization stay out: roster-only lines (the roster
          // tab builds its own headers with them). Dormant leads: the one
          // activity flag, so dormant members read dormant on history and
          // invitation cards via this text line (decision A). The roster
          // and Inactive-tab headers carry the highlighted Dormant label
          // prop instead — same rule, highlighted slot.
          ...(isRosterDormant(a) ? ["Dormant"] : []),
          ...(a.years_experience != null ? [`${a.years_experience} years experience`] : []),
          ...(a.license_number ? [`License ${a.license_number}`] : []),
          `${a.listing_count} active listing${a.listing_count !== 1 ? "s" : ""}.`,
        ],
      });
    }
    for (const r of joinRequests) {
      if (!byId.has(r.user_id)) {
        byId.set(r.user_id, {
          userId: r.user_id,
          displayName: r.seeker_name || r.seeker_email || `User ${r.user_id}`,
          email: r.seeker_email ?? undefined,
          qualifiers: [],
        });
      }
    }
    for (const invitation of selectInvitationHistoryExtras(
      invitations,
      (item) => item.invited_user_id,
      (userId) => byId.has(userId),
    )) {
      const userId = invitation.invited_user_id as number;
      byId.set(userId, {
        userId,
        displayName: invitation.invitee_display_name || invitation.email || `User ${userId}`,
        email: invitation.email ?? undefined,
        qualifiers: [],
      });
    }
    return [...byId.values()].sort((x, y) => x.displayName.localeCompare(y.displayName));
  })();
  // Lookup for the Cancelled-card rich person headers (same SSOT identity the
  // History member blocks use) — reuse, never re-derive per-card.
  const historyMemberById = new Map(historyMembers.map((m) => [m.userId, m]));
  // Cancelled sub-tab entity groups (grouped by user_id). Single source used by
  // both the tab counter (entity count) and the body render — count matches the
  // rendered set, not the raw cancelled-row count.
  const cancelledCycleGroups = groupAgencyRequestCycles(joinRequests, "cancelled");
  // Rejected sub-tab entity groups (grouped by user_id) — one cumulative card
  // per applicant, mirroring the Cancelled tab (U-028/U-009).
  const rejectedCycleGroups = groupAgencyRequestCycles(
    joinRequests,
    "rejected",
    new Set(rejectedEvidenceUserIds),
  );
  const approvedCycleGroups = groupAgencyRequestCycles(joinRequests, "approved");
  // Expired sub-tab entity groups (grouped by user_id) — one cumulative card
  // per applicant, mirroring the Cancelled tab (answer 4: grouping global).
  const expiredCycleGroups = groupAgencyRequestCycles(joinRequests, "expired-history");
  const reviewRequests = reviewRequestsQuery.data ?? [];
  const reviewRequestGroups = groupAgencyReviewRequests(reviewRequests);
  // Inactive-tab transcript: currently-dormant actives (no login for
  // 90+ days) union ever-nudged actives (nudges_total > 0), so nudged
  // members stay visible after they log back in. Status-inactive
  // memberships (ended after unblock) render on their own Unblocked tab
  // (decision A: separate tabs, separate meanings). Known limit:
  // never-nudged members who leave dormancy on their own leave no
  // trace — nothing recorded them.
  const inactiveTranscriptAgents = agents.filter(
    (a) => a.membership_status === "active" && (isRosterDormant(a) || (a.nudges_total ?? 0) > 0),
  );
  const endedAgents = agents.filter((a) => a.membership_status === "inactive");
  const tabCounts: Record<AgencyOwnerTab, number | undefined> = {
    // Broad badges count distinct entities (U-054 counters): pending
    // applicants in this surface (queue-routed rows live under Review
    // Requests), invitees across all invitation sub-tabs, and the same
    // deduped member lists the lifecycle bodies render.
    joinRequests: countDistinctEntities(pendingJoinRows.map(r => r.user_id)),
    reviewRequests: reviewRequestGroups.length,
    agents: agentsQuery.isSuccess ? agents.filter(a => a.membership_status === "active").length : undefined,
    inactive: agentsQuery.isSuccess ? inactiveTranscriptAgents.length : undefined,
    unblocked: agentsQuery.isSuccess ? endedAgents.length : undefined,
    invitations: withdrawnFeedsReady
      ? countDistinctEntities(
          [pendingInvitationGroups, acceptedInvitationGroups, rejectedInvitationGroups, expiredInvitationGroups, visibleWithdrawnInvitationGroups].flatMap((groups) =>
            groups.map((group) => group.key),
          ),
        )
      : undefined,
    suspended: suspendedAgents.length,
    leftCancelled: leftAgents.length,
    revoked: revokedRenderedAgents.length,
    blocked: blockedAgents.length,
    /* History tab counter = count of UNIQUE members/applicants surfaced in it
       (same derived set the tab renders). Not a hardcoded value. */
    history: historyMembers.length,
  };
  return (
    <div className="space-y-6">
      <div>
        <p className="text-sm font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-300">
          Membership management
        </p>
        <h1 className="mt-2 text-3xl font-bold tracking-tight text-gray-900 dark:text-white">
          Agency members
        </h1>
      </div>

      {agency && !operative && (
        <section className="rounded-xl border border-amber-200 bg-amber-50 p-4 dark:border-amber-900/30 dark:bg-amber-950/20">
          <p className="text-sm font-semibold text-amber-900 dark:text-amber-100">
            {agency.name} is not operative
          </p>
          <p className="mt-1 text-sm text-amber-800 dark:text-amber-200">
            {inoperativeReason}. Invitations, join approvals, and reapplications are disabled.
          </p>
        </section>
      )}

      <div className="flex flex-wrap gap-2 rounded-xl border border-gray-200 bg-white p-2 dark:border-gray-800 dark:bg-gray-900">
        {AGENCY_OWNER_TABS.map(({ value, label }) => (
          <Button
            key={value}
            type="button"
            variant={activeTab === value ? "primary" : "ghost"}
            size="sm"
            onClick={() => setActiveTab(value)}
          >
            {label}
            {typeof tabCounts[value] === "number" ? ` (${tabCounts[value]})` : null}
          </Button>
        ))}
      </div>

      {activeTab === "joinRequests" ? (
        <Card>
          <CardBody className="space-y-4">
            <div>
              <h2 className="text-xl font-semibold text-gray-900 dark:text-white">Join requests</h2>
              <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
                Review requests from people asking to join {agencyLabel}&apos;s roster. Resolved requests move to the appropriate tab.
              </p>
            </div>
            <div className="flex flex-wrap gap-2 rounded-lg border border-gray-200 bg-white p-1.5 dark:border-gray-800 dark:bg-gray-900">
              {[
                { value: "pending" as const, label: `Pending (${pendingJoinRows.length})` },
                { value: "approved" as const, label: `Approved (${approvedCycleGroups.length})` },
                { value: "rejected" as const, label: `Rejected (${rejectedCycleGroups.length})` },
                { value: "expired" as const, label: `Expired (${expiredCycleGroups.length})` },
                { value: "cancelled" as const, label: `Cancelled (${cancelledCycleGroups.length})` },
              ].map(({ value, label }) => (
                <Button key={value} type="button" variant={requestSubTab === value ? "primary" : "ghost"} size="sm" onClick={() => setRequestSubTab(value)}>
                  {label}
                </Button>
              ))}
            </div>
            {joinRequestsQuery.isLoading ? <AgencyOwnerTabListSkeleton /> : null}
            {joinRequestsQuery.isError ? (
              <ErrorState
                title="Could not load join requests"
                message={
                  joinRequestsQuery.error instanceof ApiError &&
                  typeof joinRequestsQuery.error.detail === "string"
                    ? joinRequestsQuery.error.detail
                    : "There was a problem loading pending requests."
                }
                onRetry={() => { void joinRequestsQuery.refetch(); }}
              />
            ) : null}
            {requestSubTab === "pending" ? (
              <>
                {!joinRequestsQuery.isLoading && !joinRequestsQuery.isError && pendingJoinRows.length === 0 ? (
                  <EmptyState title="No pending requests" description="New requests and decision history will appear here." />
                ) : null}
                {!joinRequestsQuery.isLoading && pendingJoinRows.length > 0 ? (
                  <div className="space-y-4">
                    {pendingJoinRows.map((request) => {
                      const member = historyMemberById.get(request.user_id);
                      const applicationMessage = resolveApplicationMessage(request);
                      return (
                      <div key={request.join_request_id} className="rounded-lg border border-border p-4">
                        <div className="flex flex-col justify-between gap-4 md:flex-row md:items-start">
                          <div className="space-y-2">
                            <TimelineHeader
                              entity="person"
                              name={member?.displayName ?? request.seeker_name ?? "Seeker"}
                              email={member?.email ?? request.seeker_email ?? undefined}
                              avatarUrl={member?.avatarUrl}
                              role={member?.role}
                              status={member?.status}
                              lastSeen={member?.lastSeen}
                              qualifiers={member?.qualifiers}
                              verified={request.is_verified}
                              applicationStatus="pending"
                              href={resolvePersonProfileHref(member?.profileId)}
                            />
                            {request.prior_invitation ? (
                              <Badge variant="outline">Invited</Badge>
                            ) : null}
                            <p className="text-sm text-gray-500 dark:text-gray-400">
                              Submitted {formatMembershipDateTime(request.created_at)}
                            </p>
                            {request.prior_invitation ? (
                              <PairAmbientText
                                text={resolvePriorInvitationContextLine(request.prior_invitation)}
                                tone="neutral"
                                size="sm"
                              />
                            ) : null}
                            {applicationMessage ? (
                              <p className="max-w-3xl text-sm leading-6 text-gray-600 dark:text-gray-300">
                                {applicationMessage.text}
                              </p>
                            ) : null}
                            {request.portfolio_details ? (
                              <div className="rounded-lg bg-gray-50 p-3 text-sm leading-6 text-gray-600 dark:bg-gray-950/40 dark:text-gray-300">
                                <p className="mb-1 text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">Profile details</p>
                                <p className="whitespace-pre-wrap">{request.portfolio_details}</p>
                              </div>
                            ) : null}
                          </div>
                          <div className="flex flex-wrap gap-2">
                            <Button
                              type="button" size="sm"
                              disabled={!operative}
                              loading={approveJoinRequest.isPending && approveJoinRequest.variables?.requestId === request.join_request_id}
                              onClick={() => approveGate.attempt(request.join_request_id)}
                            >
                              Approve
                            </Button>
                            <Button
                              type="button" size="sm" variant="destructive"
                              loading={rejectJoinRequest.isPending && rejectJoinRequest.variables?.requestId === request.join_request_id}
                              onClick={() => rejectGate.attempt(request.join_request_id)}
                            >
                              Reject
                            </Button>
                          </div>
                        </div>
                      </div>
                    );
                    })}
                  </div>
                ) : null}
              </>
            ) : requestSubTab === "approved" ? (
              <>
                {!joinRequestsQuery.isLoading && !joinRequestsQuery.isError && approvedCycleGroups.length === 0 ? (
                  <EmptyState title="No approved requests" description="Approved join requests will appear here." />
                ) : null}
                {!joinRequestsQuery.isLoading && approvedCycleGroups.length > 0 ? (
                  <div className="space-y-4">
                    {approvedCycleGroups.map((group) => {
                      const member = historyMemberById.get(group.userId);
                      // U-054: one card per (user, agency) pair with a
                      // per-request section each; the count equals all rows.
                      const cycleMoments = group.requests.map((request) => request.created_at);
                      const requestTimelines = group.requests.map((request) => ({
                        request,
                        history: getApprovedRequestCycleHistory(approvedHistoryByRequestId.get(request.join_request_id) ?? [], request, {
                          windowEnd: resolveCycleWindowEnd(cycleMoments, request.created_at),
                        }),
                      }));
                      const rowTotal = requestTimelines.reduce((n, t) => n + t.history.length, 0);
                      return (
                      <div key={group.userId} className="rounded-lg border border-border p-4">
                        <TimelineHeader
                          entity="person"
                          name={member?.displayName ?? group.seekerName}
                          email={member?.email ?? group.seekerEmail ?? undefined}
                          avatarUrl={member?.avatarUrl}
                          role={member?.role}
                          status={member?.status}
                          lastSeen={member?.lastSeen}
                          qualifiers={member?.qualifiers}
                          applicationStatus="approved"
                          eventCount={rowTotal}
                          href={resolvePersonProfileHref(member?.profileId)}
                        />
                        {(() => {
                          const ambient = resolveActivePairAmbient({
                            standing: resolveLiveStanding({
                              row: resolveAgencyStandingRow(agents, group.userId),
                              loaded: agentsQuery.isSuccess,
                            }),
                            downstream: group.requests.flatMap((request) =>
                              getApprovedDownstreamEvents(
                                approvedHistoryByRequestId.get(request.join_request_id) ?? [],
                                request,
                                resolveCycleWindowEnd(cycleMoments, request.created_at),
                              ),
                            ),
                            pairResolution: resolveJoinCardPairResolution({
                              userId: group.userId,
                              agencyId,
                              requests: group.requests,
                              joins: joinRequests,
                              invitations,
                              viewer: { viewerUserId: user?.user_id ?? null, viewerIsApplicant: false },
                              historyFeed: group.requests.flatMap((request) =>
                                approvedHistoryByRequestId.get(request.join_request_id) ?? [],
                              ),
                            }),
                            anchors: {
                              invitations,
                              joinRows: joinRequests,
                              historyFeed: approvedHistoryByUserId.get(group.userId) ?? [],
                            },
                            viewerIsApplicant: false,
                            seekerName: member?.displayName ?? group.seekerName,
                            membershipPath: resolveMembershipPath(
                              approvedHistoryByUserId.get(group.userId) ?? [],
                              { agency_id: agencyId, user_id: group.userId },
                              joinRequests,
                              invitations,
                            ),
                            openItem: openItemForUser(group.userId, "invitation"),
                            pendingReview: resolvePendingMembershipReview(agents.find((a) => a.user_id === group.userId) ?? null),
                          });
                          return ambientPendingJoinApproved ? (
                            <PairAmbientSkeleton size="xs" />
                          ) : ambient != null ? (
                            <div className="mt-3 space-y-2">
                              <PairAmbientText text={ambient.text} tone={ambient.tone} size="xs" />
                            </div>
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
                      </div>
                      );
                    })}
                 </div>
               ) : null}
              </>
            ) : requestSubTab === "rejected" ? (
              <>
                {!joinRequestsQuery.isLoading && !joinRequestsQuery.isError && rejectedCycleGroups.length === 0 ? (
                  <EmptyState title="No rejected requests" description="Rejected join requests will appear here." />
                ) : null}
                {!joinRequestsQuery.isLoading && rejectedCycleGroups.length > 0 ? (
                  <div className="space-y-4">
                    {rejectedCycleGroups.map((group) => {
                      const member = historyMemberById.get(group.userId);
                      // U-034b: one cumulative card per applicant; terminal groups
                      // (returning-appeal rejection, or a second rejection) render
                      // no-op with no reconsider CTA.
                      const cumulative = resolveCumulativeRequestLifecycleTimeline(
                        group.requests,
                        { kind: "rejected" },
                        {
                          historyFeed: rejectedHistoryByUserId.get(group.userId) ?? [],
                          pair: { agency_id: agencyId, user_id: group.userId },
                        },
                      );
                      // Rejected-tab appeal rows: real history rows (message +
                      // timestamp inline, Revoked mechanism), filtered per
                      // group. Liveness annotates from the group's live
                      // pending_appeal — never synthesized, never merged.
                      const groupHasLiveAppeal = group.requests.some(
                        (request) => request.pending_appeal != null,
                      );
                      const appealRows = getRejectedAppealHistory(
                        rejectedHistoryByUserId.get(group.userId) ?? [],
                        { user_id: group.userId },
                        groupHasLiveAppeal,
                      );
                      // Settlement Invariant: the card's own rejection +
                      // approval rows (audit-sourced, never synthesized).
                      const decisionRows = getRejectedDecisionHistory(
                        rejectedHistoryByUserId.get(group.userId) ?? [],
                        { agency_id: agencyId, user_id: group.userId },
                      );
                      const downstream = getJoinPostAnchorDownstreamEvents(
                        rejectedHistoryByUserId.get(group.userId) ?? [],
                        {
                          agency_id: agencyId,
                          user_id: group.userId,
                          anchor_at: resolveCardTerminalAnchor(group.requests),
                        },
                        { viewerUserId: user?.user_id ?? null, viewerIsApplicant: false },
                      );
                      return (
                      <div key={group.userId} className="rounded-lg border border-border p-4">
                        <TimelineHeader
                          entity="person"
                          name={member?.displayName ?? group.seekerName}
                          email={member?.email ?? group.seekerEmail ?? undefined}
                          avatarUrl={member?.avatarUrl}
                          role={member?.role}
                          status={member?.status}
                          lastSeen={member?.lastSeen}
                          qualifiers={member?.qualifiers}
                          verified={group.requests[0]?.is_verified}
                          applicationStatus="rejected"
                          eventCount={cumulative.entries.length + appealRows.length + decisionRows.length}
                          href={resolvePersonProfileHref(member?.profileId)}
                        />
                        {(() => {
                          const standing = resolveLiveStanding({
                            row: resolveAgencyStandingRow(agents, group.userId),
                            loaded: agentsQuery.isSuccess,
                          });
                          const base = resolvePairWinScan({
                            downstream,
                            pairResolution: resolveJoinCardPairResolution({
                              userId: group.userId,
                              agencyId,
                              requests: group.requests,
                              joins: joinRequests,
                              invitations,
                              viewer: { viewerUserId: user?.user_id ?? null, viewerIsApplicant: false },
                              historyFeed: rejectedHistoryByUserId.get(group.userId) ?? [],
                            }),
                            anchors: {
                              invitations,
                              joinRows: joinRequests,
                              historyFeed: rejectedHistoryByUserId.get(group.userId) ?? [],
                            },
                          });
                          const ambient = composeRecordAmbient({
                            scanned: base,
                            standing,
                            viewerIsApplicant: false,
                            seekerName: member?.displayName ?? group.seekerName,
                            agencyName: dashboardAgencyName,
                            membershipPath: resolveMembershipPath(
                              rejectedHistoryByUserId.get(group.userId) ?? [],
                              { agency_id: agencyId, user_id: group.userId },
                              joinRequests,
                              invitations,
                            ),
                            tabContent: cumulative.hasReturningAppealRejection
                              ? resolvePairAmbient({ kind: "terminal", viewerIsApplicant: false })
                              : null,
                            openItem: openItemForUser(group.userId, "invitation"),
                            recordTab: "rejected",
                            reconsiderationClosed:
                              cumulative.terminal || groupHasLiveAppeal || isPairActive(member?.status),
                            pendingReview: resolvePendingMembershipReview(agents.find((a) => a.user_id === group.userId) ?? null),
                          });
                          return ambientPendingJoinRejected ? (
                            <PairAmbientSkeleton size="xs" />
                          ) : ambient != null ? (
                            <div className="mt-3 space-y-2">
                              <PairAmbientText text={ambient.text} tone={ambient.tone} size="xs" />
                            </div>
                          ) : null;
                        })()}
                        <div className="mt-3 space-y-2">
                          <MembershipTimeline
                            tier="rich"
                            history={[...cumulative.entries, ...appealRows, ...decisionRows]}
                            showHeader={false}
                            labelScope="application"
                            pendingReconsiderationNotice={{
                              seekerName: member?.displayName ?? group.seekerName,
                            }}
                            multipathResolvedNotice={{
                              viewerIsApplicant: false,
                              seekerName: member?.displayName ?? group.seekerName,
                            }}
                            emptyTitle="No rejected requests"
                            emptyDescription="Rejected join requests will appear here."
                          />
                        </div>
                      </div>
                      );
                    })}
                  </div>
                ) : null}
              </>
            ) : requestSubTab === "expired" ? (
              <>
                {!joinRequestsQuery.isLoading && !joinRequestsQuery.isError && expiredCycleGroups.length === 0 ? (
                  <EmptyState title="No expired requests" description="Requests that ever passed through the expired state will appear here." />
                ) : null}
                {!joinRequestsQuery.isLoading && expiredCycleGroups.length > 0 ? (
                  <div className="space-y-4">
                    {expiredCycleGroups.map((group) => {
                      const member = historyMemberById.get(group.userId);
                      const pairActive = isPairActive(member?.status);
                      // U-054: one card per seeker — header, one ambient plus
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
                      // to older actionable rows.) The pair verdict adds
                      // sibling-list plus History-marker evidence from the
                      // pair's loaded records, including extension
                      // terminations. It rides the row so the ambient scan
                      // and the action slot read the same verdict.
                      const requestHistories = group.requests.map((request) => ({
                        request,
                        stage: resolveJoinRequestReactivationStage(request, user?.user_id ?? null, false),
                        history: resolveExpiredNarrativeTimeline(
                          request,
                          { viewerUserId: user?.user_id ?? null, viewerIsApplicant: false },
                        ),
                        ambientResolution: resolveRowAmbientResolution({
                          sameRecordResolution: request.status === "approved" ? "approved" : null,
                          pairResolution: resolveJoinExpiredPairResolution(
                            request,
                            group.requests,
                            invitations,
                            { viewerUserId: user?.user_id ?? null, viewerIsApplicant: false },
                            expiredJoinHistoryByUserId.get(group.userId) ?? [],
                          ),
                          anchors: {
                            invitations,
                            joinRows: joinRequests,
                            historyFeed: expiredJoinHistoryByUserId.get(group.userId) ?? [],
                          },
                        }),
                      }));
                      const rowTotal = requestHistories.reduce((n, t) => n + t.history.length, 0);
                      const standing = resolveLiveStanding({
                        row: resolveAgencyStandingRow(agents, group.userId),
                        loaded: agentsQuery.isSuccess,
                      });
                      const resolved = resolvePairAmbientForRecords(requestHistories, ({ request, stage, ambientResolution }) =>
                        ambientResolution
                          ? {
                              kind: "resolved",
                              viewerIsApplicant: false,
                              rowKind: "application",
                              resolution: ambientResolution,
                              seekerName: request.seeker_name,
                              standing,
                            }
                          : pairActive
                            ? null
                            : {
                                kind: "reactivation",
                              viewerIsApplicant: false,
                              stage,
                              seekerName: request.seeker_name,
                              standing,
                              reactivationConsumed:
                                request.status === "expired" && request.reactivation_accepted_at != null,
                            },
                      );
                      const ambient = composeRecordAmbient({
                        scanned: resolved?.ambient ?? null,
                        standing,
                        viewerIsApplicant: false,
                        seekerName: member?.displayName ?? group.seekerName,
                        agencyName: dashboardAgencyName,
                        membershipPath: resolveMembershipPath(
                          expiredJoinHistoryByUserId.get(group.userId) ?? [],
                          { agency_id: agencyId, user_id: group.userId },
                          joinRequests,
                          invitations,
                        ),
                        openItem: openItemForUser(group.userId, "invitation"),
                        dualLiveRoute: dualLiveForUser(group.userId),
                        recordTab: "expired",
                        pendingReview: resolvePendingMembershipReview(agents.find((a) => a.user_id === group.userId) ?? null),
                      });
                      return (
                      <div key={group.userId} className="rounded-lg border border-border p-4">
                        {/* Rich person header via the shared TimelineHeader SSOT
                            (same identity the History member blocks use). The
                            badge is the tab finality label (Expired); live
                            standing rides the status qualifier, never the
                            badge. */}
                        <TimelineHeader
                          entity="person"
                          name={member?.displayName ?? group.seekerName}
                          email={member?.email ?? group.seekerEmail ?? undefined}
                          avatarUrl={member?.avatarUrl}
                          role={member?.role}
                          status={member?.status}
                          lastSeen={member?.lastSeen}
                          qualifiers={member?.qualifiers}
                          applicationStatus={resolveExpiredPairBadgeStatus()}
                          eventCount={rowTotal}
                          href={resolvePersonProfileHref(member?.profileId)}
                        />
                        {ambientPendingJoinExpired ? (
                        <PairAmbientSkeleton size="xs" />
                        ) : ambient != null ? (
                        <div className="mt-3 space-y-2">
                          <PairAmbientText text={ambient.text} tone={ambient.tone} size="xs" />
                        </div>
                        ) : null}
                        {requestHistories.map(({ request, history }) => (
                          <div key={request.join_request_id} className="mt-3 space-y-2">
                            <MembershipTimeline tier="simple" history={history} showHeader={false} labelScope="application" />
                          </div>
                        ))}
                        {resolved != null && !pairActive && resolved.row.ambientResolution == null && resolved.row.stage === "initial" ? (
                          <div className="mt-3 space-y-2">
                            <Button
                              type="button" size="sm"
                              onClick={() => reactivationGate.attempt(resolved.row.request.join_request_id)}
                            >
                              Reactivate Application
                            </Button>
                          </div>
                        ) : null}
                      </div>
                    );
                    })}
                  </div>
                ) : null}
              </>
            ) : (
              <>
                {!joinRequestsQuery.isLoading && !joinRequestsQuery.isError && joinRequests.filter(r => r.status === "cancelled").length === 0 ? (
                  <EmptyState title="No cancelled requests" description="Cancelled join requests will appear here." />
                ) : null}
                {!joinRequestsQuery.isLoading && joinRequests.filter(r => r.status === "cancelled").length > 0 ? (
                  <div className="space-y-4">
                    {cancelledCycleGroups.map((group) => {
                      const member = historyMemberById.get(group.userId);
                      // DEF-U-COOLDOWN-UNLOCK-DATE-MISMATCH-001(a): read the server-authoritative
                      // cooldown_unlock_at (computed unpaginated per (user, agency) on the backend)
                      // instead of re-deriving from this page's truncated request list. The
                      // server date is the single source of truth for when the 3-strike/30-day
                      // gate expires — matches the date the reapply 403 enforces.
                      const cooldownDate = group.requests[0]?.cooldown_unlock_at
                        ? new Date(group.requests[0]!.cooldown_unlock_at)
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
                        cancelledJoinHistoryByUserId.get(group.userId) ?? [],
                        {
                          agency_id: agencyId,
                          user_id: group.userId,
                          anchor_at: cancelledAnchor,
                        },
                        { viewerUserId: user?.user_id ?? null, viewerIsApplicant: false },
                      );
                      return (
                      <div key={group.userId} className="rounded-lg border border-border p-4">
                        {/* Rich person header via the shared TimelineHeader SSOT
                            (same identity the History member blocks use). The
                            cancelled application badge is the canonical
                            applicationStatus (top-right), not a hand-rolled Badge. */}
                        <TimelineHeader
                          entity="person"
                          name={member?.displayName ?? group.seekerName}
                          email={member?.email ?? group.seekerEmail ?? undefined}
                          avatarUrl={member?.avatarUrl}
                          role={member?.role}
                          status={member?.status}
                          lastSeen={member?.lastSeen}
                          qualifiers={member?.qualifiers}
                          verified={group.requests[0]?.is_verified}
                          applicationStatus="cancelled"
                          eventCount={cumulative.entries.length}
                          href={resolvePersonProfileHref(member?.profileId)}
                        />
                        {(() => {
                          const standing = resolveLiveStanding({
                            row: resolveAgencyStandingRow(agents, group.userId),
                            loaded: agentsQuery.isSuccess,
                          });
                          const base = resolvePairWinScan({
                            downstream,
                            pairResolution: resolveJoinCardPairResolution({
                              userId: group.userId,
                              agencyId,
                              requests: group.requests,
                              joins: joinRequests,
                              invitations,
                              viewer: { viewerUserId: user?.user_id ?? null, viewerIsApplicant: false },
                              historyFeed: cancelledJoinHistoryByUserId.get(group.userId) ?? [],
                              anchor_at: cancelledAnchor,
                            }),
                            anchors: {
                              invitations,
                              joinRows: joinRequests,
                              historyFeed: cancelledJoinHistoryByUserId.get(group.userId) ?? [],
                            },
                          });
                          const ambient = composeRecordAmbient({
                            scanned: base,
                            standing,
                            viewerIsApplicant: false,
                            seekerName: member?.displayName ?? group.seekerName,
                            agencyName: dashboardAgencyName,
                            membershipPath: resolveMembershipPath(
                              cancelledJoinHistoryByUserId.get(group.userId) ?? [],
                              { agency_id: agencyId, user_id: group.userId },
                              joinRequests,
                              invitations,
                            ),
                            tabContent: resolvePairAmbient({
                              kind: "cooldown",
                              viewerIsApplicant: false,
                              seekerName: group.seekerName,
                              cooldownDate,
                              standing,
                            }),
                            openItem: openItemForUser(group.userId, "invitation"),
                            recordTab: "cancelled",
                            pendingReview: resolvePendingMembershipReview(agents.find((a) => a.user_id === group.userId) ?? null),
                          });
                          return ambientPendingJoinCancelled ? (
                            <PairAmbientSkeleton size="xs" />
                          ) : ambient != null ? (
                            <div className="mt-3 space-y-2">
                              <PairAmbientText text={ambient.text} tone={ambient.tone} size="xs" />
                            </div>
                          ) : null;
                        })()}
                        <div className="mt-3 space-y-2">
                          <MembershipTimeline
                            tier="rich"
                            history={[...cumulative.entries]}
                            showHeader={false}
                            labelScope="application"
                            pendingReapplyNotice={{
                              viewerIsApplicant: false,
                              name: group.seekerName,
                              position: "above",
                            }}
                            emptyTitle="No cancelled requests"
                            emptyDescription="Cancelled join requests will appear here."
                          />
                        </div>
                      </div>
                      );
                    })}
                  </div>
                ) : null}
              </>
            )}
          </CardBody>
        </Card>
      ) : null}

      {activeTab === "reviewRequests" ? (
        <Card>
          <CardBody className="space-y-4">
            <div>
              <h2 className="text-xl font-semibold text-gray-900 dark:text-white">Review requests</h2>
              <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
                Review returning applications, appeals and reactivation requests.
              </p>
            </div>
            {reviewRequestsQuery.isLoading ? <AgencyOwnerTabListSkeleton /> : null}
            {reviewRequestsQuery.isError ? (
              <ErrorState
                title="Could not load review requests" message="There was a problem loading agency review requests."
                onRetry={() => { void reviewRequestsQuery.refetch(); }}
              />
            ) : null}
            {!reviewRequestsQuery.isLoading && !reviewRequestsQuery.isError && reviewRequestGroups.length === 0 ? (
              <EmptyState title="No review requests" description="Requests to rejoin or review a membership decision will appear here." />
            ) : null}
            {!reviewRequestsQuery.isLoading && reviewRequestGroups.length > 0 ? (
              <div className="space-y-4">
                {reviewRequestGroups.map((group) => {
                  /* U-021 fix: a user may have several pending queue rows
                     (generic review request, reapply join request,
                     membership-scoped appeal). One actionable card per
                     user — the actionable target is the MOST RECENT
                     pending request, not find()'s oldest-first first
                     match. Superseded priors stay grouped for follow-up
                     surfacing (DEF-U-REVIEWQUEUE-PRIORS-001). */
                  const actionableRequests = group.requests.filter(isQueueActionableRequest);
                  const primaryRequest =
                    actionableRequests.length > 0
                      ? actionableRequests.reduce((latest, request) =>
                          new Date(queueRowActionableAt(request)).getTime() >
                          new Date(queueRowActionableAt(latest)).getTime()
                            ? request
                            : latest,
                        )
                      : group.requests[0];

                  const priorRequests = group.requests.filter(
                    (request) => request.id !== primaryRequest.id,
                  );
                  const primaryPresentation = resolveReviewQueuePresentation(primaryRequest);
                  const member = historyMemberById.get(group.userId);

                  return (
                  <div key={group.userId} className="rounded-lg border border-border p-4">
                    <div className="flex flex-col justify-between gap-4 md:flex-row md:items-start">
                      <div className="space-y-3">
                        <TimelineHeader
                          entity="person"
                          name={member?.displayName ?? group.requesterName}
                          email={member?.email ?? group.requesterEmail ?? undefined}
                          avatarUrl={member?.avatarUrl}
                          role={member?.role}
                          status={member?.status}
                          lastSeen={member?.lastSeen}
                          qualifiers={member?.qualifiers}
                          href={resolvePersonProfileHref(member?.profileId)}
                        />
                        <div className="rounded-lg bg-gray-50 p-3 text-sm leading-6 dark:bg-gray-950/40">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="text-gray-900 dark:text-white">
                              {reviewQueueEventLine(primaryRequest)}
                            </p>
                            {primaryPresentation.label ? (
                              <Badge variant="outline">
                                {primaryPresentation.label}
                              </Badge>
                            ) : null}
                          </div>
                          {primaryRequest.message ? (
                            <p className="mt-1 text-gray-600 dark:text-gray-400 whitespace-pre-wrap">
                              {primaryRequest.message}
                            </p>
                          ) : null}
                        </div>
                      </div>
                      {isQueueActionableRequest(primaryRequest) ? (
                        <div className="flex shrink-0 flex-wrap gap-2">
                          <Button type="button" size="sm"
                            loading={acceptReview.isPending && acceptReview.variables?.requestId === primaryRequest.id}
                            onClick={() => attemptReviewDecision("accept", primaryRequest, group.requesterName)}
                          >
                            Accept
                          </Button>
                          {primaryRequest.actor_id !== user?.user_id ? (
                            <Button type="button" size="sm" variant="destructive"
                              loading={declineReview.isPending && declineReview.variables?.requestId === primaryRequest.id}
                              onClick={() => attemptReviewDecision("decline", primaryRequest, group.requesterName)}
                            >
                              Decline
                            </Button>
                          ) : null}
                        </div>
                            ) : null}
                          </div>
                    {priorRequests.length > 0 ? (
                      <div className="mt-3 space-y-2 border-t border-border pt-3">
                        <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                          Prior requests ({priorRequests.length})
                        </p>
                        <div className="space-y-1">
                          {priorRequests.map((req, idx) => {
                            const presentation = resolveReviewQueuePresentation(req);
                            return (
                              <div
                              key={`${req.source_type ?? "req"}-${req.id}`}
                              className={`rounded-md px-3 py-2 text-xs leading-5 ${timelineRowBandClass(idx)}`}
                            >
                              <div className="flex flex-wrap items-start justify-between gap-2">
                                <div>
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="text-gray-900 dark:text-white">
                                      {reviewQueueEventLine(req)}
                                    </span>
                                    {presentation.label ? (
                                      <Badge variant="outline">
                                        {presentation.label}
                                      </Badge>
                                    ) : null}
                                  </div>
                                  {req.message ? (
                                    <p className="mt-1 text-gray-600 dark:text-gray-400 whitespace-pre-wrap">
                                      {req.message}
                                    </p>
                                  ) : null}
                                </div>
                                {isQueueActionableRequest(req) ? (
                                  <div className="flex shrink-0 flex-wrap gap-2">
                                    <Button type="button" size="sm"
                                      loading={acceptReview.isPending && acceptReview.variables?.requestId === req.id}
                                      onClick={() => attemptReviewDecision("accept", req, group.requesterName)}
                                    >
                                      Accept
                                    </Button>
                                    {req.actor_id !== user?.user_id ? (
                                      <Button type="button" size="sm" variant="destructive"
                                        loading={declineReview.isPending && declineReview.variables?.requestId === req.id}
                                        onClick={() => attemptReviewDecision("decline", req, group.requesterName)}
                                      >
                                        Decline
                                      </Button>
                                    ) : null}
                                  </div>
                                ) : null}
                              </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ) : null}
                          </div>
                   );
                 })}
              </div>
            ) : null}
          </CardBody>
        </Card>
      ) : null}

      {activeTab === "agents" ? (
        <Card>
          <CardBody className="space-y-4">
            <div>
              <h2 className="text-xl font-semibold text-gray-900 dark:text-white">Agent roster</h2>
              <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
                Manage active, suspended, inactive, and blocked agency memberships.
              </p>
            </div>
            {agentsQuery.isLoading ? <AgencyOwnerRosterSkeleton /> : null}
            {agentsQuery.isError ? (
              <ErrorState
                title="Could not load agents" message="There was a problem loading the agency roster."
                onRetry={() => { void agentsQuery.refetch(); }}
              />
            ) : null}
            {!agentsQuery.isLoading && !agentsQuery.isError && agents.filter(a => a.membership_status === "active").length === 0 ? (
              <EmptyState title="No agents yet" description="Approved join requests and invited agents will appear here." />
            ) : null}
            {!agentsQuery.isLoading && agents.filter(a => a.membership_status === "active").length > 0 ? (
              <div className="divide-y divide-border">
                {agents.filter(a => a.membership_status === "active").map((agent) => (
                  <div key={agent.membership_id} className="space-y-4 py-4">
                    <div className="flex flex-col justify-between gap-4 xl:flex-row xl:items-start">
                      <div className="min-w-0 flex-1 space-y-1">
                        <TimelineHeader
                          entity="person"
                          avatarUrl={agent.profile_image_url}
                          name={agent.display_name || agent.company_name || "Listing agent"}
                          role={agent.user_role}
                          status={formatMembershipStatus(agent.membership_status)}
                          email={agent.email}
                          phone={agent.phone_number}
                          lastSeen={agent.last_login ? fmtTimeAgo(agent.last_login) : "Never logged in"}
                          href={resolvePersonProfileHref(agent.profile_id)}
                          dormant={isRosterDormant(agent)}
                          qualifiers={[
                            ...(agent.specialization ? [agent.specialization] : []),
                            ...(agent.years_experience != null ? [`${agent.years_experience} years experience`] : []),
                            ...(agent.license_number ? [`License ${agent.license_number}`] : []),
                            `${agent.listing_count} active listing${agent.listing_count !== 1 ? "s" : ""}.`,
                          ]}
                        />
                        {agent.profile_complete === false ? (
                          <div className="pt-1">
                            <Badge variant="warning">Profile incomplete</Badge>
                          </div>
                        ) : null}
                  {agent.pending_review_request_id ? (
                            <PairAmbientText tone="caution" size="xs" title="Review requested">
                              {agent.pending_review_reason ? <p className="text-xs">{agent.pending_review_reason}</p> : null}
                              {agent.pending_review_submitted_at ? (
                                <p className="text-xs">Submitted {formatOptionalDateTime(agent.pending_review_submitted_at)}</p>
                              ) : null}
                            </PairAmbientText>
                          ) : null}
                          {expandedApplicationUserId === agent.user_id ? (
                            (() => {
                              const application = joinRequests.find(
                                (jr) => jr.user_id === agent.user_id && jr.status === "approved",
                              );
                              if (!application) return null;
                              return (
                                <div className="rounded-lg border border-gray-200 bg-gray-50 p-3 text-xs leading-5 dark:border-gray-700 dark:bg-gray-900/50">
                                  <p className="font-medium text-gray-900 dark:text-white">Original application</p>
                                  {application.cover_note ? (
                                    <p className="mt-1 text-gray-600 dark:text-gray-400">{application.cover_note}</p>
                                  ) : (
                                    <p className="mt-1 italic text-gray-400">No cover note</p>
                                  )}
                                  <p className="mt-1 text-gray-400">
                                    Submitted {application.created_at ? formatOptionalDateTime(application.created_at) : "unknown date"}
                                  </p>
                                </div>
                              );
                            })()
                          ) : null}
                      </div>
                      <div className="flex shrink-0 flex-wrap gap-2">
                        {agent.profile_id ? (
                          <Link href={`/agents/${agent.profile_id}`}
                            className="inline-flex h-7 shrink-0 items-center justify-center gap-1 rounded-[min(var(--radius-md),12px)] border border-transparent bg-secondary px-2.5 text-[0.8rem] font-medium whitespace-nowrap text-secondary-foreground transition-all outline-none select-none hover:bg-secondary/80 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
                          >
                            View
                          </Link>
                        ) : null}
                        {joinRequests.find((jr) => jr.user_id === agent.user_id && jr.status === "approved") ? (
                          <Button
                            type="button" size="sm" variant="ghost"
                            onClick={() =>
                              setExpandedApplicationUserId(
                                expandedApplicationUserId === agent.user_id ? null : agent.user_id,
                              )
                            }
                          >
                            {expandedApplicationUserId === agent.user_id ? "Hide application" : "View application"}
                          </Button>
                        ) : null}
                        {agent.is_agency_owner || agent.user_id === user?.user_id ? null : (
                          <>
                            {agent.membership_status === "active" &&
                            isRosterDormant(agent) &&
                            (agent.nudges_remaining ?? 0) > 0 ? (
                              <Button type="button" size="sm"
                                loading={nudgeMember.isPending && nudgeMember.variables?.membershipId === agent.membership_id}
                                onClick={() => nudgeGate.attempt(agent.membership_id)}
                              >
                                Nudge
                              </Button>
                            ) : null}
                            {agent.membership_status === "active" ? (
                              <Button type="button" size="sm" variant="destructive"
                                loading={suspendMembership.isPending && suspendMembership.variables?.membershipId === agent.membership_id}
                                onClick={() =>
                                  suspendGate.attempt({
                                    membershipId: agent.membership_id,
                                    agentName: agent.display_name || agent.company_name || "the agent",
                                  })
                                }
                              >
                                Suspend
                              </Button>
                            ) : null}
                            {agent.membership_status === "active" ? (
                              <Button type="button" size="sm" variant="destructive"
                                loading={revokeMembership.isPending && revokeMembership.variables?.membershipId === agent.membership_id}
                                onClick={() =>
                                  revokeGate.attempt({
                                    membershipId: agent.membership_id,
                                    agentName: agent.display_name || agent.company_name || "the agent",
                                  })
                                }
                              >
                                Revoke
                              </Button>
                            ) : null}
                            {agent.membership_status !== "blocked" ? (
                              <Button type="button" size="sm" variant="destructive"
                                loading={blockMembership.isPending && blockMembership.variables?.membershipId === agent.membership_id}
                                onClick={() =>
                                  blockGate.attempt({
                                    membershipId: agent.membership_id,
                                    agentName: agent.display_name || agent.company_name || "the agent",
                                  })
                                }
                              >
                                Block
                              </Button>
                            ) : null}
                          </>
                        )}
                      </div>
                    </div>
                    {/* Decision reason is captured in the confirmation dialog only
                        (single canonical entry point); the former inline input
                        duplicated the dialog's own reason field. */}
                  </div>
                ))}
              </div>
            ) : null}
          </CardBody>
        </Card>
      ) : null}

      {activeTab === "inactive" ? (
        <Card>
          <CardBody className="space-y-4">
            <div>
              <h2 className="text-xl font-semibold text-gray-900 dark:text-white">Inactive agents</h2>
              <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
                Active members who are dormant, plus members nudged back recently.
              </p>
            </div>
            {agentsQuery.isLoading ? <AgencyOwnerRosterSkeleton /> : null}
            {agentsQuery.isError ? (
              <ErrorState
                title="Could not load agents" message="There was a problem loading the agency roster."
                onRetry={() => { void agentsQuery.refetch(); }}
              />
            ) : null}
            {!agentsQuery.isLoading && !agentsQuery.isError && tabCounts.inactive === 0 ? (
              <EmptyState title="No inactive agents" description="No dormant members right now, and no nudges on record." />
            ) : null}
            {!agentsQuery.isLoading && tabCounts.inactive != null && tabCounts.inactive > 0 ? (
              <div className="divide-y divide-border">
                {inactiveTranscriptAgents.map((agent) => (
                  <div key={agent.membership_id} className="space-y-4 py-4">
                    <div className="flex flex-col justify-between gap-4 xl:flex-row xl:items-start">
                      <div className="min-w-0 flex-1">
                        <TimelineHeader
                          entity="person"
                          avatarUrl={agent.profile_image_url}
                          name={agent.display_name || agent.company_name || "Listing agent"}
                          role={agent.user_role}
                          email={agent.email}
                          phone={agent.phone_number}
                          lastSeen={agent.last_login ? fmtTimeAgo(agent.last_login) : "Never logged in"}
                          href={resolvePersonProfileHref(agent.profile_id)}
                          dormant={isRosterDormant(agent)}
                          qualifiers={[
                            ...((agent.nudges_total ?? 0) > 0
                              ? [
                                  `Nudged ${agent.nudges_total} time${agent.nudges_total === 1 ? "" : "s"}.`,
                                ]
                              : []),
                            `${agent.listing_count} active listing${agent.listing_count !== 1 ? "s" : ""}.`,
                          ]}
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            ) : null}
            <p className="text-xs text-gray-400 dark:text-gray-500">
              This tab is for awareness only. Agent reactivation requires the agent to log in again.
            </p>
          </CardBody>
        </Card>
      ) : null}
      {activeTab === "unblocked" ? (
        <Card>
          <CardBody className="space-y-4">
            <div>
              <h2 className="text-xl font-semibold text-gray-900 dark:text-white">Unblocked members</h2>
              <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
                Members unblocked by {agencyLabel}. Their membership has ended; they can request a review.
              </p>
            </div>
            {agentsQuery.isLoading ? <AgencyOwnerRosterSkeleton /> : null}
            {agentsQuery.isError ? (
              <ErrorState
                title="Could not load agents" message="There was a problem loading the agency roster."
                onRetry={() => { void agentsQuery.refetch(); }}
              />
            ) : null}
            {!agentsQuery.isLoading && !agentsQuery.isError && tabCounts.unblocked === 0 ? (
              <EmptyState title="No unblocked members" description="Nobody is waiting after unblock." />
            ) : null}
            {!agentsQuery.isLoading && tabCounts.unblocked != null && tabCounts.unblocked > 0 ? (
              <div className="divide-y divide-border">
                {endedAgents.map((agent) => (
                  <div key={agent.membership_id} className="space-y-4 py-4">
                    <div className="flex flex-col justify-between gap-4 xl:flex-row xl:items-start">
                      <div className="min-w-0 flex-1">
                        <TimelineHeader
                          entity="person"
                          avatarUrl={agent.profile_image_url}
                          name={agent.display_name || agent.company_name || "Listing agent"}
                          role={agent.user_role}
                          status={formatMembershipStatus(agent.membership_status)}
                          email={agent.email}
                          phone={agent.phone_number}
                          lastSeen={agent.last_login ? fmtTimeAgo(agent.last_login) : "Never logged in"}
                          href={resolvePersonProfileHref(agent.profile_id)}
                          qualifiers={[
                            `${agent.listing_count} active listing${agent.listing_count !== 1 ? "s" : ""}.`,
                          ]}
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            ) : null}
            <p className="text-xs text-gray-400 dark:text-gray-500">
              This tab is for awareness only. Review requests from these members appear under Review requests.
            </p>
          </CardBody>
        </Card>
      ) : null}

      {activeTab === "invitations" ? (
        <Card>
          <CardBody className="space-y-4">
            <div>
              <h2 className="text-xl font-semibold text-gray-900 dark:text-white">Invite agent</h2>
              <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
                Create an invite for an agent by email.
              </p>
              {!operative && (
                <PairAmbientText text={inoperativeReason ?? undefined} tone="danger" size="sm" />
              )}
            </div>
            {/* Invite creation is a click-to-open dialog (same canonical popover
                pattern as the membership/review decision dialogs, 2ef202c): the
                email entry lives in the dialog, never inline-preset on the tab. */}
            <Dialog open={inviteDialogOpen} onOpenChange={setInviteDialogOpen}>
              <DialogTrigger
                render={
                  <Button
                    type="button"
                    disabled={!operative}
                  >
                    Send invite
                  </Button>
                }
              />
              <DialogContent finalFocus={false}>
                <DialogHeader>
                  <DialogTitle>Invite agent</DialogTitle>
                  <DialogDescription>
                    Create an invite for an agent by email. The invited agent receives a link to join {agencyLabel}.
                  </DialogDescription>
                </DialogHeader>
                <form
                  id="invite-agent-form"
                  className="space-y-4"
                  onSubmit={(event) => void handleSubmit(handleInvite)(event)}
                >
                  <Input label="Agent email" type="email" placeholder="agent@example.com" error={errors.email?.message} {...register("email")} />
                  <FormError error={errors.root?.message} size="sm" />
                </form>
                <DialogFooter>
                  <DialogClose render={<Button type="button" variant="secondary" />}>Cancel</DialogClose>
                  <Button type="submit" form="invite-agent-form" loading={inviteAgent.isPending}>Send invite</Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
        <div className="space-y-3">
              <h3 className="text-sm font-semibold text-gray-900 dark:text-white">Sent invitations</h3>
              {invitationsQuery.isLoading ? <AgencyOwnerTabListSkeleton /> : null}
              {invitationsQuery.isError ? (
                <ErrorState
                  title="Could not load invitations" message="There was a problem loading sent invitations."
                  onRetry={() => { void invitationsQuery.refetch(); }}
                />
              ) : null}
              {!invitationsQuery.isLoading && !invitationsQuery.isError && invitations.length === 0 ? (
                <p className="text-sm text-gray-500 dark:text-gray-400">No invitations sent yet.</p>
              ) : null}
            <div className="flex flex-wrap gap-2 rounded-lg border border-gray-200 bg-white p-1.5 dark:border-gray-800 dark:bg-gray-900">
              {[
                { value: "pending" as const, label: `Pending (${pendingInvitationGroups.length})` },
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
              <div className="space-y-3">
                {pendingInvitationGroups.length === 0 ? (
                  <p className="text-sm text-gray-500 dark:text-gray-400">No pending invitations.</p>
                ) : (
                  pendingInvitationGroups.map((group) => {
                    const member = group.userId != null ? historyMemberById.get(group.userId) : undefined;
                    return (
                    <div key={group.key} className="rounded-lg border border-border p-3 text-sm">
                      <TimelineHeader entity="person" name={member?.displayName ?? group.inviteeName} email={member?.email ?? group.inviteeEmail ?? undefined} qualifiers={resolveInviteeHeaderQualifiers(historyMemberById, group.userId)} href={resolvePersonProfileHref(member?.profileId)} />
                      {group.invitations.map((invitation) => (
                        <div key={invitation.invitation_id} className="mt-3 space-y-2">
                          <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">Sent {formatMembershipDateTime(invitation.created_at)}</p>
                          {(() => {
                            const ambient = resolvePairAmbient({
                              kind: "invitation-pending",
                              viewerIsApplicant: false,
                              seekerName: resolveInviteeName(invitation),
                            });
                            return ambient != null ? (
                              <PairAmbientText text={ambient.text} tone={ambient.tone} size="xs" />
                            ) : null;
                          })()}
                          <div className="mt-2">
                            <Button
                              type="button"
                              size="sm"
                              variant="destructive"
                              loading={withdrawInvitation.isPending && withdrawInvitation.variables === invitation.invitation_id}
                              onClick={() => withdrawGate.attempt(invitation.invitation_id)}
                            >
                              Withdraw
                            </Button>
                          </div>
                        </div>
                      ))}
                    </div>
                    );
                  })
                )}
              </div>
            ) : invitationSubTab === "accepted" ? (
              <div className="space-y-3">
                {acceptedInvitationGroups.length === 0 ? (
                  <p className="text-sm text-gray-500 dark:text-gray-400">No accepted invitations.</p>
                ) : (
                  acceptedInvitationGroups.map((group) => {
                    const member = group.userId != null ? historyMemberById.get(group.userId) : undefined;
                    // U-054: one card per invitee with a per-invitation
                    // section each; the count equals all rows.
                    const invitationMoments = group.invitations.map((invitation) => invitation.created_at);
                    const invitationTimelines = group.invitations.map((invitation) => ({
                      invitation,
                      history: resolveAcceptedInvitationTimeline(
                        invitation,
                        acceptedHistoryByInvitationId.get(invitation.invitation_id) ?? [],
                        { viewerUserId: user?.user_id ?? null, viewerIsApplicant: false },
                        resolveCycleWindowEnd(invitationMoments, invitation.created_at),
                      ),
                    }));
                    const rowTotal = invitationTimelines.reduce((n, t) => n + t.history.length, 0);
                    // Accepted ambient: the post-anchor win (the routing
                    // win — an invitation-linked join proves the accept
                    // path) plus live standing, via the combiner. A
                    // revoked-latest (or empty) downstream proves no win,
                    // so the card reads standing plus suggestion.
                    const downstream = group.invitations.flatMap((invitation) =>
                      getInvitationPostAnchorDownstreamEvents(
                        acceptedHistoryByInvitationId.get(invitation.invitation_id) ?? [],
                        {
                          agency_id: invitation.agency_id,
                          invited_user_id: invitation.invited_user_id,
                          anchor_at: invitation.accepted_at,
                        },
                        { viewerUserId: user?.user_id ?? null, viewerIsApplicant: false },
                      ),
                    );
                    const standing = resolveLiveStanding({
                      row: resolveAgencyStandingRow(agents, group.userId),
                      loaded: agentsQuery.isSuccess,
                    });
                    const ambient = composeRecordAmbient({
                      scanned: resolvePairWinScan({
                        downstream,
                        rowKind: "invitation",
                        anchors: {
                          invitations,
                          joinRows: joinRequests,
                          historyFeed: group.invitations.flatMap(
                            (invitation) =>
                              acceptedHistoryByInvitationId.get(invitation.invitation_id) ?? [],
                          ),
                        },
                      }),
                      standing,
                      viewerIsApplicant: false,
                      seekerName: member?.displayName ?? group.inviteeName,
                      agencyName: dashboardAgencyName,
                      membershipPath: resolveMembershipPath(
                        group.invitations.flatMap(
                          (invitation) =>
                            acceptedHistoryByInvitationId.get(invitation.invitation_id) ?? [],
                        ),
                        { agency_id: agencyId, user_id: group.userId },
                        joinRequests,
                        group.invitations,
                      ),
                      openItem: openItemForUser(group.userId, "application"),
                      pendingReview: resolvePendingMembershipReview(agents.find((a) => a.user_id === group.userId) ?? null),
                    });
                    return (
                    <div key={group.key} className="rounded-lg border border-border p-3 text-sm">
                      <TimelineHeader entity="person" name={member?.displayName ?? group.inviteeName} email={member?.email ?? group.inviteeEmail ?? undefined} avatarUrl={member?.avatarUrl} role={member?.role} status={member?.status} lastSeen={member?.lastSeen} qualifiers={resolveInviteeHeaderQualifiers(historyMemberById, group.userId)} eventCount={rowTotal} applicationStatus="accepted" href={resolvePersonProfileHref(member?.profileId)} />
                      {ambientPendingInvitationAccepted ? (
                      <PairAmbientSkeleton size="xs" />
                      ) : ambient != null ? (
                      <div className="mt-3 space-y-2">
                        <PairAmbientText text={ambient.text} tone={ambient.tone} size="xs" />
                      </div>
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
                    </div>
                    );
                  })
                )}
              </div>
            ) : invitationSubTab === "rejected" ? (
              <div className="space-y-3">
                {rejectedInvitationGroups.length === 0 ? (
                  <p className="text-sm text-gray-500 dark:text-gray-400">No rejected invitations.</p>
                ) : (
                  rejectedInvitationGroups.map((group) => {
                    const member = group.userId != null ? historyMemberById.get(group.userId) : undefined;
                    // U-054: one card per invitee with a per-invitation
                    // section each; the count equals all rows. Sections
                    // render the rich tier: Rejected is message-bearing
                    // (Tier 2b), the join Rejected shape.
                    const invitationTimelines = group.invitations.map((invitation) => {
                      // Rejected downstream doubles as the resolve signal
                      // only: rows stay column-lifecycle, while a later
                      // membership flips the ambient to resolved wording.
                      // No marker arm (multipath never closes onto rejected)
                      // and no same-record arm (rejected is terminal).
                      const memberHistory = rejectedMemberHistoryByInvitationId.get(invitation.invitation_id) ?? [];
                      const downstream = getInvitationPostAnchorDownstreamEvents(
                        memberHistory,
                        {
                          agency_id: invitation.agency_id,
                          invited_user_id: invitation.invited_user_id,
                          anchor_at: invitation.rejected_at,
                        },
                        { viewerUserId: user?.user_id ?? null, viewerIsApplicant: false },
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
                            joinRows: joinRequests,
                            historyFeed: memberHistory,
                          },
                        }),
                      };
                    });
                    const rowTotal = invitationTimelines.reduce((n, t) => n + t.history.length, 0);
                    const standing = resolveLiveStanding({
                      row: resolveAgencyStandingRow(agents, group.userId),
                      loaded: agentsQuery.isSuccess,
                    });
                    const seekerName = member?.displayName ?? group.inviteeName;
                    const resolved = resolvePairAmbientForRecords(
                      invitationTimelines,
                      ({ ambientResolution }) =>
                        ambientResolution
                          ? {
                              kind: "resolved",
                              viewerIsApplicant: false,
                              rowKind: "invitation",
                              resolution: ambientResolution,
                              seekerName,
                              standing,
                            }
                          : null,
                    );
                    const ambient = composeRecordAmbient({
                      scanned: resolved?.ambient ?? null,
                      standing,
                      viewerIsApplicant: false,
                      seekerName,
                      agencyName: dashboardAgencyName,
                      membershipPath: resolveMembershipPath(
                        group.invitations.flatMap(
                          (invitation) =>
                            rejectedMemberHistoryByInvitationId.get(invitation.invitation_id) ?? [],
                        ),
                        { agency_id: agencyId, user_id: group.userId },
                        joinRequests,
                        group.invitations,
                      ),
                      openItem: openItemForUser(group.userId, "application"),
                      // Own-verdict skip: the foreign join-rejection note
                      // would read as a self-pointer here. Invitations
                      // offer no reconsideration, so the pointer retires
                      // permanently and the slot stays silent when settled.
                      recordTab: "rejected",
                      reconsiderationClosed: true,
                      pendingReview: resolvePendingMembershipReview(agents.find((a) => a.user_id === group.userId) ?? null),
                    });
                    return (
                      <div key={group.key} className="rounded-lg border border-border p-3 text-sm">
                        <TimelineHeader entity="person" name={member?.displayName ?? group.inviteeName} email={member?.email ?? group.inviteeEmail ?? undefined} avatarUrl={member?.avatarUrl} role={member?.role} status={member?.status} lastSeen={member?.lastSeen} qualifiers={resolveInviteeHeaderQualifiers(historyMemberById, group.userId)} eventCount={rowTotal} applicationStatus="rejected" href={resolvePersonProfileHref(member?.profileId)} />
                        {ambientPendingInvitationRejected ? (
                        <PairAmbientSkeleton size="xs" />
                        ) : ambient != null ? (
                        <div className="mt-3 space-y-2">
                          <PairAmbientText text={ambient.text} tone={ambient.tone} size="xs" />
                        </div>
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
                      </div>
                    );
                  })
                )}
              </div>
            ) : invitationSubTab === "expired" ? (
              <div className="space-y-3">
                {expiredInvitationGroups.length === 0 ? (
                  <p className="text-sm text-gray-500 dark:text-gray-400">No expired invitations.</p>
                ) : (
                  expiredInvitationGroups.map((group) => {
                    const member = group.userId != null ? historyMemberById.get(group.userId) : undefined;
                    const pairActive = isPairActive(member?.status);
                    // U-054: one card per invitee — header, one ambient plus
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
                        expiredMemberHistoryByInvitationId.get(invitation.invitation_id) ?? [],
                        {
                          agency_id: invitation.agency_id,
                          invited_user_id: invitation.invited_user_id,
                          anchor_at: invitation.expires_at,
                        },
                        { viewerUserId: user?.user_id ?? null, viewerIsApplicant: false },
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
                            joinRows: joinRequests,
                            historyFeed: expiredMemberHistoryByInvitationId.get(invitation.invitation_id) ?? [],
                          },
                        }),
                        decided: resolveInvitationDecided(invitation, feed),
                      };
                    });
                    const rowTotal = invitationHistories.reduce((n, t) => n + t.history.length, 0);
                    const standing = resolveLiveStanding({
                      row: resolveAgencyStandingRow(agents, group.userId),
                      loaded: agentsQuery.isSuccess,
                    });
                    const seekerName = member?.displayName ?? group.inviteeName;
                    // Ambient plus action slot from the latest ACTIONABLE
                    // record (groups run newest-first, so the scan order is
                    // the group order).
                    const resolved = resolvePairAmbientForRecords(
                      invitationHistories,
                      ({ invitation, ambientResolution, decided }) =>
                        ambientResolution
                          ? {
                              kind: "resolved",
                              viewerIsApplicant: false,
                              rowKind: "invitation",
                              resolution: ambientResolution,
                              seekerName,
                              standing,
                            }
                          : pairActive
                            ? null
                            : {
                                kind: "invitation-expired",
                              viewerIsApplicant: false,
                              inviteeName: seekerName,
                              invitationStatus: invitation.status,
                              requestedAt: invitation.reactivation_requested_at,
                              requestedBy: invitation.reactivation_requested_by,
                              inviteeId: invitation.invited_user_id,
                              reactivatedAt: invitation.reactivated_at,
                              expiresAt: invitation.expires_at,
                              decided,
                              standing,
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
                      viewerIsApplicant: false,
                      seekerName,
                      agencyName: dashboardAgencyName,
                      membershipPath: resolveMembershipPath(
                        group.invitations.flatMap(
                          (invitation) =>
                            expiredMemberHistoryByInvitationId.get(invitation.invitation_id) ?? [],
                        ),
                        { agency_id: agencyId, user_id: group.userId },
                        joinRequests,
                        group.invitations,
                      ),
                      tabContent: scanSplit.tabContent,
                      yieldRoute: scanSplit.yieldRoute,
                      openItem: openItemForUser(group.userId, "application"),
                      pendingReview: resolvePendingMembershipReview(agents.find((a) => a.user_id === group.userId) ?? null),
                    });
                    return (
                    <div key={group.key} className="rounded-lg border border-border p-3 text-sm">
                      <TimelineHeader entity="person" name={member?.displayName ?? group.inviteeName} email={member?.email ?? group.inviteeEmail ?? undefined} avatarUrl={member?.avatarUrl} role={member?.role} status={member?.status} lastSeen={member?.lastSeen} qualifiers={resolveInviteeHeaderQualifiers(historyMemberById, group.userId)} eventCount={rowTotal} applicationStatus="expired" href={resolvePersonProfileHref(member?.profileId)} />
                      {ambientPendingInvitationExpired ? (
                      <PairAmbientSkeleton size="xs" />
                      ) : ambient != null ? (
                      <div className="mt-3 space-y-2">
                        <PairAmbientText text={ambient.text} tone={ambient.tone} size="xs" />
                      </div>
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
                        <div className="mt-3 space-y-2">
                          <Button
                            type="button"
                            size="sm"
                            loading={
                              reactivateInvitation.isPending &&
                              reactivateInvitation.variables === resolved.row.invitation.invitation_id
                            }
                            onClick={() => offerInvitationReactivationGate.attempt(resolved.row.invitation.invitation_id)}
                          >
                            Reactivate Invitation
                          </Button>
                        </div>
                      ) : null}
                    </div>
                    );
                  })
                )}
              </div>
            ) : invitationSubTab === "withdrawn" ? (
              <div className="space-y-3">
                {!withdrawnFeedsReady ? (
                  <LoadingState />
                ) : visibleWithdrawnInvitationGroups.length === 0 ? (
                  <p className="text-sm text-gray-500 dark:text-gray-400">No withdrawn invitations.</p>
                ) : (
                  visibleWithdrawnInvitationGroups.map((group) => {
                    const member = group.userId != null ? historyMemberById.get(group.userId) : undefined;
                    const pairActive = isPairActive(member?.status);
                    // U-054: one card per invitee with a per-invitation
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
                        withdrawnMemberHistoryByInvitationId.get(invitation.invitation_id) ?? [],
                        {
                          agency_id: invitation.agency_id,
                          invited_user_id: invitation.invited_user_id,
                          anchor_at: invitation.withdrawn_at,
                        },
                        { viewerUserId: user?.user_id ?? null, viewerIsApplicant: false },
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
                            joinRows: joinRequests,
                            historyFeed: withdrawnMemberHistoryByInvitationId.get(invitation.invitation_id) ?? [],
                          },
                        }),
                        decided: resolveInvitationDecided(invitation, feed),
                      };
                    });
                    const rowTotal = invitationHistories.reduce((n, t) => n + t.history.length, 0);
                    const standing = resolveLiveStanding({
                      row: resolveAgencyStandingRow(agents, group.userId),
                      loaded: agentsQuery.isSuccess,
                    });
                    const seekerName = member?.displayName ?? group.inviteeName;
                    const resolved = resolvePairAmbientForRecords(
                      invitationHistories,
                      ({ invitation, ambientResolution, decided }) =>
                        ambientResolution
                          ? {
                              kind: "resolved",
                              viewerIsApplicant: false,
                              rowKind: "invitation",
                              resolution: ambientResolution,
                              seekerName,
                              standing,
                            }
                          : pairActive
                            ? null
                            : {
                                kind: "invitation-withdrawn",
                              viewerIsApplicant: false,
                              inviteeName: seekerName,
                              interestAt: invitation.interest_expressed_at,
                              reactivatedAt: invitation.reactivated_at,
                              decided,
                              standing,
                            },
                    );
                    const scanSplit = splitRecordScan(resolved);
                    const ambient = composeRecordAmbient({
                      scanned: scanSplit.scanned,
                      standing,
                      viewerIsApplicant: false,
                      seekerName,
                      agencyName: dashboardAgencyName,
                      membershipPath: resolveMembershipPath(
                        group.invitations.flatMap(
                          (invitation) =>
                            withdrawnMemberHistoryByInvitationId.get(invitation.invitation_id) ?? [],
                        ),
                        { agency_id: agencyId, user_id: group.userId },
                        joinRequests,
                        group.invitations,
                      ),
                      tabContent: scanSplit.tabContent,
                      yieldRoute: scanSplit.yieldRoute,
                      openItem: openItemForUser(group.userId, "application"),
                      pendingReview: resolvePendingMembershipReview(agents.find((a) => a.user_id === group.userId) ?? null),
                    });
                    return (
                    <div key={group.key} className="rounded-lg border border-border p-3 text-sm">
                      <TimelineHeader entity="person" name={member?.displayName ?? group.inviteeName} email={member?.email ?? group.inviteeEmail ?? undefined} avatarUrl={member?.avatarUrl} role={member?.role} status={member?.status} lastSeen={member?.lastSeen} qualifiers={resolveInviteeHeaderQualifiers(historyMemberById, group.userId)} eventCount={rowTotal} applicationStatus="withdrawn" href={resolvePersonProfileHref(member?.profileId)} />
                      {ambientPendingInvitationWithdrawn ? (
                      <PairAmbientSkeleton size="xs" />
                      ) : ambient != null ? (
                      <div className="mt-3 space-y-2">
                        <PairAmbientText text={ambient.text} tone={ambient.tone} size="xs" />
                      </div>
                      ) : null}
                      {invitationHistories.map(({ invitation, history }) => (
                        <div key={invitation.invitation_id} className="mt-3 space-y-2">
                          <MembershipTimeline tier="simple" history={history} showHeader={false} labelScope="invitation" />
                        </div>
                      ))}
                    </div>
                    );
                  })
                )}
              </div>
            ) : null}
            </div>
          </CardBody>
        </Card>
      ) : null}

      {activeTab === "suspended" ? (
        <Card>
          <CardBody className="space-y-4">
            <div>
              <h2 className="text-xl font-semibold text-gray-900 dark:text-white">Suspended</h2>
              <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
                Agents whose memberships are currently suspended.
              </p>
            </div>
            {agentsQuery.isLoading ? <AgencyOwnerRosterSkeleton /> : null}
            {agentsQuery.isError ? (
              <ErrorState
                title="Could not load agents" message="There was a problem loading the agency roster."
                onRetry={() => { void agentsQuery.refetch(); }}
              />
            ) : null}
            {!agentsQuery.isLoading && !agentsQuery.isError && agents.filter(a => a.membership_status === "suspended").length === 0 ? (
              <EmptyState title="No suspended agents." description="" />
            ) : null}
            {!agentsQuery.isLoading && suspendedAgents.length > 0 ? (
              <div className="divide-y divide-border">
                {suspendedAgents.map((agent, index) => {
                  // U-035-parity: this member's suspension lifecycle renders
                  // via the shared scoped filter (SSOT) + canonical rich tier —
                  // Shows 2 / expand accordion, same as Left/Revoked.
                  const suspendedEvents = getMembershipHistoryByAction(
                    suspendedHistoryQueries[index]?.data ?? [],
                    { user_id: agent.user_id, agency_id: agent.agency_id },
                    "suspended",
                  );
                  return (
                  <div key={agent.membership_id} className="space-y-4 py-4">
                    <div className="flex flex-col justify-between gap-4 xl:flex-row xl:items-start">
                      <div className="min-w-0 flex-1">
                        <TimelineHeader
                          entity="person"
                          avatarUrl={agent.profile_image_url}
                          name={agent.display_name || agent.company_name || "Listing agent"}
                          role={agent.user_role}
                          status={formatMembershipStatus(agent.membership_status)}
                          email={agent.email}
                          phone={agent.phone_number}
                          lastSeen={agent.last_login ? fmtTimeAgo(agent.last_login) : "Never logged in"}
                          eventCount={suspendedEvents.length > 0 ? suspendedEvents.length : undefined}
                          href={resolvePersonProfileHref(agent.profile_id)}
                          qualifiers={[
                            ...(agent.status_decided_at ? [`Suspended ${formatMembershipDateTime(agent.status_decided_at)}`] : []),
                            ...(agent.status_reason ? [`Reason: ${agent.status_reason}`] : []),
                            `${agent.listing_count} active listing${agent.listing_count !== 1 ? "s" : ""}.`,
                          ]}
                        />
                      </div>
                    </div>
                    {suspendedEvents.length === 0 ? null : (
                      <MembershipTimeline
                        tier="rich"
                        history={suspendedEvents}
                        showHeader={false}
                        entity="person"
                        defaultUserDisplayName={agent.display_name || agent.company_name || "Listing agent"}
                        role={agent.user_role}
                        headerAmbient={resolveMembershipStandingAmbient({
                          standing: resolveLiveStanding({
                            row: agent.membership_status == null ? null : { status: agent.membership_status },
                            loaded: agentsQuery.isSuccess,
                          }),
                          viewerIsApplicant: false,
                          seekerName: agent.display_name || agent.company_name || "Listing agent",
                          membershipPath: resolveMembershipPath(
                            suspendedHistoryQueries[index]?.data ?? [],
                            { agency_id: agent.agency_id, user_id: agent.user_id },
                            joinRequests,
                            invitations,
                          ),
                          downstream: getPairStandingDownstreamEvents(suspendedHistoryQueries[index]?.data ?? [], {
                            agency_id: agent.agency_id,
                            user_id: agent.user_id,
                          }),
                          pendingReview: resolvePendingMembershipReview(agent),
                          declinedReview: resolveDeclinedMembershipReview(
                            suspendedHistoryQueries[index]?.data ?? [],
                            { agency_id: agent.agency_id, user_id: agent.user_id },
                            agent,
                          ),
                          anchors: {
                            invitations,
                            joinRows: joinRequests,
                            historyFeed: suspendedHistoryQueries[index]?.data ?? [],
                          },
                        })}
                        headerAmbientSize="xs"
                      />
                    )}
                    {/* Decision reason captured in the confirmation dialog only —
                        inline input removed (duplicated the dialog's field). */}
                  </div>
                  );
                })}
              </div>
            ) : null}
          </CardBody>
        </Card>
      ) : null}

      {activeTab === "leftCancelled" ? (
        <Card>
          <CardBody className="space-y-4">
            <div>
              <h2 className="text-xl font-semibold text-gray-900 dark:text-white">Left/Cancelled</h2>
              <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
                Agents who have left or had their memberships cancelled.
              </p>
            </div>
            {agentsQuery.isLoading ? <AgencyOwnerRosterSkeleton /> : null}
            {agentsQuery.isError ? (
              <ErrorState
                title="Could not load agents" message="There was a problem loading the agency roster."
                onRetry={() => { void agentsQuery.refetch(); }}
              />
            ) : null}
            {!agentsQuery.isLoading && !agentsQuery.isError && leftAgents.length === 0 ? (
              <EmptyState title="No departed members." description="" />
            ) : null}
            {!agentsQuery.isLoading && leftAgents.length > 0 ? (
              <div className="divide-y divide-border">
                {leftAgents.map((agent, index) => {
                  // U-028: cumulative card — this member's 'left' events render
                  // inside the card via the shared scoped filter (SSOT).
                  const leftEvents = getMembershipHistoryByAction(
                    leftHistoryQueries[index]?.data ?? [],
                    { user_id: agent.user_id, agency_id: agent.agency_id },
                    "left",
                  );
                  return (
                  <div key={agent.user_id} className="space-y-4 py-4">
                    <div className="flex flex-col justify-between gap-4 xl:flex-row xl:items-start">
                      <div className="min-w-0 flex-1">
                        <TimelineHeader
                          entity="person"
                          avatarUrl={agent.profile_image_url}
                          name={agent.display_name || agent.company_name || "Listing agent"}
                          role={agent.user_role}
                          status={formatMembershipStatus(agent.membership_status)}
                          email={agent.email}
                          phone={agent.phone_number}
                          lastSeen={agent.last_login ? fmtTimeAgo(agent.last_login) : "Never logged in"}
                          eventCount={leftEvents.length > 0 ? leftEvents.length : undefined}
                          href={resolvePersonProfileHref(agent.profile_id)}
                          qualifiers={[
                            ...(agent.status_decided_at ? [`Left ${formatMembershipDateTime(agent.status_decided_at)}`] : []),
                            ...(agent.status_reason ? [`Reason: ${agent.status_reason}`] : []),
                            `${agent.listing_count} active listing${agent.listing_count !== 1 ? "s" : ""}.`,
                          ]}
                        />
                      </div>
                    </div>
                    {leftEvents.length === 0 ? null : (
                      <MembershipTimeline
                        tier="rich"
                        history={leftEvents}
                        showHeader={false}
                        entity="person"
                        defaultUserDisplayName={agent.display_name || agent.company_name || "Listing agent"}
                        role={agent.user_role}
                        status={formatMembershipStatus(agent.membership_status)}
                        lastSeen={agent.last_login ? fmtTimeAgo(agent.last_login) : undefined}
                        headerAmbient={resolveMembershipStandingAmbient({
                          standing: resolveLiveStanding({
                            row: agent.membership_status == null ? null : { status: agent.membership_status },
                            loaded: agentsQuery.isSuccess,
                          }),
                          viewerIsApplicant: false,
                          seekerName: agent.display_name || agent.company_name || "Listing agent",
                          membershipPath: resolveMembershipPath(
                            leftHistoryQueries[index]?.data ?? [],
                            { agency_id: agent.agency_id, user_id: agent.user_id },
                            joinRequests,
                            invitations,
                          ),
                          downstream: getPairStandingDownstreamEvents(leftHistoryQueries[index]?.data ?? [], {
                            agency_id: agent.agency_id,
                            user_id: agent.user_id,
                          }),
                          pendingReview: resolvePendingMembershipReview(agent),
                          declinedReview: resolveDeclinedMembershipReview(
                            leftHistoryQueries[index]?.data ?? [],
                            { agency_id: agent.agency_id, user_id: agent.user_id },
                            agent,
                          ),
                          anchors: {
                            invitations,
                            joinRows: joinRequests,
                            historyFeed: leftHistoryQueries[index]?.data ?? [],
                          },
                        })}
                        headerAmbientSize="xs"
                      />
                    )}
                    {/* Decision reason captured in the confirmation dialog only —
                        inline input removed (duplicated the dialog's field). */}
                  </div>
                  );
                })}
              </div>
            ) : null}
          </CardBody>
        </Card>
      ) : null}

      {activeTab === "revoked" ? (
        <Card>
          <CardBody className="space-y-4">
            <div>
              <h2 className="text-xl font-semibold text-gray-900 dark:text-white">Revoked</h2>
              <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
                Agents whose memberships have been revoked.
              </p>
            </div>
            {agentsQuery.isLoading ? <AgencyOwnerRosterSkeleton /> : null}
            {agentsQuery.isError ? (
              <ErrorState
                title="Could not load agents" message="There was a problem loading the agency roster."
                onRetry={() => { void agentsQuery.refetch(); }}
              />
            ) : null}
            {(() => {
              if (revokedRenderedAgents.length === 0) {
                return <EmptyState title="No revoked memberships." description="" />;
              }
              return (
                <div className="divide-y divide-border">
                   {revokedRenderedAgents.map(({ agent, index }) => {
                    // Historical-fact predicate is hoisted (U-028): revokedRenderedAgents
                    // already holds only ever-revoked members, so the row renders directly.
                    return (
                    <div key={agent.membership_id} className="space-y-4 py-4">
            {(() => {
              const agentHistory = getRevokedMembershipHistory(
                revokedHistoryQueries[index]?.data ?? [],
                { user_id: agent.user_id, agency_id: agent.agency_id },
                { includeReviewRequests: true },
              );
              if (agentHistory.length === 0) return null;
              return (
                <MembershipTimeline
                  tier="rich"
                  history={annotateCloseWording(agentHistory, { memberStatus: agent.membership_status, reviews: reviewRequests })}
                  entity="person"
                  avatarUrl={agent.profile_image_url}
                  defaultUserDisplayName={agent.display_name || agent.company_name || "Listing agent"}
                  role={agent.user_role}
                  status={formatMembershipStatus(agent.membership_status)}
                  email={agent.email}
                  phone={agent.phone_number}
                  lastSeen={agent.last_login ? fmtTimeAgo(agent.last_login) : undefined}
                  qualifiers={historyMemberById.get(agent.user_id)?.qualifiers}
                  href={resolvePersonProfileHref(agent.profile_id)}
                  pendingReviewHighlight
                  headerAmbient={resolveMembershipStandingAmbient({
                    standing: resolveLiveStanding({
                      row: agent.membership_status == null ? null : { status: agent.membership_status },
                      loaded: agentsQuery.isSuccess,
                    }),
                    viewerIsApplicant: false,
                    seekerName: agent.display_name || agent.company_name || "Listing agent",
                    membershipPath: resolveMembershipPath(
                      revokedHistoryQueries[index]?.data ?? [],
                      { agency_id: agent.agency_id, user_id: agent.user_id },
                      joinRequests,
                      invitations,
                    ),
                    downstream: getPairStandingDownstreamEvents(revokedHistoryQueries[index]?.data ?? [], {
                      agency_id: agent.agency_id,
                      user_id: agent.user_id,
                    }),
                    pendingReview: resolvePendingMembershipReview(agent),
                    declinedReview: resolveDeclinedMembershipReview(
                      revokedHistoryQueries[index]?.data ?? [],
                      { agency_id: agent.agency_id, user_id: agent.user_id },
                      agent,
                    ),
                    anchors: {
                      invitations,
                      joinRows: joinRequests,
                      historyFeed: revokedHistoryQueries[index]?.data ?? [],
                    },
                  })}
                  headerAmbientSize="xs"
                />
              );
            })()}
            {null}
                    </div>
                    );
                  })}
                </div>
              );
            })()}
          </CardBody>
        </Card>
      ) : null}

      {activeTab === "blocked" ? (
        <Card>
          <CardBody className="space-y-4">
            <div>
              <h2 className="text-xl font-semibold text-gray-900 dark:text-white">Blocked</h2>
              <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
                Users blocked by {agencyLabel}.
              </p>
            </div>
            {agentsQuery.isLoading ? <AgencyOwnerRosterSkeleton /> : null}
            {agentsQuery.isError ? (
              <ErrorState
                title="Could not load agents" message="There was a problem loading the agency roster."
                onRetry={() => { void agentsQuery.refetch(); }}
              />
            ) : null}
            {!agentsQuery.isLoading && !agentsQuery.isError && blockedAgents.length === 0 ? (
              <EmptyState title="No blocked users." description="" />
            ) : null}
            {!agentsQuery.isLoading && blockedAgents.length > 0 ? (
              <div className="divide-y divide-border">
                {blockedAgents.map((agent, index) => {
                  // U-028 family: this member's block lifecycle renders via the
                  // shared scoped filter (SSOT) + canonical rich accordion —
                  // same as Suspended/Left/Revoked.
                  const blockedEvents = getMembershipHistoryByAction(
                    blockedHistoryQueries[index]?.data ?? [],
                    { user_id: agent.user_id, agency_id: agent.agency_id },
                    "blocked",
                  );
                  return (
                  <div key={agent.membership_id} className="space-y-4 py-4">
                    <div className="flex flex-col justify-between gap-4 xl:flex-row xl:items-start">
                      <div className="min-w-0 flex-1">
                        <TimelineHeader
                          entity="person"
                          avatarUrl={agent.profile_image_url}
                          name={agent.display_name || agent.company_name || "Listing agent"}
                          role={agent.user_role}
                          status={formatMembershipStatus(agent.membership_status)}
                          email={agent.email}
                          phone={agent.phone_number}
                          lastSeen={agent.last_login ? fmtTimeAgo(agent.last_login) : "Never logged in"}
                          eventCount={blockedEvents.length > 0 ? blockedEvents.length : undefined}
                          href={resolvePersonProfileHref(agent.profile_id)}
                          qualifiers={[
                            ...(agent.status_decided_at ? [`Blocked ${formatMembershipDateTime(agent.status_decided_at)}`] : []),
                            ...(agent.status_reason ? [`Reason: ${agent.status_reason}`] : []),
                          ]}
                        />
                      </div>
                      <div className="flex shrink-0 flex-wrap gap-2">
                        <Button type="button" size="sm"
                          loading={unblockMembership.isPending && unblockMembership.variables?.membershipId === agent.membership_id}
                          onClick={() =>
                            unblockGate.attempt({
                              membershipId: agent.membership_id,
                              agentName: agent.display_name || agent.company_name || "the agent",
                            })
                          }
                        >
                          Unblock
                        </Button>
                      </div>
                    </div>
                    {blockedEvents.length === 0 ? null : (
                      <MembershipTimeline
                        tier="rich"
                        history={blockedEvents}
                        showHeader={false}
                        entity="person"
                        defaultUserDisplayName={agent.display_name || agent.company_name || "Listing agent"}
                        role={agent.user_role}
                      />
                    )}
                  </div>
                  );
                })}
              </div>
            ) : null}
          </CardBody>
        </Card>
      ) : null}

      {activeTab === "history" ? (
        <Card>
          <CardBody className="space-y-6">
            <div>
              <h2 className="text-xl font-semibold text-gray-900 dark:text-white">Membership history</h2>
              <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
                Every member and applicant, grouped individually. Each member shows their two most recent
                events; open a member&apos;s history to see all their activities.
              </p>
            </div>
            {historyMembers.length === 0 ? (
              <EmptyState
                title="No members yet"
                description={`Member history will appear here once ${agencyLabel} has members or applications.`}
              />
            ) : (
              <div className="space-y-8">
                {historyMembers.map((member) => (
                  <AgencyMemberHistoryGroup
                    key={member.userId}
                    agencyId={agencyId}
                    member={member}
                    enabled={activeTab === "history"}
                    originRows={joinRequests}
                    invitations={invitations}
                    reviews={reviewRequests}
                  />
                ))}
              </div>
            )}
          </CardBody>
        </Card>
      ) : null}

      {/* Registry-driven lifecycle decisions (U-052 step 3 + unblock). Seed-dependent
          copy computes here from gate.seed (TDZ note in useGatedAction);
          block's typename target MUST be overridden (hook passes "" for the
          function form, which is submit-only). */}
      <ConfirmDestructiveDialog
        {...suspendGate.dialogProps}
        tokens={
          suspendGate.seed === null
            ? {}
            : {
                name: suspendGate.seed.agentName,
                agency: agencyLabel,
              }
        }
      />
      <ConfirmDestructiveDialog
        {...revokeGate.dialogProps}
        tokens={
          revokeGate.seed === null
            ? {}
            : {
                name: revokeGate.seed.agentName,
                agency: agencyLabel,
              }
        }
      />
      <ConfirmDestructiveDialog
        {...blockGate.dialogProps}
        tokens={
          blockGate.seed === null
            ? {}
            : {
                name: blockGate.seed.agentName,
                agency: agencyLabel,
              }
        }
        typenameTarget={blockGate.seed?.agentName ?? ""}
      />
      <ConfirmDestructiveDialog
        {...unblockGate.dialogProps}
        tokens={
          unblockGate.seed === null
            ? {}
            : {
                name: unblockGate.seed.agentName,
              }
        }
      />

      {/* Registry-driven plain confirms (U-052 step 4). */}
      <ConfirmDestructiveDialog
        {...offerInvitationReactivationGate.dialogProps}
        tokens={
          offerInvitationReactivationGate.seed === null
            ? {}
            : {
                name:
                  invitations.find((i) => i.invitation_id === offerInvitationReactivationGate.seed)
                    ?.invitee_display_name ??
                  invitations.find((i) => i.invitation_id === offerInvitationReactivationGate.seed)
                    ?.email ??
                  "the invitee",
              }
        }
      />
      <ConfirmDestructiveDialog
        {...nudgeGate.dialogProps}
        tokens={
          nudgeGate.seed === null
            ? {}
            : {
                name:
                  agents.find((a) => a.membership_id === nudgeGate.seed)?.display_name ??
                  agents.find((a) => a.membership_id === nudgeGate.seed)?.company_name ??
                  "the member",
              }
        }
      />
      <ConfirmDestructiveDialog
        {...withdrawGate.dialogProps}
        tokens={
          withdrawGate.seed === null
            ? {}
            : {
                name:
                  invitations.find((i) => i.invitation_id === withdrawGate.seed)?.email ??
                  "the invitee's email",
                target:
                  invitations.find((i) => i.invitation_id === withdrawGate.seed)
                    ?.invitee_display_name ??
                  invitations.find((i) => i.invitation_id === withdrawGate.seed)?.email ??
                  "The invitee",
              }
        }
      />

      {/* Registry-driven review-queue + Pending decisions (U-052 step 2).
          Seed-dependent descriptions and copy tokens compute here from
          gate.seed (TDZ note in useGatedAction — never as opts closures). */}
      <ConfirmDestructiveDialog
        {...acceptReviewGate.dialogProps}
        tokens={
          acceptReviewGate.seed === null
            ? {}
            : { name: acceptReviewGate.seed.requesterName, kind: acceptReviewGate.seed.kind }
        }
      />
      <ConfirmDestructiveDialog
        {...declineReviewGate.dialogProps}
        tokens={
          declineReviewGate.seed === null
            ? {}
            : { name: declineReviewGate.seed.requesterName, kind: declineReviewGate.seed.kind }
        }
      />
      <ConfirmDestructiveDialog
        {...approveGate.dialogProps}
        tokens={
          approveGate.seed === null
            ? {}
            : {
                name:
                  joinRequests.find((r) => r.join_request_id === approveGate.seed)?.seeker_name ??
                  "the applicant",
              }
        }
      />
      <ConfirmDestructiveDialog
        {...rejectGate.dialogProps}
        tokens={
          rejectGate.seed === null
            ? {}
            : {
                name:
                  joinRequests.find((r) => r.join_request_id === rejectGate.seed)?.seeker_name ??
                  "the applicant",
              }
        }
      />

      {/* Registry-driven dialog (U-052). Root-level: it must stay mounted
          regardless of which tab panel is active. Seed-dependent
          description computes here from gate.seed (TDZ note in
          useGatedAction — never as an opts closure). */}
      <ConfirmDestructiveDialog
        {...reactivationGate.dialogProps}
        tokens={{}}
        description={
          reactivationGate.seed === null
            ? undefined
            : `Ask ${joinRequests.find((r) => r.join_request_id === reactivationGate.seed)?.seeker_name ?? "the applicant"} to reactivate their expired application.`
        }
      />
    </div>
  );
}