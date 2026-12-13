/**
 * Tab-id drift spec: every tab id in code appears in the locked tab
 * taxonomy, and the taxonomy lists no id code doesn't have. Tab ids are
 * code literals (union arms); labels may differ (T9 id `inactive`, label
 * "Unblocked"). The taxonomy lives in the backend checkout at the
 * sibling-relative path below; when it is absent (CI checks out
 * frontend only) the document half skips loudly and the union pins
 * below still enforce the code side.
 *
 * Run: pnpm exec tsx src/features/agencies/components/__tests__/tab-id-drift.check.ts
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseDeepLinkTabs } from "@/features/auth/navigation";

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
const agencySource = readFileSync(
  join(process.cwd(), "src", "features", "agencies", "components", "AgencyMembersClient.tsx"),
  "utf8",
);

function parseUnion(source: string, marker: RegExp): string[] {
  const m = source.match(marker);
  if (!m || m[1] == null) return [];
  return m[1]
    .split("|")
    .map((arm) => arm.trim().replace(/^"|"$/g, ""))
    .filter((arm) => arm.length > 0);
}

function sameSet(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((x) => b.includes(x));
}

// 1. Union exhaustiveness: each tab union in code holds exactly the
//    expected arms — a newly added tab id fails here until it is
//    registered below and in the taxonomy.
const UNIONS: Array<{ file: string; source: string; marker: RegExp; expected: string[] }> = [
  {
    file: "seeker main",
    source: seekerSource,
    marker: /type MyAgenciesTab = ([^;]+);/,
    expected: ["agencies", "invitations", "memberships", "requests"],
  },
  {
    file: "seeker membership",
    source: seekerSource,
    marker: /membershipSubTab, setMembershipSubTab\] = useState<([^>]+)>/,
    expected: ["active", "suspended", "left", "revoked", "blocked", "inactive", "history"],
  },
  {
    file: "seeker requests",
    source: seekerSource,
    marker: /requestSubTab, setRequestSubTab\] = useState<([^>]+)>\("pending"\)/,
    expected: ["pending", "approved", "rejected", "expired", "cancelled"],
  },
  {
    file: "seeker invitations",
    source: seekerSource,
    marker: /invitationSubTab, setInvitationSubTab\] = useState<([^>]+)>\("pending"\)/,
    expected: ["pending", "accepted", "rejected", "expired", "withdrawn"],
  },
  {
    file: "agency main",
    source: agencySource,
    marker: /type AgencyOwnerTab = ([^;]+);/,
    expected: [
      "joinRequests",
      "reviewRequests",
      "agents",
      "inactive",
      "unblocked",
      "invitations",
      "suspended",
      "leftCancelled",
      "revoked",
      "blocked",
      "history",
    ],
  },
  {
    file: "agency requests",
    source: agencySource,
    marker: /requestSubTab, setRequestSubTab\] = useState<([^>]+)>\("pending"\)/,
    expected: ["pending", "approved", "rejected", "cancelled", "expired"],
  },
  {
    file: "agency invitations",
    source: agencySource,
    marker: /invitationSubTab, setInvitationSubTab\] = useState<([^>]+)>\("pending"\)/,
    expected: ["pending", "accepted", "rejected", "expired", "withdrawn"],
  },
];

for (const { file, source, marker, expected } of UNIONS) {
  const arms = parseUnion(source, marker);
  assert(
    arms.length > 0 && sameSet(arms, expected),
    `${file} tab union holds exactly [${expected.join(", ")}] (found [${arms.join(", ") || "none"}])`,
  );
}

// 2. Taxonomy map: every T-numbered entry resolves to its locked id.
//    Keyed by T-number so an id reassignment fails even when both ends
//    still list the same id set.
const TAXONOMY: Record<string, string> = {
  T1: "memberships",
  T2: "requests",
  T3: "invitations",
  T4: "active",
  T5: "suspended",
  T6: "left",
  T7: "revoked",
  T8: "blocked",
  T9: "inactive",
  T10: "history",
  T11: "pending",
  T12: "approved",
  T13: "rejected",
  T14: "expired",
  T15: "cancelled",
  T16: "pending",
  T17: "accepted",
  T18: "rejected",
  T19: "expired",
  T20: "withdrawn",
  T21: "joinRequests",
  T22: "invitations",
  T23: "pending",
  T24: "approved",
  T25: "rejected",
  T26: "cancelled",
  T27: "expired",
  T28: "pending",
  T29: "accepted",
  T30: "rejected",
  T31: "expired",
  T32: "withdrawn",
  T33: "reviewRequests",
  T34: "agents",
  T35: "inactive",
  T36: "suspended",
  T37: "leftCancelled",
  T38: "revoked",
  T39: "blocked",
  T40: "history",
  T41: "agencies",
  T42: "unblocked",
};

const taxonomyPath = join(
  process.cwd(),
  "..",
  "realtornet",
  "docs",
  "tab-organogram.md",
);
if (!existsSync(taxonomyPath)) {
  console.log("SKIP: backend taxonomy absent (frontend-only checkout) — union pins above still hold");
} else {
  const doc = readFileSync(taxonomyPath, "utf8");
  const entries = [...doc.matchAll(/^- \*\*(T\d+) `([^`]+)`/gm)];
  const documented = new Map(entries.map((m) => [m[1], m[2]]));
  const wanted = Object.entries(TAXONOMY);
  assert(
    documented.size === wanted.length,
    `taxonomy lists ${wanted.length} T-numbered tab entries (found ${documented.size})`,
  );
  const mismatched = wanted.filter(([t, id]) => documented.get(t) !== id);
  assert(
    mismatched.length === 0,
    mismatched.length === 0
      ? "every T-number resolves to its locked tab id"
      : `T-number/id drift: ${mismatched.map(([t]) => t).join(", ")}`,
  );
}

// 3. Display order: the locked left-to-right tab sequence per side.
//    Source-index pins (same style as inactive-review-tab): each value
//    marker must appear exactly once in its array and strictly after
//    the previous one. Labels and defaults are untouched by order.
function assertArrayOrder(source: string, arrayStart: string, values: string[], message: string) {
  const start = source.indexOf(arrayStart);
  const end = source.indexOf("];", start);
  assert(start !== -1 && end !== -1, `${message} (array found)`);
  const region = source.slice(start, end);
  let prev = -1;
  for (const value of values) {
    const marker = `value: "${value}"`;
    const first = region.indexOf(marker);
    assert(
      first !== -1 && region.indexOf(marker, first + 1) === -1 && first > prev,
      `${message}: "${value}" appears once, after its predecessor`,
    );
    prev = first;
  }
}
assertArrayOrder(
  seekerSource,
  "const availableTabs",
  ["agencies", "requests", "invitations", "memberships"],
  "seeker main tabs read Find an Agency, Sent requests, Invitations, Memberships",
);
assertArrayOrder(
  agencySource,
  "const AGENCY_OWNER_TABS",
  [
    "joinRequests",
    "invitations",
    "reviewRequests",
    "agents",
    "inactive",
    "suspended",
    "revoked",
    "leftCancelled",
    "unblocked",
    "blocked",
    "history",
  ],
  "agency main tabs read Join requests, Invitations, Review requests, roster, Inactive, Suspended, Revoked, Left, Unblocked, Blocked, history",
);

// 4. Deep-link readers (?tab=/&sub=): the parser resolves valid pairs,
//    rejects unknown tabs, and keeps the tab on unknown subs; the
//    runtime id lists mirror the unions above (§1 markers); both
//    clients invoke the parser on mount.
const TABS = ["agencies", "requests"];
const SUBS = (tab: string) => (tab === "requests" ? ["pending", "expired"] : undefined);
assert(
  JSON.stringify(parseDeepLinkTabs("?tab=requests&sub=expired", TABS, SUBS)) ===
    JSON.stringify({ tab: "requests", sub: "expired" }),
  "parser resolves a valid tab+sub pair",
);
assert(
  parseDeepLinkTabs("?tab=nope&sub=expired", TABS, SUBS) === null &&
    parseDeepLinkTabs("?sub=expired", TABS, SUBS) === null &&
    parseDeepLinkTabs("", TABS, SUBS) === null,
  "parser rejects unknown or missing tabs",
);
assert(
  JSON.stringify(parseDeepLinkTabs("?tab=requests&sub=nope", TABS, SUBS)) ===
    JSON.stringify({ tab: "requests", sub: null }) &&
    JSON.stringify(parseDeepLinkTabs("?tab=requests", TABS, SUBS)) ===
      JSON.stringify({ tab: "requests", sub: null }) &&
    JSON.stringify(parseDeepLinkTabs("?tab=agencies&sub=expired", TABS, SUBS)) ===
      JSON.stringify({ tab: "agencies", sub: null }),
  "parser keeps the tab on unknown, missing, or tab-less subs",
);
function parseStringList(source: string, marker: RegExp): string[] {
  const m = source.match(marker);
  if (!m || m[1] == null) return [];
  return m[1]
    .split(",")
    .map((arm) => arm.trim().replace(/^"|"$/g, ""))
    .filter((arm) => arm.length > 0);
}
const seekerTabIds = parseStringList(seekerSource, /const MY_AGENCIES_TABS = \[([^\]]+)\]/);
assert(
  sameSet(seekerTabIds, parseUnion(seekerSource, /type MyAgenciesTab = ([^;]+);/)),
  "seeker runtime tab list mirrors MyAgenciesTab",
);
const MIRRORS: Array<{ source: string; list: RegExp; union: RegExp; name: string }> = [
  {
    source: seekerSource,
    list: /const SEEKER_SUB_TABS = \{[\s\S]*?invitations: \[([^\]]+)\]/,
    union: /invitationSubTab, setInvitationSubTab\] = useState<([^>]+)>\("pending"\)/,
    name: "seeker invitation subs",
  },
  {
    source: seekerSource,
    list: /const SEEKER_SUB_TABS = \{[\s\S]*?requests: \[([^\]]+)\]/,
    union: /requestSubTab, setRequestSubTab\] = useState<([^>]+)>\("pending"\)/,
    name: "seeker request subs",
  },
  {
    source: seekerSource,
    list: /const SEEKER_SUB_TABS = \{[\s\S]*?memberships: \[([^\]]+)\]/,
    union: /membershipSubTab, setMembershipSubTab\] = useState<([^>]+)>/,
    name: "seeker membership subs",
  },
  {
    source: agencySource,
    list: /const AGENCY_SUB_TABS = \{[\s\S]*?invitations: \[([^\]]+)\]/,
    union: /invitationSubTab, setInvitationSubTab\] = useState<([^>]+)>\("pending"\)/,
    name: "agency invitation subs",
  },
  {
    source: agencySource,
    list: /const AGENCY_SUB_TABS = \{[\s\S]*?joinRequests: \[([^\]]+)\]/,
    union: /requestSubTab, setRequestSubTab\] = useState<([^>]+)>\("pending"\)/,
    name: "agency request subs",
  },
];
for (const { source, list, union, name } of MIRRORS) {
  const runtime = parseStringList(source, list);
  const arms = parseUnion(source, union);
  assert(
    runtime.length > 0 && arms.length > 0 && sameSet(runtime, arms),
    `${name} runtime list mirrors its useState union`,
  );
}
assert(
  seekerSource.indexOf("const deep = parseDeepLinkTabs(") !== -1 &&
    seekerSource.indexOf("window.location.search") >
      seekerSource.indexOf("const deep = parseDeepLinkTabs(") &&
    agencySource.indexOf("const deep = parseDeepLinkTabs(") !== -1 &&
    agencySource.indexOf("window.location.search") >
      agencySource.indexOf("const deep = parseDeepLinkTabs("),
  "both clients invoke the deep-link parser on mount",
);

if (failures > 0) {
  console.error(`\n${failures} assertion(s) failed`);
  process.exit(1);
}
console.log("\nAll tab-id-drift checks passed.");
