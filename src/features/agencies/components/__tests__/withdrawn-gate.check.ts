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

if (failures > 0) {
  console.error(`\n${failures} assertion(s) failed`);
  process.exit(1);
}
console.log("\nAll withdrawn-gate checks passed.");
