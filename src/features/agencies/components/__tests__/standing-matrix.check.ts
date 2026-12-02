/**
 * Standing matrix enforcement (two-channel ambients): kind × standing ×
 * viewer. Every record ambient names its path (fixed fact, optional)
 * plus the live standing sentence, and suggests only actions the
 * server permits for the standing. Table-driven like the tab-scope
 * registry: unknown renders unavailable (never silent, never none),
 * and both funnels are total (the all-quiet reversal).
 *
 * Run: pnpm exec tsx src/features/agencies/components/__tests__/standing-matrix.check.ts
 */
import {
  composeRecordAmbient,
  resolvePairAmbient,
} from "@/lib/membership-lifecycle-messages";
import {
  resolveLiveStanding,
  standingSentenceFor,
  standingSuggestionFor,
  UNKNOWN_STANDING,
  type LiveStanding,
} from "@/lib/request-qualifier-vocabulary";
import {
  resolveActivePairAmbient,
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

// 2. Standing sentences, all eight standings verbatim, both viewers.
const SENTENCES: Array<[LiveStanding, string, string]> = [
  [ACTIVE, "You are now a member of Beta.", "Zed is now a member."],
  [SUSPENDED, "Your membership with Beta is currently suspended.", "Zed is currently suspended."],
  [REVOKED, "Your membership with Beta is currently revoked.", "Zed is currently revoked."],
  [LEFT, "You have left Beta.", "Zed has left Beta."],
  [BLOCKED, "Your membership with Beta is currently blocked.", "Zed is currently blocked."],
  [INACTIVE, "Your membership with Beta is currently inactive.", "Zed is currently inactive."],
  [NONE, "You have no membership with Beta.", "Zed has no membership with Beta."],
  [UNKNOWN_STANDING, "Membership standing is unavailable.", "Membership standing is unavailable."],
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

// 4. Dispatcher kinds compose path plus live standing; absent standing
// renders unavailable inside the same shape.
assert(
  resolvePairAmbient({ kind: "resolved", viewerIsApplicant: true, rowKind: "application", resolution: "approved", agencyName: "Beta", standing: REVOKED })?.text ===
    "This application was resolved in Approved. Your membership with Beta is currently revoked." &&
    resolvePairAmbient({ kind: "resolved", viewerIsApplicant: false, rowKind: "invitation", resolution: "accepted", seekerName: "Zed", standing: ACTIVE })?.text ===
      "This invitation was resolved in Accepted. Zed is now a member." &&
    resolvePairAmbient({ kind: "resolved", viewerIsApplicant: true, rowKind: "application", resolution: "approved", agencyName: "Beta" })?.text ===
      "This application was resolved in Approved. Membership standing is unavailable.",
  "resolved kind pairs the fixed path with live standing",
);
assert(
  resolvePairAmbient({ kind: "member-standing", viewerIsApplicant: true, agencyName: "Beta", standing: LEFT })?.text ===
    "You have left Beta.",
  "member-standing kind renders any standing, not just active",
);
assert(
  resolvePairAmbient({ kind: "membership-resolved", viewerIsApplicant: false, resolution: "reinstated", seekerName: "Zed", standing: ACTIVE })?.text ===
    "Membership reinstated and active. Zed is now a member.",
  "membership-resolved kind pairs the reason with live standing",
);
assert(
  resolvePairAmbient({ kind: "invitation-rejected", viewerIsApplicant: true, agencyName: "Beta", standing: NONE })?.text ===
    "you have rejected membership invitation from Beta. You have no membership with Beta. You can apply to join them any time from Find an Agency." &&
    resolvePairAmbient({ kind: "invitation-rejected", viewerIsApplicant: true, agencyName: "Beta", standing: BLOCKED })?.text ===
      "you have rejected membership invitation from Beta. Your membership with Beta is currently blocked." &&
    resolvePairAmbient({ kind: "invitation-rejected", viewerIsApplicant: false, inviteeName: "Zed", standing: REVOKED })?.text ===
      "Zed rejected membership invitation. Zed is currently revoked. They can request a review.",
  "invitation-rejected gates its suggestion by standing",
);

// 5. Record composer: quiet scans fall back to standing alone, tab
// content appends last, tones pass through.
assert(
  composeRecordAmbient({ scanned: null, standing: REVOKED, ...SEEKER })?.text ===
    "Your membership with Beta is currently revoked." &&
    composeRecordAmbient({
      scanned: { text: "This application was resolved in Approved.", tone: "neutral" },
      standing: ACTIVE,
      ...SEEKER,
      tabContent: "Your reapplication cooldown resets 12 Dec.",
    }).text ===
      "This application was resolved in Approved. Your reapplication cooldown resets 12 Dec.",
  "composer falls back to standing and appends tab content last",
);

// 6. Funnel totality: the all-quiet reversal — a standing sentence
// renders for every standing including unknown.
assert(
  resolveActivePairAmbient({ standing: REVOKED, downstream: [], viewerIsApplicant: true, agencyName: "Beta" }).text ===
    "Your membership with Beta is currently revoked." &&
    resolveActivePairAmbient({ standing: UNKNOWN_STANDING, downstream: [], viewerIsApplicant: true, agencyName: "Beta" }).text ===
      "Membership standing is unavailable." &&
    resolveMembershipStandingAmbient({ standing: LEFT, viewerIsApplicant: false, seekerName: "Zed", agencyName: "Beta" }).text ===
      "Zed has left Beta.",
  "funnels never return null (all-quiet reversed)",
);

if (failures > 0) {
  console.error(`\n${failures} assertion(s) failed`);
  process.exit(1);
}
console.log("\nAll standing-matrix checks passed.");
