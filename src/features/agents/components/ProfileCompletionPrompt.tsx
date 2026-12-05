"use client";

import Link from "next/link";
import { StickyBanner } from "@/components";
import { PairAmbientText } from "@/features/agencies/components/MembershipHistoryList";
import {
  PROFILE_COMPLETION_HEADLINE,
  formatMissingProfileField,
} from "@/features/agents/lib/profile-completeness";

interface ProfileCompletionPromptProps {
  /** Served `profile_complete` flag — the only completeness input. */
  profileComplete: boolean;
  /** Served `profile_missing_fields` tokens, in server order. */
  missingFields: string[];
  /** Hide the self-referential link when rendered on the profile page. */
  showProfileLink?: boolean;
  /** Card (headline + checklist) or a single notification line. */
  variant?: "card" | "line";
}

/**
 * B3 profile-completion prompt + checklist (UI-007 shared primitive).
 *
 * Non-dismissible by design: no dismiss affordance exists, and the banner
 * renders whenever the served `profile_complete` flag is false.
 *
 * Mounts: the line variant has exactly one mount — the navbar-docked
 * ProfileCompletionBanner in MainLayout, visible on every (main) page.
 * The card variant is page content (the profile page's missing-fields
 * checklist) and mounts there only. Both discharge on the same signal
 * refetch. Rendering rides the canonical ambient callout (tone, icon,
 * dark recipe — no local box classes).
 */
export function ProfileCompletionPrompt({
  profileComplete,
  missingFields,
  showProfileLink = true,
  variant = "card",
}: ProfileCompletionPromptProps) {
  if (profileComplete) {
    return null;
  }

  if (variant === "line") {
    return (
      <StickyBanner>
        <PairAmbientText tone="caution" size="sm" role="status">
          <p className="text-sm">
            Your profile is not yet complete.
            {showProfileLink ? (
              <>
                {" "}
                <Link
                  href="/account/profile"
                  className="font-medium underline underline-offset-4 hover:text-amber-900 dark:hover:text-amber-100"
                >
                  Complete your profile
                </Link>
              </>
            ) : null}
          </p>
        </PairAmbientText>
      </StickyBanner>
    );
  }

  /* Card is page content (the profile page's missing-fields checklist),
     not the persistent notice — it scrolls with its page and carries no
     dock, so it can never double-stick over the navbar banner. */
  return (
    <section aria-label="Profile completion required">
      <PairAmbientText tone="caution" size="sm" title={PROFILE_COMPLETION_HEADLINE}>
        <ul className="space-y-1.5">
          {missingFields.map((field) => (
            <li key={field} className="flex items-center gap-2 text-sm">
              <span
                aria-hidden="true"
                className="inline-block h-2 w-2 shrink-0 rounded-full border border-amber-500"
              />
              <span>Missing: {formatMissingProfileField(field)}</span>
            </li>
          ))}
        </ul>
        {showProfileLink ? (
          <Link
            href="/account/profile"
            className="inline-block text-sm font-medium underline underline-offset-4 hover:text-amber-900 dark:hover:text-amber-100"
          >
            Go to your profile
          </Link>
        ) : null}
      </PairAmbientText>
    </section>
  );
}
