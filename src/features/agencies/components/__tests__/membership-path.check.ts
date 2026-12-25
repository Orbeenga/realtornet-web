/**
 * Membership-path checks: the shared channel vocabulary (one table),
 * the resolveMembershipPath verdicts, and the no-hardcoded-literal
 * rule on invitation cards (both sides, Accepted plus Withdrawn).
 *
 * Run: pnpm exec tsx src/features/agencies/components/__tests__/membership-path.check.ts
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { composeRecordAmbient } from "@/lib/membership-lifecycle-messages";
import {
  standingSentenceFor,
  type LiveStanding,
  type MembershipPath,
} from "@/lib/request-qualifier-vocabulary";
import { resolveMembershipPath, resolveMembershipStandingAmbient, type ApprovalOriginRow, type InvitationAcceptRow } from "../membershipHistory";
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

function joinRow(partial: Record<string, unknown>): ApprovalOriginRow {
  return {
    join_request_id: 41,
    user_id: 7,
    agency_id: 42,
    decided_at: "2026-09-07T10:00:00Z",
    ...partial,
  };
}

const ACTIVE: LiveStanding = { kind: "known", standing: "active" };
const REVOKED: LiveStanding = { kind: "known", standing: "revoked" };
const SEEKER = { viewerIsApplicant: true, agencyName: "Beta" } as const;
const AGENCY = { viewerIsApplicant: false, seekerName: "Zed" } as const;

// 1. Table contract: every literal renders its fragment verbatim on
//    the active member sentence; null renders bare. U-051 nouns,
//    article-free.
const AGENCY_ARMS: Array<[MembershipPath, string]> = [
  ["accepted-invitation", "Zed is now a member through accepted invitation."],
  ["approved-request", "Zed is now a member through approved request."],
  ["approved-reapplication", "Zed is now a member through approved reapplication."],
  ["approved-reactivation", "Zed is now a member through approved reactivation."],
  ["approved-reconsideration", "Zed is now a member through approved reconsideration."],
  ["reinstated", "Zed is now a member through reinstatement."],
];
for (const [path, expected] of AGENCY_ARMS) {
  assert(
    standingSentenceFor(ACTIVE, { ...AGENCY, membershipPath: path }) === expected,
    `agency arm ${path} reads verbatim`,
  );
}
assert(
  standingSentenceFor(ACTIVE, { ...SEEKER, membershipPath: "accepted-invitation" }) ===
    "You are now a member of Beta through accepted invitation." &&
    standingSentenceFor(ACTIVE, { ...SEEKER, membershipPath: "approved-request" }) ===
      "You are now a member of Beta through approved request." &&
    standingSentenceFor(ACTIVE, { ...SEEKER, membershipPath: "reinstated" }) ===
      "You are now a member of Beta through reinstatement.",
  "seeker arms read verbatim",
);
assert(
  standingSentenceFor(ACTIVE, { ...AGENCY, membershipPath: null }) === "Zed is now a member." &&
    standingSentenceFor(ACTIVE, { ...SEEKER }) === "You are now a member of Beta.",
  "null and unset paths render the bare sentence",
);
assert(
  standingSentenceFor(REVOKED, { ...AGENCY, membershipPath: "accepted-invitation" }) ===
    "Zed is currently revoked.",
  "path never leaks onto non-active standings",
);

// 2. Resolver: latest granting audit wins; invitation link decides the
//    invitation arm; the approval arm refines by anchor origin with a
//    coarse fallback. No feed, no grant, or legacy silence resolves
//    null — never a guess.
const PAIR = { agency_id: 42, user_id: 7 };
const GRANT_TS = "2026-09-07T10:00:00Z";
assert(
  resolveMembershipPath(
    [auditEntry({ id: 301, action: "joined", invitation_id: 9, timestamp: GRANT_TS })],
    PAIR,
    [],
  ) === "accepted-invitation",
  "invitation-linked join resolves the invitation arm",
);
assert(
  resolveMembershipPath(
    [auditEntry({ id: 302, action: "joined", timestamp: GRANT_TS })],
    PAIR,
    [joinRow({})],
  ) === "approved-request",
  "fresh-anchor join resolves the coarse approved arm",
);
assert(
  resolveMembershipPath(
    [auditEntry({ id: 303, action: "joined", timestamp: GRANT_TS })],
    PAIR,
    [joinRow({ reapplied_from_request_id: 40 })],
  ) === "approved-reapplication",
  "reapplied anchor refines to approved reapplication",
);
assert(
  resolveMembershipPath(
    [auditEntry({ id: 304, action: "joined", timestamp: GRANT_TS })],
    PAIR,
    [joinRow({ reactivation_requested_by: 7 })],
  ) === "approved-reactivation",
  "reactivation anchor refines to approved reactivation",
);
assert(
  resolveMembershipPath(
    [
      auditEntry({ id: 305, action: "joined", timestamp: GRANT_TS }),
      {
        source_type: "review_request",
        join_request_id: 41,
        timestamp: GRANT_TS,
        agency_id: 42,
        user_id: 7,
      } as unknown as MembershipTimelineEntry,
    ],
    PAIR,
    [joinRow({})],
  ) === "approved-reconsideration",
  "own-id appeal refines to approved reconsideration",
);
assert(
  resolveMembershipPath(
    [auditEntry({ id: 306, action: "approved", timestamp: GRANT_TS })],
    PAIR,
    [joinRow({ reapplied_from_request_id: 40 })],
  ) === "approved-reapplication",
  "approved audit refines by anchor origin",
);
assert(
  resolveMembershipPath(
    [auditEntry({ id: 307, action: "joined", timestamp: GRANT_TS })],
    PAIR,
    [],
  ) === "approved-request",
  "anchorless join falls back to the coarse approved arm",
);
assert(
  resolveMembershipPath(
    [
      auditEntry({ id: 308, action: "joined", invitation_id: 9, timestamp: GRANT_TS }),
      auditEntry({ id: 309, action: "reinstated", timestamp: "2026-09-09T10:00:00Z" }),
    ],
    PAIR,
    [],
  ) === "reinstated",
  "latest grant wins: reinstatement after invitation join",
);
assert(
  resolveMembershipPath([], PAIR, []) === null &&
    resolveMembershipPath(null, PAIR, []) === null &&
    resolveMembershipPath(
      [
        auditEntry({ id: 310, action: "invited", timestamp: GRANT_TS }),
        auditEntry({ id: 311, action: "revoked", timestamp: "2026-09-08T10:00:00Z" }),
      ],
      PAIR,
      [],
    ) === null,
  "empty, missing, and grantless feeds resolve null",
);
assert(
  resolveMembershipPath(
    [
      auditEntry({
        id: 312,
        action: "joined",
        invitation_id: 9,
        timestamp: "2026-09-09T10:00:00Z",
        agency_id: 99,
      }),
      auditEntry({ id: 313, action: "joined", timestamp: GRANT_TS }),
    ],
    PAIR,
    [joinRow({})],
  ) === "approved-request",
  "pair scoping ignores newer grants from other agencies",
);
assert(
  resolveMembershipPath(
    [
      auditEntry({ id: 314, action: "joined", invitation_id: 9, timestamp: GRANT_TS }),
      auditEntry({ id: 315, action: "revoked", timestamp: "2026-09-08T10:00:00Z" }),
    ],
    PAIR,
    [],
  ) === "accepted-invitation" &&
    composeRecordAmbient({
      scanned: null,
      standing: REVOKED,
      ...AGENCY,
      membershipPath: "accepted-invitation",
    })?.text === "Zed is currently revoked. They can request a review.",
  "resolver reports the latest grant; standing decides the render",
);

// 2b. Legacy invitation-accept inference (item 1, tightened): a bare
//     granting audit resolves the invitation arm ONLY on an authoritative
//     accepted-at match (Rule B). A matching join anchor proves a direct
//     approval; an old-invitation signal with neither proof is genuine
//     ambiguity (quiet, null); a bare grant with no invitation signal at
//     all is a plain approval. Rule B is exact per event.
const LEGACY_GRANT_TS = "2026-06-27T10:00:00Z";
const legacyFeed = [
  auditEntry({ id: 401, action: "invited", timestamp: "2026-06-26T10:00:00Z" }),
  auditEntry({ id: 402, action: "joined", timestamp: LEGACY_GRANT_TS }),
];
function acceptedInvite(partial: Record<string, unknown>): InvitationAcceptRow {
  return {
    invitation_id: 55,
    agency_id: 42,
    invited_user_id: 7,
    accepted_at: LEGACY_GRANT_TS,
    ...partial,
  };
}
assert(
  resolveMembershipPath(legacyFeed, PAIR, [], [acceptedInvite({})]) === "accepted-invitation",
  "anchored accept: Rule B accepted-at match resolves the invitation arm",
);
assert(
  resolveMembershipPath(legacyFeed, PAIR, [joinRow({ decided_at: LEGACY_GRANT_TS })]) === "approved-request",
  "matching join anchor proves a direct approval over the invite signal",
);
assert(
  resolveMembershipPath(legacyFeed, PAIR, []) === null,
  "genuine ambiguity: old-invitation signal with neither proof goes quiet",
);
assert(
  resolveMembershipPath(
    [auditEntry({ id: 403, action: "joined", timestamp: LEGACY_GRANT_TS })],
    PAIR,
    [],
  ) === "approved-request",
  "plain approval with no invitation history resolves the approved arm",
);
assert(
  resolveMembershipPath(
    legacyFeed,
    PAIR,
    [joinRow({ decided_at: LEGACY_GRANT_TS })],
    [acceptedInvite({ accepted_at: "2026-06-27T12:00:00Z" })],
  ) === "approved-request",
  "off-window invitation plus anchor stays on the approved arm",
);
assert(
  resolveMembershipPath(
    [auditEntry({ id: 403, action: "joined", timestamp: LEGACY_GRANT_TS })],
    PAIR,
    [],
    [acceptedInvite({ agency_id: 99 })],
  ) === "approved-request",
  "foreign-pair invitation never flips a signal-less grant",
);

// 2c. Fix C target: path first, standing second on active rows — the
//     Withdrawn reference sentence and the Cancelled incident sentence.
const SAATER = { viewerIsApplicant: false, seekerName: "Saater Apine" } as const;
assert(
  composeRecordAmbient({
    scanned: { text: "This invitation was resolved in Approved.", tone: "neutral" },
    standing: ACTIVE,
    ...SAATER,
    membershipPath: "approved-reapplication",
  })?.text ===
    "This invitation was resolved in Approved. Saater Apine is now a member through approved reapplication." &&
    composeRecordAmbient({
      scanned: { text: "This application was resolved in Approved.", tone: "neutral" },
      standing: ACTIVE,
      ...SAATER,
      membershipPath: "approved-reapplication",
    })?.text ===
      "This application was resolved in Approved. Saater Apine is now a member through approved reapplication.",
  "composed active member sentence names the resolved path then the approved-reapplication standing",
);
// 2d. Membership-standing funnel forwards the resolved path on active
//     standings and ignores it on non-active standings.
assert(
  resolveMembershipStandingAmbient({
    standing: ACTIVE,
    viewerIsApplicant: false,
    seekerName: "Saater Apine",
    membershipPath: "reinstated",
    downstream: [
      auditEntry({ id: 320, action: "revoked", timestamp: "2026-09-08T10:00:00Z" }),
      auditEntry({ id: 321, action: "reinstated", timestamp: "2026-09-09T10:00:00Z" }),
    ],
  })?.text ===
    "Membership reinstated and active. Saater Apine is now a member through reinstatement." &&
    resolveMembershipStandingAmbient({
      standing: REVOKED,
      viewerIsApplicant: true,
      agencyName: "Beta",
      membershipPath: "reinstated",
    })?.text === "Your membership with Beta is currently revoked. You can request a review from the Revoked tab.",
  "resolveMembershipStandingAmbient forwards membershipPath on active rows only",
);

// 3. Wiring: both invitation cards on both sides resolve through the
//    shared function, and no component passes a hardcoded literal.
const seekerSource = readFileSync(
  join(process.cwd(), "src", "features", "agencies", "components", "MyJoinRequestsClient.tsx"),
  "utf8",
);
const agencySource = readFileSync(
  join(process.cwd(), "src", "features", "agencies", "components", "AgencyMembersClient.tsx"),
  "utf8",
);
const seekerWithdrawnStart = seekerSource.indexOf('invitationSubTab === "withdrawn"');
const seekerWithdrawnEnd = seekerSource.indexOf('activeTab === "memberships"', seekerWithdrawnStart);
assert(
  seekerWithdrawnStart !== -1 && seekerWithdrawnEnd > seekerWithdrawnStart,
  "seeker withdrawn invitation branch bounds found",
);
const seekerWithdrawnBranch = seekerSource.slice(seekerWithdrawnStart, seekerWithdrawnEnd);
assert(
  seekerWithdrawnBranch.includes("composeRecordAmbient") &&
    seekerWithdrawnBranch.includes("resolveMembershipPath"),
  "seeker withdrawn card resolves its path through the shared function",
);
const agencyWithdrawnStart = agencySource.indexOf('invitationSubTab === "withdrawn"');
const agencyWithdrawnEnd = agencySource.indexOf('activeTab === "suspended"', agencyWithdrawnStart);
assert(
  agencyWithdrawnStart !== -1 && agencyWithdrawnEnd > agencyWithdrawnStart,
  "agency withdrawn invitation branch bounds found",
);
const agencyWithdrawnBranch = agencySource.slice(agencyWithdrawnStart, agencyWithdrawnEnd);
assert(
  agencyWithdrawnBranch.includes("composeRecordAmbient") &&
    agencyWithdrawnBranch.includes("resolveMembershipPath"),
  "agency withdrawn card resolves its path through the shared function",
);
const seekerAcceptedStart = seekerSource.indexOf('invitationSubTab === "accepted"');
const seekerAcceptedEnd = seekerSource.indexOf('invitationSubTab === "rejected"', seekerAcceptedStart);
const agencyAcceptedStart = agencySource.indexOf('invitationSubTab === "accepted"');
const agencyAcceptedEnd = agencySource.indexOf('invitationSubTab === "rejected"', agencyAcceptedStart);
assert(
  seekerAcceptedStart !== -1 &&
    seekerAcceptedEnd > seekerAcceptedStart &&
    agencyAcceptedStart !== -1 &&
    agencyAcceptedEnd > agencyAcceptedStart,
  "accepted invitation branch bounds found on both sides",
);
assert(
  seekerSource.slice(seekerAcceptedStart, seekerAcceptedEnd).includes("resolveMembershipPath") &&
    agencySource.slice(agencyAcceptedStart, agencyAcceptedEnd).includes("resolveMembershipPath"),
  "accepted cards resolve their path through the shared function",
);
assert(
  !seekerSource.includes('membershipPath: "') && !agencySource.includes('membershipPath: "'),
  "no card passes a hardcoded membership literal",
);

// 3a. Membership tabs: every membership-standing header ambient call site
//     on both sides resolves membershipPath through the shared function
//     (Suspended/Left/Revoked; Revoked keeps reinstated active cards).
const seekerMembershipBranches: Array<[string, string, string]> = [
  ["membership suspended", 'membershipSubTab === "suspended"', 'membershipSubTab === "left"'],
  ["membership left", 'membershipSubTab === "left"', 'membershipSubTab === "revoked"'],
  ["membership revoked", 'membershipSubTab === "revoked"', 'membershipSubTab === "blocked"'],
];
for (const [label, start, end] of seekerMembershipBranches) {
  const startAt = seekerSource.indexOf(start);
  const endAt = seekerSource.indexOf(end, startAt + start.length);
  const branch = startAt !== -1 && endAt > startAt ? seekerSource.slice(startAt, endAt) : "";
  assert(
    branch.includes("resolveMembershipStandingAmbient") &&
      branch.includes("membershipPath: resolveMembershipPath("),
    `seeker ${label} card resolves membershipPath through the shared function`,
  );
}
const agencyMembershipBranches: Array<[string, string, string]> = [
  ["membership suspended", 'activeTab === "suspended"', 'activeTab === "leftCancelled"'],
  ["membership left", 'activeTab === "leftCancelled"', 'activeTab === "revoked"'],
  ["membership revoked", 'activeTab === "revoked"', 'activeTab === "blocked"'],
];
for (const [label, start, end] of agencyMembershipBranches) {
  const startAt = agencySource.indexOf(start);
  const endAt = agencySource.indexOf(end, startAt + start.length);
  const branch = startAt !== -1 && endAt > startAt ? agencySource.slice(startAt, endAt) : "";
  assert(
    branch.includes("resolveMembershipStandingAmbient") &&
      branch.includes("membershipPath: resolveMembershipPath("),
    `agency ${label} card resolves membershipPath through the shared function`,
  );
}

// 3b. Fix C coverage: every non-pending pair-card ambient call site on
//     both sides resolves membershipPath through the shared function
//     (join Approved/Rejected/Expired/Cancelled; invitation
//     Accepted/Rejected/Expired; Accepted/Withdrawn already pinned).
//     Pending branches stay unwired.
const agencyAmbientBranches: Array<[string, string, string]> = [
  ["join approved", 'requestSubTab === "approved"', 'requestSubTab === "rejected"'],
  ["join rejected", 'requestSubTab === "rejected"', 'requestSubTab === "expired"'],
  ["join expired", 'requestSubTab === "expired"', "No cancelled requests"],
  ["join cancelled", "No cancelled requests", 'invitationSubTab === "pending"'],
  ["invitation accepted", 'invitationSubTab === "accepted"', 'invitationSubTab === "rejected"'],
  ["invitation rejected", 'invitationSubTab === "rejected"', 'invitationSubTab === "expired"'],
  ["invitation expired", 'invitationSubTab === "expired"', 'invitationSubTab === "withdrawn"'],
];
for (const [label, start, end] of agencyAmbientBranches) {
  const startAt = agencySource.indexOf(start);
  const endAt = agencySource.indexOf(end, startAt + start.length);
  const branch = startAt !== -1 && endAt > startAt ? agencySource.slice(startAt, endAt) : "";
  assert(
    (branch.includes("composeRecordAmbient") || branch.includes("resolveActivePairAmbient")) &&
      branch.includes("membershipPath: resolveMembershipPath("),
    `agency ${label} card resolves membershipPath through the shared function`,
  );
}
const seekerAmbientBranches: Array<[string, string, string]> = [
  ["invitation accepted", 'invitationSubTab === "accepted"', 'invitationSubTab === "rejected"'],
  ["invitation rejected", 'invitationSubTab === "rejected"', 'invitationSubTab === "expired"'],
  ["invitation expired", 'invitationSubTab === "expired"', 'invitationSubTab === "withdrawn"'],
  ["join approved", 'requestSubTab === "approved"', 'requestSubTab === "rejected"'],
  ["join rejected", 'requestSubTab === "rejected"', 'requestSubTab === "expired"'],
  ["join expired", 'requestSubTab === "expired"', "No cancelled requests"],
  ["join cancelled", "No cancelled requests", "Registry-driven dialogs"],
];
for (const [label, start, end] of seekerAmbientBranches) {
  const startAt = seekerSource.indexOf(start);
  const endAt = seekerSource.indexOf(end, startAt + start.length);
  const branch = startAt !== -1 && endAt > startAt ? seekerSource.slice(startAt, endAt) : "";
  assert(
    (branch.includes("composeRecordAmbient") || branch.includes("resolveActivePairAmbient")) &&
      branch.includes("membershipPath: resolveMembershipPath("),
    `seeker ${label} card resolves membershipPath through the shared function`,
  );
}
const agencyPendingBranches: Array<[string, string, string]> = [
  ["join pending", 'requestSubTab === "pending"', 'requestSubTab === "approved"'],
  ["invitation pending", 'invitationSubTab === "pending"', 'invitationSubTab === "accepted"'],
];
for (const [label, start, end] of agencyPendingBranches) {
  const startAt = agencySource.indexOf(start);
  const endAt = agencySource.indexOf(end, startAt + start.length);
  const branch = startAt !== -1 && endAt > startAt ? agencySource.slice(startAt, endAt) : "";
  assert(
    branch.length > 0 && !branch.includes("membershipPath: resolveMembershipPath("),
    `agency ${label} card stays unwired (pending scope excluded)`,
  );
}
const seekerPendingBranches: Array<[string, string, string]> = [
  ["invitation pending", 'invitationSubTab === "pending"', 'invitationSubTab === "accepted"'],
  ["join pending", 'requestSubTab === "pending"', 'requestSubTab === "approved"'],
];
for (const [label, start, end] of seekerPendingBranches) {
  const startAt = seekerSource.indexOf(start);
  const endAt = seekerSource.indexOf(end, startAt + start.length);
  const branch = startAt !== -1 && endAt > startAt ? seekerSource.slice(startAt, endAt) : "";
  assert(
    branch.length > 0 && !branch.includes("membershipPath: resolveMembershipPath("),
    `seeker ${label} card stays unwired (pending scope excluded)`,
  );
}

if (failures > 0) {
  console.error(`\n${failures} assertion(s) failed`);
  process.exit(1);
}
console.log("\nAll membership-path checks passed.");
