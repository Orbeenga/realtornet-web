/**
 * Invitation-history roster spec: invitation-only pairs (never applied,
 * never members) get History groups on both sides via the shared
 * selector — keyed by invited_user_id on the agency side, by agency_id
 * on the seeker side. Only pairs with verifiable audit markers are
 * selected (withdraw/accept/interest/reactivation columns); email-only
 * invitees and bare lifecycle rows stay on their lifecycle tabs so no
 * empty group can render. The four events themselves ride the existing
 * per-entity feeds (backend-written audits) — this spec pins the
 * roster inclusion, the member keys driving those feeds, and both
 * clients' wiring to the single selector.
 *
 * Run: pnpm exec tsx src/features/agencies/components/__tests__/invitation-history-roster.check.ts
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  invitationHasHistoryEvents,
  selectInvitationHistoryExtras,
  type InvitationHistoryRef,
} from "../membershipHistory";

let failures = 0;
function assert(condition: boolean, message: string) {
  if (condition) {
    console.log(`ok: ${message}`);
  } else {
    failures += 1;
    console.error(`FAIL: ${message}`);
  }
}

const T = "2026-11-05T10:00:00Z";
// Saater shape: invited, withdrawn, interest expressed, interest
// expired, agency offered reactivation — no application, no membership.
const saater: InvitationHistoryRef = {
  agency_id: 1,
  agency_name: "Apine Real Estate",
  invited_user_id: 7,
  invitee_display_name: "Saater Apine",
  email: "asapmoses1@gmail.com",
  withdrawn_at: T,
  interest_expressed_at: T,
  reactivation_requested_at: T,
};

// 1. Marker matrix: each verified audit writer selects; bare rows and
//    email-only invitees never do.
assert(invitationHasHistoryEvents(saater), "withdrawn+interest+offered invitee is selected");
assert(
  invitationHasHistoryEvents({ agency_id: 1, invited_user_id: 7, withdrawn_at: T }) &&
    invitationHasHistoryEvents({ agency_id: 1, invited_user_id: 7, accepted_at: T }) &&
    invitationHasHistoryEvents({ agency_id: 1, invited_user_id: 7, interest_expressed_at: T }) &&
    invitationHasHistoryEvents({ agency_id: 1, invited_user_id: 7, reactivation_requested_at: T }) &&
    invitationHasHistoryEvents({ agency_id: 1, invited_user_id: 7, reactivated_at: T }),
  "each verified marker selects on its own",
);
assert(
  !invitationHasHistoryEvents({ agency_id: 1, invited_user_id: 7 }) &&
    !invitationHasHistoryEvents({ agency_id: 1, invited_user_id: null, withdrawn_at: T }) &&
    !invitationHasHistoryEvents({ agency_id: 1, withdrawn_at: T }),
  "bare rows and email-only invitees are excluded even with markers",
);

// 2. Agency keying: by invited_user_id; present members and duplicate
//    pairs collapse to one extra carrying the feed key.
const agencyExtras = selectInvitationHistoryExtras(
  [saater, { ...saater, withdrawn_at: null }],
  (invitation) => invitation.invited_user_id,
  (userId) => userId === 9,
);
assert(
  agencyExtras.length === 1 && agencyExtras[0]?.invited_user_id === 7,
  "agency side selects one extra per missing invitee",
);
assert(
  selectInvitationHistoryExtras([saater], (invitation) => invitation.invited_user_id, () => true).length ===
    0,
  "agency side skips invitees already in roster or applicants",
);

// 3. Seeker keying: by agency_id; member agencies collapse.
const seekerExtras = selectInvitationHistoryExtras(
  [saater],
  (invitation) => invitation.agency_id,
  (agencyId) => agencyId === 2,
);
assert(
  seekerExtras.length === 1 && seekerExtras[0]?.agency_id === 1,
  "seeker side selects one extra per missing agency",
);
assert(
  selectInvitationHistoryExtras([saater], (invitation) => invitation.agency_id, () => true).length === 0,
  "seeker side skips agencies already grouped by membership",
);

// 4. Wiring: both clients consume the single selector (no second copy),
//    and the extras carry the per-entity feed keys.
const agencySource = readFileSync(
  join(process.cwd(), "src", "features", "agencies", "components", "AgencyMembersClient.tsx"),
  "utf8",
);
const seekerSource = readFileSync(
  join(process.cwd(), "src", "features", "agencies", "components", "MyJoinRequestsClient.tsx"),
  "utf8",
);
assert(
  agencySource.indexOf("for (const invitation of selectInvitationHistoryExtras(") !== -1 &&
    agencySource.indexOf("(item) => item.invited_user_id") >
      agencySource.indexOf("for (const invitation of selectInvitationHistoryExtras("),
  "agency roster keys extras by invited_user_id",
);
assert(
  seekerSource.indexOf("const invitationAgencyExtras = selectInvitationHistoryExtras(") !== -1 &&
    seekerSource.indexOf("(invitation) => invitation.agency_id") >
      seekerSource.indexOf("const invitationAgencyExtras = selectInvitationHistoryExtras("),
  "seeker roster keys extras by agency_id",
);

if (failures > 0) {
  console.error(`\n${failures} assertion(s) failed`);
  process.exit(1);
}
console.log("\nAll invitation-history-roster checks passed.");
