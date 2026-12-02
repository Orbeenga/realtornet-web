/**
 * Invitation-reject checks (Tier-1 invitations crossover, §7): Rejected
 * cards carry no stale prose — the ambient is the combiner output
 * (live standing plus the standing-gated suggestion), the scan
 * builder returns null for non-win rows, and the branch routes
 * through composeRecordAmbient, never inline card copy.
 *
 * Run: pnpm exec tsx src/features/agencies/components/__tests__/invitation-reject.check.ts
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { composeRecordAmbient } from "@/lib/membership-lifecycle-messages";

let failures = 0;
function assert(condition: boolean, message: string) {
  if (!condition) {
    failures += 1;
    console.error(`FAIL: ${message}`);
  } else {
    console.log(`ok: ${message}`);
  }
}

// 1. Rejected ambient is standing plus suggestion (both viewers):
// no lifecycle prose, only actions the server permits.
assert(
  composeRecordAmbient({
    scanned: null,
    standing: { kind: "none" },
    viewerIsApplicant: true,
    agencyName: "Apine Real Estate",
  })?.text ===
    "You have no membership with Apine Real Estate. You can apply to join them any time from Find an Agency.",
  "rejected seeker ambient is standing plus suggestion",
);
assert(
  composeRecordAmbient({
    scanned: null,
    standing: { kind: "known", standing: "revoked" },
    viewerIsApplicant: false,
    seekerName: "Zed",
  })?.text === "Zed is currently revoked. They can request a review.",
  "rejected agency ambient is standing plus suggestion",
);

// 2. Terminal card carries no action: the rejected-invitation branch
//    renders no Apply Again link (U-041 addendum model — the route
//    itself stays open via Find an Agency, not via the card).
const clientSource = readFileSync(
  join(process.cwd(), "src", "features", "agencies", "components", "MyJoinRequestsClient.tsx"),
  "utf8",
);
const rejectedStart = clientSource.indexOf('invitationSubTab === "rejected"');
const expiredStart = clientSource.indexOf('invitationSubTab === "expired"', rejectedStart);
assert(
  rejectedStart !== -1 && expiredStart !== -1 && expiredStart > rejectedStart,
  "rejected invitation branch bounds found",
);
const rejectedBranch = clientSource.slice(rejectedStart, expiredStart);
assert(
  !rejectedBranch.includes("Apply Again"),
  "rejected invitation card offers no Apply Again",
);
assert(
  rejectedBranch.includes("composeRecordAmbient") &&
    !rejectedBranch.includes('kind: "invitation-rejected"') &&
    !rejectedBranch.includes('kind: "member-standing"'),
  "rejected invitation card routes ambient through the combiner with no stale kinds",
);

// 3. Tier 2b shape (lead R1): invitation Rejected sections render the
//    rich tier on both sides — rows carry their reasons/messages, the
//    join Rejected shape — never the plain-text simple tier.
assert(
  rejectedBranch.includes('tier="rich"') && !rejectedBranch.includes('tier="simple"'),
  "seeker rejected sections render the rich tier only",
);
const agencySource = readFileSync(
  join(process.cwd(), "src", "features", "agencies", "components", "AgencyMembersClient.tsx"),
  "utf8",
);
const agencyRejectedStart = agencySource.indexOf('invitationSubTab === "rejected"');
const agencyExpiredStart = agencySource.indexOf('invitationSubTab === "expired"', agencyRejectedStart);
assert(
  agencyRejectedStart !== -1 && agencyExpiredStart !== -1 && agencyExpiredStart > agencyRejectedStart,
  "agency rejected invitation branch bounds found",
);
const agencyRejectedBranch = agencySource.slice(agencyRejectedStart, agencyExpiredStart);
assert(
  agencyRejectedBranch.includes('tier="rich"') && !agencyRejectedBranch.includes('tier="simple"'),
  "agency rejected sections render the rich tier only",
);
assert(
  agencyRejectedBranch.includes("composeRecordAmbient") &&
    !agencyRejectedBranch.includes('kind: "invitation-rejected"') &&
    !agencyRejectedBranch.includes('kind: "member-standing"'),
  "agency rejected card routes ambient through the combiner with no stale kinds",
);

if (failures > 0) {
  console.error(`\n${failures} assertion(s) failed`);
  process.exit(1);
}
console.log("\nAll invitation-reject checks passed.");
