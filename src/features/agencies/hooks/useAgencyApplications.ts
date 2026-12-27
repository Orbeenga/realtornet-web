import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiClient } from "@/lib/api/client";
import type {
  AdminAgencyVerificationQueueItem,
  Agency,
  AgencyApplicationCreate,
  AgencyApplicationResponse,
  AgencyStatus,
  AgencyRejectRequest,
} from "@/types";

interface AgencyDecisionVariables {
  agencyId: number;
  payload: AgencyRejectRequest;
}

export function useApplyForAgency() {
  return useMutation({
    mutationFn: (payload: AgencyApplicationCreate) =>
      apiClient<AgencyApplicationResponse>("/api/v1/agencies/apply", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
  });
}

export function useAdminAgencies(
  status?: AgencyStatus,
  enabled = true,
) {
  return useQuery({
    queryKey: ["adminAgencies", status ?? "all"],
    queryFn: () => {
      const query = status
        ? `?status=${encodeURIComponent(status)}&limit=100`
        : "?limit=100";

      return apiClient<Agency[]>(`/api/v1/admin/agencies/${query}`);
    },
    staleTime: 30_000,
    enabled,
  });
}

export function useApproveAgencyApplication() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ agencyId, payload }: AgencyDecisionVariables) =>
      apiClient<Agency>(`/api/v1/admin/agencies/${agencyId}/approve`, {
        method: "PATCH",
        body: JSON.stringify(payload),
      }),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["adminAgencies"] }),
        queryClient.invalidateQueries({ queryKey: ["agencies"] }),
      ]);
    },
  });
}

export function useRejectAgencyApplication() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ agencyId, payload }: AgencyDecisionVariables) =>
      apiClient<Agency>(`/api/v1/admin/agencies/${agencyId}/reject`, {
        method: "PATCH",
        body: JSON.stringify(payload),
      }),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["adminAgencies"] }),
        queryClient.invalidateQueries({ queryKey: ["agencies"] }),
      ]);
    },
  });
}

export function useRevokeAgencyApproval() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ agencyId, payload }: AgencyDecisionVariables) =>
      apiClient<Agency>(`/api/v1/admin/agencies/${agencyId}/revoke`, {
        method: "PATCH",
        body: JSON.stringify(payload),
      }),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["adminAgencies"] }),
        queryClient.invalidateQueries({ queryKey: ["agencies"] }),
      ]);
    },
  });
}

export function useSuspendAgency() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ agencyId, payload }: AgencyDecisionVariables) =>
      apiClient<Agency>(`/api/v1/admin/agencies/${agencyId}/suspend`, {
        method: "PATCH",
        body: JSON.stringify(payload),
      }),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["adminAgencies"] }),
        queryClient.invalidateQueries({ queryKey: ["agencies"] }),
      ]);
    },
  });
}

/** Agency owner requests verification for their own agency. */
export function useRequestVerification() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (agencyId: number) =>
      apiClient<Agency>(`/api/v1/agencies/${agencyId}/request-verification/`, {
        method: "POST",
      }),
    onSuccess: async (_, agencyId) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["agency", agencyId] }),
        queryClient.invalidateQueries({ queryKey: ["agencies"] }),
      ]);
    },
  });
}

/** Admin list of agencies awaiting verification review (verification_status=needs_review). */
export function useAdminVerificationQueue(enabled = true) {
  return useQuery({
    queryKey: ["adminVerificationQueue"],
    queryFn: () =>
      apiClient<AdminAgencyVerificationQueueItem[]>(
        "/api/v1/admin/agencies/verification-queue/?limit=100",
      ),
    staleTime: 30_000,
    enabled,
  });
}

/** Admin manually verifies an agency (optional expiry timestamp). */
export function useVerifyAgency() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: number | { agencyId: number; expiresAt?: string | null }) => {
      const agencyId = typeof input === "number" ? input : input.agencyId;
      const expiresAt = typeof input === "number" ? null : input.expiresAt;
      const query = expiresAt ? `?expires_at=${encodeURIComponent(expiresAt)}` : "";
      return apiClient<Agency>(`/api/v1/agencies/${agencyId}/verify/${query}`, {
        method: "POST",
      });
    },
    onSuccess: async (_, input) => {
      const agencyId = typeof input === "number" ? input : input.agencyId;
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["agency", agencyId] }),
        queryClient.invalidateQueries({ queryKey: ["agencies"] }),
        queryClient.invalidateQueries({ queryKey: ["adminAgencies"] }),
        queryClient.invalidateQueries({ queryKey: ["adminVerificationQueue"] }),
      ]);
    },
  });
}

/** Admin marks a needs_review agency verification request as action_needed (reason required). */
export function useMarkAgencyVerificationActionNeeded() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ agencyId, payload }: AgencyDecisionVariables) =>
      apiClient<Agency>(
        `/api/v1/admin/agencies/${agencyId}/verification/action-needed/`,
        {
          method: "PATCH",
          body: JSON.stringify(payload),
        },
      ),
    onSuccess: async (_, { agencyId }) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["agency", agencyId] }),
        queryClient.invalidateQueries({ queryKey: ["agencies"] }),
        queryClient.invalidateQueries({ queryKey: ["adminAgencies"] }),
        queryClient.invalidateQueries({ queryKey: ["adminVerificationQueue"] }),
      ]);
    },
  });
}
