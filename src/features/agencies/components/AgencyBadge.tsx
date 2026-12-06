"use client";

import Link from "next/link";

/* Agency badge pill lives HERE ONLY (canonical component, UI-007). One
   visual for an affiliated-agency link everywhere it appears (directory
   cards, profile hero agency lists). Spacing stays with callers. */
export function AgencyBadge({
  agencyId,
  name,
  className,
}: {
  agencyId: number;
  name: string;
  className?: string;
}) {
  return (
    <Link
      href={`/agencies/${agencyId}`}
      prefetch={false}
      className={`inline-flex rounded-full bg-emerald-50 px-3 py-1 text-sm font-semibold text-emerald-800 transition hover:bg-emerald-100 dark:bg-emerald-950 dark:text-emerald-200 dark:hover:bg-emerald-900${className ? ` ${className}` : ""}`}
    >
      {name}
    </Link>
  );
}
