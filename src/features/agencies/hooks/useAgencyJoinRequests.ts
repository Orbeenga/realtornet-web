import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiClient } from "@/lib/api/client";
import type {
  AgencyInvitationAcceptRequest,
  AgencyInvitationReactivationRejectRequest,
  AgencyInvitationRejectRequest,
  AgencyInviteCreate,
  AgencyInviteAcceptRequest,
  AgencyInviteAcceptResponse,
  AgencyInvitationResponse,
  AgencyInviteResponse,
  AgencyJoinRequestApproveRequest,
  AgencyJoinRequestCreate,
  AgencyJoinRequestRejectRequest,
  AgencyJoinRequestResponse,
  MyAgencyJoinRequestResponse,
} from "@/types";

export function useCreateAgencyJoinRequest(agencyId: string | number) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: AgencyJoinRequestCreate) =>
      apiClient<AgencyJoinRequestResponse>(
        `/api/v1/agencies/${agencyId}/join-request`,
        {
          method: "POST",
          body: JSON.stringify(payload),
        },
      ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["myAgencyJoinRequests"] });
    },
  });
}

export function useAgencyJoinRequests(
  agencyId?: string | number | null,
  enabled = true,
) {
  return useQuery({
    queryKey: ["agencyJoinRequests", agencyId, "all"],
    queryFn: () =>
      apiClient<AgencyJoinRequestResponse[]>(
        `/api/v1/agencies/${agencyId}/join-requests/?status=all&limit=100`,
      ),
    staleTime: 60_000,
    enabled: enabled && Boolean(agencyId),
  });
}

export function useApproveAgencyJoinRequest(agencyId?: string | number | null) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ requestId, note }: { requestId: number; note?: string | null }) => {
      const trimmed = note?.trim() || null;
      const body: AgencyJoinRequestApproveRequest | undefined =
        trimmed ? { reason: trimmed } : undefined;
      return apiClient<AgencyJoinRequestResponse>(
        `/api/v1/agencies/${agencyId}/join-requests/${requestId}/approve`,
        body ? { method: "PATCH", body: JSON.stringify(body) } : { method: "PATCH" },
      );
    },
    onSuccess: async (_data, variables) => {
      const requestId = variables.requestId;
      queryClient.setQueryData<AgencyJoinRequestResponse[]>(
        ["agencyJoinRequests", agencyId, "all"],
        (current) =>
          current?.map((request) =>
            request.join_request_id === requestId
              ? { ...request, ..._data }
              : request,
          ) ?? current,
      );
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["agencyAgents", agencyId] }),
        queryClient.invalidateQueries({ queryKey: ["myAgencyJoinRequests"] }),
      ]);
    },
  });
}

export function useRejectAgencyJoinRequest(agencyId?: string | number | null) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      requestId,
      payload,
    }: {
      requestId: number;
      payload: AgencyJoinRequestRejectRequest;
    }) =>
      apiClient<AgencyJoinRequestResponse>(
        `/api/v1/agencies/${agencyId}/join-requests/${requestId}/reject`,
        {
          method: "PATCH",
          body: JSON.stringify(payload),
        },
      ),
    onSuccess: async (_data, variables) => {
      queryClient.setQueryData<AgencyJoinRequestResponse[]>(
        ["agencyJoinRequests", agencyId, "all"],
        (current) =>
          current?.map((request) =>
            request.join_request_id === variables.requestId
              ? {
                  ...request,
                  ..._data,
                }
              : request,
          ) ?? current,
      );
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["agencyJoinRequests", agencyId, "all"] }),
        queryClient.invalidateQueries({ queryKey: ["myAgencyJoinRequests"] }),
      ]);
    },
  });
}

export function useInviteAgencyAgent(agencyId?: string | number | null) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: AgencyInviteCreate) =>
      apiClient<AgencyInviteResponse>(`/api/v1/agencies/${agencyId}/invite`, {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["agencyInvitations", agencyId] });
    },
  });
}

export function useAcceptAgencyInvite() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: AgencyInviteAcceptRequest) =>
      apiClient<AgencyInviteAcceptResponse>("/api/v1/agencies/accept-invite", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["userProfile"] }),
        queryClient.invalidateQueries({ queryKey: ["agentProfileByUser"] }),
      ]);
    },
  });
}

export function useCancelAgencyJoinRequest() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      requestId,
      reason,
    }: {
      requestId: number;
      reason?: string | null;
    }) => {
      const payload =
        reason != null && reason !== "" ? { reason } : undefined;
      return apiClient<AgencyJoinRequestResponse>(
        `/api/v1/join-requests/${requestId}/cancel/`,
        payload ? { method: "PATCH", body: JSON.stringify(payload) } : { method: "PATCH" },
      );
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["myAgencyJoinRequests"] });
    },
  });
}

export function useMyAgencyJoinRequests(enabled = true) {
  return useQuery({
    queryKey: ["myAgencyJoinRequests"],
    queryFn: () =>
      apiClient<MyAgencyJoinRequestResponse[]>("/api/v1/join-requests/mine/"),
    staleTime: 60_000,
    enabled,
  });
}

export function useAgencyInvitations(
  agencyId?: string | number | null,
  enabled = true,
) {
  return useQuery({
    queryKey: ["agencyInvitations", agencyId],
    queryFn: () =>
      apiClient<AgencyInvitationResponse[]>(
        `/api/v1/agencies/${agencyId}/invitations/?limit=100`,
      ),
    staleTime: 60_000,
    enabled: enabled && Boolean(agencyId),
  });
}

export function useMyAgencyInvitations(enabled = true) {
  return useQuery({
    queryKey: ["myAgencyInvitations"],
    queryFn: () =>
      apiClient<AgencyInvitationResponse[]>("/api/v1/agency-invitations/mine/?status=all"),
    staleTime: 60_000,
    enabled,
  });
}

export function useAcceptAgencyInvitation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      invitationId,
      message,
    }: {
      invitationId: number;
      message?: string | null;
    }) => {
      const payload: AgencyInvitationAcceptRequest | undefined =
        message != null && message !== "" ? { message } : undefined;
      return apiClient<AgencyInviteAcceptResponse>(
        `/api/v1/agency-invitations/${invitationId}/accept/`,
        payload ? { method: "PATCH", body: JSON.stringify(payload) } : { method: "PATCH" },
      );
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["myAgencyInvitations"] }),
        queryClient.invalidateQueries({ queryKey: ["myAgencyMemberships"] }),
        queryClient.invalidateQueries({ queryKey: ["userProfile"] }),
        queryClient.invalidateQueries({ queryKey: ["agentProfileByUser"] }),
      ]);
    },
  });
}

export function useRejectAgencyInvitation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      invitationId,
      message,
    }: {
      invitationId: number;
      message?: string | null;
    }) => {
      const payload: AgencyInvitationRejectRequest | undefined =
        message != null && message !== "" ? { message } : undefined;
      return apiClient<AgencyInvitationResponse>(
        `/api/v1/agency-invitations/${invitationId}/reject/`,
        payload ? { method: "PATCH", body: JSON.stringify(payload) } : { method: "PATCH" },
      );
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["myAgencyInvitations"] });
    },
  });
}

export function useAcceptInvitationReactivation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      invitationId,
      message,
    }: {
      invitationId: number;
      message?: string | null;
    }) => {
      const payload: AgencyInvitationAcceptRequest | undefined =
        message != null && message !== "" ? { message } : undefined;
      return apiClient<AgencyInviteAcceptResponse>(
        `/api/v1/agency-invitations/${invitationId}/accept-reactivation/`,
        payload ? { method: "PATCH", body: JSON.stringify(payload) } : { method: "PATCH" },
      );
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["myAgencyInvitations"] }),
        queryClient.invalidateQueries({ queryKey: ["myAgencyMemberships"] }),
        queryClient.invalidateQueries({ queryKey: ["userProfile"] }),
        queryClient.invalidateQueries({ queryKey: ["agentProfileByUser"] }),
      ]);
    },
  });
}

export function useRejectInvitationReactivation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      invitationId,
      reason,
    }: {
      invitationId: number;
      reason: string;
    }) => {
      const trimmed = reason.trim();
      const payload: AgencyInvitationReactivationRejectRequest | undefined =
        trimmed !== "" ? { reason: trimmed } : undefined;
      return apiClient<AgencyInvitationResponse>(
        `/api/v1/agency-invitations/${invitationId}/reject-reactivation/`,
        payload ? { method: "PATCH", body: JSON.stringify(payload) } : { method: "PATCH" },
      );
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["myAgencyInvitations"] });
    },
  });
}

export function useWithdrawAgencyInvitation(agencyId?: string | number | null) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (invitationId: number) =>
      apiClient<AgencyInvitationResponse>(
        `/api/v1/agencies/${agencyId}/invitations/${invitationId}/withdraw`,
        { method: "PATCH" },
      ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["agencyInvitations", agencyId] });
    },
  });
}

export function useRequestInvitationReactivation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (invitationId: number) =>
      apiClient<AgencyInvitationResponse>(
        `/api/v1/agency-invitations/${invitationId}/request-reactivation/`,
        { method: "POST" },
      ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["myAgencyInvitations"] });
    },
  });
}

export function useReactivateInvitation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (invitationId: number) =>
      apiClient<AgencyInvitationResponse>(
        `/api/v1/agency-invitations/${invitationId}/reactivate/`,
        { method: "PATCH" },
      ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["agencyInvitations"] });
    },
  });
}

export function useRequestJoinRequestReactivation(agencyId?: string | number | null) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ requestId, message }: { requestId: number; message?: string | null }) =>
      apiClient<AgencyJoinRequestResponse>(
        `/api/v1/agencies/${agencyId}/join-requests/${requestId}/request-reactivation/`,
        {
          method: "PATCH",
          body: JSON.stringify({ message: message?.trim() || null }),
        },
      ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["agencyJoinRequests", agencyId, "all"] });
      // The new request lands in Review Requests — refresh the queue too,
      // mirroring the reject hook below.
      await queryClient.invalidateQueries({ queryKey: ["agencyReviewRequests", agencyId] });
    },
  });
}

export function useAcceptJoinRequestReactivation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (requestId: number) =>
      apiClient<AgencyJoinRequestResponse>(
        `/api/v1/join-requests/${requestId}/accept-reactivation/`,
        { method: "PATCH" },
      ),
    onSuccess: async () => {
      // Path-1 settlement: accept creates membership + role at once, so
      // mirror the invitation-accept invalidation set (never just the
      // requests — the row leaves Pending for Approved and the member
      // surfaces must refresh).
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["myAgencyJoinRequests"] }),
        queryClient.invalidateQueries({ queryKey: ["myAgencyMemberships"] }),
        queryClient.invalidateQueries({ queryKey: ["userProfile"] }),
        queryClient.invalidateQueries({ queryKey: ["agentProfileByUser"] }),
      ]);
    },
  });
}

export function useRejectJoinRequestReactivation(agencyId?: string | number | null) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      requestId,
      reason,
    }: {
      requestId: number;
      reason?: string | null;
    }) => {
      const trimmed = reason?.trim() || undefined;
      const payload = trimmed !== undefined ? { reason: trimmed } : undefined;
      return apiClient<AgencyJoinRequestResponse>(
        `/api/v1/join-requests/${requestId}/reject-reactivation/`,
        payload ? { method: "PATCH", body: JSON.stringify(payload) } : { method: "PATCH" },
      );
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["myAgencyJoinRequests"] });
      /* DEF-U-AGENCY-REJECT-CTA-001: agency-side caches must refresh after a
         reactivation rejection so the Expired/queue surfaces re-render. */
      if (agencyId != null) {
        await queryClient.invalidateQueries({ queryKey: ["agencyJoinRequests", agencyId, "all"] });
        await queryClient.invalidateQueries({ queryKey: ["agencyReviewRequests", agencyId] });
        await queryClient.invalidateQueries({ queryKey: ["agencyMembershipHistories", agencyId] });
      }
    },
  });
}

export function useRequestJoinRequestReactivationAsApplicant() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ requestId, message }: { requestId: number; message?: string | null }) =>
      apiClient<MyAgencyJoinRequestResponse>(
        `/api/v1/join-requests/${requestId}/request-reactivation/`,
        {
          method: "PATCH",
          body: JSON.stringify({ message: message?.trim() || null }),
        },
      ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["myAgencyJoinRequests"] });
    },
  });
}

export function useReapplyAgencyJoinRequest() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      agencyId,
      message,
    }: {
      agencyId: number;
      message?: string | null;
    }) =>
      apiClient<AgencyJoinRequestResponse>(
        `/api/v1/agencies/${agencyId}/join-requests/reapply/`,
        {
          method: "POST",
          body: JSON.stringify({
            reapplication_message: message || null,
          }),
        },
      ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["myAgencyJoinRequests"] });
    },
  });
}
