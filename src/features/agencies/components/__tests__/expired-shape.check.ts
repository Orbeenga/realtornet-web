/**
 * Expired-shape checks (lead E1): the join Expired and invitation Expired
 * cards share the same component skeleton on both sides — header, one
 * ambient, one simple-tier timeline per record (newest-first), one action
 * slot. Source-structural, same pattern as invitation-reject.check.ts:
 * slice each Expired branch and assert the ordered skeleton markers.
 *
 * Run: pnpm exec tsx src/features/agencies/components/__tests__/expired-shape.check.ts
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

// 1. Branch bounds: join slices run from the expired arm to the card's
//    action-slot CTA text (the slot closes the skeleton); invitation
//    slices run expired arm to withdrawn arm.
const agencyJoinStart = agencySource.indexOf('requestSubTab === "expired"');
const agencyJoinCta = agencySource.indexOf("Reactivate Application", agencyJoinStart);
assert(
  agencyJoinStart !== -1 && agencyJoinCta !== -1 && agencyJoinCta > agencyJoinStart,
  "agency join-expired branch bounds found",
);
const seekerJoinStart = seekerSource.indexOf('requestSubTab === "expired"');
const seekerJoinCta = seekerSource.indexOf("Accept Reactivation", seekerJoinStart);
assert(
  seekerJoinStart !== -1 && seekerJoinCta !== -1 && seekerJoinCta > seekerJoinStart,
  "seeker join-expired branch bounds found",
);
const agencyInvStart = agencySource.indexOf('invitationSubTab === "expired"');
const agencyInvEnd = agencySource.indexOf('invitationSubTab === "withdrawn"', agencyInvStart);
assert(
  agencyInvStart !== -1 && agencyInvEnd !== -1 && agencyInvEnd > agencyInvStart,
  "agency invitation-expired branch bounds found",
);
const seekerInvStart = seekerSource.indexOf('invitationSubTab === "expired"');
const seekerInvEnd = seekerSource.indexOf('invitationSubTab === "withdrawn"', seekerInvStart);
assert(
  seekerInvStart !== -1 && seekerInvEnd !== -1 && seekerInvEnd > seekerInvStart,
  "seeker invitation-expired branch bounds found",
);

const branches: Array<{ name: string; text: string }> = [
  { name: "agency join", text: agencySource.slice(agencyJoinStart, agencyJoinCta + "Reactivate Application".length) },
  { name: "seeker join", text: seekerSource.slice(seekerJoinStart, seekerJoinCta + "Accept Reactivation".length) },
  { name: "agency invitation", text: agencySource.slice(agencyInvStart, agencyInvEnd) },
  { name: "seeker invitation", text: seekerSource.slice(seekerInvStart, seekerInvEnd) },
];

// 2. Shared skeleton: every Expired card orders header, ambient,
//    per-record timelines, then the action slot — the same component
//    skeleton on all four cards.
const SKELETON = ["TimelineHeader", "PairAmbientText", "MembershipTimeline", '<Button'];
function skeletonInOrder(text: string): boolean {
  let from = 0;
  for (const marker of SKELETON) {
    const at = text.indexOf(marker, from);
    if (at === -1) return false;
    from = at + marker.length;
  }
  return true;
}
for (const branch of branches) {
  assert(
    skeletonInOrder(branch.text),
    `${branch.name} expired card follows the shared skeleton order`,
  );
}

// 3. Tier parity: every Expired timeline mount is the simple tier —
//    never the rich tier (Expired rows are canonical label-plus-date,
//    not message-bearing).
for (const branch of branches) {
  assert(
    branch.text.includes('tier="simple"') && !branch.text.includes('tier="rich"'),
    `${branch.name} expired timelines are simple-tier only`,
  );
}

// 4. Per-record sections: every Expired card maps one timeline per
//    record (no merged single-timeline render).
const sectionMarkers: Array<{ name: string; marker: string }> = [
  { name: "agency join", marker: ".map(({ request, history })" },
  { name: "seeker join", marker: ".map(({ request, history })" },
  { name: "agency invitation", marker: ".map(({ invitation, history })" },
  { name: "seeker invitation", marker: ".map(({ invitation, history })" },
];
for (const { name, marker } of sectionMarkers) {
  const branch = branches.find((b) => b.name === name);
  assert(
    branch != null && branch.text.includes(marker),
    `${name} expired card renders one timeline per record`,
  );
}

// 5. Task D (U-012 once-only): the consent CTA renders only for
//    agency-initiated rows whose cycle was never consumed —
//    second-expiry rows (accepted_at set) stay terminal with no Accept.
const seekerJoinBranch = branches.find((b) => b.name === "seeker join")?.text ?? "";
assert(
  seekerJoinBranch.includes('resolved.row.stage === "agency_requested"') &&
    seekerJoinBranch.includes("resolved.row.request.reactivation_accepted_at == null"),
  "seeker consent CTA gates on agency-initiated plus accepted_at null",
);

if (failures > 0) {
  console.error(`\n${failures} assertion(s) failed`);
  process.exit(1);
}
console.log("\nAll expired-shape checks passed.");
