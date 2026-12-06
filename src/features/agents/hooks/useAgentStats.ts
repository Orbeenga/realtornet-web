import { useQuery } from "@tanstack/react-query";
import { apiClient } from "@/lib/api/client";

export interface AgentStats {
  total_listings?: number | null;
  listing_count?: number | null;
  active_listings?: number | null;
  average_rating?: number | null;
  avg_rating?: number | null;
  inquiry_count?: number | null;
  total_inquiries?: number | null;
  review_count?: number | null;
  /* Inquiry response rate as a percentage (0-100), same scale as the
     personal AgentStatsResponse.response_rate. Served by the public
     stats endpoint once the backend exposes it; absent until then. */
  response_rate?: number | null;
  [key: string]: unknown;
}

export function useAgentStats(agentId?: string | number | null) {
  return useQuery({
    queryKey: ["agentStats", agentId],
    queryFn: () =>
      apiClient<AgentStats>(`/api/v1/agent-profiles/${agentId}/stats`, {
        authMode: "omit",
      }),
    enabled: Boolean(agentId),
    staleTime: 60_000,
  });
}
