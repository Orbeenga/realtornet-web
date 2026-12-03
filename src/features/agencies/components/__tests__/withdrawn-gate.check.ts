/**
 * Withdrawn feed-ready gate checks (sweep #3): machine rows drop once
 * their feed arrives, so the Withdrawn cards wait for the initial feed
 * load instead of flashing them. Source-structural, same pattern as
 * invitation-reject.check.ts: the gate reads the withdrawn batch's
 * loading state, and both Withdrawn branches render through it.
 *
 * Run: pnpm exec tsx src/features/agencies/components/__tests__/withdrawn-gate.check.ts
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

let failures = 0;
function assert(condition: boolean, message: string) {
  if (!condition) {
    failures += 1;
    console.error(`FAIL: ${message}`);
  } else {
    console.log(`ok: ${message}`);
  }
}

const agencySource = readFileSync(
  join(process.cwd(), "src", "features", "agencies", "components", "AgencyMembersClient.tsx"),
  "utf8",
);
const seekerSource = readFileSync(
  join(process.cwd(), "src", "features", "agencies", "components", "MyJoinRequestsClient.tsx"),
  "utf8",
);

// 1. The gate derives from the withdrawn batch's initial loading state
//    on both sides (background refetches never re-gate).
const gateDefinition = "withdrawnFeedsReady = withdrawnInvitationEventQueries.every((query) => !query.isLoading)";
assert(
  agencySource.includes(gateDefinition),
  "agency gate reads the withdrawn batch loading state",
);
assert(
  seekerSource.includes(gateDefinition),
  "seeker gate reads the withdrawn batch loading state",
);

// 2. Both Withdrawn branches render through the gate.
const agencyStart = agencySource.indexOf('invitationSubTab === "withdrawn"');
const agencyEnd = agencySource.indexOf('activeTab === "suspended"', agencyStart);
assert(
  agencyStart !== -1 && agencyEnd !== -1 && agencyEnd > agencyStart,
  "agency withdrawn branch bounds found",
);
const seekerStart = seekerSource.indexOf('invitationSubTab === "withdrawn"');
const seekerEnd = seekerSource.indexOf('activeTab === "memberships"', seekerStart);
assert(
  seekerStart !== -1 && seekerEnd !== -1 && seekerEnd > seekerStart,
  "seeker withdrawn branch bounds found",
);
assert(
  agencySource.slice(agencyStart, agencyEnd).includes("withdrawnFeedsReady"),
  "agency withdrawn cards wait for feed-ready",
);
assert(
  seekerSource.slice(seekerStart, seekerEnd).includes("withdrawnFeedsReady"),
  "seeker withdrawn cards wait for feed-ready",
);

// 3. Counters resolve with the cards: the withdrawn sub-tab label and
//    the broad invitations badge both wait for feed-ready (bare labels
//    until then, never a pre-resolution count), and the broad union
//    reads the visible groups so parent and child always agree.
const gatedSubLabel =
  'withdrawnFeedsReady ? `Withdrawn (${visibleWithdrawnInvitationGroups.length})` : "Withdrawn"';
assert(
  agencySource.includes(gatedSubLabel),
  "agency withdrawn sub-tab count waits for feed-ready",
);
assert(
  seekerSource.includes(gatedSubLabel),
  "seeker withdrawn sub-tab count waits for feed-ready",
);
assert(
  agencySource.includes("expiredInvitationGroups, visibleWithdrawnInvitationGroups") &&
    seekerSource.includes("expiredInvitationGroups, visibleWithdrawnInvitationGroups"),
  "broad invitations unions read the visible withdrawn groups",
);
assert(
  /invitations: withdrawnFeedsReady\s*\? countDistinctEntities/.test(agencySource),
  "agency broad invitations badge waits for feed-ready",
);
assert(
  /count: withdrawnFeedsReady\s*\? countDistinctEntities/.test(seekerSource),
  "seeker broad invitations badge waits for feed-ready",
);

// 4. Task C (U-031 tab identity): the Withdrawn badge is the literal tab
//    label on both sides — never the first row's live status (a later
//    expiry renders in the column-timeline rows, not the badge).
assert(
  agencySource.slice(agencyStart, agencyEnd).includes('applicationStatus="withdrawn"'),
  "agency withdrawn badge is the literal tab label",
);
assert(
  seekerSource.slice(seekerStart, seekerEnd).includes('applicationStatus="withdrawn"'),
  "seeker withdrawn badge is the literal tab label",
);
assert(
  !agencySource.slice(agencyStart, agencyEnd).includes("applicationStatus={group.invitations[0]?.status}") &&
    !seekerSource.slice(seekerStart, seekerEnd).includes("applicationStatus={group.invitations[0]?.status}"),
  "no withdrawn badge reads the live row status",
);

if (failures > 0) {
  console.error(`\n${failures} assertion(s) failed`);
  process.exit(1);
}
console.log("\nAll withdrawn-gate checks passed.");
