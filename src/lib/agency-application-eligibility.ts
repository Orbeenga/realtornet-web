/* Shared agency-application eligibility composer (single source of truth for
   both Gate-1 refusal strings in gate-registry.ts and the grouped pre-block UI
   in AgencyApplyForm.tsx). Mirrors backend active/suspended blocking while
   ignoring blocked, revoked, left, inactive (ended-after-unblock), and absent
   rows. Always keeps active and suspended groups separate — never combines
   them into ambiguous copy or lets active hide suspended. */

export const AGENCY_APPLICATION_ADMIN_REFUSAL = "Admins cannot apply for an agency.";
export const AGENCY_APPLICATION_OWNER_REFUSAL =
  "Current agency ownership is active on the platform. Resolve your existing agency ownership before applying for another agency.";

export type BlockingMembershipStanding = "active" | "suspended";

export interface EligibilityMembershipRow {
  membership_id?: number | null;
  agency_id?: number | null;
  agency_name?: string | null;
  status?: string | null;
}

export interface EligibilityMembershipGroup<T extends EligibilityMembershipRow = EligibilityMembershipRow> {
  standing: BlockingMembershipStanding;
  standingLabel: "Active membership" | "Suspended membership";
  statusLabel: "Active" | "Suspended";
  subTab: BlockingMembershipStanding;
  message: string;
  memberships: T[];
}

const STANDING_META: Record<
  BlockingMembershipStanding,
  {
    standingLabel: "Active membership" | "Suspended membership";
    statusLabel: "Active" | "Suspended";
    subTab: BlockingMembershipStanding;
  }
> = {
  active: {
    standingLabel: "Active membership",
    statusLabel: "Active",
    subTab: "active",
  },
  suspended: {
    standingLabel: "Suspended membership",
    statusLabel: "Suspended",
    subTab: "suspended",
  },
};

/** Join agency names using English list grammar: "A", "A and B", "A, B and C". */
export function formatAgencyNameList(rawNames: Array<string | null | undefined>): string {
  const names = rawNames.map((name) => name?.trim() ?? "").filter(Boolean);
  if (names.length === 0) return "the agency";
  if (names.length === 1) return names[0];
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

export function composeStandingBlockMessage(
  standing: BlockingMembershipStanding,
  rawNames: Array<string | null | undefined>,
): string {
  const names = rawNames.map((name) => name?.trim() ?? "").filter(Boolean);
  const isPlural = names.length > 1;
  const formatted = formatAgencyNameList(names);

  if (isPlural) {
    return `Your account has ${standing} memberships with ${formatted}. Resolve your ${standing} memberships with these agencies before submitting a new agency application.`;
  }

  return `Your account has ${standing === "active" ? "an" : "a"} ${standing} membership with ${formatted}. Resolve your ${standing} membership with this agency before submitting a new agency application.`;
}

/** Group current blocking memberships by standing (active, then suspended).
    Ignores blocked, revoked, left, inactive, and absent rows. */
export function groupBlockingAgencyMemberships<T extends EligibilityMembershipRow>(
  memberships: T[] | null | undefined,
): EligibilityMembershipGroup<T>[] {
  const list = memberships ?? [];
  const groups: EligibilityMembershipGroup<T>[] = [];

  for (const standing of ["active", "suspended"] as const) {
    const matching = list.filter((membership) => membership.status === standing);
    if (matching.length === 0) continue;
    const meta = STANDING_META[standing];
    groups.push({
      standing,
      ...meta,
      message: composeStandingBlockMessage(
        standing,
        matching.map((membership) => membership.agency_name),
      ),
      memberships: matching,
    });
  }

  return groups;
}

/** Compose Gate-1 toast/detail message covering every blocking standing group.
    Returns two distinct complete sentences when both active and suspended exist. */
export function composeAgencyApplicationMembershipBlock(
  memberships: EligibilityMembershipRow[] | null | undefined,
): string | null {
  const groups = groupBlockingAgencyMemberships(memberships);
  if (groups.length === 0) return null;
  return groups.map((group) => group.message).join(" ");
}
