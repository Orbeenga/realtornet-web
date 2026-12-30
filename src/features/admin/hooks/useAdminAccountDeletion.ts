import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiClient } from "@/lib/api/client";
import {
  ACCOUNT_DELETION_QUEUE_PAGE_SIZE,
  type AccountDeletionQueueResponse,
  type AccountDeletionRequest,
  type AdminAccountDeletionResult,
} from "@/lib/account-deletion";

export type AccountDeletionQueueStatus = "pending" | "completed" | "all";

export function useAdminAccountDeletionRequests(
  status: AccountDeletionQueueStatus,
  page: number,
  enabled = true,
) {
  const skip = (Math.max(1, page) - 1) * ACCOUNT_DELETION_QUEUE_PAGE_SIZE;

  return useQuery({
    queryKey: ["adminAccountDeletionRequests", status, page],
    queryFn: () => {
      const params = new URLSearchParams({
        status,
        skip: String(skip),
        limit: String(ACCOUNT_DELETION_QUEUE_PAGE_SIZE),
      });
      return apiClient<AccountDeletionQueueResponse>(
        `/api/v1/admin/account-deletion-requests/?${params.toString()}`,
      );
    },
    enabled,
    staleTime: 15_000,
  });
}

export function useCreateAdminAccountDeletionRequest() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      userId,
      note,
      requesterEmail,
    }: {
      userId: number;
      note: string;
      requesterEmail?: string | null;
    }) =>
      apiClient<AccountDeletionRequest>(
        `/api/v1/admin/users/${userId}/account-deletion-requests/`,
        {
          method: "POST",
          body: JSON.stringify({
            note,
            requester_email: requesterEmail?.trim() || null,
          }),
        },
      ),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: ["adminAccountDeletionRequests"],
        }),
        queryClient.invalidateQueries({ queryKey: ["adminUsers"] }),
        queryClient.invalidateQueries({ queryKey: ["adminUsersCounts"] }),
      ]);
    },
  });
}

export function useDeleteAdminAccount() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (userId: number) =>
      apiClient<AdminAccountDeletionResult>(
        `/api/v1/admin/users/${userId}/account-deletion/`,
        {
          method: "POST",
        },
      ),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: ["adminAccountDeletionRequests"],
        }),
        queryClient.invalidateQueries({ queryKey: ["adminUsers"] }),
        queryClient.invalidateQueries({ queryKey: ["adminUsersCounts"] }),
      ]);
    },
  });
}
