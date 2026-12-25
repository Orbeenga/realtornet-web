import type { Agency } from "@/types";

/** Agency is publicly verified. Replaces the legacy `is_verified` boolean. */
export function isVerifiedAgency(agency: Agency) {
  return agency.verification_status === "verified";
}

/** Agency is unverified — verification_status is anything other than "verified". */
export function isUnverifiedAgency(agency: Agency) {
  return agency.verification_status !== "verified";
}

/**
 * Agency is operative: approved AND verified (or legacy_manual) AND not past
 * the verification grace period. When false, invite send/accept, join apply,
 * reapply, and join approve are blocked by the backend.
 */
export function isAgencyOperative(agency: Agency): boolean {
  if (agency.status !== "approved") return false;
  if (
    agency.verification_status !== "verified" &&
    agency.verification_status !== "legacy_manual"
  ) {
    return false;
  }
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
  if (
    agency.verification_status !== "verified" &&
    agency.verification_status !== "legacy_manual"
  ) {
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
