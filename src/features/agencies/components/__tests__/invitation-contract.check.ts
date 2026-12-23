/**
 * Invitation per-tab contract checks (Tier-1 invitations crossover): the
 * shared-resolver ambient strings for the rebuilt Pending/Withdrawn tabs,
 * the column-driven invitation timeline rows, and the Withdrawn decision
 * result filter. Verbatim copy — any drift fails.
 *
 * Run: pnpm exec tsx src/features/agencies/components/__tests__/invitation-contract.check.ts
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  isAgencyRequestedExpiredInvitation,
  isReactivationMarkerBlocking,
  pendingDuplicateNounForKind,
  resolveInvitationExpiredAgencyText,
  resolveInvitationExpiredOfferedAgencyText,
  resolveInvitationExpiredOfferedSeekerText,
  resolveInvitationExpiredRequestedAgencyText,
  resolveInvitationExpiredRequestedSeekerText,
  resolveInvitationExpiredSeekerText,
  resolveInvitationPendingAgencyText,
  resolveInvitationPendingSeekerText,
  resolveReactivatedPendingSeekerText,
  resolveMultipathResolvedPath,
  resolveCancelledApplicationAmbient,
  resolveInvitationWithdrawnAgencyText,
  resolveInvitationWithdrawnInterestAgencyText,
  resolveInvitationWithdrawnInterestSeekerText,
  resolveInvitationWithdrawnSeekerText,
  resolveInviteeName,
  resolveMachineCloseReasonText,
  resolvePairAmbient,
  resolvePairAmbientForRecords,
  resolvePriorInvitationContextLine,
  type PairAmbientInput,
} from "@/lib/membership-lifecycle-messages";
import { formatMembershipDateTime } from "@/lib/membership-dates";
import {
  annotateCloseWording,
  annotateReactivationAcceptedJoins,
  collectReactivationRejectedInvitationIds,
  countDistinctEntities,
  getAcceptedInvitationDownstreamEvents,
  getInvitationDecisionResults,
  getInvitationPostAnchorDownstreamEvents,
  getJoinPostAnchorDownstreamEvents,
  groupAgencyInvitationCycles,
  groupMyInvitationCycles,
  isMachineClosedInvitation,
  isMultipathSupersededReason,
  isReactivationFlavoredClose,
  normalizeInviteeEmail,
  pairHasUnresolvedMembershipAppeal,
  resolveAcceptedInvitationTimeline,
  resolveAgencyIsVerified,
  resolveCardTerminalAnchor,
  resolveDownstreamResolution,
  resolveInvitationColumnTimeline,
  resolveInvitationDecided,
  resolveInvitationMultipathResolution,
  resolveInviteTargetVerdict,
  resolveInviteeHeaderQualifiers,
  resolveJoinCardPairResolution,
  resolveJoinExpiredPairResolution,
  resolveJoinPairResolution,
  resolveMultipathResolution,
  resolveOpenPairItem,
  resolveRowAmbientResolution,
  scopeRejectedInvitationHistory,
} from "../membershipHistory";
import type { AgencyInvitationResponse, MembershipTimelineEntry } from "@/types";

let failures = 0;
function assert(condition: boolean, message: string) {
  if (!condition) {
    failures += 1;
    console.error(`FAIL: ${message}`);
  } else {
    console.log(`ok: ${message}`);
  }
}

function invitation(
  partial: Partial<AgencyInvitationResponse> & { invitation_id: number },
): AgencyInvitationResponse {
  return {
    agency_id: 42,
    agency_name: "Apine Real Estate",
    email: "seeker@example.com",
    status: "pending",
    created_at: "2026-10-01T10:00:00Z",
    updated_at: "2026-10-01T10:00:00Z",
    expires_at: "2026-10-31T10:00:00Z",
    ...partial,
  } as AgencyInvitationResponse;
}

function feedEntry(
  partial: Partial<MembershipTimelineEntry> & { id: number },
): MembershipTimelineEntry {
  return {
    source_type: "audit_event",
    timestamp: "2026-10-05T10:00:00Z",
    ...partial,
  } as MembershipTimelineEntry;
}

// 1. Pending descriptions, per viewer, verbatim: the event restated
//    with its direction.
assert(
  resolveInvitationPendingAgencyText({ name: "seeker@example.com" }) ===
    "Invitation is pending a response from seeker@example.com.",
  "pending agency ambient is verbatim",
);
assert(
  resolveInvitationPendingSeekerText({ agencyName: "Apine Real Estate" }) ===
    "Apine Real Estate has invited you to join their agency.",
  "pending seeker description is verbatim",
);
// Rule 21: merged reactivated rows on seeker Pending read as pending —
// the "Reactivation requested" canonical row lives on Expired only.
assert(
  resolveReactivatedPendingSeekerText({ agencyName: "Apine Real Estate" }) ===
    "Apine Real Estate has reactivated your expired invitation.",
  "reactivated pending description is verbatim",
);
const pendingSectionSource = readFileSync(
  join(process.cwd(), "src", "features", "agencies", "components", "MyJoinRequestsClient.tsx"),
  "utf8",
);
assert(
  pendingSectionSource.includes('kind: "invitation-pending-reactivated"') &&
    !pendingSectionSource.includes("Reactivation requested\n"),
  "seeker Pending expired section renders the pending description, never the history label",
);
// Item 6: in-tab Pending rows resolve through the dispatcher — same
// contract primitives, caution tone, no route (direct render into
// <PairAmbientText/>, never composed: action-tab purity).
assert(
  resolvePairAmbient({ kind: "invitation-pending", viewerIsApplicant: true, agencyName: "Beta" })?.text ===
    "Beta has invited you to join their agency." &&
    resolvePairAmbient({ kind: "invitation-pending", viewerIsApplicant: true, agencyName: "Beta" })?.tone === "caution" &&
    resolvePairAmbient({ kind: "invitation-pending", viewerIsApplicant: false, seekerName: "Zed" })?.text ===
      "Invitation is pending a response from Zed." &&
    resolvePairAmbient({ kind: "invitation-pending", viewerIsApplicant: false, seekerName: "Zed" })?.routeKind === undefined &&
    resolvePairAmbient({ kind: "invitation-pending-reactivated", viewerIsApplicant: true, agencyName: "Beta" })?.text ===
      "Beta has reactivated your expired invitation." &&
    resolvePairAmbient({ kind: "invitation-pending-reactivated", viewerIsApplicant: false, seekerName: "Zed" })?.text ===
      "Invitation is pending a response from Zed." &&
    resolvePairAmbient({ kind: "application-pending-reactivated", viewerIsApplicant: true, agencyName: "Beta" })?.text ===
      "Beta has reactivated your expired application." &&
    resolvePairAmbient({ kind: "application-pending-reactivated", viewerIsApplicant: true, agencyName: "Beta" })?.tone ===
      "caution" &&
    resolvePairAmbient({ kind: "application-pending-reactivated", viewerIsApplicant: false, agencyName: "Beta" }) === null,
  "in-tab pending kinds resolve contract text with caution, application reactivation is seeker-only",
);

// 2. Withdrawn seeker ambient, verbatim.
assert(
  resolveInvitationWithdrawnSeekerText({ agencyName: "Apine Real Estate" }) ===
    "Apine Real Estate has withdrawn their invitation to you. You can express interest.",
  "withdrawn seeker ambient is verbatim",
);

// 3. Column timeline: Sent always; Withdrawn/Expired/Interest iff set.
const pendingRows = resolveInvitationColumnTimeline(invitation({ invitation_id: 1 }));
assert(
  pendingRows.length === 1 && pendingRows[0]?.action === "sent",
  "pending invitation yields Sent only",
);
const withdrawnRows = resolveInvitationColumnTimeline(
  invitation({ invitation_id: 2, status: "withdrawn", withdrawn_at: "2026-10-03T10:00:00Z" }),
);
assert(
  withdrawnRows.map((r) => r.action).join(",") === "sent,withdrawn",
  "withdrawn invitation yields Sent, Withdrawn",
);
const interestRows = resolveInvitationColumnTimeline(
  invitation({
    invitation_id: 3,
    status: "withdrawn",
    withdrawn_at: "2026-10-03T10:00:00Z",
    interest_expressed_at: "2026-10-04T10:00:00Z",
  }),
);
assert(
  interestRows.map((r) => r.action).join(",") === "sent,withdrawn,interest_expressed",
  "interest adds an Interest expressed row",
);
const expiredRows = resolveInvitationColumnTimeline(
  invitation({ invitation_id: 4, status: "expired" }),
);
assert(
  expiredRows.map((r) => r.action).join(",") === "sent,expired",
  "expired invitation yields Sent, Expired",
);
assert(
  expiredRows[1]?.timestamp === "2026-10-31T10:00:00Z",
  "expired row carries the expiry timestamp",
);
const requestedRows = resolveInvitationColumnTimeline(
  invitation({
    invitation_id: 5,
    status: "expired",
    reactivation_requested_at: "2026-11-05T10:00:00Z",
    reactivation_requested_by: 7,
    invited_user_id: 7,
  }),
);
assert(
  requestedRows.map((r) => r.action).join(",") === "sent,expired,reactivation_requested",
  "requested reactivation adds an Invitation reactivation requested row",
);
assert(
  requestedRows[2]?.author_role === "seeker",
  "own request attributes the seeker",
);
assert(
  resolveInvitationColumnTimeline(
    invitation({
      invitation_id: 6,
      status: "expired",
      reactivation_requested_at: "2026-11-05T10:00:00Z",
      reactivation_requested_by: 2,
      invited_user_id: 7,
    }),
  )[2]?.author_role === "agency",
  "agency request attributes the agency",
);
assert(
  resolveInvitationColumnTimeline(
    invitation({
      invitation_id: 7,
      status: "expired",
      reactivation_requested_at: "2026-11-05T10:00:00Z",
      invited_user_id: 7,
    }),
  )[2]?.author_role === "seeker",
  "unstamped rows fall back to seeker (historic request rendering, never a guessed offer)",
);

// 4. Decision results: only terminal interest-path outcomes pass —
//    column rows carry the lifecycle, so feed lifecycle rows stay out.
const results = getInvitationDecisionResults([
  feedEntry({ id: 1, action: "invited" }),
  feedEntry({ id: 2, action: "withdrawn" }),
  feedEntry({ id: 3, action: "interest_expressed" }),
  feedEntry({ id: 4, action: "reactivation_rejected" }),
  feedEntry({ id: 5, action: "joined", invitation_id: 9 }),
]);
assert(
  results.map((r) => r.action).join(",") === "reactivation_rejected,joined",
  "only terminal outcomes pass the decision filter",
);
assert(
  getInvitationDecisionResults([feedEntry({ id: 6, action: "reactivated" })]).length === 0,
  "reactivation lifecycle rows stay out of results",
);
assert(
  getInvitationDecisionResults([
    feedEntry({ id: 7, action: "reactivation_rejected", reason: "SYS_CLOSE:BLOCK" }),
    feedEntry({ id: 8, action: "reactivation_rejected", reason: "Not a fit" }),
    feedEntry({ id: 9, action: "joined", reason: "SYS_CLOSE:BLOCK" }),
  ]).map((r) => r.id).join(",") === "8,9",
  "machine reactivation declines leave decision rows; human declines and wins ride",
);
assert(
  getInvitationDecisionResults([
    feedEntry({ id: 11, action: "rejected", invitation_id: 9, reason: "Timing is bad" }),
    feedEntry({ id: 12, action: "rejected", reason: "Join-side verdict" }),
    feedEntry({ id: 13, action: "rejected", invitation_id: 9, reason: "SYS_CLOSE:BLOCK" }),
  ]).map((r) => r.id).join(",") === "11",
  "noted native declines ride invitation-scoped; join-side and machine rejected rows stay out",
);
assert(
  resolveInvitationDecided({ status: "accepted" }, []) === true &&
    resolveInvitationDecided(
      { status: "expired" },
      [feedEntry({ id: 10, action: "reactivation_rejected", reason: "SYS_CLOSE:BLOCK" })],
    ) === true &&
    resolveInvitationDecided(
      { status: "expired" },
      [feedEntry({ id: 11, action: "reactivation_rejected", reason: "Not a fit" })],
    ) === true &&
    resolveInvitationDecided({ status: "expired" }, []) === false,
  "decided reads live status plus any feed decline, human or machine",
);

// 5. Prior-invitation context line (agency Pending card): shape and slot
// wiring pinned verbatim; datetimes render through the central formatter
// (expected values use it directly so the pin holds in any timezone).
assert(
  resolvePriorInvitationContextLine({
    sent_at: "2026-10-01T10:00:00Z",
    rejected_at: "2026-10-03T10:00:00Z",
  }) ===
    `Previously invited ${formatMembershipDateTime("2026-10-01T10:00:00Z")}, declined ${formatMembershipDateTime("2026-10-03T10:00:00Z")}`,
  "context line is verbatim with both datetimes",
);
assert(
  resolvePriorInvitationContextLine({
    sent_at: "2026-10-01T10:00:00Z",
    rejected_at: null,
  }) === `Previously invited ${formatMembershipDateTime("2026-10-01T10:00:00Z")}`,
  "context line degrades without a declined datetime",
);
{
  const agencySource = readFileSync(
    join(process.cwd(), "src", "features", "agencies", "components", "AgencyMembersClient.tsx"),
    "utf8",
  );
  const joinPendingStart = agencySource.indexOf('{requestSubTab === "pending" ? (');
  const joinApprovedStart = agencySource.indexOf('requestSubTab === "approved" ?', joinPendingStart);
  assert(
    joinPendingStart !== -1 && joinApprovedStart > joinPendingStart,
    "agency join Pending slice located for prior-invitation callout pin",
  );
  const joinPendingSlice = agencySource.slice(joinPendingStart, joinApprovedStart);
  assert(
    /<PairAmbientText[\s\S]*?text=\{resolvePriorInvitationContextLine\(request\.prior_invitation\)\}[\s\S]*?tone="neutral"[\s\S]*?\/>/.test(
      joinPendingSlice,
    ),
    "agency Pending prior-invitation context line renders through PairAmbientText with neutral tone",
  );
}

// 6. U-041 Applied emission removed (lead ruling, this session):
//    invitation Rejected cards render column lifecycle only; later
//    applications live on join surfaces and in History.

// 7. Invitee display name: registered accounts render as Invitee, the
//    invitation payload carries no display names.
assert(
  resolveInviteeName({ email: "a@example.com", invited_user_id: 7 }) === "Invitee",
  "registered invitee renders as Invitee",
);
assert(
  resolveInviteeName({ email: "a@example.com", invited_user_id: null }) === "a@example.com",
  "unregistered invitee renders as email",
);
assert(
  resolveInviteeName({ email: "a@example.com", invited_user_id: 7, invitee_display_name: "Ada Obi" }) ===
    "Ada Obi",
  "served display name wins over Invitee",
);
assert(
  resolveInviteeName({ email: "a@example.com", invited_user_id: 7, invitee_display_name: "" }) ===
    "Invitee",
  "blank display name falls back to Invitee",
);
assert(
  resolveInviteeName({ email: "a@example.com", invited_user_id: 7, invitee_display_name: null }) ===
    "Invitee",
  "null display name falls back to Invitee",
);

// 8. Expired matrix ambients, per viewer and state, verbatim.
assert(
  resolveInvitationExpiredSeekerText({ agencyName: "Apine Real Estate" }) ===
    "Your invitation from Apine Real Estate has expired. You can request reactivation, or wait for them to reach out.",
  "expired initial seeker ambient is verbatim",
);
assert(
  resolveInvitationExpiredAgencyText({ name: "Invitee" }) ===
    "Invitation to Invitee has expired. Reactivation can be offered.",
  "expired initial agency ambient is verbatim",
);
assert(
  resolveInvitationExpiredRequestedSeekerText({ agencyName: "Apine Real Estate" }) ===
    "Your reactivation request is pending a response from Apine Real Estate.",
  "expired requested seeker ambient is verbatim",
);
assert(
  resolveInvitationExpiredRequestedAgencyText({ name: "Invitee" }) ===
    "Invitee has requested to reactivate their expired invitation. Respond to it in Review Requests.",
  "expired requested agency ambient is verbatim",
);
assert(
  resolveInvitationExpiredOfferedSeekerText({ agencyName: "Apine Real Estate" }) ===
    "Apine Real Estate has offered to reactivate your expired invitation. Respond to it in Pending.",
  "expired offered seeker ambient is verbatim",
);
assert(
  resolveInvitationExpiredOfferedAgencyText({ name: "Invitee" }) ===
    "Reactivation offer is pending a response from Invitee.",
  "expired offered agency ambient is verbatim",
);

// 9. Withdrawn matrix ambients: agency initial + interest, seeker interest.
assert(
  resolveInvitationWithdrawnAgencyText({ name: "Invitee" }) ===
    "Invitee can see their withdrawn invitation. They can express interest.",
  "withdrawn initial agency ambient is verbatim",
);
assert(
  resolveInvitationWithdrawnInterestAgencyText({ name: "Invitee" }) ===
    "Invitee has expressed interest in their withdrawn invitation. Respond to it in Review Requests.",
  "withdrawn interest agency ambient is verbatim",
);
assert(
  resolveInvitationWithdrawnInterestSeekerText({ agencyName: "Apine Real Estate" }) ===
    "Your expression of interest is pending a response from Apine Real Estate.",
  "withdrawn interest seeker ambient is verbatim",
);

// 10. Rejected cards carry no stale prose: the invitation-rejected
//     kind is gone (§7) — Rejected ambients resolve standing plus
//     the standing-gated suggestion at the combiner. (Pin lives in
//     standing-matrix §5; the branch-structure pin lives in
//     invitation-reject.)

// 11. Agency-requested expired rows (seeker Pending merge): expired with a
//     live request from someone other than the invitee, viewer is invitee.
const agencyReqRow = {
  status: "expired",
  reactivation_requested_at: "2026-11-20T10:00:00Z",
  reactivation_requested_by: 2,
  invited_user_id: 7,
};
assert(
  isAgencyRequestedExpiredInvitation(agencyReqRow, 7) === true,
  "agency request merges for the invitee",
);
assert(
  isAgencyRequestedExpiredInvitation(
    { ...agencyReqRow, reactivation_requested_by: 7 },
    7,
  ) === false,
  "own request never merges",
);
assert(
  isAgencyRequestedExpiredInvitation({ ...agencyReqRow, status: "pending" }, 7) === false,
  "non-expired rows never merge",
);
assert(
  isAgencyRequestedExpiredInvitation(
    { status: "expired", reactivation_requested_at: null, reactivation_requested_by: null, invited_user_id: 7 },
    7,
  ) === false,
  "unrequested rows never merge",
);
assert(
  isAgencyRequestedExpiredInvitation(agencyReqRow, null) === false,
  "no merge without a viewer",
);
assert(
  isAgencyRequestedExpiredInvitation(agencyReqRow, 9) === false,
  "no merge for other viewers",
);

// 12. U-030 Accepted downstream: ONLY revoked/reinstated strictly after
//     accepted_at, ascending. The card dates already speak for the
//     invitation lifecycle, so lifecycle rows stay out (no repetition).
//     Agency view requires the stamped invitee pair; applicant view
//     trusts own-feed membership so NULLs attest.
const acceptedInvitation = invitation({
  invitation_id: 11,
  agency_id: 467,
  invited_user_id: 7,
  status: "accepted",
  accepted_at: "2026-11-20T10:00:00Z",
});
const acceptedFeed = [
  feedEntry({ id: 1, action: "invited", invitation_id: 11, timestamp: "2026-11-18T10:00:00Z", agency_id: 467, user_id: 7 }),
  feedEntry({ id: 2, action: "joined", invitation_id: 11, timestamp: "2026-11-20T10:00:00Z", agency_id: 467, user_id: 7 }),
  feedEntry({ id: 4, action: "revoked", timestamp: "2026-11-22T10:00:00Z", agency_id: 467, user_id: 7 }),
  feedEntry({ id: 5, action: "reinstated", timestamp: "2026-11-23T10:00:00Z", agency_id: 467, user_id: 7 }),
  feedEntry({ id: 6, action: "revoked", timestamp: "2026-11-19T10:00:00Z", agency_id: 467, user_id: 7 }),
  feedEntry({ id: 7, action: "cancelled", timestamp: "2026-11-24T10:00:00Z", agency_id: 467, user_id: 7 }),
  feedEntry({ id: 8, action: "revoked", timestamp: "2026-11-22T10:00:00Z", agency_id: 999, user_id: 7 }),
  feedEntry({ id: 9, action: "revoked", timestamp: "2026-11-22T10:00:00Z", agency_id: 467, user_id: 8 }),
];
const AGENCY_VIEWER = { viewerUserId: 2, viewerIsApplicant: false };
assert(
  getAcceptedInvitationDownstreamEvents(acceptedFeed, acceptedInvitation, AGENCY_VIEWER)
    .map((e) => e.action)
    .join(",") === "revoked,reinstated",
  "agency downstream shows post-accept revoked/reinstated only, ascending",
);
assert(
  getAcceptedInvitationDownstreamEvents(
    acceptedFeed.filter((e) => e.invitation_id === 11),
    acceptedInvitation,
    AGENCY_VIEWER,
  ).length === 0,
  "invitation-lifecycle rows never render twice (card dates speak)",
);
assert(
  getAcceptedInvitationDownstreamEvents(
    acceptedFeed,
    { ...acceptedInvitation, invited_user_id: null },
    AGENCY_VIEWER,
  ).length === 0,
  "agency view needs the stamped invitee pair for downstream",
);
assert(
  getAcceptedInvitationDownstreamEvents(
    acceptedFeed,
    { ...acceptedInvitation, accepted_at: null },
    AGENCY_VIEWER,
  ).length === 0,
  "no accepted_at means no downstream",
);
assert(
  getAcceptedInvitationDownstreamEvents(
    [
      feedEntry({ id: 10, action: "revoked", timestamp: "2026-11-22T10:00:00Z", agency_id: 467 }),
      feedEntry({ id: 11, action: "revoked", timestamp: "2026-11-22T10:00:00Z", agency_id: 467, user_id: 8 }),
    ],
    acceptedInvitation,
    { viewerUserId: 7, viewerIsApplicant: true },
  ).length === 1,
  "applicant view attests NULL subjects but excludes other users",
);
assert(
  getAcceptedInvitationDownstreamEvents(
    acceptedFeed,
    acceptedInvitation,
    { viewerUserId: null, viewerIsApplicant: true },
  ).length === 0,
  "applicant downstream needs a viewer",
);
assert(
  getAcceptedInvitationDownstreamEvents([], acceptedInvitation, AGENCY_VIEWER).length === 0,
  "empty feed yields no timeline",
);
assert(
  getAcceptedInvitationDownstreamEvents(acceptedFeed, acceptedInvitation, AGENCY_VIEWER, "2026-11-23T10:00:00Z")
    .map((e) => e.action)
    .join(",") === "revoked",
  "window end drops downstream at or past the next cycle start",
);

// 13. Invitee header qualifiers (Rule 20/24): one resolver over the
//     shared member map. Record present returns its lines; missing key
//     or missing invitee returns nothing (name-and-email headers stay).
const qualifierMembers = new Map([
  [7, { qualifiers: ["Sales", "2 active listings."] }],
  [9, { qualifiers: [] }],
]);
assert(
  JSON.stringify(resolveInviteeHeaderQualifiers(qualifierMembers, 7)) ===
    JSON.stringify(["Sales", "2 active listings."]),
  "member record returns its qualifier lines",
);
assert(
  resolveInviteeHeaderQualifiers(qualifierMembers, 42) === undefined,
  "unknown invitee returns nothing",
);
assert(
  resolveInviteeHeaderQualifiers(qualifierMembers, null) === undefined,
  "legacy invitee without a user id returns nothing",
);
assert(
  JSON.stringify(resolveInviteeHeaderQualifiers(qualifierMembers, 9)) ===
    JSON.stringify([]),
  "applicant-only record returns its empty lines",
);

// 13b. Directory header contract: /agents cards, the agent profile hero,
//     and the agency-details roster render person identity through the
//     shared TimelineHeader (no bespoke avatar/name blocks). Public
//     surfaces omit role, status, and recency (industry standard: no
//     relationship state or exact activity on public discovery); the hero
//     keeps page scale plus the person verification badge via dedicated
//     props, and the roster keeps whole-card navigation with contact
//     lines as plain-text qualifiers (no nested anchors).
const directoryCardSource = readFileSync(
  join(process.cwd(), "src", "features", "agents", "components", "AgentDirectoryClient.tsx"),
  "utf8",
);
const profileHeroSource = readFileSync(
  join(process.cwd(), "src", "features", "agents", "components", "AgentProfileHeader.tsx"),
  "utf8",
);
const agencyRosterSource = readFileSync(
  join(process.cwd(), "src", "features", "agencies", "components", "AgencyAgentRoster.tsx"),
  "utf8",
);
for (const [name, source] of [
  ["directory card", directoryCardSource],
  ["profile hero", profileHeroSource],
  ["agency roster", agencyRosterSource],
] as Array<[string, string]>) {
  assert(
    source.includes("<TimelineHeader") && source.includes('entity="person"'),
    `${name} renders person identity through TimelineHeader`,
  );
  assert(
    !source.includes("getInitials"),
    `${name} carries no bespoke initials block (canonical avatar owns it)`,
  );
  assert(
    !source.includes("lastSeen=") && !source.includes("role={") && !source.includes("status={"),
    `${name} omits recency, role, and status (public surface)`,
  );
}
assert(
  profileHeroSource.includes('layout="hero"') && profileHeroSource.includes("personVerified={"),
  "profile hero keeps page scale and the verification badge via dedicated props",
);
assert(
  agencyRosterSource.includes("qualifiers={[") && !agencyRosterSource.includes("email={"),
  "agency roster rides plain-text qualifiers (no nested anchors under whole-card navigation)",
);

// 13c. Roster phone slot (item 3): phone rides a first-class TimelineHeader
//     prop rendered under email — never concatenated into the email string
//     (the mailto workaround retires with the overload). Private roster
//     surfaces only: public cards keep contact in qualifiers or omit it.
const headerSlotSource = readFileSync(
  join(process.cwd(), "src", "features", "agencies", "components", "MembershipHistoryList.tsx"),
  "utf8",
);
const membersClientSource = readFileSync(
  join(process.cwd(), "src", "features", "agencies", "components", "AgencyMembersClient.tsx"),
  "utf8",
);
assert(
  headerSlotSource.includes("phone?: string | null") &&
    headerSlotSource.includes('{entity === "person" && phone ? (') &&
    !headerSlotSource.includes("email.split("),
  "header owns a first-class phone slot; the mailto workaround is gone",
);
assert(
  membersClientSource.includes("phone={agent.phone_number}") &&
    !membersClientSource.includes(" - ${agent.phone_number}"),
  "roster passes phone separately; the email overload is gone",
);
for (const [name, source] of [
  ["directory card", directoryCardSource],
  ["profile hero", profileHeroSource],
  ["agency roster", agencyRosterSource],
] as Array<[string, string]>) {
  assert(!source.includes("phone={"), `${name} carries no phone slot (private-surface only)`);
}
assert(
  !agencyRosterSource.includes('"Real estate agent"'),
  "agency roster leaves specialization blank when the agent entered none",
);

// 13d. Header contact actions + role wording: the email line opens the
//     mailer, the phone line opens the dialer, the name links only to
//     the public profile (never mailto), and the role renders through
//     the shared label map instead of leaking the enum.
assert(
  headerSlotSource.includes("mailto:${email.trim()}") &&
    headerSlotSource.includes("tel:${phone.replace") &&
    !headerSlotSource.includes("mailtoHref"),
  "header contact lines link mailto/tel; the name never mailtos",
);
assert(
  headerSlotSource.includes("{formatRoleLabel(role)}"),
  "header role renders through the shared label map",
);
const withdrawnCardLine = membersClientSource
  .split("\n")
  .find((line) => line.includes('applicationStatus="withdrawn"') && line.includes("<TimelineHeader"));
assert(
  withdrawnCardLine != null && withdrawnCardLine.includes("href={resolvePersonProfileHref(member?.profileId)}"),
  "withdrawn invitation card links the name like its siblings",
);

// 14. Agency verification lookup (Rule 20): membership match returns its
//     flag; missing agency or missing membership returns nothing (the
//     header line stays off).
const verificationMemberships = [
  { agency_id: 467, is_verified: true },
  { agency_id: 468, is_verified: false },
];
assert(
  resolveAgencyIsVerified(verificationMemberships, 467) === true,
  "member agency returns its verified flag",
);
assert(
  resolveAgencyIsVerified(verificationMemberships, 468) === false,
  "unverified member agency returns false (renders Unverified)",
);
assert(
  resolveAgencyIsVerified(verificationMemberships, 999) === undefined,
  "no membership returns nothing",
);
assert(
  resolveAgencyIsVerified(verificationMemberships, null) === undefined,
  "no agency id returns nothing",
);

// 15. Column rejected arm: status-gated like the expired arm. Rejected
//     invitations render Sent, Rejected; every other status stays silent
//     even with a stray rejected_at (no ripple to live tabs).
const rejectedColumnRows = resolveInvitationColumnTimeline(
  invitation({ invitation_id: 21, status: "rejected", rejected_at: "2026-10-20T10:00:00Z" }),
);
assert(
  rejectedColumnRows.map((r) => r.action).join(",") === "sent,rejected",
  "rejected invitation yields Sent, Rejected",
);
assert(
  resolveInvitationColumnTimeline(
    invitation({ invitation_id: 22, status: "pending", rejected_at: "2026-10-20T10:00:00Z" }),
  ).every((r) => r.action !== "rejected"),
  "rejected arm never fires off-status",
);
assert(
  resolveInvitationColumnTimeline(
    invitation({ invitation_id: 23, status: "rejected", rejected_at: null }),
  ).every((r) => r.action !== "rejected"),
  "rejected arm needs its date",
);

// 16. Full-timeline composers (Option A): dates are rows, count equals
//     rows. Sources are action-disjoint by construction, so nothing
//     renders twice; legacy acceptances without a joined audit row
//     synthesize it from accepted_at (invitation-linked, canonical map
//     renders Accepted).
const acceptedFull = invitation({
  invitation_id: 31,
  agency_id: 467,
  invited_user_id: 7,
  status: "accepted",
  created_at: "2026-11-12T10:00:00Z",
  accepted_at: "2026-11-13T10:00:00Z",
});
const acceptedFullFeed = [
  feedEntry({ id: 31, action: "invited", invitation_id: 31, timestamp: "2026-11-12T10:00:00Z", agency_id: 467, user_id: 7 }),
  feedEntry({ id: 32, action: "joined", invitation_id: 31, timestamp: "2026-11-13T10:00:00Z", agency_id: 467, user_id: 7 }),
  feedEntry({ id: 33, action: "revoked", timestamp: "2026-11-25T10:00:00Z", agency_id: 467, user_id: 7 }),
];
assert(
  resolveAcceptedInvitationTimeline(acceptedFull, acceptedFullFeed, AGENCY_VIEWER)
    .map((e) => e.action)
    .join(",") === "sent,joined,revoked",
  "accepted composes column plus decision plus downstream, ascending",
);
const reactivatedAccept = invitation({
  invitation_id: 71,
  status: "accepted",
  invited_user_id: 7,
  created_at: "2026-11-01T10:00:00Z",
  accepted_at: "2026-11-20T10:00:00Z",
  reactivation_requested_at: "2026-11-18T10:00:00Z",
});
assert(
  resolveAcceptedInvitationTimeline(
    reactivatedAccept,
    [
      feedEntry({ id: 72, action: "revoked", timestamp: "2026-11-22T10:00:00Z", agency_id: 42, user_id: 7 }),
      feedEntry({ id: 73, action: "revoked", timestamp: "2026-11-25T10:00:00Z", agency_id: 42, user_id: 7 }),
    ],
    AGENCY_VIEWER,
  )
    .map((e) => e.action)
    .join(",") === "joined,revoked",
  "reactivated accept starts at the accept with first downstream only (entry rule)",
);
const legacyRows = resolveAcceptedInvitationTimeline(
  acceptedFull,
  acceptedFullFeed.filter((e) => e.action !== "joined"),
  AGENCY_VIEWER,
);
assert(
  legacyRows.map((e) => e.action).join(",") === "sent,joined,revoked" &&
    legacyRows.find((e) => e.action === "joined")?.timestamp === "2026-11-13T10:00:00Z" &&
    legacyRows.find((e) => e.action === "joined")?.invitation_id === 31,
  "legacy acceptance synthesizes one invitation-linked joined row from accepted_at",
);
assert(
  resolveAcceptedInvitationTimeline(acceptedFull, acceptedFullFeed, AGENCY_VIEWER).filter(
    (e) => e.action === "joined",
  ).length === 1,
  "synthesis never doubles a real joined row",
);
const rejectedFull = invitation({
  invitation_id: 41,
  status: "rejected",
  created_at: "2026-11-12T10:00:00Z",
  rejected_at: "2026-11-14T10:00:00Z",
});
assert(
  resolveInvitationColumnTimeline(rejectedFull)
    .map((e) => e.action)
    .join(",") === "sent,rejected",
  "rejected renders column lifecycle only (U-041 Applied pruned)",
);

// 17. Agency pair grouping (U-054): stamped rows key on invited_user_id,
//     email-only rows on the normalized email; anchors admit own rows only.
assert(normalizeInviteeEmail("  Seeker@Example.com ") === "seeker@example.com", "email key trims and lowercases");
assert(normalizeInviteeEmail(null) === "", "missing email normalizes empty");
const pairFeed = [
  invitation({ invitation_id: 51, status: "pending", invited_user_id: 7, email: "zed@example.com", created_at: "2026-11-10T10:00:00Z" }),
  invitation({ invitation_id: 52, status: "pending", invited_user_id: 7, email: "zed@example.com", created_at: "2026-11-12T10:00:00Z" }),
  invitation({ invitation_id: 53, status: "pending", invited_user_id: null, email: "Amy@Example.com", created_at: "2026-11-11T10:00:00Z" }),
  invitation({ invitation_id: 54, status: "pending", invited_user_id: null, email: " amy@example.com ", created_at: "2026-11-13T10:00:00Z" }),
  invitation({ invitation_id: 55, status: "expired", invited_user_id: 7, email: "zed@example.com", created_at: "2026-11-14T10:00:00Z" }),
];
const pendingPairs = groupAgencyInvitationCycles(pairFeed, "pending");
assert(
  pendingPairs.length === 2 &&
    pendingPairs[0]?.key === "email:amy@example.com" &&
    pendingPairs[0]?.invitations.map((i) => i.invitation_id).join(",") === "54,53" &&
    pendingPairs[1]?.key === "user:7" &&
    pendingPairs[1]?.invitations.map((i) => i.invitation_id).join(",") === "52,51",
  "pending groups by stamped user and normalized email, sections newest-first",
);
assert(
  groupAgencyInvitationCycles(pairFeed, "expired-history").length === 1 &&
    groupAgencyInvitationCycles(pairFeed, "expired-history")[0]?.invitations.length === 1,
  "expired-history admits only expired rows (no pending leak)",
);
const splitFeed = [
  invitation({ invitation_id: 61, status: "pending", invited_user_id: 9, email: "split@example.com" }),
  invitation({ invitation_id: 62, status: "pending", invited_user_id: null, email: "split@example.com" }),
];
assert(
  groupAgencyInvitationCycles(splitFeed, "pending").length === 2,
  "stamped and email-only rows for one address never merge (no email matching)",
);
const orderFeed = [
  invitation({ invitation_id: 71, status: "pending", invited_user_id: 7, created_at: "2026-11-10T10:00:00Z" }),
  invitation({ invitation_id: 72, status: "pending", invited_user_id: 8, created_at: "2026-11-15T10:00:00Z" }),
];
assert(
  groupAgencyInvitationCycles(orderFeed, "pending").map((g) => g.key).join(",") === "user:8,user:7",
  "cards order latest-activity-first",
);

// 18. Seeker pair grouping (U-054): one group per agency; the pending
//     anchor merges agency-requested expired rows for the viewer only.
const seekerFeed = [
  invitation({ invitation_id: 81, agency_id: 2, agency_name: "Beta", status: "pending", invited_user_id: 5 }),
  invitation({
    invitation_id: 82,
    agency_id: 2,
    agency_name: "Beta",
    status: "expired",
    invited_user_id: 5,
    reactivation_requested_at: "2026-11-20T10:00:00Z",
    reactivation_requested_by: 99,
  }),
  invitation({
    invitation_id: 83,
    agency_id: 3,
    agency_name: "Gamma",
    status: "expired",
    invited_user_id: 5,
    reactivation_requested_at: "2026-11-20T10:00:00Z",
    reactivation_requested_by: 5,
  }),
  invitation({ invitation_id: 84, agency_id: 3, agency_name: "Gamma", status: "accepted", invited_user_id: 5 }),
];
const seekerPending = groupMyInvitationCycles(seekerFeed, "pending", 5);
assert(
  seekerPending.length === 1 &&
    seekerPending[0]?.agencyId === 2 &&
    seekerPending[0]?.invitations.map((i) => i.invitation_id).join(",") === "82,81",
  "seeker pending merges the agency-requested expired row, drops self-requested, sections newest-first",
);
assert(
  groupMyInvitationCycles(seekerFeed, "pending", null).length === 1 &&
    groupMyInvitationCycles(seekerFeed, "pending", null)[0]?.invitations.length === 1,
  "pending merge needs a viewer (no viewer, live pendings only)",
);
assert(
  groupMyInvitationCycles(seekerFeed, "accepted").length === 1 &&
    groupMyInvitationCycles(seekerFeed, "accepted")[0]?.agencyId === 3,
  "accepted admits accepted rows only, keyed by agency",
);
assert(
  groupMyInvitationCycles(seekerFeed, "expired-history").length === 2,
  "expired-history admits every expired row across agencies",
);

// 19. Broad-tab entity parity: container tabs count each entity once
//     across sub-tabs (a pair may sit on several tabs, U-031).
const broadFeed = [
  invitation({ invitation_id: 91, status: "pending", invited_user_id: 7, agency_id: 2, agency_name: "Beta" }),
  invitation({ invitation_id: 92, status: "expired", invited_user_id: 7, agency_id: 2, agency_name: "Beta" }),
  invitation({ invitation_id: 93, status: "pending", invited_user_id: null, email: "solo@example.com", agency_id: 3, agency_name: "Gamma" }),
];
const broadKeys = (["pending", "accepted", "rejected", "expired-history", "withdrawn-history"] as const).flatMap(
  (anchor) => groupAgencyInvitationCycles(broadFeed, anchor).map((g) => g.key),
);
assert(
  broadFeed.length === 3 && countDistinctEntities(broadKeys) === 2,
  "broad agency counter reads 2 entities for 3 rows across 2 tabs",
);
const broadAgencyIds = (["pending", "accepted", "rejected", "expired-history", "withdrawn-history"] as const).flatMap(
  (anchor) => groupMyInvitationCycles(broadFeed, anchor, 7).map((g) => g.agencyId),
);
assert(
  countDistinctEntities(broadAgencyIds) === 2,
  "broad seeker counter reads 2 agencies for 3 rows across 2 tabs",
);
assert(countDistinctEntities([]) === 0, "empty union counts zero");

// 20. Central pair-ambient dispatcher: one call per card with the
//     latest record's fields; every kind returns a single {text, tone}
//     (single-ambient-per-pair is structural — each card calls once).
//     Moved copy is pinned verbatim; delegated arms pin equality with
//     their source resolver.
assert(
  resolvePairAmbient({
    kind: "pending-awaiting",
    viewerIsApplicant: true,
    agencyName: "Beta",
  })?.text === "Your reconsideration request is pending a decision from Beta.",
  "pending-awaiting copy is verbatim",
);
assert(
  resolvePairAmbient({
    kind: "reactivation",
    viewerIsApplicant: true,
    stage: "initial",
    agencyName: "Beta",
  })?.text === "This application has expired. You can request reactivation, or wait for Beta to reach out.",
  "seeker initial reactivation copy is verbatim",
);
assert(
  resolvePairAmbient({
    kind: "reactivation",
    viewerIsApplicant: true,
    stage: "agency_requested",
    agencyName: "Beta",
  })?.text === "Beta has offered to reactivate your expired application.",
  "seeker offered reactivation copy is verbatim",
);
assert(
  resolvePairAmbient({
    kind: "reactivation",
    viewerIsApplicant: true,
    stage: "agency_accepted",
    agencyName: "Beta",
  })?.tone === "caution",
  "accepted reactivation carries the caution tone (pending-guidance text, not a celebration)",
);
assert(
  resolvePairAmbient({
    kind: "reactivation",
    viewerIsApplicant: false,
    stage: "seeker_requested",
    seekerName: "Zed",
  })?.text === "Application reactivation request from Zed is pending in review requests for a decision.",
  "agency requested reactivation copy is verbatim",
);
assert(
  resolvePairAmbient({
    kind: "reactivation",
    viewerIsApplicant: false,
    stage: "terminal",
    seekerName: "Zed",
  }) === null,
  "terminal reactivation stage resolves no ambient",
);
// Second-expiry rows (lead ruling): a consumed cycle states the closed
// truth — never pending wording — on both viewers.
assert(
  resolvePairAmbient({
    kind: "reactivation",
    viewerIsApplicant: true,
    stage: "agency_requested",
    agencyName: "Beta",
    reactivationConsumed: true,
  })?.text === "Your reactivation request has expired again and is now closed.",
  "seeker consumed reactivation states closed, not pending",
);
assert(
  resolvePairAmbient({
    kind: "reactivation",
    viewerIsApplicant: false,
    stage: "agency_requested",
    seekerName: "Zed",
    reactivationConsumed: true,
  })?.text === "This reactivation has expired again and is closed.",
  "agency consumed reactivation states closed, not pending",
);
assert(
  resolvePairAmbient({
    kind: "reactivation",
    viewerIsApplicant: true,
    stage: "agency_requested",
    agencyName: "Beta",
    reactivationConsumed: true,
  })?.tone === "danger" &&
    resolvePairAmbient({
      kind: "reactivation",
      viewerIsApplicant: false,
      stage: "agency_requested",
      seekerName: "Zed",
      reactivationConsumed: true,
    })?.tone === "danger",
  "consumed reactivation carries danger for both viewers",
);
assert(
  resolvePairAmbient({
    kind: "reactivation",
    viewerIsApplicant: true,
    stage: "agency_requested",
    agencyName: "Beta",
  })?.text === "Beta has offered to reactivate your expired application." &&
    resolvePairAmbient({
      kind: "reactivation",
      viewerIsApplicant: false,
      stage: "agency_requested",
      seekerName: "Zed",
    })?.text === "Reactivation offer is pending a response from Zed.",
  "unconsumed agency_requested keeps its pending wording (control)",
);
assert(
  resolvePairAmbient({ kind: "terminal", viewerIsApplicant: true })?.tone === "danger" &&
    resolvePairAmbient({ kind: "terminal", viewerIsApplicant: false })?.tone === "danger",
  "terminal ambient resolves danger for both viewers",
);
assert(
  resolvePairAmbient({ kind: "cooldown", viewerIsApplicant: false, seekerName: "Zed" }) === null,
  "cooldown without a date resolves no ambient",
);
assert(
  resolvePairAmbient({
    kind: "invitation-expired",
    viewerIsApplicant: false,
    inviteeName: "Zed",
    invitationStatus: "expired",
  })?.text === `${resolveInvitationExpiredAgencyText({ name: "Zed" })}`,
  "invitation-expired initial delegates to its source copy",
);
assert(
  resolvePairAmbient({
    kind: "invitation-expired",
    viewerIsApplicant: false,
    inviteeName: "Zed",
    invitationStatus: "pending",
    decided: true,
  }) === null,
  "decided invitation rows resolve no ambient",
);
assert(
  resolvePairAmbient({
    kind: "invitation-withdrawn",
    viewerIsApplicant: true,
    agencyName: "Beta",
    interestAt: "2026-11-20T10:00:00Z",
  })?.tone === "caution",
  "withdrawn interest-pending carries the caution tone",
);
assert(
  resolvePairAmbient({
    kind: "resolved",
    viewerIsApplicant: true,
    rowKind: "invitation",
    resolution: "accepted",
    agencyName: "Beta",
  })?.text ===
    `${resolveMultipathResolvedPath({ kind: "invitation", resolution: "accepted" })}`,
  "resolved delegates to the multipath path alone",
);
assert(
  resolvePairAmbient({
    kind: "cancelled",
    viewerIsApplicant: true,
    agencyName: "Beta",
  }) === null &&
    resolvePairAmbient({
      kind: "cancelled",
      viewerIsApplicant: true,
      agencyName: "Beta",
      applyAgainDate: "2026-12-12T00:00:00Z",
      standing: { kind: "none" },
    })?.text ===
      resolveCancelledApplicationAmbient({ agencyName: "Beta", applyAgainDate: "2026-12-12T00:00:00Z" }).text,
  "cancelled resolves only the cooler gate, delegated verbatim",
);

// Fallback: a quiet latest falls back to the newest actionable row —
// one ambient plus one action slot still hold (a single value comes
// back with its row).
const fallbackRows: PairAmbientInput[] = [
  { kind: "reactivation", viewerIsApplicant: false, stage: "terminal", seekerName: "Zed" },
  { kind: "reactivation", viewerIsApplicant: false, stage: "initial", seekerName: "Zed", standing: { kind: "known", standing: "active" } },
];
const fallbackResolved = resolvePairAmbientForRecords(fallbackRows, (input) => input);
assert(
  fallbackResolved?.ambient.text ===
    "Application from Zed has expired. Reactivation can be offered." &&
    fallbackResolved?.row.stage === "initial",
  "fallback resolves the newest actionable row with its ambient",
);

// 21. Multipath supersession (U-055): the locked marker set (machine
//     codes plus the transitional prose pair) matches exactly,
//     resolutions map per resolver, and the resolved-elsewhere copy is
//     verbatim per viewer.
const RESOLVED_MARKER = "Auto-closed: membership resolved through another path.";
const APPROVED_MARKER = "Auto-closed: membership approved through another path.";
const INVITE_ACCEPT_CODE = "SYS_CLOSE:INVITE_ACCEPT";
const JOIN_APPROVE_CODE = "SYS_CLOSE:JOIN_APPROVE";
const REINSTATE_CODE = "SYS_CLOSE:REINSTATE";
const BLOCK_CODE = "SYS_CLOSE:BLOCK";
assert(
  isMultipathSupersededReason(RESOLVED_MARKER) &&
    isMultipathSupersededReason(APPROVED_MARKER) &&
    isMultipathSupersededReason(INVITE_ACCEPT_CODE) &&
    isMultipathSupersededReason(JOIN_APPROVE_CODE) &&
    isMultipathSupersededReason(REINSTATE_CODE) &&
    isMultipathSupersededReason(BLOCK_CODE) &&
    !isMultipathSupersededReason("Agency withdrew the invitation") &&
    !isMultipathSupersededReason("SYS_CLOSE:OTHER") &&
    !isMultipathSupersededReason(null),
  "marker set matches exactly the codes plus the prose pair",
);
assert(
  resolveMultipathResolution(RESOLVED_MARKER) === "accepted" &&
    resolveMultipathResolution(APPROVED_MARKER) === "approved" &&
    resolveMultipathResolution(INVITE_ACCEPT_CODE) === "accepted" &&
    resolveMultipathResolution(JOIN_APPROVE_CODE) === "approved" &&
    resolveMultipathResolution(REINSTATE_CODE) === "reinstated" &&
    resolveMultipathResolution(BLOCK_CODE) === "blocked" &&
    resolveMultipathResolution("No fit") === null,
  "marker resolves to its winning resolver (accept vs approve vs reinstated vs blocked)",
);
assert(
  resolveInvitationMultipathResolution([
    feedEntry({ id: 1, action: "withdrawn", reason: APPROVED_MARKER }),
  ]) === "approved" &&
    resolveInvitationMultipathResolution([
      feedEntry({ id: 3, action: "withdrawn", reason: INVITE_ACCEPT_CODE }),
    ]) === "accepted" &&
    resolveInvitationMultipathResolution([
      feedEntry({ id: 2, action: "withdrawn", reason: "Agency withdrew the invitation" }),
    ]) === null &&
    resolveInvitationMultipathResolution([]) === null,
  "invitation scan reads the marker off the withdrawn audit row only",
);
assert(
  resolveMultipathResolvedPath({ kind: "invitation", resolution: "accepted" }) ===
    "This invitation was resolved in Accepted." &&
    resolveMultipathResolvedPath({ kind: "application", resolution: "approved" }) ===
      "This application was resolved in Approved." &&
    resolveMultipathResolvedPath({ kind: "application", resolution: "reinstated" }) ===
      "This application was reinstated." &&
    resolveMultipathResolvedPath({ kind: "invitation", resolution: "blocked" }) ===
      "This invitation was blocked.",
  "resolved path names the fixed fact with no state claim (viewer-independent)",
);
assert(
  pendingDuplicateNounForKind("join_request") === "application" &&
    pendingDuplicateNounForKind("review_request") === "reconsideration" &&
    pendingDuplicateNounForKind("reactivation") === "reactivation" &&
    pendingDuplicateNounForKind("invitation") === "invitation" &&
    pendingDuplicateNounForKind("nope") === null,
  "pending kinds map straight to nouns (no second classifier; reactivation stays neutral)",
);

// 22. Post-anchor downstream selector (resolve rule, U-030 mechanics):
//     joined/revoked/reinstated strictly after the anchor, pair-matched,
//     never by email; viewer rules mirror U-030.
const anchorHistory: MembershipTimelineEntry[] = [
  feedEntry({ id: 1, action: "joined", agency_id: 42, user_id: 7, timestamp: "2026-11-02T10:00:00Z", invitation_id: 9 }),
  feedEntry({ id: 2, action: "revoked", agency_id: 42, user_id: 7, timestamp: "2026-11-03T10:00:00Z" }),
  feedEntry({ id: 3, action: "joined", agency_id: 42, user_id: 7, timestamp: "2026-10-20T10:00:00Z" }),
  feedEntry({ id: 4, action: "joined", agency_id: 43, user_id: 7, timestamp: "2026-11-04T10:00:00Z" }),
  feedEntry({ id: 5, action: "sent", agency_id: 42, user_id: 7, timestamp: "2026-11-05T10:00:00Z" }),
];
const anchorMatch = { agency_id: 42, invited_user_id: 7, anchor_at: "2026-10-31T10:00:00Z" };
assert(
  getInvitationPostAnchorDownstreamEvents(anchorHistory, anchorMatch, { viewerUserId: null, viewerIsApplicant: false }).map((e) => e.id).join(",") === "1,2",
  "post-anchor downstream admits joined/revoked strictly after, ascending",
);
assert(
  getInvitationPostAnchorDownstreamEvents(anchorHistory, { ...anchorMatch, invited_user_id: null }, { viewerUserId: null, viewerIsApplicant: false }).length === 0,
  "agency downstream needs the stamped pair",
);
assert(
  getInvitationPostAnchorDownstreamEvents(anchorHistory, { ...anchorMatch, invited_user_id: null }, { viewerUserId: 7, viewerIsApplicant: true }).map((e) => e.id).join(",") === "1,2",
  "applicant downstream NULL-attests with a viewer",
);
assert(
  getInvitationPostAnchorDownstreamEvents(anchorHistory, anchorMatch, { viewerUserId: null, viewerIsApplicant: true }).length === 0,
  "applicant downstream needs a viewer",
);
assert(
  getInvitationPostAnchorDownstreamEvents(anchorHistory, { ...anchorMatch, anchor_at: null }, { viewerUserId: null, viewerIsApplicant: false }).length === 0,
  "no anchor means no downstream",
);

// 23. Downstream-derived resolution + row precedence: the latest
//     downstream row decides (an invitation-linked join proves the
//     accept path, a reinstatement proves restoration, a bare join
//     renders the agency-decided default); a revoked-latest or empty
//     downstream proves no win, so it resolves nothing — never claim
//     a membership was created for a revoked pair. Marker beats
//     same-record beats downstream; null when nothing resolves.
assert(
  resolveDownstreamResolution([feedEntry({ id: 1, action: "joined", invitation_id: 9 })]) === "accepted" &&
    resolveDownstreamResolution([feedEntry({ id: 1, action: "joined" })]) === "approved" &&
    resolveDownstreamResolution([feedEntry({ id: 2, action: "reinstated" })]) === "reinstated" &&
    resolveDownstreamResolution([feedEntry({ id: 2, action: "revoked" })]) === null &&
    resolveDownstreamResolution([]) === null,
  "downstream derivation classifies the win, never a bare revocation",
);
assert(
  resolveDownstreamResolution([
    feedEntry({ id: 3, action: "joined", invitation_id: 9, timestamp: "2026-11-02T10:00:00Z" }),
    feedEntry({ id: 4, action: "revoked", timestamp: "2026-11-03T10:00:00Z" }),
  ]) === null &&
    resolveDownstreamResolution([
      feedEntry({ id: 6, action: "reinstated", timestamp: "2026-11-03T10:00:00Z" }),
      feedEntry({ id: 5, action: "revoked", timestamp: "2026-11-02T10:00:00Z" }),
    ]) === "reinstated" &&
    resolveDownstreamResolution([
      feedEntry({ id: 7, action: "revoked", timestamp: "2026-11-02T10:00:00Z" }),
      feedEntry({ id: 8, action: "joined", timestamp: "2026-11-03T10:00:00Z" }),
    ]) === "approved",
  "latest downstream row wins regardless of input order",
);
// Item 1 (join-anchor fix): bare joined audit resolves via anchors; quiet
// ONLY when an old-invitation signal exists and neither proof matches.
assert(
  resolveDownstreamResolution(
    [
      feedEntry({ id: 9, action: "invited", timestamp: "2026-06-26T10:00:00Z" }),
      feedEntry({ id: 10, action: "joined", agency_id: 42, user_id: 7, timestamp: "2026-06-27T10:00:00Z" }),
    ],
    {
      invitations: [
        {
          invitation_id: 55,
          agency_id: 42,
          invited_user_id: 7,
          accepted_at: "2026-06-27T10:00:00Z",
        },
      ],
    },
  ) === "accepted",
  "anchored accepted_at match proves invitation accept",
);
assert(
  resolveDownstreamResolution(
    [
      feedEntry({ id: 11, action: "invited", timestamp: "2026-06-26T10:00:00Z" }),
      feedEntry({ id: 12, action: "joined", agency_id: 42, user_id: 7, timestamp: "2026-06-27T10:00:00Z" }),
    ],
    {
      invitations: [
        {
          invitation_id: 56,
          agency_id: 42,
          invited_user_id: 7,
          created_at: "2026-06-20T10:00:00Z",
          accepted_at: null,
        },
      ],
      joinRows: [
        {
          join_request_id: 41,
          agency_id: 42,
          user_id: 7,
          decided_at: "2026-06-27T10:00:00Z",
        },
      ],
    },
  ) === "approved",
  "direct approval with matching join anchor resolves approved even with an old preceding invitation",
);
assert(
  resolveDownstreamResolution([
    feedEntry({ id: 13, action: "invited", timestamp: "2026-06-26T10:00:00Z" }),
    feedEntry({ id: 14, action: "joined", agency_id: 42, user_id: 7, timestamp: "2026-06-27T10:00:00Z" }),
  ]) === null &&
    resolveDownstreamResolution(
      [
        feedEntry({ id: 15, action: "joined", agency_id: 42, user_id: 7, timestamp: "2026-06-27T10:00:00Z" }),
      ],
      {
        invitations: [
          {
            invitation_id: 57,
            agency_id: 42,
            invited_user_id: 7,
            created_at: "2026-06-20T10:00:00Z",
            accepted_at: null,
          },
        ],
        joinRows: [],
      },
    ) === null,
  "old-invitation signal with neither proof falls quiet (null) instead of guessing",
);
assert(
  resolveDownstreamResolution([
    feedEntry({ id: 16, action: "joined", agency_id: 42, user_id: 7, timestamp: "2026-06-27T10:00:00Z" }),
  ]) === "approved",
  "bare joined audit with no invitation signal resolves approved",
);
const precedenceDownstream = [feedEntry({ id: 1, action: "joined", invitation_id: 9 })];
assert(
  resolveRowAmbientResolution({ multipathResolution: "approved", sameRecordResolution: "accepted", downstream: precedenceDownstream }) === "approved" &&
    resolveRowAmbientResolution({ sameRecordResolution: "accepted", downstream: precedenceDownstream }) === "accepted" &&
    resolveRowAmbientResolution({ downstream: precedenceDownstream }) === "accepted" &&
    resolveRowAmbientResolution({ pairResolution: "approved" }) === "approved" &&
    resolveRowAmbientResolution({ sameRecordResolution: "accepted", pairResolution: "approved" }) === "accepted" &&
    resolveRowAmbientResolution({}) === null,
  "row resolution precedence is marker, same-record, downstream, pair",
);

// 24. Resolve short-circuit: a resolved newest row wins the fallback
//     scan, so an older pending ambient never renders stale above it.
const shortCircuit = resolvePairAmbientForRecords(
  [{ resolved: true as const }, { resolved: false as const }],
  (row): PairAmbientInput =>
    row.resolved
      ? { kind: "resolved", viewerIsApplicant: true, rowKind: "invitation", resolution: "accepted", agencyName: "Beta", standing: { kind: "known", standing: "active" } }
      : { kind: "invitation-expired", viewerIsApplicant: true, agencyName: "Beta", requestedAt: "2026-11-01T10:00:00Z", requestedBy: 7, inviteeId: 7 },
);
assert(
  shortCircuit?.ambient.text === "This invitation was resolved in Accepted.",
  "resolved newest row short-circuits older pending rows",
);

// 25. Rejected downstream capture removed (lead ruling, this session):
//     downstream feeds the ambient resolve signal only; rows stay
//     column-lifecycle. A resolved row short-circuits the rejected
//     ambient (finding 4).
const rejectedShortCircuit = resolvePairAmbientForRecords(
  [{ resolved: true as const }, { resolved: false as const }],
  (row): PairAmbientInput | null =>
    row.resolved
      ? { kind: "resolved", viewerIsApplicant: true, rowKind: "invitation", resolution: "accepted", agencyName: "Beta", standing: { kind: "known", standing: "active" } }
      : null,
);
assert(
  rejectedShortCircuit?.ambient.text === "This invitation was resolved in Accepted.",
  "resolved row short-circuits the rejected ambient (finding 4)",
);

// 26. Reactivation-accept annotation: joined rows whose invitation
//     carried a reactivation request strictly before the accept are
//     tagged (the shared map names them Invitation reactivation
//     accepted).
const reactivationEntries = [
  feedEntry({ id: 21, action: "joined", invitation_id: 9, timestamp: "2026-11-05T10:00:00Z" }),
  feedEntry({ id: 22, action: "joined", invitation_id: 9, timestamp: "2026-10-20T10:00:00Z" }),
  feedEntry({ id: 23, action: "joined", timestamp: "2026-11-06T10:00:00Z" }),
  feedEntry({ id: 24, action: "approved", invitation_id: 9, timestamp: "2026-11-06T10:00:00Z" }),
];
const flagged = (e: MembershipTimelineEntry) => (e as { reactivationAccepted?: boolean }).reactivationAccepted === true;
const annotatedReactivation = annotateReactivationAcceptedJoins(reactivationEntries, [
  { invitation_id: 9, reactivation_requested_at: "2026-11-01T10:00:00Z" },
  { invitation_id: 10, reactivation_requested_at: null },
]);
assert(
  flagged(annotatedReactivation[0]!) && !flagged(annotatedReactivation[1]!) && !flagged(annotatedReactivation[2]!) && !flagged(annotatedReactivation[3]!),
  "annotator tags only joined rows strictly after their invitation's request",
);
assert(
  annotateReactivationAcceptedJoins(reactivationEntries, []).every((e) => !flagged(e)) &&
    annotateReactivationAcceptedJoins(reactivationEntries, [{ invitation_id: 11, reactivation_requested_at: "2026-10-01T10:00:00Z" }]).every((e) => !flagged(e)),
  "annotator tags nothing without a matching requested invitation",
);
const decisionFeed = [
  feedEntry({ id: 31, action: "reactivation_rejected", invitation_id: 9, timestamp: "2026-11-02T10:00:00Z" }),
  feedEntry({ id: 32, action: "joined", invitation_id: 9, timestamp: "2026-11-05T10:00:00Z" }),
];
assert(
  flagged(getInvitationDecisionResults(decisionFeed, { invitation_id: 9, reactivation_requested_at: "2026-11-01T10:00:00Z" })[1]!) &&
    !flagged(getInvitationDecisionResults(decisionFeed)[1]!),
  "decision filter tags joined rows when the invitation was requested",
);
const synthesizedRequested = resolveAcceptedInvitationTimeline(
  {
    invitation_id: 9,
    agency_id: 42,
    agency_name: "Beta",
    created_at: "2026-10-01T10:00:00Z",
    expires_at: "2026-10-31T10:00:00Z",
    status: "accepted",
    accepted_at: "2026-11-05T10:00:00Z",
    reactivation_requested_at: "2026-11-01T10:00:00Z",
  },
  [],
  { viewerUserId: null, viewerIsApplicant: false },
);
const synthesizedFresh = resolveAcceptedInvitationTimeline(
  {
    invitation_id: 10,
    agency_id: 42,
    agency_name: "Beta",
    created_at: "2026-10-01T10:00:00Z",
    expires_at: "2026-10-31T10:00:00Z",
    status: "accepted",
    accepted_at: "2026-11-05T10:00:00Z",
  },
  [],
  { viewerUserId: null, viewerIsApplicant: false },
);
assert(
  flagged(synthesizedRequested.find((e) => e.action === "joined")!) &&
    !flagged(synthesizedFresh.find((e) => e.action === "joined")!),
  "legacy synthesis tags the accept only after a reactivation request",
);

// 27. Withdrawn routing (finding b): machine-closed invitation rows
//     (marker on the withdrawn audit row) are system events — the
//     Withdrawn tab excludes them via one predicate (History only).
assert(
  isMachineClosedInvitation([feedEntry({ id: 41, action: "withdrawn", reason: "SYS_CLOSE:INVITE_ACCEPT" })]) &&
    isMachineClosedInvitation([feedEntry({ id: 42, action: "withdrawn", reason: "Auto-closed: membership resolved through another path." })]) &&
    !isMachineClosedInvitation([feedEntry({ id: 43, action: "withdrawn", reason: "Agency withdrew the invitation" })]) &&
    !isMachineClosedInvitation([]),
  "machine-close predicate matches coded and prose closes only",
);

// 29. Machine-close reason text: History rows retired by the closer
//     name the resolving path in words — never the raw marker or code.
//     Person-written reasons pass through untouched.
assert(
  resolveMachineCloseReasonText("accepted") === "Membership resolved through accepted invitation" &&
    resolveMachineCloseReasonText("approved") === "Membership resolved through approved application" &&
    resolveMachineCloseReasonText(null) === null,
  "machine-close reasons map to resolving-path words, persons pass through",
);
assert(
  resolveMachineCloseReasonText(resolveMultipathResolution("SYS_CLOSE:INVITE_ACCEPT")) ===
    "Membership resolved through accepted invitation" &&
    resolveMachineCloseReasonText(resolveMultipathResolution("Auto-closed: membership approved through another path.")) ===
      "Membership resolved through approved application" &&
    (resolveMachineCloseReasonText(resolveMultipathResolution("No fit")) ?? "No fit") === "No fit",
  "composed marker-to-words mapping covers codes, prose, and persons",
);
assert(
  resolveMachineCloseReasonText("accepted", { reactivated: true }) ===
    "Membership resolved through reactivated invitation" &&
    resolveMachineCloseReasonText("approved", { reactivated: true }) ===
      "Membership resolved through approved application",
  "reactivated flavor applies to invitation accepts only, never approvals",
);
assert(
  resolveMachineCloseReasonText("reinstated") === "Membership reinstated and active" &&
    resolveMachineCloseReasonText("blocked") === "Membership blocked. No further action is available",
  "reinstatement and block reason lines state what happened plus current state",
);
const flavoredFeed = [
  feedEntry({ id: 71, action: "withdrawn", reason: "SYS_CLOSE:INVITE_ACCEPT", timestamp: "2026-11-05T10:00:00Z" }),
  {
    ...feedEntry({ id: 72, action: "joined", invitation_id: 9, timestamp: "2026-11-05T10:00:00Z" }),
    reactivationAccepted: true,
  } as MembershipTimelineEntry,
];
assert(
  isReactivationFlavoredClose(flavoredFeed, flavoredFeed[0]!) === true,
  "flagged win at the close flavors the invitation close",
);
assert(
  isReactivationFlavoredClose(
    [flavoredFeed[0]!],
    flavoredFeed[0]!,
  ) === false &&
    isReactivationFlavoredClose(
      flavoredFeed,
      feedEntry({ id: 73, action: "rejected", reason: "SYS_CLOSE:JOIN_APPROVE", timestamp: "2026-11-05T10:00:00Z" }),
    ) === false &&
    isReactivationFlavoredClose(
      flavoredFeed,
      feedEntry({ id: 74, action: "withdrawn", reason: "Agency withdrew the invitation", timestamp: "2026-11-05T10:00:00Z" }),
    ) === false,
  "flavor needs an invite-accept marker plus a flagged win at or after the close",
);

// 30. Downstream twin-exclusion removed with the row appends (lead
//     ruling, this session): no downstream rows render, so no twins.

// 33. Join downstream adapter + card anchor: the adapter selects pair
//     downstream past the card's terminal edge (the latest lifecycle
//     moment across its requests) for the ambient resolve signal;
//     rows stay own-lifecycle.
assert(
  getJoinPostAnchorDownstreamEvents(anchorHistory, { agency_id: 42, user_id: 7, anchor_at: "2026-10-31T10:00:00Z" }, { viewerUserId: null, viewerIsApplicant: false }).map((e) => e.id).join(",") === "1,2",
  "join adapter admits pair downstream strictly after the anchor",
);
assert(
  resolveCardTerminalAnchor([
    { decided_at: "2026-09-05T10:00:00Z", submitted_at: "2026-09-01T10:00:00Z", created_at: null },
    { decided_at: null, submitted_at: "2026-09-10T10:00:00Z", created_at: "2026-09-10T10:00:00Z" },
  ]) === new Date("2026-09-10T10:00:00Z").toISOString() &&
    resolveCardTerminalAnchor([]) === null &&
    resolveCardTerminalAnchor([{ decided_at: null, submitted_at: null, created_at: null }]) === null,
  "card anchor is the latest lifecycle moment, else nothing",
);

// 28. Join-expired pair verdict: the row's own marker, then past its
//     expiry anchor the latest of sibling approved joins, sibling
//     accepted invitations, and History marker rows. No new queries.
const pairRow = { user_id: 7, agency_id: 42, originally_expired_at: "2026-11-01T10:00:00Z", rejection_reason: null as string | null };
const approvedSibling = { user_id: 7, agency_id: 42, status: "approved", decided_at: "2026-11-03T10:00:00Z" };
const acceptedSibling = { invited_user_id: 7, agency_id: 42, status: "accepted", accepted_at: "2026-11-05T10:00:00Z" };
assert(
  resolveJoinExpiredPairResolution(
    { ...pairRow, rejection_reason: "SYS_CLOSE:JOIN_APPROVE" },
    [], [], { viewerUserId: null, viewerIsApplicant: false },
  ) === "approved",
  "own close code resolves without an anchor",
);
assert(
  resolveJoinExpiredPairResolution(
    pairRow, [approvedSibling], [], { viewerUserId: null, viewerIsApplicant: false },
  ) === "approved",
  "sibling approved join past the anchor resolves approved",
);
assert(
  resolveJoinExpiredPairResolution(
    pairRow, [{ ...approvedSibling, decided_at: "2026-10-20T10:00:00Z" }], [], { viewerUserId: null, viewerIsApplicant: false },
  ) === null,
  "sibling approval before the anchor resolves nothing",
);
assert(
  resolveJoinExpiredPairResolution(
    pairRow, [], [acceptedSibling], { viewerUserId: null, viewerIsApplicant: false },
  ) === "accepted",
  "sibling accepted invitation resolves accepted",
);
assert(
  resolveJoinExpiredPairResolution(
    pairRow, [approvedSibling], [acceptedSibling], { viewerUserId: null, viewerIsApplicant: false },
  ) === "accepted",
  "latest sibling verdict wins",
);
assert(
  resolveJoinExpiredPairResolution(
    pairRow, [], [{ ...acceptedSibling, invited_user_id: null }], { viewerUserId: null, viewerIsApplicant: false },
  ) === null &&
    resolveJoinExpiredPairResolution(
      pairRow, [], [{ ...acceptedSibling, invited_user_id: null }], { viewerUserId: 7, viewerIsApplicant: true },
    ) === "accepted",
  "email-only siblings attest for the applicant only, never the agency",
);
assert(
  resolveJoinExpiredPairResolution(
    pairRow, [], [], { viewerUserId: 7, viewerIsApplicant: true },
    [feedEntry({ id: 51, action: "withdrawn", agency_id: 42, user_id: 7, reason: "SYS_CLOSE:INVITE_ACCEPT", timestamp: "2026-11-04T10:00:00Z" })],
  ) === "accepted",
  "History marker past the anchor resolves",
);
assert(
  resolveJoinExpiredPairResolution(
    { ...pairRow, originally_expired_at: null }, [approvedSibling], [], { viewerUserId: null, viewerIsApplicant: false },
  ) === null,
  "missing anchor with no own verdict stays conservative",
);

// 31. Extension terminality: a marker-carrying reactivation_rejected
//     for the pair past the request moment terminates the reactivation
//     (the pair resolved elsewhere — the marker names where). Human
//     declines stay on their existing path; invitation-linked audit
//     rows belong to the invitation-side rule, not this one.
const terminationRow = { ...pairRow, reactivation_requested_at: "2026-11-02T10:00:00Z" };
const terminationFeed = [
  feedEntry({ id: 81, action: "reactivation_rejected", agency_id: 42, user_id: 7, reason: "SYS_CLOSE:BLOCK", timestamp: "2026-11-04T10:00:00Z" }),
];
assert(
  resolveJoinExpiredPairResolution(
    terminationRow, [], [], { viewerUserId: null, viewerIsApplicant: false }, terminationFeed,
  ) === "blocked",
  "marker termination past the request moment resolves",
);
assert(
  resolveJoinExpiredPairResolution(
    terminationRow, [], [], { viewerUserId: null, viewerIsApplicant: false },
    [feedEntry({ id: 82, action: "reactivation_rejected", agency_id: 42, user_id: 7, reason: "SYS_CLOSE:BLOCK", timestamp: "2026-11-01T10:00:00Z" })],
  ) === null,
  "termination at or before the request moment resolves nothing",
);
assert(
  resolveJoinExpiredPairResolution(
    terminationRow, [], [], { viewerUserId: null, viewerIsApplicant: false },
    [feedEntry({ id: 83, action: "reactivation_rejected", agency_id: 42, user_id: 7, reason: "Not a fit", timestamp: "2026-11-04T10:00:00Z" })],
  ) === null,
  "human declines keep their existing path",
);
assert(
  resolveJoinExpiredPairResolution(
    terminationRow, [], [], { viewerUserId: null, viewerIsApplicant: false },
    [feedEntry({ id: 84, action: "reactivation_rejected", agency_id: 42, user_id: 7, invitation_id: 9, reason: "SYS_CLOSE:BLOCK", timestamp: "2026-11-04T10:00:00Z" })],
  ) === null,
  "invitation-linked declines belong to the invitation-side rule",
);

// 31b. Generalized verdict: the Expired wrapper delegates with the
//      expiry moment as anchor (identical behavior), and the card
//      builder anchors on the card's own terminal moment across its
//      requests, with a card-level close needing no anchor.
assert(
  resolveJoinExpiredPairResolution(
    pairRow, [approvedSibling], [acceptedSibling], { viewerUserId: null, viewerIsApplicant: false },
  ) === resolveJoinPairResolution(
    { user_id: 7, agency_id: 42, anchor_at: "2026-11-01T10:00:00Z", rejection_reason: null },
    [approvedSibling], [acceptedSibling], { viewerUserId: null, viewerIsApplicant: false },
  ),
  "expired wrapper delegates to the shared scan unchanged",
);
const cardRequests = [
  { decided_at: "2026-11-01T10:00:00Z", submitted_at: "2026-10-20T10:00:00Z", created_at: null, rejection_reason: null, reactivation_requested_at: null },
  { decided_at: null, submitted_at: "2026-10-25T10:00:00Z", created_at: null, rejection_reason: null, reactivation_requested_at: null },
];
assert(
  resolveJoinCardPairResolution({
    userId: 7, agencyId: 42, requests: cardRequests,
    joins: [approvedSibling], invitations: [],
    viewer: { viewerUserId: null, viewerIsApplicant: false },
  }) === "approved" &&
    resolveJoinCardPairResolution({
      userId: 7, agencyId: 42, requests: cardRequests,
      joins: [{ ...approvedSibling, decided_at: "2026-10-20T10:00:00Z" }], invitations: [],
      viewer: { viewerUserId: null, viewerIsApplicant: false },
    }) === null,
  "card verdict anchors on the card's latest moment",
);
assert(
  resolveJoinCardPairResolution({
    userId: 7, agencyId: 42,
    requests: [{ ...cardRequests[0], rejection_reason: "SYS_CLOSE:JOIN_APPROVE" }],
    joins: [], invitations: [],
    viewer: { viewerUserId: null, viewerIsApplicant: false },
  }) === "approved",
  "card-level close resolves without an anchor",
);

// 32. Close-wording annotation: tokens come from the qualifier
//     vocabulary — suspended reads appeal, revoked reads review, left
//     reads rejoin, blocked keeps terminal membership, generic
//     applicant appeals read application. Kind joins loaded review
//     rows on the reason code plus pair; roster standing approximates
//     only when the join misses.
const wordingFeed = [
  feedEntry({ id: 91, action: "review_declined", agency_id: 42, user_id: 7, reason: "SYS_CLOSE:BLOCK" }),
  feedEntry({ id: 92, action: "review_declined", agency_id: 42, user_id: 7, reason: "No fit" }),
  feedEntry({ id: 93, action: "revoked", agency_id: 42, user_id: 7, reason: "SYS_CLOSE:BLOCK" }),
];
const wordingOf = (e: MembershipTimelineEntry) => (e as { closeWording?: string }).closeWording;
const suspendedReview = {
  reason: "SYS_CLOSE:BLOCK",
  user_id: 7,
  agency_id: 42,
  source_type: "membership_review_request",
  prior_membership_status: "suspended",
};
const revokedReview = { ...suspendedReview, prior_membership_status: "revoked" };
const genericReview = { ...suspendedReview, source_type: "review_request", prior_membership_status: null };
assert(
  wordingOf(annotateCloseWording(wordingFeed, { memberStatus: "revoked", reviews: [suspendedReview] })[0]!) === "appeal" &&
    wordingOf(annotateCloseWording(wordingFeed, { memberStatus: "suspended", reviews: [revokedReview] })[0]!) === "review" &&
    wordingOf(annotateCloseWording(wordingFeed, { memberStatus: "revoked", reviews: [genericReview] })[0]!) === "application",
  "joined review rows decide wording over roster standing",
);
assert(
  wordingOf(annotateCloseWording(wordingFeed, { memberStatus: "suspended" })[0]!) === "appeal" &&
    wordingOf(annotateCloseWording(wordingFeed, { memberStatus: "revoked" })[0]!) === "review" &&
    wordingOf(annotateCloseWording(wordingFeed, { memberStatus: "left" })[0]!) === "rejoin" &&
    wordingOf(annotateCloseWording(wordingFeed, { memberStatus: "blocked" })[0]!) === "membership" &&
    wordingOf(annotateCloseWording(wordingFeed, { memberStatus: "active" })[0]!) === "application" &&
    wordingOf(annotateCloseWording(wordingFeed, {})[0]!) === "application",
  "roster fallback splits appeal, review, rejoin, membership, generic",
);
assert(
  annotateCloseWording(wordingFeed, { memberStatus: "revoked", reviews: [revokedReview] }).every(
    (e, i) => (i === 0 ? wordingOf(e) === "review" : wordingOf(e) == null),
  ),
  "human reasons and non-review actions pass through unannotated",
);

// 33. Unresolved-appeal scan (membership-review Gate 1 pending arm):
// unlinked appeals without a following resolution block; resolved,
// machine-retired, join-linked, and other-pair rows never do.
const appealFeed = [
  feedEntry({ id: 101, source_type: "review_request", author_role: "seeker", agency_id: 42, user_id: 7, timestamp: "2026-09-03T10:00:00Z" }),
];
assert(
  pairHasUnresolvedMembershipAppeal(appealFeed, { agency_id: 42, user_id: 7 }) === true,
  "bare appeal without resolution is unresolved",
);
assert(
  pairHasUnresolvedMembershipAppeal(
    [...appealFeed, feedEntry({ id: 102, action: "review_declined", agency_id: 42, user_id: 7, reason: "No fit", timestamp: "2026-09-04T10:00:00Z" })],
    { agency_id: 42, user_id: 7 },
  ) === false &&
    pairHasUnresolvedMembershipAppeal(
      [...appealFeed, feedEntry({ id: 103, action: "reinstated", agency_id: 42, user_id: 7, timestamp: "2026-09-04T10:00:00Z" })],
      { agency_id: 42, user_id: 7 },
    ) === false,
  "following decline or reinstatement resolves the appeal",
);
assert(
  pairHasUnresolvedMembershipAppeal(
    [feedEntry({ id: 104, source_type: "review_request", author_role: "seeker", agency_id: 42, user_id: 7, timestamp: "2026-09-03T10:00:00Z", reason: "SYS_CLOSE:BLOCK" })],
    { agency_id: 42, user_id: 7 },
  ) === false &&
    pairHasUnresolvedMembershipAppeal(
      [feedEntry({ id: 105, source_type: "review_request", author_role: "seeker", agency_id: 42, user_id: 7, timestamp: "2026-09-03T10:00:00Z", join_request_id: 9 })],
      { agency_id: 42, user_id: 7 },
    ) === false &&
    pairHasUnresolvedMembershipAppeal(appealFeed, { agency_id: 42, user_id: 999 }) === false,
  "retired, join-linked, and other-pair rows never read as pending",
);

// 34. Invite-target verdict (agency invite pre-check): mirrors the
// server guard order — active blocks, pending refreshes (allowed),
// withdrawn blocks with reactivate-instead; every other standing
// proceeds. Names prefer roster display names, then invitee names.
const verdictRoster = [
  { email: "zed@example.com", display_name: "Zed", company_name: null, membership_status: "active" },
  { email: "rev@example.com", display_name: "Rev", company_name: null, membership_status: "revoked" },
];
const activeVerdict = resolveInviteTargetVerdict({
  email: "Zed@Example.com", agencyName: "Beta", roster: verdictRoster, invitations: [],
});
assert(
  activeVerdict.proceed === false &&
    activeVerdict.message === "Zed is already an active member with Beta.",
  "active member blocks with the personalized standing (email match is case-insensitive)",
);
const revokedVerdict = resolveInviteTargetVerdict({
  email: "rev@example.com", agencyName: "Beta", roster: verdictRoster, invitations: [],
});
assert(
  revokedVerdict.proceed === true &&
    revokedVerdict.confirm === "Rev is currently revoked with Beta. Send the invite anyway?",
  "non-active standings proceed after a state-naming confirm",
);
const blockedVerdict = resolveInviteTargetVerdict({
  email: "block@example.com",
  agencyName: "Beta",
  roster: [{ email: "block@example.com", display_name: null, company_name: "Block Co", membership_status: "blocked" }],
  invitations: [],
});
assert(
  blockedVerdict.proceed === false &&
    blockedVerdict.message === "Block Co is currently blocked with Beta. Unblock them before inviting.",
  "blocked hard-refuses with the unblock pointer",
);
const suspendedVerdict = resolveInviteTargetVerdict({
  email: "sus@example.com",
  agencyName: "Beta",
  roster: [{ email: "sus@example.com", display_name: "Sus", company_name: null, membership_status: "suspended" }],
  invitations: [],
});
assert(
  suspendedVerdict.proceed === false &&
    suspendedVerdict.message === "Sus is currently suspended with Beta. Reinstate them via review before inviting.",
  "suspended hard-refuses with the reinstate pointer",
);
const refuseBeatsPending = resolveInviteTargetVerdict({
  email: "sus@example.com",
  agencyName: "Beta",
  roster: [{ email: "sus@example.com", display_name: "Sus", company_name: null, membership_status: "suspended" }],
  invitations: [invitation({ invitation_id: 205, email: "sus@example.com", status: "pending" })],
});
assert(
  refuseBeatsPending.proceed === false,
  "standing refuse wins over pending refresh (order assumes server matches)",
);
const pendingBeatsConfirm = resolveInviteTargetVerdict({
  email: "rev@example.com",
  agencyName: "Beta",
  roster: verdictRoster,
  invitations: [invitation({ invitation_id: 203, email: "rev@example.com", status: "pending" })],
});
assert(
  pendingBeatsConfirm.proceed === true &&
    pendingBeatsConfirm.refreshed === true &&
    pendingBeatsConfirm.confirm == null,
  "pending refresh skips the confirm (already decided once)",
);
const withdrawnBeatsConfirm = resolveInviteTargetVerdict({
  email: "rev@example.com",
  agencyName: "Beta",
  roster: verdictRoster,
  invitations: [invitation({ invitation_id: 204, email: "rev@example.com", status: "withdrawn" })],
});
assert(
  withdrawnBeatsConfirm.proceed === false,
  "withdrawn block wins over the confirm",
);
const pendingVerdict = resolveInviteTargetVerdict({
  email: "seeker@example.com",
  agencyName: "Beta",
  roster: [],
  invitations: [invitation({ invitation_id: 201, status: "pending" })],
});
assert(
  pendingVerdict.proceed === true && pendingVerdict.refreshed === true,
  "pending invitation proceeds as a refresh",
);
const withdrawnVerdict = resolveInviteTargetVerdict({
  email: "seeker@example.com",
  agencyName: "Beta",
  roster: [],
  invitations: [invitation({ invitation_id: 202, status: "withdrawn", invitee_display_name: "Wren" })],
});
assert(
  withdrawnVerdict.proceed === false &&
    withdrawnVerdict.message ===
      "Wren already has a withdrawn invitation with Beta. Reactivate it instead of inviting again.",
  "withdrawn invitation blocks with reactivate-instead",
);
const freshVerdict = resolveInviteTargetVerdict({
  email: "new@example.com", agencyName: "Beta", roster: verdictRoster, invitations: [],
});
assert(
  freshVerdict.proceed === true && freshVerdict.refreshed === false,
  "unknown email proceeds fresh",
);
// Invite-path role guard (server order: identity outranks pair state).
// Roster-known admins and owners refuse with the server-verbatim copy;
// unknown emails carry no role and proceed to the server.
const adminVerdict = resolveInviteTargetVerdict({
  email: "root@example.com",
  agencyName: "Beta",
  roster: [{ email: "root@example.com", display_name: "Root", company_name: null, membership_status: "active", user_role: "admin" }],
  invitations: [],
});
assert(
  adminVerdict.proceed === false &&
    adminVerdict.message === "Users with the admin role cannot be invited to agencies.",
  "roster-known admin refuses invite with the server-verbatim copy",
);
const ownerVerdict = resolveInviteTargetVerdict({
  email: "boss@example.com",
  agencyName: "Beta",
  roster: [{ email: "boss@example.com", display_name: "Boss", company_name: null, membership_status: "active", user_role: "agency_owner" }],
  invitations: [],
});
assert(
  ownerVerdict.proceed === false &&
    ownerVerdict.message === "Agency owners cannot be invited to agencies.",
  "roster-known owner refuses invite with the server-verbatim copy",
);
const roleBeatsStanding = resolveInviteTargetVerdict({
  email: "sus@example.com",
  agencyName: "Beta",
  roster: [{ email: "sus@example.com", display_name: "Sus", company_name: null, membership_status: "suspended", user_role: "admin" }],
  invitations: [],
});
assert(
  roleBeatsStanding.proceed === false &&
    roleBeatsStanding.message === "Users with the admin role cannot be invited to agencies.",
  "role refuse wins over standing arms (identity outranks pair state)",
);
// Task B (new-cycle reactivation, U-001): "reactivated, then expired
// again" is a new cycle — the stale marker blocks only when it postdates
// (or matches) the current expiry. Absent expiry fails closed.
assert(
  isReactivationMarkerBlocking(null, "2026-11-30T10:00:00Z") === false &&
    isReactivationMarkerBlocking(undefined, undefined) === false,
  "absent marker never blocks",
);
assert(
  isReactivationMarkerBlocking("2026-08-10T10:00:00Z", "2026-11-30T10:00:00Z") === false,
  "marker older than the current expiry is a consumed cycle (new cycle allowed)",
);
assert(
  isReactivationMarkerBlocking("2026-11-30T10:00:00Z", "2026-11-30T10:00:00Z") === true &&
    isReactivationMarkerBlocking("2026-12-01T10:00:00Z", "2026-11-30T10:00:00Z") === true,
  "marker matching or postdating the expiry still blocks (single-shot bound kept)",
);
assert(
  isReactivationMarkerBlocking("2026-08-10T10:00:00Z", null) === true &&
    isReactivationMarkerBlocking("2026-08-10T10:00:00Z", undefined) === true,
  "marker with absent expiry fails closed",
);
assert(
  resolvePairAmbient({
    kind: "invitation-expired",
    viewerIsApplicant: true,
    agencyName: "Beta",
    reactivatedAt: "2026-08-10T10:00:00Z",
    expiresAt: "2026-11-30T10:00:00Z",
  })?.text === resolveInvitationExpiredSeekerText({ agencyName: "Beta" }),
  "new-cycle expired row renders the initial request ambient",
);
assert(
  resolvePairAmbient({
    kind: "invitation-expired",
    viewerIsApplicant: true,
    agencyName: "Beta",
    reactivatedAt: "2026-11-30T10:00:00Z",
    expiresAt: "2026-11-30T10:00:00Z",
  }) === null,
  "same-cycle reactivated row resolves no ambient",
);
// Structural: both Expired sides gate through the shared predicate
// (actionable + CTA = 2 calls each), and the dispatcher consumes it.
const contractAgencySource = readFileSync(
  join(process.cwd(), "src", "features", "agencies", "components", "AgencyMembersClient.tsx"),
  "utf8",
);
const contractSeekerSource = readFileSync(
  join(process.cwd(), "src", "features", "agencies", "components", "MyJoinRequestsClient.tsx"),
  "utf8",
);
const contractLibSource = readFileSync(
  join(process.cwd(), "src", "lib", "membership-lifecycle-messages.ts"),
  "utf8",
);
assert(
  contractAgencySource.split("isReactivationMarkerBlocking(").length - 1 === 2,
  "agency Expired gates call the shared marker predicate twice (actionable + CTA)",
);
assert(
  contractSeekerSource.split("isReactivationMarkerBlocking(").length - 1 === 2,
  "seeker Expired gates call the shared marker predicate twice (actionable + CTA)",
);
assert(
  contractLibSource.includes("isReactivationMarkerBlocking(input.reactivatedAt, input.expiresAt)"),
  "invitation-expired dispatcher consumes the shared marker predicate",
);
// Open-pair guide (item 3): fresh pendings surface immediately;
// reactivations surface when requested, never accepted, and never
// rejected after the request. Direction follows requested_by; the
// viewer holding the decision wins, then fresh pendings, then waits.
const openInvite = invitation({ invitation_id: 91, status: "pending", invited_user_id: 5 });
const openOffer = invitation({
  invitation_id: 92,
  status: "expired",
  invited_user_id: 5,
  reactivation_requested_at: "2026-11-20T10:00:00Z",
  reactivation_requested_by: 2,
});
const openRequest = invitation({
  invitation_id: 93,
  status: "expired",
  invited_user_id: 5,
  reactivation_requested_at: "2026-11-20T10:00:00Z",
  reactivation_requested_by: 5,
});
const decidedOffer = invitation({
  invitation_id: 94,
  status: "expired",
  invited_user_id: 5,
  reactivation_requested_at: "2026-11-20T10:00:00Z",
  reactivation_requested_by: 2,
});
const rejectedFeed = [
  feedEntry({ id: 95, action: "reactivation_rejected", invitation_id: 94, timestamp: "2026-11-21T10:00:00Z" }),
];
assert(
  JSON.stringify(resolveOpenPairItem({ invitations: [openInvite], joinRequests: [], downstream: [], viewerIsApplicant: true })) ===
    JSON.stringify({ kind: "invitation", record: "invitation", awaitingViewer: true }),
  "fresh pending invitation surfaces for the seeker",
);
assert(
  JSON.stringify(resolveOpenPairItem({ invitations: [openOffer], joinRequests: [], downstream: [], viewerIsApplicant: true })) ===
    JSON.stringify({ kind: "reactivation", record: "invitation", awaitingViewer: true }) &&
    JSON.stringify(resolveOpenPairItem({ invitations: [openRequest], joinRequests: [], downstream: [], viewerIsApplicant: false })) ===
      JSON.stringify({ kind: "reactivation", record: "invitation", awaitingViewer: true }),
  "undecided reactivation surfaces awaiting the decider, both directions",
);
assert(
  resolveOpenPairItem({ invitations: [decidedOffer], joinRequests: [], downstream: rejectedFeed, viewerIsApplicant: true }) === null &&
    resolveOpenPairItem({
      invitations: [{ ...openOffer, reactivation_accepted_at: "2026-11-22T10:00:00Z" }],
      joinRequests: [],
      downstream: [],
      viewerIsApplicant: true,
    }) === null &&
    resolveOpenPairItem({ invitations: [], joinRequests: [], downstream: [], viewerIsApplicant: true }) === null,
  "decided, accepted, and empty pairs resolve quiet",
);
assert(
  JSON.stringify(
    resolveOpenPairItem({ invitations: [openOffer, openInvite], joinRequests: [], downstream: [], viewerIsApplicant: true }),
  ) === JSON.stringify({ kind: "reactivation", record: "invitation", awaitingViewer: true }),
  "actionable reactivation outranks a fresh pending",
);
// Terminal fallback (item 3, cross-tab rejection report): a foreign
// invitation rejection surfaces only when asked for (join cards pass
// foreignRecord), only when no live route outranks it, and only when the
// rejection is the pair's latest event (ties count as latest; untimed
// evidence fails open). Direction metadata drives the report copy.
const declinedRow = invitation({ invitation_id: 97, status: "rejected", invited_user_id: 5 });
const NATIVE_INVITATION_REJECTION = {
  kind: "rejection",
  record: "invitation",
  awaitingViewer: false,
  rejectedBy: "seeker",
  rejectionKind: "initial",
};
assert(
  JSON.stringify(
    resolveOpenPairItem({
      invitations: [declinedRow],
      joinRequests: [],
      downstream: [],
      viewerIsApplicant: true,
      foreignRecord: "invitation",
    }),
  ) === JSON.stringify(NATIVE_INVITATION_REJECTION),
  "native declined row surfaces as the foreign rejection fallback",
);
const TRANSITION_INVITATION_REJECTION = {
  kind: "rejection",
  record: "invitation",
  awaitingViewer: false,
  rejectedBy: "agency",
  rejectionKind: "reactivation-request",
};
assert(
  JSON.stringify(
    resolveOpenPairItem({
      invitations: [decidedOffer],
      joinRequests: [],
      downstream: rejectedFeed,
      viewerIsApplicant: true,
      foreignRecord: "invitation",
    }),
  ) === JSON.stringify(TRANSITION_INVITATION_REJECTION),
  "feed-evidenced transition decline surfaces as the foreign rejection fallback",
);
assert(
  JSON.stringify(
    resolveOpenPairItem({
      invitations: [openInvite, declinedRow],
      joinRequests: [],
      downstream: [],
      viewerIsApplicant: true,
      foreignRecord: "invitation",
    }),
  ) === JSON.stringify({ kind: "invitation", record: "invitation", awaitingViewer: true }),
  "a live route outranks the foreign rejection fallback",
);
assert(
  resolveOpenPairItem({
    invitations: [declinedRow],
    joinRequests: [],
    downstream: [],
    viewerIsApplicant: true,
  }) === null,
  "without foreignRecord the scorer stays live-only",
);
assert(
  resolveOpenPairItem({
    invitations: [decidedOffer],
    joinRequests: [],
    downstream: [
      feedEntry({
        id: 98,
        action: "reactivation_rejected",
        invitation_id: 94,
        reason: "Auto-closed: membership resolved through another path.",
        timestamp: "2026-11-21T10:00:00Z",
      }),
    ],
    viewerIsApplicant: true,
    foreignRecord: "invitation",
  }) === null,
  "machine-only declines never surface as the foreign rejection fallback",
);
// Invitation transition direction: invitee actor declined the agency's
// offer; agency actor declined a withdrawn/interest row.
const timedDeclinedOffer = invitation({
  invitation_id: 96,
  status: "expired",
  invited_user_id: 5,
  reactivation_requested_at: "2026-11-20T10:00:00Z",
  reactivation_requested_by: 2,
});
assert(
  JSON.stringify(
    resolveOpenPairItem({
      invitations: [timedDeclinedOffer],
      joinRequests: [],
      downstream: [
        feedEntry({
          id: 101,
          action: "reactivation_rejected",
          invitation_id: 96,
          actor_id: 5,
          user_id: 5,
          timestamp: "2026-11-21T10:00:00Z",
        }),
      ],
      viewerIsApplicant: false,
      foreignRecord: "invitation",
    }),
  ) ===
    JSON.stringify({
      kind: "rejection",
      record: "invitation",
      awaitingViewer: false,
      rejectedBy: "seeker",
      rejectionKind: "reactivation-offer",
    }),
  "invitee-actored transition decline reads as the seeker declining the reactivation offer",
);
const withdrawnInterest = invitation({
  invitation_id: 95,
  status: "withdrawn",
  invited_user_id: 5,
  withdrawn_at: "2026-11-10T10:00:00Z",
  interest_expressed_at: "2026-11-15T10:00:00Z",
});
assert(
  JSON.stringify(
    resolveOpenPairItem({
      invitations: [withdrawnInterest],
      joinRequests: [],
      downstream: [
        feedEntry({
          id: 102,
          action: "reactivation_rejected",
          invitation_id: 95,
          actor_id: 2,
          user_id: 5,
          timestamp: "2026-11-21T10:00:00Z",
        }),
      ],
      viewerIsApplicant: false,
      foreignRecord: "invitation",
    }),
  ) ===
    JSON.stringify({
      kind: "rejection",
      record: "invitation",
      awaitingViewer: false,
      rejectedBy: "agency",
      rejectionKind: "interest",
    }),
  "agency-actored transition decline on a withdrawn interest row reads as interest declined",
);
// Latest-event gate (invitation evidence): newer other pair event hides
// the rejection; a tie counts as latest; a newer rejection surfaces; an
// untimed rejection fails open; a newer downstream event suppresses; a
// companion rejected audit for the same rejection never self-suppresses;
// transition evidence scopes to the pair's invitation ids.
const datedDeclinedRow = invitation({
  invitation_id: 97,
  status: "rejected",
  invited_user_id: 5,
  rejected_at: "2026-10-10T10:00:00Z",
});
assert(
  JSON.stringify(
    resolveOpenPairItem({
      invitations: [datedDeclinedRow],
      joinRequests: [{ status: "cancelled", user_id: 5, join_request_id: 20, created_at: "2026-10-11T10:00:00Z" }],
      downstream: [],
      viewerIsApplicant: true,
      foreignRecord: "invitation",
    }),
  ) === JSON.stringify({ kind: "cancelled", record: "application", awaitingViewer: false }),
  "a newer pair event suppresses the stale invitation rejection report; the cancelled return route surfaces",
);
assert(
  JSON.stringify(
    resolveOpenPairItem({
      invitations: [datedDeclinedRow],
      joinRequests: [{ status: "cancelled", user_id: 5, join_request_id: 20, created_at: "2026-10-10T10:00:00Z" }],
      downstream: [],
      viewerIsApplicant: true,
      foreignRecord: "invitation",
    }),
  ) === JSON.stringify(NATIVE_INVITATION_REJECTION),
  "a tie with the newest other event still reports the invitation rejection",
);
assert(
  JSON.stringify(
    resolveOpenPairItem({
      invitations: [datedDeclinedRow],
      joinRequests: [{ status: "cancelled", user_id: 5, join_request_id: 20, created_at: "2026-10-09T10:00:00Z" }],
      downstream: [],
      viewerIsApplicant: true,
      foreignRecord: "invitation",
    }),
  ) === JSON.stringify(NATIVE_INVITATION_REJECTION),
  "a rejection newer than the latest other event reports",
);
assert(
  JSON.stringify(
    resolveOpenPairItem({
      invitations: [declinedRow],
      joinRequests: [{ status: "cancelled", user_id: 5, join_request_id: 20, created_at: "2026-12-01T10:00:00Z" }],
      downstream: [],
      viewerIsApplicant: true,
      foreignRecord: "invitation",
    }),
  ) === JSON.stringify(NATIVE_INVITATION_REJECTION),
  "an untimed rejection fails open regardless of newer pair events",
);
assert(
  resolveOpenPairItem({
    invitations: [datedDeclinedRow],
    joinRequests: [],
    downstream: [feedEntry({ id: 103, action: "joined", timestamp: "2026-10-12T10:00:00Z" })],
    viewerIsApplicant: true,
    foreignRecord: "invitation",
  }) === null,
  "a newer downstream pair event suppresses the stale invitation rejection report",
);
assert(
  JSON.stringify(
    resolveOpenPairItem({
      invitations: [datedDeclinedRow],
      joinRequests: [],
      downstream: [
        feedEntry({
          id: 104,
          action: "rejected",
          invitation_id: 97,
          timestamp: "2026-10-10T10:00:01Z",
        }),
      ],
      viewerIsApplicant: true,
      foreignRecord: "invitation",
    }),
  ) === JSON.stringify(NATIVE_INVITATION_REJECTION),
  "the companion rejected audit for the same rejection never self-suppresses",
);
const acceptedCrossInvitation = invitation({
  invitation_id: 92,
  status: "accepted",
  invited_user_id: 5,
  accepted_at: "2026-10-05T10:00:00Z",
});
assert(
  resolveOpenPairItem({
    invitations: [acceptedCrossInvitation],
    joinRequests: [],
    downstream: [
      feedEntry({
        id: 105,
        action: "reactivation_rejected",
        invitation_id: 91,
        timestamp: "2026-11-21T10:00:00Z",
      }),
    ],
    viewerIsApplicant: false,
    foreignRecord: "invitation",
  }) === null,
  "transition evidence scopes to the pair's invitation ids (cross-pair leak closed)",
);
// Reverse cross-report (item 4): an invitation card names the pair's
// join rejections — human rejected rows (transitions flip too) plus
// feed-evidenced rejected audits (evidence-admitted settled origins).
// Machine supersessions stay quiet; live routes still outrank.
const REVERSE_REJECTION_ITEM = {
  kind: "rejection",
  record: "application",
  awaitingViewer: false,
  rejectedBy: "agency",
  rejectionKind: "initial",
};
const rejectedJoinRow = { status: "rejected", user_id: 5, join_request_id: 9, rejection_reason: "Not a fit." };
const machineClosedJoinRow = { status: "rejected", user_id: 5, join_request_id: 10, rejection_reason: "SYS_CLOSE:JOIN_APPROVE" };
const rejectedAuditFeed = [
  feedEntry({ id: 99, action: "rejected", reason: "Not a fit.", timestamp: "2026-11-21T10:00:00Z" }),
];
assert(
  JSON.stringify(
    resolveOpenPairItem({
      invitations: [],
      joinRequests: [rejectedJoinRow],
      downstream: [],
      viewerIsApplicant: true,
      foreignRecord: "application",
    }),
  ) === JSON.stringify(REVERSE_REJECTION_ITEM),
  "human rejected join row surfaces as the reverse rejection fallback",
);
assert(
  JSON.stringify(
    resolveOpenPairItem({
      invitations: [],
      joinRequests: [],
      downstream: rejectedAuditFeed,
      viewerIsApplicant: false,
      foreignRecord: "application",
    }),
  ) === JSON.stringify(REVERSE_REJECTION_ITEM),
  "feed-evidenced rejected audit surfaces as the reverse rejection fallback",
);
assert(
  resolveOpenPairItem({
    invitations: [],
    joinRequests: [machineClosedJoinRow],
    downstream: [],
    viewerIsApplicant: true,
    foreignRecord: "application",
  }) === null,
  "machine-superseded join rows never surface as the reverse fallback",
);
assert(
  JSON.stringify(
    resolveOpenPairItem({
      invitations: [openInvite],
      joinRequests: [rejectedJoinRow],
      downstream: [],
      viewerIsApplicant: true,
      foreignRecord: "application",
    }),
  ) === JSON.stringify({ kind: "invitation", record: "invitation", awaitingViewer: true }),
  "a live route outranks the reverse rejection fallback",
);
// Join rejection direction: agency declined the seeker's reactivation
// request vs seeker declined the agency's offer (with decided_by fallback).
const rejectedReactivationRequest = {
  status: "rejected",
  user_id: 5,
  join_request_id: 11,
  rejection_reason: "Not now",
  reactivation_requested_at: "2026-11-20T10:00:00Z",
  reactivation_requested_by: 5,
  decided_at: "2026-11-21T10:00:00Z",
  decided_by: 2,
};
const joinReactivationRejectedAudit = [
  feedEntry({
    id: 108,
    action: "reactivation_rejected",
    invitation_id: null,
    timestamp: "2026-11-21T10:00:00Z",
  }),
];
assert(
  JSON.stringify(
    resolveOpenPairItem({
      invitations: [],
      joinRequests: [rejectedReactivationRequest],
      downstream: joinReactivationRejectedAudit,
      viewerIsApplicant: true,
      foreignRecord: "application",
    }),
  ) ===
    JSON.stringify({
      kind: "rejection",
      record: "application",
      awaitingViewer: false,
      rejectedBy: "agency",
      rejectionKind: "reactivation-request",
    }),
  "agency-declined reactivation request reads direction-aware",
);
const declinedReactivationOffer = {
  status: "rejected",
  user_id: 5,
  join_request_id: 12,
  rejection_reason: "Not interested",
  reactivation_requested_at: "2026-11-20T10:00:00Z",
  reactivation_requested_by: 2,
  decided_at: "2026-11-21T10:00:00Z",
  decided_by: 5,
};
assert(
  JSON.stringify(
    resolveOpenPairItem({
      invitations: [],
      joinRequests: [declinedReactivationOffer],
      downstream: joinReactivationRejectedAudit,
      viewerIsApplicant: false,
      foreignRecord: "application",
    }),
  ) ===
    JSON.stringify({
      kind: "rejection",
      record: "application",
      awaitingViewer: false,
      rejectedBy: "seeker",
      rejectionKind: "reactivation-offer",
    }),
  "seeker-declined reactivation offer reads direction-aware",
);
assert(
  JSON.stringify(
    resolveOpenPairItem({
      invitations: [],
      joinRequests: [
        { ...declinedReactivationOffer, join_request_id: 13, reactivation_requested_by: null, decided_by: 5 },
      ],
      downstream: joinReactivationRejectedAudit,
      viewerIsApplicant: false,
      foreignRecord: "application",
    }),
  ) ===
    JSON.stringify({
      kind: "rejection",
      record: "application",
      awaitingViewer: false,
      rejectedBy: "seeker",
      rejectionKind: "reactivation-offer",
    }),
  "missing requester attribution falls back to decided_by (seeker decider)",
);
assert(
  JSON.stringify(
    resolveOpenPairItem({
      invitations: [],
      joinRequests: [
        { ...rejectedReactivationRequest, join_request_id: 14, reactivation_requested_by: null, decided_by: 2 },
      ],
      downstream: joinReactivationRejectedAudit,
      viewerIsApplicant: true,
      foreignRecord: "application",
    }),
  ) ===
    JSON.stringify({
      kind: "rejection",
      record: "application",
      awaitingViewer: false,
      rejectedBy: "agency",
      rejectionKind: "reactivation-request",
    }),
  "missing requester attribution falls back to decided_by (agency decider)",
);
// Latest-event gate (application evidence): newer invitation event hides
// the rejection; tie counts as latest; untimed fails open; companion
// rejected/reactivation_rejected audits never self-suppress; machine
// superseded rows count as other events.
const datedRejectedJoin = {
  status: "rejected",
  user_id: 5,
  join_request_id: 15,
  rejection_reason: "Not a fit.",
  decided_at: "2026-11-21T10:00:00Z",
  decided_by: 2,
};
const datedAcceptedInvitation = invitation({
  invitation_id: 93,
  status: "accepted",
  invited_user_id: 5,
  accepted_at: "2026-11-22T10:00:00Z",
});
assert(
  resolveOpenPairItem({
    invitations: [datedAcceptedInvitation],
    joinRequests: [datedRejectedJoin],
    downstream: [],
    viewerIsApplicant: true,
    foreignRecord: "application",
  }) === null,
  "a newer invitation event suppresses the stale application rejection report",
);
assert(
  JSON.stringify(
    resolveOpenPairItem({
      invitations: [{ ...datedAcceptedInvitation, accepted_at: "2026-11-21T10:00:00Z" }],
      joinRequests: [datedRejectedJoin],
      downstream: [],
      viewerIsApplicant: true,
      foreignRecord: "application",
    }),
  ) === JSON.stringify(REVERSE_REJECTION_ITEM),
  "a tie with the newest other event still reports the application rejection",
);
assert(
  JSON.stringify(
    resolveOpenPairItem({
      invitations: [datedAcceptedInvitation],
      joinRequests: [{ ...datedRejectedJoin, join_request_id: 16, decided_at: null }],
      downstream: [],
      viewerIsApplicant: true,
      foreignRecord: "application",
    }),
  ) === JSON.stringify(REVERSE_REJECTION_ITEM),
  "an untimed application rejection fails open regardless of newer pair events",
);
assert(
  JSON.stringify(
    resolveOpenPairItem({
      invitations: [],
      joinRequests: [datedRejectedJoin],
      downstream: [
        feedEntry({ id: 106, action: "rejected", timestamp: "2026-11-21T10:00:01Z" }),
        feedEntry({
          id: 107,
          action: "reactivation_rejected",
          invitation_id: null,
          timestamp: "2026-11-21T10:00:02Z",
        }),
      ],
      viewerIsApplicant: true,
      foreignRecord: "application",
    }),
  ) === JSON.stringify(REVERSE_REJECTION_ITEM),
  "companion rejected and join-side reactivation_rejected audits never self-suppress",
);
assert(
  resolveOpenPairItem({
    invitations: [],
    joinRequests: [
      {
        status: "rejected",
        user_id: 5,
        join_request_id: 17,
        rejection_reason: "SYS_CLOSE:JOIN_APPROVE",
        decided_at: "2026-11-22T10:00:00Z",
      },
    ],
    downstream: rejectedAuditFeed,
    viewerIsApplicant: true,
    foreignRecord: "application",
  }) === null,
  "a newer machine-superseded join row counts as an other event and suppresses the stale audit rejection",
);
const appealedRequest = {
  status: "rejected",
  user_id: 5,
  join_request_id: 7,
  pending_appeal: { review_request_id: 11, created_at: "2026-12-01T10:00:00Z" },
};
const staleStampedAppeal = {
  ...appealedRequest,
  reactivation_requested_at: "2026-11-20T10:00:00Z",
  reactivation_requested_by: 5,
};
const freshPendingRequest = { status: "pending", user_id: 5, join_request_id: 8 };
assert(
  JSON.stringify(resolveOpenPairItem({ invitations: [], joinRequests: [appealedRequest], downstream: [], viewerIsApplicant: true })) ===
    JSON.stringify({ kind: "reconsideration", record: "application", awaitingViewer: false }) &&
    JSON.stringify(resolveOpenPairItem({ invitations: [], joinRequests: [appealedRequest], downstream: [], viewerIsApplicant: false })) ===
      JSON.stringify({ kind: "reconsideration", record: "application", awaitingViewer: true }),
  "pending appeal surfaces as reconsideration, decider is the agency",
);
assert(
  JSON.stringify(
    resolveOpenPairItem({ invitations: [], joinRequests: [staleStampedAppeal], downstream: [], viewerIsApplicant: false }),
  ) === JSON.stringify({ kind: "reconsideration", record: "application", awaitingViewer: true }) &&
    JSON.stringify(
      resolveOpenPairItem({
        invitations: [],
        joinRequests: [freshPendingRequest, appealedRequest],
        downstream: [],
        viewerIsApplicant: false,
      }),
    ) === JSON.stringify({ kind: "reconsideration", record: "application", awaitingViewer: true }) &&
    JSON.stringify(
      resolveOpenPairItem({
        invitations: [],
        joinRequests: [freshPendingRequest, appealedRequest],
        downstream: [],
        viewerIsApplicant: true,
      }),
    ) === JSON.stringify({ kind: "application", record: "application", awaitingViewer: true }),
  "appeal short-circuits stale stamps; agency decider outranks fresh pending, seeker waiter yields to it",
);

// Cancelled-return route (re-entry rule B): a cancelled join row is a
// standing pair route below live kinds and the rejection report; live
// routes still outrank it, and it does not fire without a cancelled row.
const cancelledJoinRow = {
  status: "cancelled",
  user_id: 5,
  join_request_id: 21,
  agency_id: 42,
  decided_at: "2026-12-01T10:00:00Z",
};
const expiredPairInvitation = invitation({
  invitation_id: 120,
  status: "expired",
  invited_user_id: 5,
  expires_at: "2026-11-30T10:00:00Z",
});
assert(
  JSON.stringify(
    resolveOpenPairItem({
      invitations: [expiredPairInvitation],
      joinRequests: [cancelledJoinRow],
      downstream: [],
      viewerIsApplicant: true,
      foreignRecord: "application",
    }),
  ) === JSON.stringify({ kind: "cancelled", record: "application", awaitingViewer: false }) &&
    JSON.stringify(
      resolveOpenPairItem({
        invitations: [expiredPairInvitation],
        joinRequests: [cancelledJoinRow],
        downstream: [],
        viewerIsApplicant: false,
        foreignRecord: "application",
      }),
    ) === JSON.stringify({ kind: "cancelled", record: "application", awaitingViewer: false }),
  "cancelled join row surfaces as the pair's return route on expired invitation cards (both viewers)",
);
assert(
  JSON.stringify(
    resolveOpenPairItem({
      invitations: [expiredPairInvitation],
      joinRequests: [cancelledJoinRow, freshPendingRequest],
      downstream: [],
      viewerIsApplicant: true,
      foreignRecord: "application",
    }),
  ) === JSON.stringify({ kind: "application", record: "application", awaitingViewer: true }) &&
    JSON.stringify(
      resolveOpenPairItem({
        invitations: [openInvite],
        joinRequests: [cancelledJoinRow],
        downstream: [],
        viewerIsApplicant: true,
        foreignRecord: "application",
      }),
    ) === JSON.stringify({ kind: "invitation", record: "invitation", awaitingViewer: true }),
  "a live route outranks the cancelled return route",
);
assert(
  resolveOpenPairItem({
    invitations: [expiredPairInvitation],
    joinRequests: [{ status: "expired", user_id: 5, join_request_id: 22 }],
    downstream: [],
    viewerIsApplicant: true,
    foreignRecord: "application",
  }) === null,
  "cancelled route does not fire without a cancelled row",
);

// 35. Rejected transition-state admission: invitee-declined rows plus
//     reactivation-rejected evidence (dual-listed; Expired/Withdrawn keep
//     them). Machine-marked declines never admit; join-side rejections
//     (invitation_id null) never admit invitations.
const rejectedTransitionFeed = [
  invitation({ invitation_id: 91, status: "rejected", invited_user_id: 7 }),
  invitation({ invitation_id: 92, status: "expired", invited_user_id: 7 }),
  invitation({ invitation_id: 93, status: "expired", invited_user_id: 7 }),
];
const rejectedTransitionAudits = [
  feedEntry({ id: 91, action: "reactivation_rejected", invitation_id: 92, reason: "Not now" }),
  feedEntry({ id: 92, action: "reactivation_rejected", invitation_id: null }),
  feedEntry({ id: 93, action: "reactivation_rejected", invitation_id: 93, reason: "SYS_CLOSE:BLOCK" }),
];
const rejectedTransitionAdmit = collectReactivationRejectedInvitationIds(rejectedTransitionAudits);
assert(
  rejectedTransitionAdmit.size === 1 && rejectedTransitionAdmit.has(92),
  "collector admits the human decline only (join-side and machine rows excluded)",
);
assert(
  groupAgencyInvitationCycles(rejectedTransitionFeed, "rejected", rejectedTransitionAdmit)
    .flatMap((g) => g.invitations.map((i) => i.invitation_id))
    .sort()
    .join(",") === "91,92",
  "agency rejected admits declined rows plus evidenced reactivations",
);
assert(
  groupMyInvitationCycles(rejectedTransitionFeed, "rejected", null, rejectedTransitionAdmit)
    .flatMap((g) => g.invitations.map((i) => i.invitation_id))
    .sort()
    .join(",") === "91,92",
  "seeker rejected admits declined rows plus evidenced reactivations",
);
assert(
  groupAgencyInvitationCycles(rejectedTransitionFeed, "rejected")
    .flatMap((g) => g.invitations.map((i) => i.invitation_id))
    .join(",") === "91",
  "without evidence only declined rows enter (no leak)",
);
assert(
  groupAgencyInvitationCycles(rejectedTransitionFeed, "expired-history").length === 1 &&
    groupAgencyInvitationCycles(rejectedTransitionFeed, "expired-history")[0]?.invitations.length === 2,
  "dual-list: expired keeps both rows while rejected dual-lists the evidenced one",
);

// 36. Rejected section scoping: the section carries its rejection (column
//     verdict for native declines, decision rows for transition admissions)
//     plus the single most-recent origin column event — never the full
//     lifecycle tail.
const nativeDeclined = invitation({
  invitation_id: 94,
  status: "rejected",
  rejected_at: "2026-10-08T10:00:00Z",
  interest_expressed_at: "2026-10-03T10:00:00Z",
});
const nativeScoped = scopeRejectedInvitationHistory(resolveInvitationColumnTimeline(nativeDeclined), [], nativeDeclined.rejected_at);
assert(
  nativeScoped.map((e) => e.action).join(",") === "interest_expressed,rejected",
  "native decline keeps verdict plus latest pre-rejection origin event (sent tail dropped)",
);
const admittedExpired = invitation({
  invitation_id: 95,
  status: "expired",
  expires_at: "2026-10-20T10:00:00Z",
  reactivation_requested_at: "2026-10-25T10:00:00Z",
  reactivation_requested_by: 7,
});
const admittedDecisions = [
  feedEntry({ id: 95, action: "reactivation_rejected", invitation_id: 95, reason: "Not now", timestamp: "2026-10-26T10:00:00Z" }),
];
const admittedScoped = scopeRejectedInvitationHistory(
  resolveInvitationColumnTimeline(admittedExpired),
  admittedDecisions,
  admittedExpired.rejected_at,
);
assert(
  admittedScoped.map((e) => e.action).join(",") === "reactivation_requested,reactivation_rejected",
  "admitted transition keeps decisions plus latest pre-rejection origin event (sent/expired tail dropped)",
);
const degenerateScoped = scopeRejectedInvitationHistory(
  resolveInvitationColumnTimeline(invitation({ invitation_id: 96 })),
  [],
  "2026-09-01T10:00:00Z",
);
assert(
  degenerateScoped.length === 1 && degenerateScoped[0]?.action === "sent",
  "degenerate clock falls back to the earliest column row (provenance never empty)",
);
// Audit covers verdict: a noted native decline renders its real audit
// (timestamp + reason, strictly richer) and the dateless column
// synthesis stands down; noteless declines keep the column verdict.
const notedDecisions = [
  feedEntry({
    id: 99,
    action: "rejected",
    invitation_id: 94,
    reason: "Timing is bad",
    timestamp: "2026-10-08T10:00:00Z",
  }),
];
const notedScoped = scopeRejectedInvitationHistory(
  resolveInvitationColumnTimeline(nativeDeclined),
  notedDecisions,
  nativeDeclined.rejected_at,
);
assert(
  notedScoped.map((e) => e.action).join(",") === "interest_expressed,rejected" &&
    notedScoped[1]?.id === 99 &&
    notedScoped[1]?.reason === "Timing is bad",
  "noted native decline renders its audit; the column verdict stands down",
);
assert(
  nativeScoped[1]?.action === "rejected" && nativeScoped[1]?.id == null,
  "noteless native decline keeps the dateless column verdict",
);
if (failures > 0) {
  console.error(`\n${failures} assertion(s) failed`);
  process.exit(1);
}
console.log("\nAll invitation-contract checks passed.");
