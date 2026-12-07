import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiClient } from "@/lib/api/client";
import type {
  AgencyAgentMembershipActionRequest,
  AgencyAgentMembershipResponse,
  AgencyAgentRosterMember,
  AgencyMembershipReviewRequestResponse,
  MemberNudgeResponse,
  AgencyReviewRequestCreate,
  AgencyReviewRequestAcceptRequest,
  AgencyReviewRequestDeclineRequest,
  AgencyReviewRequestResponse,
  MembershipTimelineEntry,
  MembershipTimelinePage,
  MyAgencyMembershipResponse,
  MyAgentMembershipStatusResponse,
} from "@/types";
import { useMembershipHistoryFeed, normalizeMembershipHistoryPage } from "./useAgencyMembershipHistory";

type MembershipAction = "suspend" | "revoke" | "block" | "unblock";

interface MembershipMutationVariables {
  membershipId: number;
  payload: AgencyAgentMembershipActionRequest;
}

function useAgencyMembershipAction(
  agencyId?: string | number | null,
  action?: MembershipAction,
) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ membershipId, payload }: MembershipMutationVariables) =>
      apiClient<AgencyAgentMembershipResponse>(
        `/api/v1/agencies/${agencyId}/agents/${membershipId}/${action}`,
        {
          method: "PATCH",
          body: JSON.stringify(payload),
        },
      ),
    onSuccess: async (membership) => {
      queryClient.setQueryData<AgencyAgentRosterMember[]>(
        ["agencyAgents", agencyId, "all"],
        (current) =>
          current?.map((agent) =>
            agent.membership_id === membership.membership_id
              ? {
                  ...agent,
                  membership_status: membership.status,
                  status_reason: membership.status_reason,
                  status_decided_at: membership.status_decided_at,
                  status_decided_by: membership.status_decided_by,
                }
              : agent,
          ) ?? current,
      );
      await queryClient.invalidateQueries({ queryKey: ["agencyAgents", agencyId] });
    },
  });
}

export function useSuspendAgencyMembership(agencyId?: string | number | null) {
  return useAgencyMembershipAction(agencyId, "suspend");
}

export function useRevokeAgencyMembership(agencyId?: string | number | null) {
  return useAgencyMembershipAction(agencyId, "revoke");
}

export function useBlockAgencyMembership(agencyId?: string | number | null) {
  return useAgencyMembershipAction(agencyId, "block");
}

export function useUnblockAgencyMembership(agencyId?: string | number | null) {
  return useAgencyMembershipAction(agencyId, "unblock");
}

export function useNudgeAgencyAgentMembership(agencyId?: string | number | null) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ membershipId }: { membershipId: number }) =>
      apiClient<MemberNudgeResponse>(
        `/api/v1/agencies/${agencyId}/agents/${membershipId}/nudge/`,
        { method: "POST" },
      ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["agencyAgents", agencyId] });
    },
  });
}

interface ReviewRequestVariables {
  agencyId: string | number;
  payload: AgencyReviewRequestCreate;
}

export function useCreateAgencyReviewRequest() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ agencyId, payload }: ReviewRequestVariables) =>
      apiClient<AgencyReviewRequestResponse>(
        `/api/v1/agencies/${agencyId}/review-requests`,
        {
          method: "POST",
          body: JSON.stringify(payload),
        },
      ),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["myAgencyMemberships"] }),
        queryClient.invalidateQueries({ queryKey: ["membershipHistory"] }),
        queryClient.invalidateQueries({ queryKey: ["agencyReviewRequests"] }),
        // The seeker's post-submit ambient derives from the live
        // pending_appeal row field — refetch the join-request list too.
        queryClient.invalidateQueries({ queryKey: ["myAgencyJoinRequests"] }),
      ]);
    },
  });
}

/**
 * Membership-scoped review request (revoked/suspended/blocked memberships).
 * This is the endpoint `MyAgencyMembershipResponse.pending_review_request_id`
 * tracks — the generic /agencies/{id}/review-requests endpoint writes a
 * different table (ReviewRequest) that the pending flag never reflects.
 */
export function useCreateAgencyMembershipReviewRequest() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      agencyId,
      membershipId,
      reason,
    }: {
      agencyId: number;
      membershipId: number;
      reason: string;
    }) =>
      apiClient<AgencyMembershipReviewRequestResponse>(
        `/api/v1/agencies/${agencyId}/agents/${membershipId}/review-request/`,
        {
          method: "POST",
          body: JSON.stringify({ reason }),
        },
      ),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["myAgencyMemberships"] }),
        queryClient.invalidateQueries({ queryKey: ["membershipHistory"] }),
      ]);
    },
  });
}
export function useAgencyReviewRequests(
  agencyId?: string | number | null,
  enabled = true,
) {
  return useQuery({
    queryKey: ["agencyReviewRequests", agencyId],
    queryFn: () =>
      apiClient<AgencyReviewRequestResponse[]>(
        `/api/v1/agencies/${agencyId}/review-requests/`,
      ),
    staleTime: 30_000,
    enabled: enabled && Boolean(agencyId),
  });
}

function useAgencyReviewRequestDecision(
  agencyId?: string | number | null,
  action?: "accept" | "decline",
) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      requestId,
      payload,
      sourceType,
    }: {
      requestId: number;
      payload:
        | Omit<AgencyReviewRequestAcceptRequest, "source_type">
        | Omit<AgencyReviewRequestDeclineRequest, "source_type">;
      /* U-033: REQUIRED queue-identity discriminator. The backend no longer
         falls back across tables — bare numeric ids collide across the three
         merged queue tables, so every decision names its owning table. */
      sourceType: string;
    }) =>
      apiClient<AgencyReviewRequestResponse>(
        `/api/v1/agencies/${agencyId}/review-requests/${requestId}/${action}`,
        {
          method: "PATCH",
          body: JSON.stringify({ ...payload, source_type: sourceType }),
        },
      ),
    onSuccess: async (reviewRequest) => {
      /* Rule 21 action-queue discipline (Fix 2): the moment accept/decline
         fires, the item is REMOVED from the cached queue — not updated
         in place. A resolved row must never linger as an actionable
         card, even for one render, regardless of invalidation timing. */
      queryClient.setQueryData<AgencyReviewRequestResponse[]>(
        ["agencyReviewRequests", agencyId],
        (current) =>
          current?.filter((request) => request.id !== reviewRequest.id) ?? current,
      );
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["agencyReviewRequests", agencyId] }),
        queryClient.invalidateQueries({ queryKey: ["agencyAgents", agencyId] }),
        queryClient.invalidateQueries({ queryKey: ["myAgencyMemberships"] }),
        queryClient.invalidateQueries({ queryKey: ["membershipHistory"] }),
        queryClient.invalidateQueries({ queryKey: ["userProfile"] }),
      ]);
    },
  });
}

export function useAcceptAgencyReviewRequest(agencyId?: string | number | null) {
  return useAgencyReviewRequestDecision(agencyId, "accept");
}

export function useDeclineAgencyReviewRequest(agencyId?: string | number | null) {
  return useAgencyReviewRequestDecision(agencyId, "decline");
}

export function useMembershipHistory(enabled = true, agencyId?: number | null) {
  /* Per-entity scoping (U-037): when agencyId is provided, the seeker feed is
     scoped to that single agency via ?agency_id= (mirror of the agency-side
     user_id parameter on /agencies/{id}/membership-history/). Each agency group
     on the seeker History tab runs its own cursor feed — the same per-entity
     pagination pattern as the agency Membership history tab's per-member feeds. */
  return useMembershipHistoryFeed(
    (cursor) => {
      const base = "/api/v1/users/me/membership-history/";
      const params = new URLSearchParams();
      if (agencyId != null) params.set("agency_id", String(agencyId));
      if (cursor) params.set("cursor", cursor);
      const qs = params.toString();
      return qs ? `${base}?${qs}` : base;
    },
    ["membershipHistory", "me", agencyId],
    enabled,
  );
}

export function useAgencyMemberHistory(
  agencyId?: string | number | null,
  userId?: string | number | null,
  enabled = true,
) {
  return useQuery({
    queryKey: ["agencyMemberHistory", agencyId, userId],
    queryFn: () =>
      apiClient<MembershipTimelinePage | MembershipTimelineEntry[]>(
        `/api/v1/agencies/${agencyId}/member-history/${userId}/`,
      ).then(normalizeMembershipHistoryPage).then((page) => page.items),
    staleTime: 30_000,
    enabled: enabled && Boolean(agencyId) && Boolean(userId),
  });
}

export function useLeaveAgencyMembership() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      membershipId,
      reason,
    }: {
      membershipId: number;
      reason: string;
    }) =>
      apiClient<MyAgencyMembershipResponse>(
        `/api/v1/agency-memberships/${membershipId}/leave`,
        {
          method: "PATCH",
          body: JSON.stringify({ reason }),
        },
      ),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["myAgencyMemberships"] }),
        queryClient.invalidateQueries({ queryKey: ["membershipHistory"] }),
        queryClient.invalidateQueries({ queryKey: ["userProfile"] }),
      ]);
    },
  });
}

export function useAgentMembershipStatus(enabled = true) {
  return useQuery({
    queryKey: ["agentMembershipStatus"],
    queryFn: () =>
      apiClient<MyAgentMembershipStatusResponse>("/api/v1/agency-memberships/me/status"),
    staleTime: 30_000,
    enabled,
    retry: false,
  });
}

export function useMyAgencyMemberships(enabled = true) {
  return useQuery({
    queryKey: ["myAgencyMemberships"],
    queryFn: () =>
      apiClient<MyAgencyMembershipResponse[]>("/api/v1/agency-memberships/mine/"),
    staleTime: 30_000,
    enabled,
  });
}
