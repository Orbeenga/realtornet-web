/* Role display labels (one mapping): backend enums render as UI
   wording everywhere — headers, admin tables, reply threads.
   Run: pnpm exec tsx src/lib/__tests__/role-labels.check.ts
*/
import { formatRoleLabel } from "@/lib/role-labels";

let failures = 0;
function assert(condition: boolean, message: string) {
  if (!condition) {
    failures += 1;
    console.error(`FAIL: ${message}`);
  } else {
    console.log(`ok: ${message}`);
  }
}

assert(
  formatRoleLabel("agency_owner") === "Agency Owner" &&
    formatRoleLabel("agent") === "Agent" &&
    formatRoleLabel("admin") === "Admin" &&
    formatRoleLabel("seeker") === "Seeker" &&
    formatRoleLabel("buyer") === "Seeker",
  "known roles map to UI wording",
);
assert(
  formatRoleLabel("super_admin") === "Super Admin" && formatRoleLabel("member") === "Member",
  "unknown enums Title-Case generically instead of leaking raw",
);

if (failures > 0) {
  console.error(`\n${failures} role-labels check(s) failed.`);
  process.exit(1);
} else {
  console.log("\nAll role-labels checks passed.");
}
