import { useQuery } from "@tanstack/react-query";
import { apiClient } from "@/lib/api/client";
import type { AgentPublicStatsResponse } from "@/types";

export interface AgentStats extends AgentPublicStatsResponse {
  /* Cross-version tolerance for alternate key spellings the endpoint has
     served over time (current contract keys come from the generated
     schema above — never extend this list for new keys). */
  total_listings?: number | null;
  listing_count?: number | null;
  active_listings?: number | null;
  avg_rating?: number | null;
  inquiry_count?: number | null;
  total_inquiries?: number | null;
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
