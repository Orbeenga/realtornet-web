"use client";

import Link from "next/link";
import type { MouseEvent, ReactNode } from "react";
import { useAuth } from "@/features/auth/AuthContext";
import {
  emptyGate1Context,
  resolveActionSpec,
  runGate1Checks,
} from "@/lib/gate-registry";
import { notify } from "@/lib/toast";

/* Homepage entry to /agencies/apply with a click-time role gate (item h
   reduced scope). Logged-in admins and owners toast here instead of
   filling a form the submit gate would refuse; everyone else —
   including logged-out visitors and still-loading sessions — navigates
   untouched, so the public funnel stays open. Copy derives from the
   registry spec (never hardcoded); this is fail-fast UX only, the
   server stays authoritative. */
export function AgencyApplyEntryLink({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  const { user } = useAuth();
  const onClick = (event: MouseEvent<HTMLAnchorElement>) => {
    const block = runGate1Checks(resolveActionSpec("agency_application"), {
      ...emptyGate1Context(user?.user_id ?? null, true),
      actorRole: user?.user_role ?? null,
    });
    if (block !== null) {
      event.preventDefault();
      notify.error(block);
    }
  };
  return (
    <Link href="/agencies/apply" className={className} onClick={onClick}>
      {children}
    </Link>
  );
}
