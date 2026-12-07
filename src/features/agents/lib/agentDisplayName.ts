import type { Agent, UserProfile } from "@/types";

/* Agent display name lives HERE ONLY (one fallback chain). The
   server-resolved display_name is authoritative when served, then the
   person's names, then the company name, then the listing fallback.
   Consumed by the profile hero, the listings title, and structured
   data — one name everywhere on the public profile. */
export function resolveAgentDisplayName(
  agent: Pick<Agent, "display_name" | "company_name">,
  user?: UserProfile | null,
): string {
  return (
    agent.display_name?.trim() ||
    [user?.first_name, user?.last_name].filter(Boolean).join(" ").trim() ||
    agent.company_name ||
    "Listing agent"
  );
}
