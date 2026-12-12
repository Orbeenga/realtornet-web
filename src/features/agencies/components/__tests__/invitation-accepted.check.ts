/**
 * Invitation-accepted checks (Batch 1 L1): Accepted cards route their
 * ambient through the combiner — the post-anchor win (an
 * invitation-linked join proves the accept path) plus live standing
 * plus the standing-gated suggestion — and the actionable gate
 * suppresses initial prose only, never pending-state prose.
 *
 * Run: pnpm exec tsx src/features/agencies/components/__tests__/invitation-accepted.check.ts
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  composeRecordAmbient,
  resolvePairAmbient,
} from "@/lib/membership-lifecycle-messages";
import { resolvePairWinScan } from "../membershipHistory";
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

function auditEntry(partial: Record<string, unknown>): MembershipTimelineEntry {
  return {
    source_type: "audit_event",
    timestamp: "2026-09-10T10:00:00Z",
    agency_id: 42,
    user_id: 7,
    ...partial,
  } as unknown as MembershipTimelineEntry;
}

const ACTIVE = { kind: "known", standing: "active" } as const;
const REVOKED = { kind: "known", standing: "revoked" } as const;
const UNKNOWN = { kind: "unknown" } as const;
const SEEKER = { viewerIsApplicant: true, agencyName: "Beta" } as const;
const AGENCY = { viewerIsApplicant: false, seekerName: "Zed" } as const;

// 1. Accepted ambient: invitation-linked join proves the accept path
//    (both viewers); bare win plus member standing.
const joinedFeed = [
  auditEntry({ id: 201, action: "joined", invitation_id: 9, timestamp: "2026-09-07T10:00:00Z" }),
];
assert(
  composeRecordAmbient({
    scanned: resolvePairWinScan({ downstream: joinedFeed, rowKind: "invitation" }),
    standing: ACTIVE,
    ...SEEKER,
  })?.text === "This invitation was resolved in Accepted. You are now a member of Beta.",
  "accepted join proves the accept path for the seeker",
);
assert(
  composeRecordAmbient({
    scanned: resolvePairWinScan({ downstream: joinedFeed, rowKind: "invitation" }),
    standing: ACTIVE,
    ...AGENCY,
  })?.text === "This invitation was resolved in Accepted. Zed is now a member.",
  "accepted join proves the accept path for the agency",
);

// 2. Revoked-latest proves no win: standing plus suggestion only.
//    Empty downstream likewise; unknown plus empty stays quiet.
const revokedFeed = [
  auditEntry({ id: 202, action: "joined", invitation_id: 9, timestamp: "2026-09-07T10:00:00Z" }),
  auditEntry({ id: 203, action: "revoked", timestamp: "2026-09-08T10:00:00Z" }),
];
assert(
  composeRecordAmbient({
    scanned: resolvePairWinScan({ downstream: revokedFeed, rowKind: "invitation" }),
    standing: REVOKED,
    ...SEEKER,
  })?.text ===
    "Your membership with Beta is currently revoked. You can request a review from the Revoked tab.",
  "revoked-latest accepted card reads standing plus suggestion",
);
assert(
  composeRecordAmbient({
    scanned: resolvePairWinScan({ downstream: [], rowKind: "invitation" }),
    standing: ACTIVE,
    ...SEEKER,
  })?.text === "You are now a member of Beta.",
  "accepted card without downstream reads the member sentence",
);
assert(
  composeRecordAmbient({
    scanned: resolvePairWinScan({ downstream: [], rowKind: "invitation" }),
    standing: UNKNOWN,
    ...SEEKER,
  }) === null,
  "accepted card all-quiet resolves null",
);

// 2b. Membership path (resolver-resolved, never hardcoded): cards pass
//     the resolveMembershipPath verdict, so the active member sentence
//     carries its channel on path-bearing cards — both viewers, win or
//     no win. Non-active standings and pathless cards never take it
//     (§1/§2 flagless asserts are the negative controls).
assert(
  composeRecordAmbient({
    scanned: resolvePairWinScan({ downstream: [], rowKind: "invitation" }),
    standing: ACTIVE,
    ...SEEKER,
    membershipPath: "accepted-invitation",
  })?.text === "You are now a member of Beta through accepted invitation." &&
    composeRecordAmbient({
      scanned: resolvePairWinScan({ downstream: [], rowKind: "invitation" }),
      standing: ACTIVE,
      ...AGENCY,
      membershipPath: "accepted-invitation",
    })?.text === "Zed is now a member through accepted invitation.",
  "accepted card without downstream names the path on the member sentence",
);
assert(
  composeRecordAmbient({
    scanned: resolvePairWinScan({ downstream: joinedFeed, rowKind: "invitation" }),
    standing: ACTIVE,
    ...AGENCY,
    membershipPath: "accepted-invitation",
  })?.text ===
    "This invitation was resolved in Accepted. Zed is now a member through accepted invitation.",
  "accepted card with a win keeps scan first, path on the member sentence",
);
assert(
  composeRecordAmbient({
    scanned: resolvePairWinScan({ downstream: [], rowKind: "invitation" }),
    standing: REVOKED,
    ...AGENCY,
    membershipPath: "accepted-invitation",
  })?.text === "Zed is currently revoked. They can request a review." &&
    composeRecordAmbient({
      scanned: resolvePairWinScan({ downstream: [], rowKind: "invitation" }),
      standing: ACTIVE,
      ...AGENCY,
    })?.text === "Zed is now a member.",
  "path applies to active member sentences on Accepted cards only",
);

// 3. Reinstatement downstream names restoration on the accept path.
const reinstatedFeed = [
  auditEntry({ id: 204, action: "joined", invitation_id: 9, timestamp: "2026-09-07T10:00:00Z" }),
  auditEntry({ id: 205, action: "revoked", timestamp: "2026-09-08T10:00:00Z" }),
  auditEntry({ id: 206, action: "reinstated", timestamp: "2026-09-09T10:00:00Z" }),
];
assert(
  composeRecordAmbient({
    scanned: resolvePairWinScan({ downstream: reinstatedFeed, rowKind: "invitation" }),
    standing: ACTIVE,
    ...SEEKER,
  })?.text === "This invitation was reinstated. You are now a member of Beta.",
  "reinstated downstream names restoration on the accept path",
);

// 4. Actionable gates initial prose only: a CTA-ineligible row
//    renders no initial line, while pending arms (request
//    outstanding, interest expressed) still describe state.
assert(
  resolvePairAmbient({
    kind: "invitation-expired",
    viewerIsApplicant: true,
    agencyName: "Beta",
    actionable: false,
  }) === null,
  "expired initial prose gated when not actionable",
);
assert(
  resolvePairAmbient({
    kind: "invitation-expired",
    viewerIsApplicant: true,
    agencyName: "Beta",
    requestedAt: "2026-11-01T10:00:00Z",
    requestedBy: 7,
    inviteeId: 7,
    actionable: false,
  })?.text === "Your reactivation request is pending a response from Beta.",
  "expired pending prose renders when not actionable",
);
assert(
  resolvePairAmbient({
    kind: "invitation-withdrawn",
    viewerIsApplicant: true,
    agencyName: "Beta",
    actionable: false,
  }) === null,
  "withdrawn initial prose gated when not actionable",
);
assert(
  resolvePairAmbient({
    kind: "invitation-withdrawn",
    viewerIsApplicant: true,
    agencyName: "Beta",
    interestAt: "2026-11-20T10:00:00Z",
    actionable: false,
  })?.text === "Your expression of interest is pending a response from Beta.",
  "withdrawn interest prose renders when not actionable",
);
assert(
  resolvePairAmbient({
    kind: "reactivation",
    viewerIsApplicant: true,
    stage: "initial",
    agencyName: "Beta",
    actionable: false,
  }) === null &&
    resolvePairAmbient({
      kind: "reactivation",
      viewerIsApplicant: false,
      stage: "seeker_requested",
      seekerName: "Zed",
      actionable: false,
    })?.text ===
      "Application reactivation request from Zed is pending in review requests for a decision.",
  "reactivation gate covers the initial arm, never pending arms",
);

// 5. Branch structure: both Accepted branches route through the
//    combiner with the post-anchor feed — no hardcoded ambient copy.
const seekerSource = readFileSync(
  join(process.cwd(), "src", "features", "agencies", "components", "MyJoinRequestsClient.tsx"),
  "utf8",
);
const seekerAcceptedStart = seekerSource.indexOf('invitationSubTab === "accepted"');
const seekerRejectedStart = seekerSource.indexOf('invitationSubTab === "rejected"', seekerAcceptedStart);
assert(
  seekerAcceptedStart !== -1 && seekerRejectedStart !== -1 && seekerRejectedStart > seekerAcceptedStart,
  "seeker accepted invitation branch bounds found",
);
const seekerAcceptedBranch = seekerSource.slice(seekerAcceptedStart, seekerRejectedStart);
assert(
  seekerAcceptedBranch.includes("composeRecordAmbient") &&
    seekerAcceptedBranch.includes("resolvePairWinScan") &&
    seekerAcceptedBranch.includes("getInvitationPostAnchorDownstreamEvents") &&
    !seekerAcceptedBranch.includes("was resolved in"),
  "seeker accepted card routes ambient through the combiner",
);
const agencySource = readFileSync(
  join(process.cwd(), "src", "features", "agencies", "components", "AgencyMembersClient.tsx"),
  "utf8",
);
const agencyAcceptedStart = agencySource.indexOf('invitationSubTab === "accepted"');
const agencyRejectedStart = agencySource.indexOf('invitationSubTab === "rejected"', agencyAcceptedStart);
assert(
  agencyAcceptedStart !== -1 && agencyRejectedStart !== -1 && agencyRejectedStart > agencyAcceptedStart,
  "agency accepted invitation branch bounds found",
);
const agencyAcceptedBranch = agencySource.slice(agencyAcceptedStart, agencyRejectedStart);
assert(
  agencyAcceptedBranch.includes("composeRecordAmbient") &&
    agencyAcceptedBranch.includes("resolvePairWinScan") &&
    agencyAcceptedBranch.includes("getInvitationPostAnchorDownstreamEvents") &&
    !agencyAcceptedBranch.includes("was resolved in"),
  "agency accepted card routes ambient through the combiner",
);

if (failures > 0) {
  console.error(`\n${failures} assertion(s) failed`);
  process.exit(1);
}
console.log("\nAll invitation-accepted checks passed.");
