/**
 * Label-scope checks: parent-tab timelines declare their ambient lifecycle
 * scope (join tabs "application", invitation tabs "invitation") so shared
 * reactivation rows render bare there, while History and other mixed
 * surfaces omit it and render artifact-qualified rows. Source-structural,
 * same pattern as invitation-reject.check.ts and expired-shape.check.ts.
 *
 * Run: pnpm exec tsx src/features/agencies/components/__tests__/label-scope.check.ts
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

interface Branch {
  name: string;
  text: string;
  scope: "application" | "invitation";
}

function slice(source: string, startMarker: string, endMarker: string): string {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start);
  return start === -1 || end === -1 ? "" : source.slice(start, end);
}

// 1. Branch bounds for the four checked tabs, both sides: join Approved
//    and Expired, invitation Accepted and Expired.
const agencyJoinApproved = slice(agencySource, 'requestSubTab === "approved"', 'requestSubTab === "rejected"');
const agencyJoinExpiredStart = agencySource.indexOf('requestSubTab === "expired"');
const agencyJoinExpiredCta = agencySource.indexOf("Reactivate Application", agencyJoinExpiredStart);
const agencyInvAccepted = slice(agencySource, 'invitationSubTab === "accepted"', 'invitationSubTab === "rejected"');
const agencyInvExpired = slice(agencySource, 'invitationSubTab === "expired"', 'invitationSubTab === "withdrawn"');
const seekerJoinApproved = slice(seekerSource, 'requestSubTab === "approved"', 'requestSubTab === "rejected"');
const seekerJoinExpiredStart = seekerSource.indexOf('requestSubTab === "expired"');
const seekerJoinExpiredCta = seekerSource.indexOf("Accept Reactivation", seekerJoinExpiredStart);
const seekerInvAccepted = slice(seekerSource, 'invitationSubTab === "accepted"', 'invitationSubTab === "rejected"');
const seekerInvExpired = slice(seekerSource, 'invitationSubTab === "expired"', 'invitationSubTab === "withdrawn"');
assert(
  agencyJoinApproved !== "" &&
    agencyJoinExpiredStart !== -1 && agencyJoinExpiredCta !== -1 &&
    agencyInvAccepted !== "" && agencyInvExpired !== "" &&
    seekerJoinApproved !== "" &&
    seekerJoinExpiredStart !== -1 && seekerJoinExpiredCta !== -1 &&
    seekerInvAccepted !== "" && seekerInvExpired !== "",
  "label-scope branch bounds found on all four checked tabs, both sides",
);

const branches: Branch[] = [
  { name: "agency join Approved", text: agencyJoinApproved, scope: "application" },
  {
    name: "agency join Expired",
    text: agencySource.slice(agencyJoinExpiredStart, agencyJoinExpiredCta + "Reactivate Application".length),
    scope: "application",
  },
  { name: "agency invitation Accepted", text: agencyInvAccepted, scope: "invitation" },
  { name: "agency invitation Expired", text: agencyInvExpired, scope: "invitation" },
  { name: "seeker join Approved", text: seekerJoinApproved, scope: "application" },
  {
    name: "seeker join Expired",
    text: seekerSource.slice(seekerJoinExpiredStart, seekerJoinExpiredCta + "Accept Reactivation".length),
    scope: "application",
  },
  { name: "seeker invitation Accepted", text: seekerInvAccepted, scope: "invitation" },
  { name: "seeker invitation Expired", text: seekerInvExpired, scope: "invitation" },
];

// 2. Each checked branch declares its lifecycle scope on its timelines.
for (const branch of branches) {
  assert(
    branch.text.includes(`labelScope="${branch.scope}"`),
    `${branch.name} timelines declare ${branch.scope} scope`,
  );
}

// 3. History mounts omit scope (mixed surfaces stay qualified): the
//    window around each History mount holds the mount but no scope.
const historyAnchor =
  "history={dedupeReapplyTwins(annotateCloseWording(annotateReactivationAcceptedJoins(feed.data ?? [], invitations ?? [])";
for (const [name, source] of [["agency", agencySource], ["seeker", seekerSource]] as const) {
  const at = source.indexOf(historyAnchor);
  assert(at !== -1, `${name} History mount found`);
  if (at !== -1) {
    const window = source.slice(Math.max(0, at - 400), at + 400);
    assert(
      window.includes("MembershipTimeline") && !window.includes("labelScope"),
      `${name} History mount omits scope (qualified by default)`,
    );
  }
}

if (failures > 0) {
  console.error(`\n${failures} assertion(s) failed`);
  process.exit(1);
}
console.log("\nAll label-scope checks passed.");
