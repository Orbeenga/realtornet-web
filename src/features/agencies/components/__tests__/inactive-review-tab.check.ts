/**
 * Unblocked membership review tab checks: the seeker Unblocked sub-tab lists
 * inactive memberships with a registry review action each (the return path
 * the apply Gate-1 points at). Source-structural, same pattern as
 * withdrawn-gate.check.ts: union arm, ordered button, filtered rows,
 * header-plus-action cards wired to the shared membership-review gate.
 * The tab carries no timeline (no "inactive" audit action exists), so no
 * tab-scope registry entry applies — pinned here instead.
 *
 * Run: pnpm exec tsx src/features/agencies/components/__tests__/inactive-review-tab.check.ts
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  qualifierFor,
  requesterCtaFor,
} from "@/lib/request-qualifier-vocabulary";

let failures = 0;
function assert(condition: boolean, message: string) {
  if (condition) {
    console.log(`ok: ${message}`);
  } else {
    failures += 1;
    console.error(`FAIL: ${message}`);
  }
}

const seekerSource = readFileSync(
  join(process.cwd(), "src", "features", "agencies", "components", "MyJoinRequestsClient.tsx"),
  "utf8",
);

// 1. Vocabulary: inactive is a review origin (mirrors revoked) with the
//    shared review CTA label.
assert(
  qualifierFor("inactive") === "Review" &&
    requesterCtaFor("inactive") === "Request review",
  "inactive vocabulary is the review family",
);

// 2. Union arm + filtered rows.
assert(
  seekerSource.includes('"active" | "suspended" | "left" | "revoked" | "blocked" | "inactive" | "history"'),
  "membership sub-tab union carries the inactive arm",
);
assert(
  seekerSource.includes('const inactiveMemberships = memberships.filter(m => m.status === "inactive");'),
  "inactive rows filter on live membership status",
);

// 3. Button renders after blocked, before history (existing order kept).
const buttonListStart = seekerSource.indexOf('{ value: "active" as const, label: `Active (');
const blockedButton = seekerSource.indexOf('{ value: "blocked" as const', buttonListStart);
const inactiveButton = seekerSource.indexOf('{ value: "inactive" as const', buttonListStart);
const historyButton = seekerSource.indexOf('{ value: "history" as const', buttonListStart);
assert(
  buttonListStart !== -1 &&
    blockedButton !== -1 &&
    inactiveButton !== -1 &&
    historyButton !== -1 &&
    blockedButton < inactiveButton &&
    inactiveButton < historyButton,
  "inactive button sits between blocked and history",
);
assert(
  seekerSource.includes("`Unblocked (${inactiveMemberships.length})`"),
  "inactive button counts its rows",
);

// 4. Body branch: header-plus-action cards on the shared review gate.
const branchStart = seekerSource.indexOf('membershipSubTab === "inactive"');
const branchEnd = seekerSource.indexOf('membershipSubTab === "history"', branchStart);
assert(
  branchStart !== -1 && branchEnd !== -1 && branchEnd > branchStart,
  "inactive branch bounds found",
);
const branch = seekerSource.slice(branchStart, branchEnd);
assert(
  branch.includes('title="No unblocked memberships"') &&
    branch.includes("inactiveMemberships.map((membership) => (") &&
    branch.includes('entity="agency"') &&
    branch.includes("inactiveReviewGate.attempt({") &&
    branch.includes('expectedStatus: "inactive"') &&
    branch.includes('requesterCtaFor("inactive")'),
  "inactive cards render the agency header plus the gated review action",
);
assert(
  !branch.includes("MembershipTimeline") && !branch.includes("getMembershipHistoryByAction"),
  "inactive cards carry no timeline (no inactive audit action to scope)",
);

// 5. Gate instance + dialog render (shared membership-review action).
assert(
  seekerSource.includes('const inactiveReviewGate = useGatedAction<MembershipReviewSeed>("membership_review_request"') &&
    seekerSource.includes("{...inactiveReviewGate.dialogProps}"),
  "inactive review gate instance and dialog render wired",
);

if (failures > 0) {
  console.error(`\n${failures} assertion(s) failed`);
  process.exit(1);
}
console.log("\nAll inactive-review-tab checks passed.");
