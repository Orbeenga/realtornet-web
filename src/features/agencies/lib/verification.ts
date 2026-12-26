import type { Agency } from "@/types";

/** Verification statuses the platform treats as publicly verified. The
 *  legacy manual path writes `legacy_manual`; admin verification writes
 *  `verified`. Every verification read goes through this one predicate. */
export const VERIFIED_AGENCY_STATUSES = ["verified", "legacy_manual"] as const;

export function isVerifiedAgencyStatus(status?: string | null): boolean {
  return status === "verified" || status === "legacy_manual";
}

/** Agency is publicly verified (canonical `verification_status` only). */
export function isVerifiedAgency(
  agency: Pick<Agency, "verification_status"> | null | undefined,
): boolean {
  return Boolean(agency && isVerifiedAgencyStatus(agency.verification_status));
}

/** Agency is unverified - verification_status is anything other than verified. */
export function isUnverifiedAgency(
  agency: Pick<Agency, "verification_status"> | null | undefined,
): boolean {
  return !isVerifiedAgency(agency);
}

/**
 * Agency is operative: approved AND verified (or legacy_manual) AND not past
 * the verification grace period. When false, invite send/accept, join apply,
 * reapply, and join approve are blocked by the backend.
 */
export function isAgencyOperative(agency: Agency): boolean {
  if (agency.status !== "approved") return false;
  if (!isVerifiedAgency(agency)) return false;
  if (agency.verification_expires_at != null) {
    return new Date(agency.verification_expires_at) > new Date();
  }
  return true;
}

/** Human-readable reason why an agency is not operative, or null when operative. */
export function agencyInoperativeReason(agency: Agency): string | null {
  if (agency.status !== "approved") {
    return `${agency.name} is not yet approved.`;
  }
  if (!isVerifiedAgency(agency)) {
    return `${agency.name} is not verified.`;
  }
  if (agency.verification_expires_at != null) {
    const expires = new Date(agency.verification_expires_at);
    if (expires <= new Date()) {
      return `${agency.name}'s verification has expired.`;
    }
  }
  return null;
}
