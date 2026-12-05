/**
 * Ambient-skeleton checks (Cancelled latency fix): every pair-card ambient
 * whose scan reads a cross-tab feed holds its slot on PairAmbientSkeleton
 * until those feeds load, so the text paints once instead of resolving
 * progressively. Source-structural, same pattern as expired-shape.check.ts:
 * slice each card branch and assert the hold wiring.
 *
 * Run: pnpm exec tsx src/features/agencies/components/__tests__/ambient-skeleton.check.ts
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
const canonicalSource = readFileSync(
  join(process.cwd(), "src", "features", "agencies", "components", "MembershipHistoryList.tsx"),
  "utf8",
);

// 1. The placeholder is canonical: exported beside PairAmbientText, built
//    on the shared Skeleton, hidden from assistive tech, sized per surface.
assert(
  canonicalSource.includes("export function PairAmbientSkeleton({ size }: { size: \"xs\" | \"sm\" })") &&
    canonicalSource.includes("<Skeleton") &&
    canonicalSource.includes("aria-hidden"),
  "PairAmbientSkeleton is canonical, Skeleton-based, and aria-hidden",
);

function sliceBetween(source: string, startMarker: string, endMarker: string | null): string {
  const start = source.indexOf(startMarker);
  if (start === -1) return "";
  if (endMarker == null) return source.slice(start);
  const end = source.indexOf(endMarker, start + startMarker.length);
  if (end === -1) return "";
  return source.slice(start, end);
}

// 2. Seeker branches: all eight history-fed card ambients hold on the
//    shared history flag; the expired-invitation card also holds on its
//    per-record event feeds.
const seekerBranches: Array<{ name: string; start: string; end: string | null; flags: string[] }> = [
  { name: "seeker invitation accepted", start: 'invitationSubTab === "accepted"', end: 'invitationSubTab === "rejected"', flags: ["ambientHistoryPending"] },
  { name: "seeker invitation rejected", start: 'invitationSubTab === "rejected"', end: 'invitationSubTab === "expired"', flags: ["ambientHistoryPending"] },
  {
    name: "seeker invitation expired",
    start: 'invitationSubTab === "expired"',
    end: 'invitationSubTab === "withdrawn"',
    flags: ["ambientHistoryPending", "expiredInvitationLoadingById"],
  },
  { name: "seeker invitation withdrawn", start: 'invitationSubTab === "withdrawn"', end: 'membershipSubTab === "active"', flags: ["ambientHistoryPending"] },
  { name: "seeker request approved", start: 'requestSubTab === "approved"', end: 'requestSubTab === "rejected"', flags: ["ambientHistoryPending"] },
  { name: "seeker request rejected", start: 'requestSubTab === "rejected"', end: 'requestSubTab === "expired"', flags: ["ambientHistoryPending"] },
  { name: "seeker request expired", start: 'requestSubTab === "expired"', end: "cancelledRequestGroups.length", flags: ["ambientHistoryPending"] },
  { name: "seeker request cancelled", start: "cancelledRequestGroups.map((group)", end: null, flags: ["ambientHistoryPending"] },
];
for (const branch of seekerBranches) {
  const text = sliceBetween(seekerSource, branch.start, branch.end);
  assert(text !== "", `${branch.name} branch bounds found`);
  assert(
    text.includes('<PairAmbientSkeleton size="sm" />'),
    `${branch.name} ambient holds a sm skeleton slot`,
  );
  for (const flag of branch.flags) {
    assert(text.includes(flag), `${branch.name} ambient hold reads ${flag}`);
  }
}

// 3. Agency branches: each card holds on the roster, the sibling list
//    (request tabs), and its own history/event batch.
const agencyBranches: Array<{ name: string; start: string; end: string | null; flag: string }> = [
  { name: "agency request approved", start: 'requestSubTab === "approved"', end: 'requestSubTab === "rejected"', flag: "ambientPendingJoinApproved" },
  { name: "agency request rejected", start: 'requestSubTab === "rejected"', end: 'requestSubTab === "expired"', flag: "ambientPendingJoinRejected" },
  { name: "agency request expired", start: 'requestSubTab === "expired"', end: "cancelledCycleGroups.map", flag: "ambientPendingJoinExpired" },
  { name: "agency request cancelled", start: "cancelledCycleGroups.map((group)", end: "reviewRequestGroups.length", flag: "ambientPendingJoinCancelled" },
  { name: "agency invitation accepted", start: 'invitationSubTab === "accepted"', end: 'invitationSubTab === "rejected"', flag: "ambientPendingInvitationAccepted" },
  { name: "agency invitation rejected", start: 'invitationSubTab === "rejected"', end: 'invitationSubTab === "expired"', flag: "ambientPendingInvitationRejected" },
  { name: "agency invitation expired", start: 'invitationSubTab === "expired"', end: 'invitationSubTab === "withdrawn"', flag: "ambientPendingInvitationExpired" },
  { name: "agency invitation withdrawn", start: 'invitationSubTab === "withdrawn"', end: null, flag: "ambientPendingInvitationWithdrawn" },
];
for (const branch of agencyBranches) {
  const text = sliceBetween(agencySource, branch.start, branch.end);
  assert(text !== "", `${branch.name} branch bounds found`);
  assert(
    text.includes('<PairAmbientSkeleton size="xs" />'),
    `${branch.name} ambient holds an xs skeleton slot`,
  );
  assert(text.includes(branch.flag), `${branch.name} ambient hold reads ${branch.flag}`);
}

// 4. No extras: static and gated ambients (blocked/inactive/pending
//    notices, roster review box) hold no slot — exactly eight holds per
//    side. Deliberate-update pin: adding a feed-fed ambient means adding
//    its hold and bumping this count in the same change.
const seekerHolds = seekerSource.split('<PairAmbientSkeleton size="sm" />').length - 1;
const agencyHolds = agencySource.split('<PairAmbientSkeleton size="xs" />').length - 1;
assert(seekerHolds === 8, `seeker holds exactly eight ambient slots (found ${seekerHolds})`);
assert(agencyHolds === 8, `agency holds exactly eight ambient slots (found ${agencyHolds})`);

// 5. First-load only: every hold flag derives from isLoading — a
//    background refetch never re-opens the skeleton.
const seekerFlagLine = seekerSource.slice(
  seekerSource.indexOf("const ambientHistoryPending"),
  seekerSource.indexOf("const ambientHistoryPending") + 120,
);
const agencyFlagBlockStart = agencySource.indexOf("// Ambient holds (latency fix)");
const agencyFlagBlock = agencySource.slice(agencyFlagBlockStart, agencyFlagBlockStart + 2200);
assert(
  seekerFlagLine.includes("historyQuery.isLoading") && !seekerFlagLine.includes("isFetching"),
  "seeker hold flag is first-load isLoading only",
);
assert(
  agencyFlagBlock.includes("agentsQuery.isLoading") &&
    agencyFlagBlock.includes("invitationsQuery.isLoading") &&
    agencyFlagBlock.includes(".some((query) => query.isLoading)") &&
    !agencyFlagBlock.includes("isFetching"),
  "agency hold flags are first-load isLoading only",
);

if (failures > 0) {
  console.error(`\n${failures} ambient-skeleton assertion(s) failed.`);
  process.exit(1);
}
console.log("\nAll ambient-skeleton checks passed.");
