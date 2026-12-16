/**
 * Notification deep-link spec: every membership/invitation event_type
 * resolves to the page + tab (+ sub-tab) hosting the event, per viewer
 * side. Shared-direction types split by role (reactivation_requested is
 * "seeker asked" to an owner but "agency offered" to a seeker); listing
 * and inquiry rows keep the listing arm; unknown types without a
 * listing keep the legacy properties default.
 *
 * Run: pnpm exec tsx src/features/notifications/__tests__/notification-links.check.ts
 */
import { resolveNotificationLink } from "../hooks/useNotifications";

let failures = 0;
function assert(condition: boolean, message: string) {
  if (condition) {
    console.log(`ok: ${message}`);
  } else {
    failures += 1;
    console.error(`FAIL: ${message}`);
  }
}

const SEEKER = "/account/join-requests";
const AGENCY = "/account/agency/members";
const link = (event_type: string, viewerRole: string | null, listing_id: number | null = null) =>
  resolveNotificationLink({ event_type, listing_id }, viewerRole);

// 1. Nudge keeps the membership home for every role (gate-registry pins
//    the bell's delegation; the target itself pins here).
assert(
  link("member_nudge", "agency_owner") === SEEKER && link("member_nudge", "seeker") === SEEKER,
  "member_nudge routes to the membership home",
);

// 2. Shared-direction types split by viewer role.
assert(
  link("reactivation_requested", "agency_owner") === `${AGENCY}?tab=reviewRequests` &&
    link("reactivation_requested", "seeker") === `${SEEKER}?tab=requests&sub=expired`,
  "reactivation_requested splits queue (owner) vs expired offer (seeker)",
);
assert(
  link("invitation_reactivation_accepted", "agency_owner") ===
    `${AGENCY}?tab=invitations&sub=accepted` &&
    link("invitation_reactivation_accepted", "seeker") === `${SEEKER}?tab=invitations&sub=accepted`,
  "invitation accept lands both sides on accepted invitations",
);
assert(
  link("invitation_reactivation_declined", "agency_owner") ===
    `${AGENCY}?tab=invitations&sub=expired` &&
    link("invitation_reactivation_declined", "seeker") === `${SEEKER}?tab=invitations&sub=expired`,
  "invitation decline lands both sides on expired invitations",
);
assert(
  link("reactivation_rejected", "agency_owner") === `${AGENCY}?tab=joinRequests&sub=expired` &&
    link("reactivation_rejected", "seeker") === `${SEEKER}?tab=requests&sub=expired`,
  "reactivation rejection lands both sides on expired",
);

// 3. Single-direction types still resolve for both roles (defensive arm
//    for the unexpected side — never the properties default).
assert(
  link("reactivation_offered", "seeker") === `${SEEKER}?tab=invitations&sub=expired` &&
    link("reactivation_offered", "agency_owner") === `${AGENCY}?tab=invitations&sub=expired`,
  "invitation offer resolves on both sides",
);
assert(
  link("invitation_interest_accepted", "seeker") === `${SEEKER}?tab=invitations&sub=accepted` &&
    link("invitation_interest_declined", "seeker") === `${SEEKER}?tab=invitations&sub=withdrawn`,
  "interest outcomes land on accepted / withdrawn invitations",
);
assert(
  link("reactivation_accepted", "agency_owner") === `${AGENCY}?tab=joinRequests&sub=pending`,
  "accepted offer reactivation lands the owner on pending applications",
);
assert(
  link("join_request_reapply", "agency_owner") === `${AGENCY}?tab=joinRequests&sub=pending` &&
    link("join_request_cancelled", "agency_owner") === `${AGENCY}?tab=joinRequests&sub=cancelled`,
  "reapply lands on pending, cancel lands on cancelled",
);
assert(
  link("invitation_expired", "seeker") === `${SEEKER}?tab=invitations&sub=expired` &&
    link("join_request_expired", "seeker") === `${SEEKER}?tab=requests&sub=expired`,
  "expiry lands on the expired sub-tab",
);
assert(
  link("review_request_accepted", "agency_owner") === `${AGENCY}?tab=joinRequests&sub=approved` &&
    link("review_request_accepted", "seeker") === `${SEEKER}?tab=requests&sub=approved` &&
    link("review_request_declined", "agency_owner") === `${AGENCY}?tab=joinRequests&sub=rejected` &&
    link("review_request_declined", "seeker") === `${SEEKER}?tab=requests&sub=rejected`,
  "review decisions land on the settled approved / rejected requests tabs (resolved rows move off the queue)",
);

// 4. Listing/inquiry rows and unknowns keep legacy behavior.
assert(
  link("listing_live", "agent", 9) === "/account/properties" &&
    link("inquiry_replied", "seeker", 9) === "/account/properties",
  "listing-carrying rows route to properties",
);
assert(
  link("some_future_type", "seeker") === "/account/properties" &&
    link("some_future_type", "agency_owner") === "/account/properties",
  "unknown types without a listing keep the legacy default",
);

// 5. Non-owner roles (agent, admin, unknown) land on the seeker surface.
assert(
  link("reactivation_requested", "agent") === `${SEEKER}?tab=requests&sub=expired` &&
    link("reactivation_requested", "admin") === `${SEEKER}?tab=requests&sub=expired` &&
    link("reactivation_requested", null) === `${SEEKER}?tab=requests&sub=expired`,
  "agent/admin/unknown viewers resolve to the seeker side",
);

if (failures > 0) {
  console.error(`\n${failures} assertion(s) failed`);
  process.exit(1);
}
console.log("\nAll notification-links checks passed.");
