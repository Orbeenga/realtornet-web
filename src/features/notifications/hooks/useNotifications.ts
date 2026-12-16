"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiClient } from "@/lib/api/client";

export interface NotificationItem {
  notification_id: number;
  user_id: number;
  event_type: string;
  listing_id: number | null;
  body_text: string;
  is_read: boolean;
  created_at: string;
}

interface UnreadCountResponse {
  count: number;
}

export function useUnreadCount(enabled = true) {
  return useQuery({
    queryKey: ["notifications", "unreadCount"],
    queryFn: async () => {
      const data = await apiClient<UnreadCountResponse>(
        "/api/v1/notifications/unread-count",
      );
      return data.count;
    },
    enabled,
    refetchInterval: 60_000,
  });
}

export function useNotificationList(enabled = true) {
  return useQuery({
    queryKey: ["notifications", "list"],
    queryFn: async () => {
      return apiClient<NotificationItem[]>("/api/v1/notifications/", {
        method: "GET",
      });
    },
    enabled,
  });
}

export function useMarkNotificationRead() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (notificationId: number) => {
      return apiClient<NotificationItem>(
        `/api/v1/notifications/${notificationId}/read`,
        { method: "PATCH" },
      );
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["notifications"] }),
      ]);
    },
  });
}

export function useMarkAllNotificationsRead() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async () => {
      return apiClient<{ updated: number }>(
        "/api/v1/notifications/read-all",
        { method: "PATCH" },
      );
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["notifications"] }),
      ]);
    },
  });
}

function timeAgo(dateString: string): string {
  const now = Date.now();
  const then = new Date(dateString).getTime();
  const diffMs = now - then;

  if (diffMs < 0) return "just now";

  const seconds = Math.floor(diffMs / 1000);
  if (seconds < 60) return `${seconds}s ago`;

  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;

  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;

  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;

  const months = Math.floor(days / 30);
  return `${months}mo ago`;
}

export { timeAgo };

/* Notification deep-link resolution lives HERE ONLY (one table). Every
   membership/invitation event_type maps to the page + tab (+ sub-tab)
   hosting the event, per viewer side: several types are shared across
   directions (e.g. reactivation_requested means "seeker asked" to an
   owner but "agency offered" to a seeker), so the viewer role picks the
   side — agency owners land on the agency surface, everyone else on
   the seeker surface. Listing/inquiry rows keep the listing arm;
   unknown types without a listing keep the legacy properties default
   (status quo — never invent a membership route for an unknown type).
   The ?tab=/&sub= params are consumed by the clients' mount deep-link
   readers (invalid values fall back to defaults there). */
const SEEKER_HOME = "/account/join-requests";
const AGENCY_HOME = "/account/agency/members";

const MEMBERSHIP_NOTIFICATION_LINKS: Record<string, { owner: string; seeker: string }> = {
  member_nudge: { owner: SEEKER_HOME, seeker: SEEKER_HOME },
  reactivation_requested: {
    owner: `${AGENCY_HOME}?tab=reviewRequests`,
    seeker: `${SEEKER_HOME}?tab=requests&sub=expired`,
  },
  reactivation_offered: {
    owner: `${AGENCY_HOME}?tab=invitations&sub=expired`,
    seeker: `${SEEKER_HOME}?tab=invitations&sub=expired`,
  },
  invitation_reactivation_accepted: {
    owner: `${AGENCY_HOME}?tab=invitations&sub=accepted`,
    seeker: `${SEEKER_HOME}?tab=invitations&sub=accepted`,
  },
  invitation_reactivation_declined: {
    owner: `${AGENCY_HOME}?tab=invitations&sub=expired`,
    seeker: `${SEEKER_HOME}?tab=invitations&sub=expired`,
  },
  invitation_interest_accepted: {
    owner: `${AGENCY_HOME}?tab=invitations&sub=accepted`,
    seeker: `${SEEKER_HOME}?tab=invitations&sub=accepted`,
  },
  invitation_interest_declined: {
    owner: `${AGENCY_HOME}?tab=invitations&sub=withdrawn`,
    seeker: `${SEEKER_HOME}?tab=invitations&sub=withdrawn`,
  },
  reactivation_accepted: {
    owner: `${AGENCY_HOME}?tab=joinRequests&sub=pending`,
    seeker: `${SEEKER_HOME}?tab=requests&sub=pending`,
  },
  reactivation_rejected: {
    owner: `${AGENCY_HOME}?tab=joinRequests&sub=expired`,
    seeker: `${SEEKER_HOME}?tab=requests&sub=expired`,
  },
  join_request_reapply: {
    owner: `${AGENCY_HOME}?tab=joinRequests&sub=pending`,
    seeker: `${SEEKER_HOME}?tab=requests&sub=pending`,
  },
  join_request_cancelled: {
    owner: `${AGENCY_HOME}?tab=joinRequests&sub=cancelled`,
    seeker: `${SEEKER_HOME}?tab=requests&sub=cancelled`,
  },
  invitation_expired: {
    owner: `${AGENCY_HOME}?tab=invitations&sub=expired`,
    seeker: `${SEEKER_HOME}?tab=invitations&sub=expired`,
  },
  join_request_expired: {
    owner: `${AGENCY_HOME}?tab=joinRequests&sub=expired`,
    seeker: `${SEEKER_HOME}?tab=requests&sub=expired`,
  },
  review_request_accepted: {
    owner: `${AGENCY_HOME}?tab=joinRequests&sub=approved`,
    seeker: `${SEEKER_HOME}?tab=requests&sub=approved`,
  },
  review_request_declined: {
    owner: `${AGENCY_HOME}?tab=joinRequests&sub=rejected`,
    seeker: `${SEEKER_HOME}?tab=requests&sub=rejected`,
  },
};

export function resolveNotificationLink(
  item: Pick<NotificationItem, "event_type" | "listing_id">,
  viewerRole: string | null | undefined,
): string {
  const row = MEMBERSHIP_NOTIFICATION_LINKS[item.event_type];
  if (row !== undefined) {
    return viewerRole === "agency_owner" ? row.owner : row.seeker;
  }
  if (item.listing_id) {
    return `/account/properties`;
  }
  return "/account/properties";
}
