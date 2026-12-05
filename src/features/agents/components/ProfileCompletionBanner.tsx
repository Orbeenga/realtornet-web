"use client";

import { usePathname } from "next/navigation";
import { useAuth } from "@/features/auth/AuthContext";
import { useAgentProfileByUser } from "@/features/properties/hooks";
import { ProfileCompletionPrompt } from "./ProfileCompletionPrompt";

/* Navbar-docked profile notice lives HERE ONLY (one mount).
   Renders the shared prompt's line variant directly under the navbar on
   every (main) page while the signed-in agent's profile is incomplete.
   Same query key as the page-level consumers, so React Query serves the
   cached row — mounting here adds no fetch. The self-link hides on the
   profile page itself, mirroring the card's showProfileLink=false. */
export function ProfileCompletionBanner() {
  const { user } = useAuth();
  const pathname = usePathname();
  const agentProfileQuery = useAgentProfileByUser(
    user?.user_role === "agent" ? user?.user_id : undefined,
  );
  if (!agentProfileQuery.data || agentProfileQuery.data.profile_complete) {
    return null;
  }
  return (
    <ProfileCompletionPrompt
      profileComplete={agentProfileQuery.data.profile_complete}
      missingFields={agentProfileQuery.data.profile_missing_fields}
      showProfileLink={pathname !== "/account/profile"}
      variant="line"
    />
  );
}
