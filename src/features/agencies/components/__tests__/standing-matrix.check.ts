/**
 * Standing matrix enforcement (path first, standing second): kind ×
 * standing × viewer. Every record ambient names its path (fixed
 * fact, optional) plus the live standing sentence, and suggests
 * only actions the server permits for the standing. Table-driven
 * like the tab-scope registry: unknown stays quiet (null — never a
 * guess, never none), and the combiner assembles the four slots in
 * fixed order. All-quiet resolves null; the paragraph does not
 * render.
 *
 * Run: pnpm exec tsx src/features/agencies/components/__tests__/standing-matrix.check.ts
 */
import {
  composeRecordAmbient,
  resolvePairAmbient,
  resolveStatusBadge,
} from "@/lib/membership-lifecycle-messages";
import {
  resolveLiveStanding,
  standingSentenceFor,
  standingSuggestionFor,
  UNKNOWN_STANDING,
  type LiveStanding,
  type OpenPairItem,
} from "@/lib/request-qualifier-vocabulary";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  resolveActivePairAmbient,
  resolveAgencyStandingRow,
  resolveMembershipStandingAmbient,
} from "../membershipHistory";

let failures = 0;
function assert(condition: boolean, message: string) {
  if (condition) {
    console.log(`ok: ${message}`);
  } else {
    failures += 1;
    console.error(`FAIL: ${message}`);
  }
}

const SEEKER = { viewerIsApplicant: true, agencyName: "Beta" };
const AGENCY = { viewerIsApplicant: false, seekerName: "Zed", agencyName: "Beta" };
const standingOf = (status: string | null): LiveStanding =>
  resolveLiveStanding({ row: status == null ? null : { status }, loaded: true });
const ACTIVE = standingOf("active");
const SUSPENDED = standingOf("suspended");
const REVOKED = standingOf("revoked");
const LEFT = standingOf("left");
const BLOCKED = standingOf("blocked");
const INACTIVE = standingOf("inactive");
const NONE: LiveStanding = { kind: "none" };

// 1. Tri-state resolver: loaded row, loaded absence, unloaded — and a
// row without a status reads unknown, never none.
assert(
  resolveLiveStanding({ row: { status: "revoked" }, loaded: true }).kind === "known" &&
    resolveLiveStanding({ row: null, loaded: true }).kind === "none" &&
    resolveLiveStanding({ row: { status: "active" }, loaded: false }).kind === "unknown" &&
    resolveLiveStanding({ row: {}, loaded: true }).kind === "unknown",
  "standing resolves known/none/unknown without ever guessing",
);

// 2. Standing sentences, all eight standings verbatim, both viewers;
//    unknown stays quiet (null).
const SENTENCES: Array<[LiveStanding, string | null, string | null]> = [
  [ACTIVE, "You are now a member of Beta.", "Zed is now a member."],
  [SUSPENDED, "Your membership with Beta is currently suspended.", "Zed is currently suspended."],
  [REVOKED, "Your membership with Beta is currently revoked.", "Zed is currently revoked."],
  [LEFT, "You have left Beta.", "Zed has left Beta."],
  [BLOCKED, "Your membership with Beta is currently blocked.", "Zed is currently blocked."],
  [INACTIVE, "Your membership with Beta is currently inactive.", "Zed is currently inactive."],
  [NONE, "You have no membership with Beta.", "Zed has no membership with Beta."],
  [UNKNOWN_STANDING, null, null],
];
for (const [standing, seeker, agency] of SENTENCES) {
  assert(
    standingSentenceFor(standing, SEEKER) === seeker &&
      standingSentenceFor(standing, AGENCY) === agency,
    `standing sentence (${standing.kind === "known" ? (standing as { standing: string }).standing : standing.kind})`,
  );
}

// 3. Suggestions follow the CTA vocabulary by standing, both voices;
// active, blocked, and unknown suggest nothing.
const SUGGESTIONS: Array<[LiveStanding, string | null, string | null]> = [
  [NONE, "You can apply to join them any time from Find an Agency.", "They can still apply to join any time."],
  [INACTIVE, "You can apply to join them any time from Find an Agency.", "They can still apply to join any time."],
  [REVOKED, "You can request a review from the Revoked tab.", "They can request a review."],
  [LEFT, "You can rejoin from the Left tab.", "They can rejoin."],
  [SUSPENDED, "You can appeal from the Suspended tab.", "They can appeal."],
  [ACTIVE, null, null],
  [BLOCKED, null, null],
  [UNKNOWN_STANDING, null, null],
];
for (const [standing, seeker, agency] of SUGGESTIONS) {
  assert(
    standingSuggestionFor(standing, true) === seeker &&
      standingSuggestionFor(standing, false) === agency,
    `suggestion gated by standing (${standing.kind === "known" ? (standing as { standing: string }).standing : standing.kind})`,
  );
}

// 3b. Live-route guide (item 3): an open item replaces the standing
//     default with guide-with-truth copy — both viewers, both lifecycles,
//     both directions. Active, blocked, and unknown stay silent even
//     with an item (nothing to replace); gates omit the item entirely.
const GUIDE_SUBJECT = { agencyName: "Beta", seekerName: "Zed" };
const GUIDE_CASES: Array<[OpenPairItem, string, string]> = [
  [
    { kind: "invitation", record: "invitation", awaitingViewer: true },
    "You have a pending invitation from Beta. Find it in the Pending tab.",
    "Zed has a pending invitation awaiting your decision.",
  ],
  [
    { kind: "application", record: "application", awaitingViewer: true },
    "You have a pending application with Beta. Find it in the Pending tab.",
    "Zed has a pending application awaiting your decision.",
  ],
  [
    { kind: "reactivation", record: "invitation", awaitingViewer: true },
    "You have a pending reactivation from Beta. Find it in the Pending tab.",
    "Zed reactivated their expired invitation. Find it in the Review Requests tab.",
  ],
  [
    { kind: "reactivation", record: "application", awaitingViewer: false },
    "Your reactivation request is waiting for Beta.",
    "Your reactivation offer is waiting for Zed.",
  ],
];
for (const [openItem, seeker, agency] of GUIDE_CASES) {
  assert(
    standingSuggestionFor(NONE, true, { ...GUIDE_SUBJECT, openItem }) === seeker &&
      standingSuggestionFor(NONE, false, { ...GUIDE_SUBJECT, openItem }) === agency,
    `guide names the live route (${openItem.kind}/${openItem.record}/${openItem.awaitingViewer ? "awaiting" : "waiting"})`,
  );
}
assert(
  standingSuggestionFor(ACTIVE, true, {
    ...GUIDE_SUBJECT,
    openItem: { kind: "invitation", record: "invitation", awaitingViewer: true },
  }) === null &&
    standingSuggestionFor(BLOCKED, false, {
      ...GUIDE_SUBJECT,
      openItem: { kind: "reactivation", record: "invitation", awaitingViewer: true },
    }) === null &&
    standingSuggestionFor(UNKNOWN_STANDING, true, {
      ...GUIDE_SUBJECT,
      openItem: { kind: "invitation", record: "invitation", awaitingViewer: true },
    }) === null,
  "active, blocked, and unknown stay silent even with a live route",
);

// 4. Dispatcher kinds resolve the path alone; the combiner owns
// standing and suggestion. Standing passed to a win kind is
// ignored (the row-gated kinds, cancelled/cooldown, still read it).
assert(
  resolvePairAmbient({ kind: "resolved", viewerIsApplicant: true, rowKind: "application", resolution: "approved", agencyName: "Beta", standing: REVOKED })?.text ===
    "This application was resolved in Approved." &&
    resolvePairAmbient({ kind: "resolved", viewerIsApplicant: false, rowKind: "invitation", resolution: "accepted", seekerName: "Zed", standing: ACTIVE })?.text ===
      "This invitation was resolved in Accepted." &&
    resolvePairAmbient({ kind: "resolved", viewerIsApplicant: true, rowKind: "application", resolution: "approved", agencyName: "Beta" })?.text ===
      "This application was resolved in Approved.",
  "resolved kind resolves the fixed path with no state claim",
);
assert(
  resolvePairAmbient({ kind: "membership-resolved", viewerIsApplicant: false, resolution: "reinstated", seekerName: "Zed", standing: ACTIVE })?.text ===
    "Membership reinstated and active.",
  "membership-resolved kind resolves the reason with no state claim",
);

// 5. Record combiner: four slots in fixed order (scan, standing,
// suggestion, tab content); every slot optional; all-quiet is
// null; tone is max severity across scan, standing-derived, and
// tab-content tones (a terminal danger is never flattened by a
// neutral sibling).
assert(
  composeRecordAmbient({ scanned: null, standing: REVOKED, ...SEEKER })?.text ===
    "Your membership with Beta is currently revoked. You can request a review from the Revoked tab." &&
    composeRecordAmbient({
      scanned: { text: "This application was resolved in Approved.", tone: "neutral" },
      standing: ACTIVE,
      ...SEEKER,
      tabContent: "Your reapplication cooldown resets 12 Dec.",
    })?.text ===
      "This application was resolved in Approved. You are now a member of Beta. Your reapplication cooldown resets 12 Dec.",
  "combiner assembles scan, standing, suggestion, tab content in order",
);
assert(
  composeRecordAmbient({ scanned: null, standing: UNKNOWN_STANDING, ...SEEKER }) === null &&
    composeRecordAmbient({ scanned: null, standing: NONE, ...SEEKER })?.text ===
      "You have no membership with Beta. You can apply to join them any time from Find an Agency." &&
    composeRecordAmbient({
      scanned: { text: "Request is pending.", tone: "caution" },
      standing: UNKNOWN_STANDING,
      ...SEEKER,
    })?.tone === "caution",
  "all-quiet is null; lone scan tone survives",
);
assert(
  composeRecordAmbient({
    scanned: { text: "This application was resolved in Approved.", tone: "neutral" },
    standing: REVOKED,
    ...SEEKER,
  })?.tone === "danger" &&
    composeRecordAmbient({
      scanned: { text: "Request is pending.", tone: "caution" },
      standing: REVOKED,
      ...SEEKER,
    })?.tone === "danger" &&
    composeRecordAmbient({ scanned: null, standing: SUSPENDED, ...SEEKER })?.tone === "caution" &&
    composeRecordAmbient({ scanned: null, standing: BLOCKED, ...SEEKER })?.tone === "danger" &&
    composeRecordAmbient({
      scanned: null,
      standing: UNKNOWN_STANDING,
      ...SEEKER,
      tabContent: { text: "Cooldown resets 12 Dec.", tone: "caution" },
    })?.tone === "caution" &&
    composeRecordAmbient({ scanned: null, standing: NONE, ...SEEKER })?.tone === "neutral",
  "combiner tone is max severity across scan, standing, and tab content",
);

// 6. Funnel nullability: funnels resolve null only when every slot
// is quiet (unknown standing, no win); otherwise standing plus
// suggestion at minimum.
assert(
  resolveActivePairAmbient({ standing: REVOKED, downstream: [], viewerIsApplicant: true, agencyName: "Beta" })?.text ===
    "Your membership with Beta is currently revoked. You can request a review from the Revoked tab." &&
    resolveActivePairAmbient({ standing: UNKNOWN_STANDING, downstream: [], viewerIsApplicant: true, agencyName: "Beta" }) ===
      null &&
    resolveMembershipStandingAmbient({ standing: LEFT, viewerIsApplicant: false, seekerName: "Zed", agencyName: "Beta" })?.text ===
      "Zed has left Beta. They can rejoin.",
  "funnels resolve null only when all-quiet",
);

// 7. Agency pair-standing row (cooler-date fix): the roster is the
// authority — absent from a loaded roster reads none (never unknown),
// so applicant-only pairs keep their sentence, suggestion, and cooler
// line. Unloaded callers still pass loaded:false (unknown, no signal).
const ROSTER = [
  { user_id: 7, membership_status: "revoked" },
  { user_id: 9, membership_status: null },
];
assert(
  resolveLiveStanding({ row: resolveAgencyStandingRow(ROSTER, 7), loaded: true }).kind === "known" &&
    resolveLiveStanding({ row: resolveAgencyStandingRow(ROSTER, 11), loaded: true }).kind === "none" &&
    resolveLiveStanding({ row: resolveAgencyStandingRow(ROSTER, null), loaded: true }).kind === "none" &&
    resolveLiveStanding({ row: resolveAgencyStandingRow(ROSTER, 9), loaded: true }).kind === "unknown" &&
    resolveLiveStanding({ row: resolveAgencyStandingRow(ROSTER, 11), loaded: false }).kind === "unknown",
  "agency roster hit/miss/null-user/null-status/unloaded resolve known/none/none/unknown/unknown",
);
const agencySource = readFileSync(
  join(process.cwd(), "src", "features", "agencies", "components", "AgencyMembersClient.tsx"),
  "utf8",
);
assert(
  !agencySource.includes("member === undefined ? null : { status: member.status }"),
  "no agency standing input reads the header map's optional status",
);
assert(
  agencySource.split("resolveAgencyStandingRow(agents, group.userId)").length - 1 === 8,
  "all eight agency standing inputs resolve through the roster row",
);
// 8. Agency ambient agency name: person-entity headers never show it,
// so every agency combiner passes the dashboard name (none/left
// standings would otherwise read the generic "the agency").
assert(
  agencySource.includes("const dashboardAgencyName = invitations.find((i) => i.agency_name)?.agency_name;"),
  "dashboard agency name derives once from served invitation rows",
);
assert(
  agencySource.split("agencyName: dashboardAgencyName").length - 1 === 7,
  "all seven agency ambients name the agency",
);

// 9. Tone/color alignment (operator mapping): affirm green, destructive
// red, pending/attention orange, settled grey. Badge variants and the
// pending-family ambient tones pin here; any drift fails.
assert(
  resolveStatusBadge("approved").variant === "success" &&
    resolveStatusBadge("accepted").variant === "success" &&
    resolveStatusBadge("active").variant === "success",
  "badges: affirm states are green",
);
assert(
  resolveStatusBadge("pending").variant === "warning",
  "badges: pending is orange",
);
assert(
  resolveStatusBadge("rejected").variant === "danger" &&
    resolveStatusBadge("revoked").variant === "danger" &&
    resolveStatusBadge("blocked").variant === "danger",
  "badges: destructive states are red",
);
assert(
  resolveStatusBadge("suspended").variant === "warning",
  "badges: suspended is orange (appealable attention, not terminal)",
);
assert(
  resolveStatusBadge("cancelled").variant === "outline" &&
    resolveStatusBadge("expired").variant === "outline" &&
    resolveStatusBadge("withdrawn").variant === "outline" &&
    resolveStatusBadge("inactive").variant === "outline" &&
    resolveStatusBadge("left").variant === "outline",
  "badges: settled states are grey",
);
assert(
  resolvePairAmbient({ kind: "pending-awaiting", viewerIsApplicant: true, agencyName: "Beta" })?.tone ===
    "caution",
  "ambient: pending-awaiting is orange",
);
assert(
  resolvePairAmbient({
    kind: "reactivation",
    viewerIsApplicant: true,
    stage: "seeker_requested",
    agencyName: "Beta",
  })?.tone === "caution" &&
    resolvePairAmbient({ kind: "reactivation", viewerIsApplicant: false, stage: "initial" })
      ?.tone === "caution",
  "ambient: pending/default reactivation arms are orange",
);
assert(
  resolvePairAmbient({
    kind: "invitation-expired",
    viewerIsApplicant: true,
    agencyName: "Beta",
  })?.tone === "caution",
  "ambient: invitation-expired is orange (pending or actionable in every arm)",
);

if (failures > 0) {
  console.error(`\n${failures} assertion(s) failed`);
  process.exit(1);
}
console.log("\nAll standing-matrix checks passed.");
