/* Timeline tie order (item 4, PREFLIGHT rule 8): timestamp, then
   primary key. Same-instant events stay in a stable, id-determined
   order; id-less synthesized rows keep emitter push order.
   Run: pnpm exec tsx src/features/agencies/components/__tests__/timeline-ordering.check.ts
*/
import {
  compareTimelineEntriesAsc,
  compareTimelineEntriesDesc,
  firstDownstreamEvent,
  getLatestMembershipRecord,
} from "../membershipHistory";
import type { MembershipTimelineEntry } from "@/types";

let failures = 0;
function assert(condition: boolean, message: string) {
  if (!condition) {
    failures += 1;
    console.error(`FAIL: ${message}`);
  } else {
    console.log(`ok: ${message}`);
  }
}

const T = "2026-12-08T12:00:00Z";
function entry(
  id: number | null | undefined,
  timestamp: string = T,
  action: string = "joined",
): MembershipTimelineEntry {
  return { source_type: "audit_event", author_role: "agency", timestamp, action, id };
}

assert(
  [entry(7), entry(5)].sort(compareTimelineEntriesAsc).map((e) => e.id).join(",") === "5,7",
  "ascending ties resolve to lower id first",
);
assert(
  [entry(5), entry(7)].sort(compareTimelineEntriesDesc).map((e) => e.id).join(",") === "7,5",
  "descending ties resolve to higher id first",
);
assert(
  [entry(undefined, T, "sent"), entry(null, T, "withdrawn")]
    .sort(compareTimelineEntriesAsc)
    .map((e) => e.action)
    .join(",") === "sent,withdrawn",
  "id-less rows keep emitter push order among themselves",
);
assert(
  [entry(undefined), entry(9)].sort(compareTimelineEntriesDesc).map((e) => e.id ?? 0).join(",") ===
    "9,0",
  "real rows sort before id-less rows descending",
);
assert(
  [entry(9, "2026-12-08T12:00:01Z"), entry(5, T)].sort(compareTimelineEntriesAsc)[0]?.id === 5 &&
    [entry(5, T), entry(9, "2026-12-08T12:00:01Z")].sort(compareTimelineEntriesDesc)[0]?.id === 9,
  "timestamp still dominates the id tiebreak in both directions",
);
assert(
  firstDownstreamEvent([entry(7), entry(5)])[0]?.id === 5,
  "firstDownstreamEvent breaks same-instant ties by lower id",
);
assert(
  getLatestMembershipRecord([entry(5), entry(7)])?.id === 7,
  "getLatestMembershipRecord breaks same-instant ties by higher id",
);

if (failures > 0) {
  console.error(`\n${failures} timeline-ordering check(s) failed.`);
  process.exit(1);
} else {
  console.log("\nAll timeline-ordering checks passed.");
}
