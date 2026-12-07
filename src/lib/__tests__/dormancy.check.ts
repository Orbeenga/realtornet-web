/**
 * Dormancy checks: the single isDormant predicate (90d, NULL-aware) plus
 * its two feed sites (agency interim adapter, admin direct feed).
 *
 * Run: pnpm exec tsx src/lib/__tests__/dormancy.check.ts
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { INACTIVE_DAYS, isDormant } from "@/lib/dormancy";

let failures = 0;
function assert(condition: boolean, message: string) {
  if (!condition) {
    failures += 1;
    console.error(`FAIL: ${message}`);
  } else {
    console.log(`ok: ${message}`);
  }
}

assert(INACTIVE_DAYS === 90, "threshold mirrors server INACTIVE_DAYS (90)");

const NOW = new Date("2026-12-06T12:00:00Z").getTime();
const daysAgo = (n: number) => new Date(NOW - n * 86_400_000).toISOString();

// 1. Login arm: older than the threshold counts, newer does not; the exact
//    boundary gets grace (matches the retired per-surface comparisons).
assert(
  isDormant({ lastLogin: daysAgo(91), now: NOW }) === true &&
    isDormant({ lastLogin: daysAgo(10), now: NOW }) === false &&
    isDormant({ lastLogin: daysAgo(90), now: NOW }) === false,
  "login older than 90d is dormant; newer and boundary get grace",
);

// 2. NULL-aware account arm: null login falls back to the ACCOUNT instant
//    (old account counts, fresh account gets grace); unknown age gets
//    grace rather than guessing dormant.
assert(
  isDormant({ lastLogin: null, accountCreatedAt: daysAgo(400), now: NOW }) === true &&
    isDormant({ lastLogin: null, accountCreatedAt: daysAgo(10), now: NOW }) === false &&
    isDormant({ lastLogin: null, accountCreatedAt: null, now: NOW }) === false &&
    isDormant({ lastLogin: undefined, accountCreatedAt: undefined, now: NOW }) === false,
  "null login resolves by account age; fresh or unknown age gets grace",
);

// 3. Login wins over account age either way (a current login clears an
//    ancient account; a stale login counts on any account).
assert(
  isDormant({ lastLogin: daysAgo(1), accountCreatedAt: daysAgo(900), now: NOW }) === false &&
    isDormant({ lastLogin: daysAgo(200), accountCreatedAt: daysAgo(10), now: NOW }) === true,
  "a recorded login decides regardless of account age",
);

// 4. Feed sites: exactly two consumers feed the shared rule — the agency
//    interim adapter (status gate plus membership instant, one swap point)
//    and the admin direct feed (account instant, no interim).
const agencySource = readFileSync(
  join(process.cwd(), "src", "features", "agencies", "components", "AgencyMembersClient.tsx"),
  "utf8",
);
const adminSource = readFileSync(
  join(process.cwd(), "src", "features", "admin", "components", "AdminUsersClient.tsx"),
  "utf8",
);
assert(
  agencySource.includes("isRosterDormant") &&
    agencySource.includes("isDormant({ lastLogin: agent.last_login, accountCreatedAt: agent.user_created_at })") &&
    !agencySource.includes("isAgentInactive"),
  "agency roster feeds the shared rule with the account instant (local predicate deleted, NULL divergence closed)",
);
assert(
  adminSource.includes("isDormant({ lastLogin: user.last_login, accountCreatedAt: user.created_at })") &&
    !adminSource.includes("daysThreshold"),
  "admin users feed the shared rule with the account instant (local threshold deleted)",
);

// 5. No third derivation: the threshold constant has exactly its two
//    feed sites plus this check (grep-level backstop against a new local
//    90 — the deficit the single resolver was built to close).
const libSource = readFileSync(join(process.cwd(), "src", "lib", "dormancy.ts"), "utf8");
assert(
  libSource.includes("export const INACTIVE_DAYS = 90") &&
    (agencySource.match(/90 \* 86_400_000/g) ?? []).length === 0 &&
    (adminSource.match(/90 \* 86_400_000/g) ?? []).length === 0,
  "no hardcoded 90-day window survives outside the shared threshold",
);

// 6. Dormant flag (decision A + highlighted label): history-member
//    headers keep the "Dormant" text qualifier (one site); the roster
//    and Inactive-tab headers carry the highlighted warning-tone label
//    prop instead (two sites, same shared rule). Public surfaces never
//    flag activity.
assert(
  agencySource.includes('...(isRosterDormant(a) ? ["Dormant"] : []),') &&
    (agencySource.match(/\["Dormant"\]/g) ?? []).length === 1,
  "history-member headers keep the Dormant text qualifier, nowhere else",
);
assert(
  (agencySource.match(/dormant=\{isRosterDormant\(agent\)\}/g) ?? []).length === 2,
  "roster and Inactive-tab headers pass the shared rule to the Dormant label",
);
const headerSource = readFileSync(
  join(process.cwd(), "src", "features", "agencies", "components", "MembershipHistoryList.tsx"),
  "utf8",
);
assert(
  headerSource.includes('{entity === "person" && dormant ? <Badge variant="warning">Dormant</Badge> : null}'),
  "TimelineHeader renders the Dormant label as a warning-tone badge, person-only",
);

if (failures > 0) {
  console.error(`\n${failures} dormancy assertion(s) failed.`);
  process.exit(1);
}
console.log("\nAll dormancy checks passed.");
