/* Central datetime formatter (item 3): day-first date plus quiet
   secondary time, viewer-local. Pins avoid full literals with a
   zone-dependent clock reading; the date-part pin shares the
   item-2 noon-UTC window (holds UTC-12..UTC+11).
   Run: pnpm exec tsx src/features/agencies/components/__tests__/membership-datetime.check.ts
*/
import { formatMembershipDate, formatMembershipDateTime } from "../membershipHistory";

let failures = 0;
function assert(condition: boolean, message: string) {
  if (!condition) {
    failures += 1;
    console.error(`FAIL: ${message}`);
  } else {
    console.log(`ok: ${message}`);
  }
}

const probe = formatMembershipDateTime("2026-12-08T12:00:00Z");
assert(probe.startsWith("8 Dec 2026"), "datetime leads with the day-first central date");
assert(probe.includes(", "), "time reads secondary after a comma separator");
assert(
  probe !== formatMembershipDate("2026-12-08T12:00:00Z"),
  "datetime carries time beyond the date-only render",
);

if (failures > 0) {
  console.error(`\n${failures} membership-datetime check(s) failed.`);
  process.exit(1);
} else {
  console.log("\nAll membership-datetime checks passed.");
}
