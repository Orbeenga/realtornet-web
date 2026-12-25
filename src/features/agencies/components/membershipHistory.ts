import {
  composeRecordAmbient,
  hasExpiredHistory,
  hasWithdrawnHistory,
  isAgencyRequestedExpiredInvitation,
  resolveInviteeName,
  resolvePairAmbient,
  type AmbientTextTone,
  type MultipathResolvedKind,
} from "@/lib/membership-lifecycle-messages";
import {
  membershipCloseWording,
  type DeclinedMembershipReview,
  type LiveStanding,
  type MembershipPath,
  type MembershipReviewOrigin,
  type OpenPairItem,
  type RejectionDecliner,
  type RejectionKind,
  type RequestCloseWording,
} from "@/lib/request-qualifier-vocabulary";
import type {
  AgencyInvitationResponse,
  AgencyJoinRequestResponse,
  MembershipTimelineEntry,
  MyAgencyJoinRequestResponse,
} from "@/types";
import { resolveInviteRoleRefusalMessage } from "@/lib/gate-registry";

/* Timeline tie order (item 4, PREFLIGHT rule 8): timestamp, then
   primary key. Id-less synthesized rows share 0 and keep emitter
   push order via stable sort (spec-guaranteed since ES2019). */
export function compareTimelineEntriesAsc(
  a: MembershipTimelineEntry,
  b: MembershipTimelineEntry,
): number {
  return (
    new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime() || (a.id ?? 0) - (b.id ?? 0)
  );
}

export function compareTimelineEntriesDesc(
  a: MembershipTimelineEntry,
  b: MembershipTimelineEntry,
): number {
  return compareTimelineEntriesAsc(b, a);
}

/* Central date renders live in @/lib/membership-dates (lib home
   avoids a lib<->features cycle); re-exported here for the
   existing importer spelling. */
export { formatMembershipDate, formatMembershipDateTime } from "@/lib/membership-dates";

export function formatMembershipAction(action?: string | null) {
  if (!action) return "event";
  return action.replace(/_/g, " ");
}

export function getLatestMembershipRecord(
  records: MembershipTimelineEntry[],
  agencyId?: number | string | null,
) {
  const filtered =
    agencyId == null
      ? records
      : records.filter((record) => record.agency_id != null && String(record.agency_id) === String(agencyId));

  return [...filtered].sort(compareTimelineEntriesDesc)[0];
}

export function getLatestRevocation(records: MembershipTimelineEntry[]) {
  return getLatestMembershipRecord(
    records.filter((record) => record.action === "revoked"),
  );
}

export function isReturningMembershipAction(action?: string | null) {
  return action === "revoked" || action === "left";
}

/* Pair-standing resolver lives HERE ONLY (one module — Ruling B).
   Whether the pair currently holds an active membership, read from
   already-loaded roster data (never fetched here). Active pairs flip
   every record tab's ambient and action slot to the member sentence.
   An open row on an active pair is a data inconsistency for the
   closer or sweep to remove (Ruling C) — never a UI-hiding signal —
   so open-row presence stays out of this predicate by design. */
export function isPairActive(membershipStatus: string | null | undefined): boolean {
  return membershipStatus === "active";
}

/* Pair standing-audit selector lives HERE ONLY (one filter —
   membership-card win derivation). The pair's joined/revoked/
   reinstated audits, pair-matched and null-tolerant; the win
   derivation reads latest-wins off this set. Feeds arrive
   pair-scoped from the caller. */
export function getPairStandingDownstreamEvents(
  history: MembershipTimelineEntry[],
  pair: { agency_id?: number | null; user_id?: number | null },
): MembershipTimelineEntry[] {
  return history.filter(
    (entry) =>
      entry.source_type === "audit_event" &&
      (entry.action === "joined" || entry.action === "revoked" || entry.action === "reinstated") &&
      (pair.agency_id == null || entry.agency_id == null || entry.agency_id === pair.agency_id) &&
      (pair.user_id == null || entry.user_id == null || entry.user_id === pair.user_id),
  );
}

/* Pair win-scan lives HERE ONLY (one derivation). The win path
   for a card: tab feed first, pair verdict fallback, null when
   neither names a win. Path only — callers compose it with live
   standing via composeRecordAmbient (path first, standing second).
   Win paths are viewer-independent by construction, so the viewer
   flag is fixed; the frame picks the membership or pair wording. */
export interface DownstreamResolutionAnchors {
  invitations?: InvitationAcceptRow[];
  joinRows?: ApprovalOriginRow[];
  historyFeed?: MembershipTimelineEntry[];
}

export function resolvePairWinScan(input: {
  downstream?: MembershipTimelineEntry[];
  pairResolution?: MultipathResolution | null;
  membershipFramed?: boolean;
  rowKind?: MultipathResolvedKind;
  anchors?: DownstreamResolutionAnchors;
}): { text: string; tone: AmbientTextTone } | null {
  const winResolution =
    resolveDownstreamResolution(input.downstream ?? [], input.anchors) ?? input.pairResolution ?? null;
  if (winResolution == null) return null;
  return resolvePairAmbient(
    input.membershipFramed === true
      ? { kind: "membership-resolved", viewerIsApplicant: true, resolution: winResolution }
      : {
          kind: "resolved",
          viewerIsApplicant: true,
          rowKind: input.rowKind ?? "application",
          resolution: winResolution,
        },
  );
}

/* Membership-standing ambient lives HERE ONLY (one funnel — the
   join/invitation standing flip, extended to membership cards on
   both sides). A downstream win reads the membership-resolved path,
   anything else reads nothing scanned; the combiner appends live
   standing plus the standing-gated suggestion. All-quiet (unknown
   standing, no win) resolves null and the paragraph does not
   render. Standing is required (Rule 14: callers derive it from the
   loaded row). Suspended/Revoked/Left call this; Blocked (terminal
   notice), Active (redundant), and History (mixed) stay out. */
export function resolveMembershipStandingAmbient(input: {
  standing: LiveStanding;
  viewerIsApplicant: boolean;
  agencyName?: string | null;
  seekerName?: string | null;
  downstream?: MembershipTimelineEntry[];
  /* Membership path (resolver-resolved, never hardcoded): membership
     cards pass the resolveMembershipPath verdict for the pair so active
     standing (including a reinstated member on a historical Revoked
     card) names its channel; non-active standings ignore it. */
  membershipPath?: MembershipPath | null;
  pendingReview?: { origin: MembershipReviewOrigin } | null;
  declinedReview?: DeclinedMembershipReview | null;
  anchors?: DownstreamResolutionAnchors;
}): { text: string; tone: AmbientTextTone } | null {
  return composeRecordAmbient({
    scanned: resolvePairWinScan({
      downstream: input.downstream,
      membershipFramed: true,
      anchors: input.anchors,
    }),
    standing: input.standing,
    viewerIsApplicant: input.viewerIsApplicant,
    agencyName: input.agencyName,
    seekerName: input.seekerName,
    membershipPath: input.membershipPath ?? null,
    pendingReview: input.pendingReview ?? null,
    declinedReview: input.declinedReview ?? null,
  });
}

/* Pending membership-review derivation lives HERE ONLY (one predicate).
   A served pending id plus a reviewable standing (revoked/suspended/
   left/inactive) is an undecided review — the ambient interim. Any
   other standing (active/blocked/stale/unknown) or no id reads null:
   no interim exists, and a stale id never narrates one. Callers pass
   the membership/agent row they already hold for standing — seeker
   rows carry status, agency rows membership_status (same fact). */
export function resolvePendingMembershipReview(
  row?: {
    status?: string | null;
    membership_status?: string | null;
    pending_review_request_id?: number | null;
  } | null,
): { origin: MembershipReviewOrigin } | null {
  if (row?.pending_review_request_id == null) return null;
  const status = row.status ?? row.membership_status;
  if (status !== "revoked" && status !== "suspended" && status !== "left" && status !== "inactive") {
    return null;
  }
  return { origin: status };
}

/* Declined membership-review memory derivation (below-interim, feed-derived,
   both viewers). Returns non-null on a reviewable standing when either the
   server serves review_cooldown_unlock_at on the seeker row (covers paginated
   feeds; never re-derives cooldown math client-side) or the pair's latest
   unlinked membership review outcome in the feed is review_declined with no
   newer reinstatement or unresolved unlinked review request. Join-linked
   reconsideration declines stay excluded. */
export function resolveDeclinedMembershipReview(
  historyFeed: MembershipTimelineEntry[],
  pair: { agency_id?: number | null; user_id?: number | null },
  row?: {
    status?: string | null;
    membership_status?: string | null;
    review_cooldown_unlock_at?: string | null;
  } | null,
): DeclinedMembershipReview | null {
  const status = row?.status ?? row?.membership_status;
  if (status !== "revoked" && status !== "suspended" && status !== "left" && status !== "inactive") {
    return null;
  }
  const unlockAt = row?.review_cooldown_unlock_at ?? null;
  if (unlockAt != null) {
    return { origin: status, unlockAt };
  }
  const pairMatches = (entry: MembershipTimelineEntry): boolean =>
    (pair.agency_id == null || entry.agency_id == null || entry.agency_id === pair.agency_id) &&
    (pair.user_id == null || entry.user_id == null || entry.user_id === pair.user_id);
  const relevant = historyFeed
    .filter((entry) => pairMatches(entry) && !isMultipathSupersededReason(entry.reason))
    .sort(compareTimelineEntriesAsc);
  let lastUnlinkedReviewDeclinedTime: number | null = null;
  let lastRequestKind: "unlinked" | "linked" | null = null;
  let hasNewerUnresolvedOrReinstated = false;
  for (const entry of relevant) {
    const time = new Date(entry.timestamp).getTime();
    if (entry.source_type === "review_request" || entry.source_type === "membership_review_request") {
      const unlinked =
        entry.source_type === "membership_review_request" || entry.join_request_id == null;
      if (unlinked) {
        lastRequestKind = "unlinked";
        if (lastUnlinkedReviewDeclinedTime != null && time > lastUnlinkedReviewDeclinedTime) {
          hasNewerUnresolvedOrReinstated = true;
        }
      } else {
        lastRequestKind = "linked";
      }
      continue;
    }
    if (entry.source_type !== "audit_event") continue;
    if (entry.action === "review_declined") {
      if (lastRequestKind !== "linked") {
        lastUnlinkedReviewDeclinedTime = time;
        hasNewerUnresolvedOrReinstated = false;
      }
      lastRequestKind = null;
    } else if (entry.action === "reinstated") {
      if (lastUnlinkedReviewDeclinedTime != null && time > lastUnlinkedReviewDeclinedTime) {
        hasNewerUnresolvedOrReinstated = true;
      }
    }
  }
  if (lastUnlinkedReviewDeclinedTime == null || hasNewerUnresolvedOrReinstated) {
    return null;
  }
  return { origin: status, unlockAt: null };
}

export function resolveActivePairAmbient(input: {
  standing: LiveStanding;
  downstream: MembershipTimelineEntry[];
  viewerIsApplicant: boolean;
  agencyName?: string | null;
  seekerName?: string | null;
  pairResolution?: MultipathResolution | null;
  openItem?: OpenPairItem | null;
  pendingReview?: { origin: MembershipReviewOrigin } | null;
  declinedReview?: DeclinedMembershipReview | null;
  anchors?: DownstreamResolutionAnchors;
  membershipPath?: MembershipPath | null;
}): { text: string; tone: AmbientTextTone } | null {
  return composeRecordAmbient({
    scanned: resolvePairWinScan({
      downstream: input.downstream,
      pairResolution: input.pairResolution,
      anchors: input.anchors,
    }),
    standing: input.standing,
    viewerIsApplicant: input.viewerIsApplicant,
    agencyName: input.agencyName,
    seekerName: input.seekerName,
    membershipPath: input.membershipPath ?? null,
    openItem: input.openItem ?? null,
    pendingReview: input.pendingReview ?? null,
    declinedReview: input.declinedReview ?? null,
  });
}

export interface RequestLifecycleMatch {
  status?: string | null;
  submitted_at?: string | null;
  created_at?: string | null;
  originally_expired_at?: string | null;
  reactivation_requested_at?: string | null;
  reactivation_requested_by?: number | null;
  reactivation_accepted_at?: string | null;
  decided_at?: string | null;
  reapplied_from_request_id?: number | null;
  agency_id?: number | null;
  agency_name?: string | null;
  user_id?: number | null;
  join_request_id?: number | null;
}

/* Shared join-request cycle-scoping lives HERE ONLY (canonical membershipHistory module).
   Scopes a timeline to one join request's own lifecycle; downstream membership
   events appended per U-026. Callers: the Approved tabs on both sides (plus
   the Rejected-lifecycle emitter, which extends the base). Expired tabs
   render column-narrated rows via resolveExpiredNarrativeTimeline, never
   this composer. */

/* Approved downstream selector lives HERE ONLY (U-026 rule, shared by the
   Approved composer and the ambient win derivation). Joined/revoked/
   reinstated audit events timestamped after the request's earliest
   lifecycle moment (submitted/created/decided — multipath-era pairs
   resolve through several records, so decided_at alone misses
   interleavings and undecided rows), pair-matched. Joined is admitted
   because the plain apply-and-approve resolution has no revoke —
   without it the lead's primary case leaves no win signal (same rule
   as the post-anchor selector). Dedup against lifecycle rows stays in
   the composer, which owns both lists — and the composer's
   downstream append stays revoked/reinstated-only (cycle-joined
   still rides as approval evidence via the main filter; the later
   downstream slot never takes a join). */
/* Cycle-entry rule lives HERE ONLY (one predicate — U-043 narrowing
   for Approved/Accepted). A reactivated cycle starts at its
   re-entry: pre-entry rows (sent, expired, withdrawn, interest,
   reactivation-requested) drop so the section reads origin →
   entry → approval → first downstream. The submitted anchor is
   NEVER pre-cycle: U-043's origin-rendering principle requires the
   request's origin on every request-lifecycle section ("where did
   this come from"), reactivated or not. Pass reactivated=false for
   non-Approved/Accepted composers sharing these rows. */
export function isPreCycleRow(
  entry: { source_type?: string | null; action?: string | null },
  reactivated: boolean,
): boolean {
  if (!reactivated) return false;
  return (
    entry.action === "sent" ||
    entry.action === "expired" ||
    entry.action === "withdrawn" ||
    entry.action === "interest_expressed" ||
    entry.action === "reactivation_requested"
  );
}

/* First-downstream selector lives HERE ONLY (one bound — O-002
   Approved/Accepted exception). The earliest downstream row only
   (PK tiebreak); empty in, empty out. The ambient win derivation
   keeps reading the full windowed set — latest resolution evidence,
   not latest displayed row. */
export function firstDownstreamEvent(
  rows: MembershipTimelineEntry[],
): MembershipTimelineEntry[] {
  if (rows.length === 0) return [];
  const sorted = [...rows].sort(compareTimelineEntriesAsc);
  return sorted[0] == null ? [] : [sorted[0]];
}

/* Cycle-window end lives HERE ONLY (one bound — O-002 Approved/
   Accepted exception). The next cycle's start moment strictly after
   the anchor (original string returned, never re-serialized); null
   when there is none (last cycle stays open) or the anchor is
   missing/unparsable (fail open, matching the skip-invalid custom). */
export function resolveCycleWindowEnd(
  moments: Array<string | null | undefined>,
  anchorMoment: string | null | undefined,
): string | null {
  if (anchorMoment == null) return null;
  const anchorTime = new Date(anchorMoment).getTime();
  if (Number.isNaN(anchorTime)) return null;
  let end: string | null = null;
  let endTime = Number.POSITIVE_INFINITY;
  for (const moment of moments) {
    if (moment == null) continue;
    const time = new Date(moment).getTime();
    if (!Number.isNaN(time) && time > anchorTime && time < endTime) {
      end = moment;
      endTime = time;
    }
  }
  return end;
}

export function getApprovedDownstreamEvents(
  history: MembershipTimelineEntry[],
  request: RequestLifecycleMatch,
  windowEnd?: string | null,
): MembershipTimelineEntry[] {
  const anchorMoments = [request.submitted_at, request.created_at, request.decided_at]
    .filter((value): value is string => value != null)
    .map((value) => new Date(value).getTime());
  const anchorTime = anchorMoments.length > 0 ? Math.min(...anchorMoments) : null;
  if (anchorTime == null) return [];
  const windowEndTime = windowEnd == null ? null : new Date(windowEnd).getTime();
  return history.filter(
    (entry) =>
      entry.source_type === "audit_event" &&
      (entry.action === "joined" || entry.action === "revoked" || entry.action === "reinstated") &&
      new Date(entry.timestamp).getTime() > anchorTime &&
      (windowEndTime == null ||
        Number.isNaN(windowEndTime) ||
        new Date(entry.timestamp).getTime() < windowEndTime) &&
      !(request.agency_id != null && entry.agency_id != null && entry.agency_id !== request.agency_id) &&
      !(request.user_id != null && entry.user_id != null && entry.user_id !== request.user_id),
  );
}

/* Same-instant window lives HERE ONLY (one window — rows written by
   one endpoint call share it): two timestamps within 5s attest the
   same decision. Used by the approved-cycle matcher and the rejected
   emitter's audit-coverage check. */
function sameLifecycleMoment(entryTimestamp: string, requestTimestamp: string | null | undefined): boolean {
  return (
    Boolean(requestTimestamp) &&
    Math.abs(new Date(entryTimestamp).getTime() - new Date(requestTimestamp as string).getTime()) <= 5_000
  );
}

export function getApprovedRequestCycleHistory(
  history: MembershipTimelineEntry[],
  request: RequestLifecycleMatch,
  opts?: { windowEnd?: string | null },
): MembershipTimelineEntry[] {
  const submittedTime = request.submitted_at ?? request.created_at;

  const sameDay = (entryTimestamp: string, requestTimestamp: string | null | undefined) => {
    if (!requestTimestamp) return false;
    const entryDate = new Date(entryTimestamp);
    const requestDate = new Date(requestTimestamp);
    return (
      entryDate.getUTCFullYear() === requestDate.getUTCFullYear() &&
      entryDate.getUTCMonth() === requestDate.getUTCMonth() &&
      entryDate.getUTCDate() === requestDate.getUTCDate()
    );
  };

  const cycleTimes = new Set(
    [
      submittedTime,
      request.originally_expired_at,
      request.reactivation_requested_at,
      request.reactivation_accepted_at,
      request.decided_at,
    ]
      .filter(Boolean)
      .map((value) => new Date(value as string).getTime()),
  );

  const selected = history.filter((entry) => {
    if (request.agency_id != null && entry.agency_id != null && entry.agency_id !== request.agency_id) return false;
    if (request.user_id != null && entry.user_id != null && entry.user_id !== request.user_id) return false;

    if (entry.source_type === "join_request") {
      return sameLifecycleMoment(entry.timestamp, submittedTime);
    }
    // Reconsideration-chain parity with the Rejected side
    // (getRejectedAppealHistory): the request's own appeal rows ride
    // the cycle on exact join linkage — the reconsideration POST is
    // the sole linking flow, so no window is needed. Membership
    // appeals (null linkage) stay out: they belong to no cycle.
    if (entry.source_type === "review_request") {
      return (
        request.join_request_id != null &&
        entry.join_request_id === request.join_request_id &&
        !isMultipathSupersededReason(entry.reason)
      );
    }
    if (entry.source_type !== "audit_event") return false;
    if (
      !cycleTimes.has(new Date(entry.timestamp).getTime()) &&
      ![
        request.reactivation_requested_at,
        request.reactivation_accepted_at,
        request.originally_expired_at,
        request.decided_at,
      ].some((value) => sameLifecycleMoment(entry.timestamp, value))
    ) {
      if (entry.action === "expired" && hasExpiredHistory(request) && sameDay(entry.timestamp, request.originally_expired_at)) {
        return true;
      }
      return false;
    }
    return ["expired", "reactivation_requested", "reactivated", "reapplied", "joined", "approved"].includes(entry.action ?? "");
  });

  const result = [...selected];

  // U-026 (extended, O-002 exception): the FIRST downstream row appends
  // via the shared selector — never renaming the terminal "Application
  // approved" label (Rule 21 append-only preserved); dedup below keeps
  // twins out. The append takes revoked/reinstated only: a joined audit
  // is the ambient's win signal, and as a row it would duplicate the
  // approval anchor (cycle-joined rides via the main filter instead).
  for (const entry of firstDownstreamEvent(
    getApprovedDownstreamEvents(history, request, opts?.windowEnd).filter(
      (candidate) => candidate.action !== "joined",
    ),
  )) {
    const alreadyPresent = result.some(
      (existing) =>
        (existing.id !== undefined && existing.id === entry.id) ||
        (!existing.action && !entry.action) ||
        (existing.action === entry.action && existing.timestamp === entry.timestamp),
    );
    if (!alreadyPresent) result.push(entry);
  }

  if (!result.some((entry) => entry.source_type === "join_request")) {
    result.push({
      source_type: "join_request",
      author_role: "seeker",
      timestamp: submittedTime || new Date().toISOString(),
      agency_id: request.agency_id ?? undefined,
      agency_name: request.agency_name ?? undefined,
      user_id: request.user_id ?? undefined,
    });
  }

  if (
    hasExpiredHistory(request) &&
    request.originally_expired_at &&
    !result.some((entry) => entry.action === "expired")
  ) {
    result.push({
      source_type: "audit_event",
      action: "expired",
      author_role: "system",
      timestamp: request.originally_expired_at,
      agency_id: request.agency_id ?? undefined,
      agency_name: request.agency_name ?? undefined,
      user_id: request.user_id ?? undefined,
    });
  }

  // Approval-anchor synthesis (Accepted joined-parity): the decision
  // row is the tab's finality — when the feed holds no approved or
  // joined audit, the decided_at column anchors it so the card never
  // reads submitted-only. Synthesized as "approved" (the agency
  // decision), never "joined": the join is the ambient's win signal
  // and the downstream slot never takes one either.
  if (
    request.decided_at &&
    !result.some((entry) => entry.action === "approved" || entry.action === "joined")
  ) {
    result.push({
      source_type: "audit_event",
      action: "approved",
      author_role: "agency",
      timestamp: request.decided_at,
      agency_id: request.agency_id ?? undefined,
      agency_name: request.agency_name ?? undefined,
      user_id: request.user_id ?? undefined,
    });
  }

  // Reactivation-moment synthesis (column parity with the invitation
  // column timeline): the request's reactivation moments anchor as rows
  // when the feed holds no matching audit, so the lifecycle never reads
  // sparse. Guarded like every synthesis (real audits suppress); the
  // requested row still drops on reactivated cycles (pre-entry) while
  // the accepted row survives as the cycle entry. Audit vocabulary
  // ("reactivated"), never the narrative form — this composer speaks
  // audits, and the entry row must match its siblings.
  if (
    request.reactivation_requested_at &&
    !result.some((entry) => entry.action === "reactivation_requested")
  ) {
    result.push({
      source_type: "audit_event",
      action: "reactivation_requested",
      author_role:
        request.reactivation_requested_by != null && request.reactivation_requested_by !== request.user_id
          ? "agency"
          : "seeker",
      timestamp: request.reactivation_requested_at,
      agency_id: request.agency_id ?? undefined,
      agency_name: request.agency_name ?? undefined,
      user_id: request.user_id ?? undefined,
    });
  }
  if (
    request.reactivation_accepted_at &&
    !result.some((entry) => entry.action === "reactivated" || entry.action === "reactivation_accepted")
  ) {
    const requesterIsSeeker =
      request.reactivation_requested_by != null && request.reactivation_requested_by === request.user_id;
    result.push({
      source_type: "audit_event",
      action: "reactivated",
      author_role: requesterIsSeeker ? "agency" : "seeker",
      timestamp: request.reactivation_accepted_at,
      agency_id: request.agency_id ?? undefined,
      agency_name: request.agency_name ?? undefined,
      user_id: request.user_id ?? undefined,
    });
  }

  // U-043 narrowing: a reactivated cycle starts at its re-entry —
  // pre-entry rows drop so the section reads origin → entry →
  // approval → first downstream (the submitted anchor always stays).
  const scoped = result.filter(
    (entry) => !isPreCycleRow(entry, request.reactivation_accepted_at != null),
  );

  // Reapply twins drop here too: an approved reapply selects both its
  // join row and its audit twin, which render identically (same echo
  // as History feeds). The join row survives; ambient scans read raw
  // feeds, never this composer, so no signal is lost.
  return dedupeReapplyTwins(annotateApprovalOrigins(scoped, [request], history));
}

/* Approval origin (U-053 verb rule). Derived per approved entry from its
   anchoring join row — never stored, never migrated (C2: the audit row
   cannot carry origin without a join FK, ruled out). U-051 split order on
   the anchor: reactivation_requested_by set wins, else reapplied_from, else
   reconsideration lineage (an accepted-appeal review linking the anchor's
   OWN id — a declined-then-fresh sibling links a different id and correctly
   misses), else null (fresh/origin-less renders the bare verb). Invitation
   origin needs no anchor: entry.invitation_id set is decisive (C2). */
export type ApprovalOrigin = "reapplication" | "reactivation" | "reconsideration";

export interface ApprovalOriginRow {
  join_request_id?: number | null;
  user_id?: number | null;
  agency_id?: number | null;
  decided_at?: string | null;
  reactivation_requested_by?: number | null;
  reapplied_from_request_id?: number | null;
}

export function resolveApprovalOrigin(
  anchor: ApprovalOriginRow | null,
  history: MembershipTimelineEntry[],
): ApprovalOrigin | null {
  if (anchor == null) return null;
  if (anchor.reactivation_requested_by != null) return "reactivation";
  if (anchor.reapplied_from_request_id != null) return "reapplication";
  const linkedAppeal =
    anchor.join_request_id != null &&
    history.some(
      (entry) =>
        entry.source_type === "review_request" && entry.join_request_id === anchor.join_request_id,
    );
  if (linkedAppeal) return "reconsideration";
  return null;
}

function findAnchorRow(
  entry: MembershipTimelineEntry,
  rows: ApprovalOriginRow[],
): ApprovalOriginRow | null {
  for (const row of rows) {
    if (row.user_id != null && entry.user_id != null && row.user_id !== entry.user_id) continue;
    if (row.agency_id != null && entry.agency_id != null && row.agency_id !== entry.agency_id) continue;
    if (!row.decided_at) continue;
    if (
      Math.abs(new Date(entry.timestamp).getTime() - new Date(row.decided_at).getTime()) >
      ANCHOR_MATCH_WINDOW_MS
    ) {
      continue;
    }
    return row;
  }
  return null;
}

export type MembershipTimelineEntryWithOrigin = MembershipTimelineEntry & {
  approvalOrigin?: ApprovalOrigin | null;
};

/* Annotate joined/approved entries with their approval origin for the U-017
   map. Invitation-linked entries skip annotation (invitation_id decides
   "Invitation accepted" in the map). Pure: returns new objects, never mutates. */
export function annotateApprovalOrigins(
  entries: MembershipTimelineEntry[],
  rows: ApprovalOriginRow[],
  history: MembershipTimelineEntry[],
): MembershipTimelineEntryWithOrigin[] {
  return entries.map((entry) => {
    if (entry.action !== "joined" && entry.action !== "approved") return entry;
    if (entry.invitation_id != null) return entry;
    const origin = resolveApprovalOrigin(findAnchorRow(entry, rows), history);
    return origin == null ? entry : { ...entry, approvalOrigin: origin };
  });
}

export type MembershipTimelineEntryWithInvitationContext = MembershipTimelineEntry & {
  invitationContext?: boolean;
};

/* Legacy granting-audit verdict lives HERE ONLY (one rule, three
   consumers: the History annotator, resolveMembershipPath, and
   resolveDownstreamResolution). A bare granting audit (joined/approved,
   invitation_id null — pre-stamping rows, or SET NULL after the
   invitation row was deleted) resolves in strict order:
   - "accepted": an accepted invitation row matches the grant within
     the anchor window (Rule B, authoritative — exact for that event
     even when unrelated join rows exist elsewhere in the pair's
     history). This is the ONLY proof of an invitation accept.
   - "approved": an exact join anchor matches the grant (the agency
     decided a request), or no invitation signal exists at all (a plain
     approval with no invitation history).
   - "ambiguous": an old invitation signal exists (stamped lifecycle
     rows, an invited/sent event preceding the grant, or an older
     invitation row) and neither proof matches — callers stay quiet
     rather than guessing.
   Null means the entry is not a bare grant (linked accepts and
   non-granting actions), so callers apply their own default. */
export interface InvitationAcceptRow {
  invitation_id?: number | null;
  agency_id?: number | null;
  invited_user_id?: number | null;
  created_at?: string | null;
  accepted_at?: string | null;
}
export type LegacyGrantVerdict = "accepted" | "approved" | "ambiguous";

export function resolveLegacyGrantVerdict(
  entry: MembershipTimelineEntry,
  evidence: MembershipTimelineEntry[],
  options?: {
    invitations?: InvitationAcceptRow[];
    joinRows?: ApprovalOriginRow[];
  },
): LegacyGrantVerdict | null {
  if (entry.action !== "joined" && entry.action !== "approved") return null;
  if (entry.invitation_id != null) return null;
  const grantMs = new Date(entry.timestamp).getTime();
  // Rule B (authoritative): accepted invitation matches the grant within window.
  for (const row of options?.invitations ?? []) {
    if (row.accepted_at == null) continue;
    if (row.agency_id != null && entry.agency_id != null && row.agency_id !== entry.agency_id) continue;
    if (row.invited_user_id != null && entry.user_id != null && row.invited_user_id !== entry.user_id) continue;
    if (Math.abs(grantMs - new Date(row.accepted_at).getTime()) > ANCHOR_MATCH_WINDOW_MS) continue;
    return "accepted";
  }
  // An exact join anchor proves the agency decided a request.
  if (options?.joinRows != null && findAnchorRow(entry, options.joinRows) != null) {
    return "approved";
  }
  const pairMatches = (other: MembershipTimelineEntry): boolean =>
    (entry.agency_id == null || other.agency_id == null || other.agency_id === entry.agency_id) &&
    (entry.user_id == null || other.user_id == null || other.user_id === entry.user_id);
  const hasOldInvitationSignal =
    evidence.some(
      (other) => other !== entry && pairMatches(other) && other.invitation_id != null,
    ) ||
    evidence.some(
      (other) =>
        pairMatches(other) &&
        (other.action === "invited" || other.action === "sent") &&
        new Date(other.timestamp).getTime() < grantMs,
    ) ||
    (options?.invitations ?? []).some((row) => {
      if (row.agency_id != null && entry.agency_id != null && row.agency_id !== entry.agency_id) return false;
      if (row.invited_user_id != null && entry.user_id != null && row.invited_user_id !== entry.user_id) return false;
      if (row.created_at == null) return false;
      return new Date(row.created_at).getTime() < grantMs;
    });
  // Old-invitation signal with neither proof: ambiguous — stay quiet.
  if (hasOldInvitationSignal) return "ambiguous";
  // Plain bare granting audit with no invitation history at all.
  return "approved";
}

/* Legacy invitation-accept predicate: true only for the authoritative
   Rule B match. Ambiguous legacy grants stay false so the caller's
   default is preserved (never a guess). */
export function isLegacyInvitationAccept(
  entry: MembershipTimelineEntry,
  feed: MembershipTimelineEntry[],
  options?: {
    invitations?: InvitationAcceptRow[];
    joinRows?: ApprovalOriginRow[];
  },
): boolean {
  return resolveLegacyGrantVerdict(entry, feed, options) === "accepted";
}

/* Invitation-accept context annotation lives HERE ONLY (one fallback).
   Legacy invitation accepts (pre-invitation_id stamping) and accepts whose
   invitation row was deleted (SET NULL) reach the labeler as bare
   joined/approved audits, which default to "Application approved". The
   shared verdict flags only the provable accepts (Rule B); ambiguous
   grants stay unflagged and the default is preserved. Pure: returns new
   objects, never mutates. */
export function annotateInvitationAcceptContext(
  entries: MembershipTimelineEntry[],
  options?: {
    invitations?: InvitationAcceptRow[];
    joinRows?: ApprovalOriginRow[];
  },
): MembershipTimelineEntryWithInvitationContext[] {
  return entries.map((entry) => {
    if (entry.action !== "joined" && entry.action !== "approved") return entry;
    if (entry.invitation_id != null) return entry;
    return resolveLegacyGrantVerdict(entry, entries, options) === "accepted"
      ? { ...entry, invitationContext: true }
      : entry;
  });
}

/* Backend acceptance constant (accept-reactivation audit reason): the
   only marker of a genuine "reactivated" audit. Everything else on
   that action is a legacy reapply artifact (pre-split writer). */
export const REACTIVATION_ACCEPTED_AUDIT_REASON =
  "Applicant accepted reactivation of expired join request";

/* Genuine-acceptance predicate lives HERE ONLY (one matcher, two
   consumers: the labeler and the twin dedupe). A "reactivated" audit
   records a real acceptance in exactly two eras: the retired exact
   constant above, or the composer-era named form ("{name} accepted
   reactivation of expired application", matched by suffix — the
   writer composes the name, users cannot inject reasons on this
   action). Everything else on this action is a legacy reapply
   artifact (pre-split writer) or a legacy direct undo (retired
   withdrawn-path writer, invitation context only). */
export function isGenuineReactivationAcceptance(reason: string | null | undefined): boolean {
  return (
    reason != null &&
    (reason === REACTIVATION_ACCEPTED_AUDIT_REASON ||
      reason.endsWith("accepted reactivation of expired application"))
  );
}

/* Invitation-undo audit predicate lives HERE ONLY (one rule). The retired
   invitation path wrote direct undos (withdrawn back to pending) as action
   "reactivated" with the frozen constant below and NO invitation_id stamp
   (verified: no live writer in backend app code produces this string, and
   no live writer stamps this action with invitation_id). Legacy rows stay
   untouched (append-only); migration 0d0bac050c91 rules that the frontend
   disambiguates them at read time by reason — this set is that rule for
   the undo. Exact-match only, like the humanize tables: the constant
   names its own artifact ("reactivated invitation"), never a guess. */
const INVITATION_UNDO_AUDIT_REASONS: ReadonlySet<string> = new Set([
  "Agency owner reactivated invitation",
]);

export function isInvitationUndoAudit(reason: string | null | undefined): boolean {
  return reason != null && INVITATION_UNDO_AUDIT_REASONS.has(reason);
}

/* Same-decision instant window: rows written by one endpoint call share
   a transaction instant (or land microseconds apart); rows from
   different cycles never land this close. Shared by anchor matching
   and twin pairing. */
const ANCHOR_MATCH_WINDOW_MS = 5_000;

/* Reapply-submission predicate lives HERE ONLY (one rule). A join row
   is a reapply submission by lineage (set by the reapply endpoint) or
   by message (the reapply endpoint is its sole writer, so presence
   alone marks the row — covers pre-lineage rows too). The timeline
   labeler and the twin dedupe read this together, so a row renders
   "reapplied" exactly when it can pair. */
export function isReapplySubmission(entry: {
  reapplied_from_request_id?: number | null;
  reapplication_message?: string | null;
}): boolean {
  return entry.reapplied_from_request_id != null || entry.reapplication_message != null;
}

/* Pending-card message rule (item 3): a reapply row carries only
   reapplication_message (cover_note stays canonical on the original
   application per U-032), while fresh rows carry cover_note. Prefer the
   reapply message when present so pending cards on both sides render the
   message written for this cycle, and label by the field that wins. */
export interface ApplicationMessage {
  label: "Cover note" | "Reapplication message";
  text: string;
  isReapplication: boolean;
}

export function resolveApplicationMessage(request: {
  cover_note?: string | null;
  reapplication_message?: string | null;
}): ApplicationMessage | null {
  if (request.reapplication_message) {
    return {
      label: "Reapplication message",
      text: request.reapplication_message,
      isReapplication: true,
    };
  }
  if (request.cover_note) {
    return {
      label: "Cover note",
      text: request.cover_note,
      isReapplication: false,
    };
  }
  return null;
}

/* Shared reapply-twin dedupe lives HERE ONLY (canonical membershipHistory
   module). A reapply writes TWO feed rows for ONE event — the join row
   (lineage, cycle, message) and its audit twin (action "reapplied", or
   legacy "reactivated" with a non-acceptance, non-undo reason; same
   message verbatim, same transaction instant) — and both render the
   identical label, so History echoes. Invitation undos never pair (a
   reapply twin is join-side by definition; pairing one would swallow a
   real invitation event). Callers pass pair-scoped feeds; the audit
   twin drops and the strictly richer join row survives, so no event
   is lost.
   Pairing is greedy nearest-instant within the window, one audit per
   join: a genuine backend double-write still renders (visible defect),
   never silently hides. Pagination caveat: pairing runs over the LOADED
   set — a twin split across a page boundary renders until "Load more"
   heals it. */
export function dedupeReapplyTwins(
  entries: MembershipTimelineEntry[],
): MembershipTimelineEntry[] {
  const audits = entries.filter(
    (entry) =>
      entry.source_type === "audit_event" &&
      (entry.action === "reapplied" ||
        (entry.action === "reactivated" &&
          !isGenuineReactivationAcceptance(entry.reason) &&
          !isInvitationUndoAudit(entry.reason))),
  );
  if (audits.length === 0) return entries;
  const joins = entries.filter(
    (entry) => entry.source_type === "join_request" && isReapplySubmission(entry),
  );
  if (joins.length === 0) return entries;
  const pairedJoin = new Set<MembershipTimelineEntry>();
  const dropAudit = new Set<MembershipTimelineEntry>();
  for (const audit of audits) {
    const auditTime = new Date(audit.timestamp).getTime();
    let best: MembershipTimelineEntry | null = null;
    let bestDiff = Number.POSITIVE_INFINITY;
    for (const join of joins) {
      if (pairedJoin.has(join)) continue;
      const diff = Math.abs(new Date(join.timestamp).getTime() - auditTime);
      if (diff <= ANCHOR_MATCH_WINDOW_MS && diff < bestDiff) {
        best = join;
        bestDiff = diff;
      }
    }
    if (best != null) {
      pairedJoin.add(best);
      dropAudit.add(audit);
    }
  }
  if (dropAudit.size === 0) return entries;
  return entries.filter((entry) => !dropAudit.has(entry));
}

/* Shared invitation column timeline lives HERE ONLY (canonical
   membershipHistory module). Synthesizes canonical audit_event rows from
   the invitation's own lifecycle columns — the reliable backbone the
   per-tab contract renders ("Invitation sent", "Withdrawn", "Invitation
   expired", "Interest expressed", "Invitation reactivation offered/requested").
   Column truth,
   never feed-derived:
   the audit feed carries lifecycle rows too, and merging both without this
   split duplicates. The Expired row keys off live status (expires_at alone
   is a deadline, not an event). Both invitation surfaces consume this —
   never hand-roll invitation rows per card. */
export function resolveInvitationColumnTimeline(
  invitation: Pick<
    AgencyInvitationResponse,
    | "agency_id"
    | "agency_name"
    | "created_at"
    | "expires_at"
    | "interest_expressed_at"
    | "invitation_id"
    | "invited_user_id"
    | "reactivation_requested_at"
    | "reactivation_requested_by"
    | "rejected_at"
    | "status"
    | "withdrawn_at"
  >,
): MembershipTimelineEntry[] {
  const identity = {
    agency_id: invitation.agency_id ?? undefined,
    agency_name: invitation.agency_name ?? undefined,
    user_id: invitation.invited_user_id ?? undefined,
    invitation_id: invitation.invitation_id ?? undefined,
  };
  const rows: MembershipTimelineEntry[] = [
    {
      source_type: "audit_event",
      action: "sent",
      author_role: "agency",
      timestamp: invitation.created_at,
      ...identity,
    },
  ];
  if (invitation.withdrawn_at) {
    rows.push({
      source_type: "audit_event",
      action: "withdrawn",
      author_role: "agency",
      timestamp: invitation.withdrawn_at,
      ...identity,
    });
  }
  if (invitation.status === "expired") {
    rows.push({
      source_type: "audit_event",
      action: "expired",
      author_role: "system",
      timestamp: invitation.expires_at,
      ...identity,
    });
  }
  // Status-gated like the expired arm above: only rejected invitations
  // render the rejection moment, so Pending/Expired/Withdrawn/Accepted
  // compositions are untouched.
  if (invitation.status === "rejected" && invitation.rejected_at) {
    rows.push({
      source_type: "audit_event",
      action: "rejected",
      author_role: "seeker",
      timestamp: invitation.rejected_at,
      ...identity,
    });
  }
  if (invitation.interest_expressed_at) {
    rows.push({
      source_type: "audit_event",
      action: "interest_expressed",
      author_role: "seeker",
      timestamp: invitation.interest_expressed_at,
      ...identity,
    });
  }
  if (invitation.reactivation_requested_at) {
    rows.push({
      source_type: "audit_event",
      action: "reactivation_requested",
      author_role:
        invitation.reactivation_requested_by != null &&
        invitation.reactivation_requested_by !== invitation.invited_user_id
          ? "agency"
          : "seeker",
      timestamp: invitation.reactivation_requested_at,
      ...identity,
    });
  }
  // Timestamp-only by design (item 4): single-source synthesized rows
  // share one identity (no distinct PKs); lifecycle push order wins
  // ties via stable sort.
  return rows.sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
}

/* Invitation decision-result filter lives HERE ONLY (shared helper
   mirroring getRevokedMembershipHistory). Returns the terminal
   interest-path outcomes from one invitation's audit feed: the queue
   decline (reactivation_rejected) and the queue/inbox accept (joined).
   Lifecycle rows (invited, withdrawn, interest_expressed, reactivated)
   stay out — the column timeline carries the lifecycle, so admitting
   them would render every event twice. */
const INVITATION_DECISION_ACTIONS: ReadonlySet<string> = new Set([
  "reactivation_rejected",
  "rejected",
  "joined",
]);

/* Rejected-tab invitation admission lives HERE ONLY (one collector).
   Transition-state rule: a reactivation rejection re-homes its
   invitation to Rejected (dual-listed: Expired/Withdrawn anchors keep
   it). Backend stamps audit-only (rows stay expired/withdrawn — no
   column flips), so admission reads the feed, mirroring the join
   evidence sets. Multipath-superseded declines are terminality
   evidence, never admission (a system close must not surface a
   card). Invitation-scoped: join-side reactivation rejections
   (invitation_id null) never admit invitations. */
export function collectReactivationRejectedInvitationIds(
  entries: MembershipTimelineEntry[],
): Set<number> {
  const ids = new Set<number>();
  for (const entry of entries) {
    if (
      entry.action === "reactivation_rejected" &&
      entry.invitation_id != null &&
      !isMultipathSupersededReason(entry.reason)
    ) {
      ids.add(entry.invitation_id);
    }
  }
  return ids;
}

/* Rejected-card provenance row lives HERE ONLY (one selector).
   Transition-state rule: a rejected row whose history began elsewhere
   (expired/reactivation origin — on the join side exactly the backend's
   reactivation-reject flip, since direct reject needs live pending)
   carries the single most-recent origin event before its rejection,
   so the card shows where the rejection came from without collecting
   the origin's entire lifecycle (the full story stays on its home
   tabs — the Revoked bounded-card shape). Native rows (no origin
   moments) return null — their anchor + verdict shape is unchanged.
   Column truth, never feed-derived; row shapes mirror the Approved
   composer arms (expired, reactivation_requested, reactivated) so
   the shared U-017 map renders them identically. No feed-suppression
   guard: Rejected cards never admit expired/reactivation audits
   (decisions take rejected/joined only), so no twin can exist. */
export function resolveRejectedProvenanceRow(
  request: RequestLifecycleMatch,
): MembershipTimelineEntry | null {
  const decidedAt =
    request.decided_at != null ? new Date(request.decided_at).getTime() : Number.POSITIVE_INFINITY;
  const identity = {
    agency_id: request.agency_id ?? undefined,
    agency_name: request.agency_name ?? undefined,
    user_id: request.user_id ?? undefined,
  };
  const candidates: Array<{ at: number; entry: MembershipTimelineEntry }> = [];
  if (request.originally_expired_at) {
    candidates.push({
      at: new Date(request.originally_expired_at).getTime(),
      entry: {
        source_type: "audit_event",
        action: "expired",
        author_role: "system",
        timestamp: request.originally_expired_at,
        ...identity,
      },
    });
  }
  if (request.reactivation_requested_at) {
    candidates.push({
      at: new Date(request.reactivation_requested_at).getTime(),
      entry: {
        source_type: "audit_event",
        action: "reactivation_requested",
        author_role:
          request.reactivation_requested_by != null && request.reactivation_requested_by !== request.user_id
            ? "agency"
            : "seeker",
        timestamp: request.reactivation_requested_at,
        ...identity,
      },
    });
  }
  if (request.reactivation_accepted_at) {
    const requesterIsSeeker =
      request.reactivation_requested_by != null && request.reactivation_requested_by === request.user_id;
    candidates.push({
      at: new Date(request.reactivation_accepted_at).getTime(),
      entry: {
        source_type: "audit_event",
        action: "reactivated",
        author_role: requesterIsSeeker ? "agency" : "seeker",
        timestamp: request.reactivation_accepted_at,
        ...identity,
      },
    });
  }
  const preceding = candidates
    .filter((candidate) => candidate.at < decidedAt)
    .sort((first, second) => first.at - second.at);
  return preceding.length > 0 ? (preceding[preceding.length - 1]?.entry ?? null) : null;
}

/* Rejected-tab invitation section scoping lives HERE ONLY (one
   selector). Transition-state rule, invitation form: a Rejected
   section carries its rejection (a real rejected audit when the
   decline carried a note, else the column verdict row for noteless
   native declines, else the decision rows for transition admissions)
   plus the single most-recent origin column event before the
   rejection —
   never the record's entire lifecycle (sent/interest/withdrawn/
   expired tails stay on their home tabs). The rejection instant is
   the latest decision, else the rejected_at column; when no origin
   row precedes it (degenerate clock), the earliest column row stands
   in — a rejection with zero provenance is worse than an old one. */
export function scopeRejectedInvitationHistory(
  columnTimeline: MembershipTimelineEntry[],
  decisions: MembershipTimelineEntry[],
  rejectedAt?: string | null,
): MembershipTimelineEntry[] {
  // Audit covers verdict (mirrors the cumulative emitter's
  // auditCoversRejection): a real rejected audit is the same event,
  // strictly richer (timestamp + reason) — the dateless synthesis
  // stands down. Noteless declines (no audit row) keep the column
  // verdict; there is nothing richer to render.
  const auditCoversVerdict = decisions.some((entry) => entry.action === "rejected");
  const verdictRows = auditCoversVerdict
    ? []
    : columnTimeline.filter((entry) => entry.action === "rejected");
  const originRows = columnTimeline.filter((entry) => entry.action !== "rejected");
  const rejectionInstant = Math.max(
    ...decisions.map((entry) => new Date(entry.timestamp).getTime()),
    ...(rejectedAt != null ? [new Date(rejectedAt).getTime()] : []),
  );
  const preceding = originRows
    .filter((entry) => new Date(entry.timestamp).getTime() < rejectionInstant)
    .sort((first, second) => new Date(first.timestamp).getTime() - new Date(second.timestamp).getTime());
  const provenance =
    preceding.length > 0
      ? preceding[preceding.length - 1]
      : [...originRows].sort(
          (first, second) => new Date(first.timestamp).getTime() - new Date(second.timestamp).getTime(),
        )[0];
  return [...(provenance != null ? [provenance] : []), ...verdictRows, ...decisions];
}

/* Reactivation-accept annotation lives HERE ONLY (one annotator).
   Tags joined rows whose invitation carried a reactivation request
   strictly before the accept: the accept resolves the reactivation,
   so the shared map names it "Invitation reactivation accepted"
   instead of the bare accept. Evidence is the invitation row's
   columns (reliable),
   never feed order. Pure: returns new objects, never mutates. Applied
   by the decision filter (cards), the Accepted synthesis (legacy),
   and the History groups (feeds + invitation list). */
export interface ReactivationInvitationRef {
  invitation_id: number;
  reactivation_requested_at?: string | null;
  /* Full invitation anchor columns (shared invitation shape): legacy
     grant inference and reactivation-accept annotation read these. */
  agency_id?: number | null;
  invited_user_id?: number | null;
  accepted_at?: string | null;
  created_at?: string | null;
}

export function annotateReactivationAcceptedJoins(
  entries: MembershipTimelineEntry[],
  invitations: Array<ReactivationInvitationRef>,
): Array<MembershipTimelineEntry & { reactivationAccepted?: boolean }> {
  const requestedAtById = new Map<number, number>();
  for (const invitation of invitations) {
    if (invitation.reactivation_requested_at == null) continue;
    requestedAtById.set(invitation.invitation_id, new Date(invitation.reactivation_requested_at).getTime());
  }
  if (requestedAtById.size === 0) return entries;
  return entries.map((entry) => {
    if (entry.action !== "joined" || entry.invitation_id == null) return entry;
    const requestedAt = requestedAtById.get(entry.invitation_id);
    if (requestedAt == null || new Date(entry.timestamp).getTime() <= requestedAt) return entry;
    return { ...entry, reactivationAccepted: true };
  });
}

export function getInvitationDecisionResults(
  history: MembershipTimelineEntry[],
  invitation?: ReactivationInvitationRef,
): MembershipTimelineEntry[] {
  // Machine closes never render as decision rows (History only, like
  // every record tab): a decline carrying the multipath marker is
  // terminality evidence, not a display row. Joined rows always pass
  // — wins are never machine closes, so a marker there would be data
  // corruption, never grounds to hide the win. Native "rejected"
  // audits (invitee declines with a note) pass invitation-scoped so
  // the card records the reason; join-side rejected audits (no
  // invitation stamp — the join reject path) stay on join cards.
  const rows = history.filter(
    (entry) =>
      entry.action != null &&
      INVITATION_DECISION_ACTIONS.has(entry.action) &&
      (entry.action !== "reactivation_rejected" || !isMultipathSupersededReason(entry.reason)) &&
      (entry.action !== "rejected" ||
        (entry.invitation_id != null && !isMultipathSupersededReason(entry.reason))),
  );
  if (invitation == null) return rows;
  return annotateReactivationAcceptedJoins(rows, [invitation]);
}

/* Invitation decided detection lives HERE ONLY (one predicate). A row is
   decided when its live status is accepted or its feed carries a
   reactivation decline — human or machine alike (terminality doesn't
   care who declined; only RENDERING excludes machine rows). Cards read
   this, never the composed (machine-filtered) timeline. */
export function resolveInvitationDecided(
  invitation: { status?: string | null },
  feed: MembershipTimelineEntry[],
): boolean {
  return (
    invitation.status === "accepted" ||
    feed.some((entry) => entry.action === "reactivation_rejected")
  );
}

/* U-030: accepted-invitation downstream events live HERE ONLY (extension
   of the U-026 shape to the invitations lifecycle). An accepted
   invitation's card already carries its own lifecycle as Sent/Accepted
   date lines, so this selector returns ONLY the subsequent
   membership-level events (revoked, reinstated) on the membership the
   acceptance created — matched by (agency_id, user_id) strictly after
   accepted_at, never by email. Invitation-lifecycle rows stay out: the
   card dates speak for them, and admitting them would render every event
   twice. No accepted_at, no downstream. The agency view requires the
   stamped invitee pair; the applicant view trusts own-feed membership, so
   NULLs attest (applicant trusts own-feed membership; agency requires the stamped pair). */
export interface AcceptedInvitationMatch {
  agency_id?: number | null;
  invited_user_id?: number | null;
  accepted_at?: string | null;
}

const ACCEPTED_DOWNSTREAM_ACTIONS: ReadonlySet<string> = new Set([
  "revoked",
  "reinstated",
]);

/* Invitee header qualifiers live HERE ONLY (Rule 20 SSOT / Rule 24 — one
   component, one resolver). Given an invitee key, return the shared
   member-header qualifier lines from whatever member record exists, else
   nothing: invitees who never joined have no roster record, so their
   headers correctly stay name-and-email only. Every invitation header on
   every tab calls this — nothing resolves invitee qualifiers inline. */
export interface HeaderQualifierRecord {
  qualifiers?: string[] | undefined;
}

export function resolveInviteeHeaderQualifiers(
  memberById: ReadonlyMap<number, HeaderQualifierRecord>,
  invitedUserId?: number | null,
): string[] | undefined {
  if (invitedUserId == null) return undefined;
  return memberById.get(invitedUserId)?.qualifiers;
}

/* Agency pair-standing row lives HERE ONLY (Rule 20 SSOT — one
   resolver). The roster is the standing authority (Rule 14): a user
   absent from the loaded full-roster lookup holds no membership, so
   the row is null (resolveLiveStanding reads none) — never an
   undefined-status object (which mis-resolved loaded-none pairs as
   unknown and silenced their standing sentence, suggestion, and the
   cooler line; the applicant-only header records carry no status, so
   reading standing through the header map was the flaw). Callers pass
   agentsQuery.isSuccess as loaded: unloaded stays unknown (no signal).
   Every agency-side resolveLiveStanding call reads through here. */
export function resolveAgencyStandingRow(
  agents: ReadonlyArray<{ user_id?: number | null; membership_status?: string | null }>,
  userId?: number | null,
): { status?: string | null } | null {
  if (userId == null) return null;
  const found = agents.find((a) => a.user_id === userId);
  return found ? { status: found.membership_status ?? null } : null;
}

/* Agency verification lookup lives HERE ONLY (Rule 20 SSOT — one
   resolver). Given a membership list, return the agency's verified flag
   for agency-entity header display, else undefined (TimelineHeader then
   omits the line): pending invitees hold no membership yet, so their
   headers correctly show no verification state. Every agency-entity
   invitation header calls this — nothing looks it up inline. */
export interface AgencyVerificationRecord {
  agency_id?: number | null;
  is_verified?: boolean | null;
}

export function resolveAgencyIsVerified(
  memberships: ReadonlyArray<AgencyVerificationRecord>,
  agencyId?: number | null,
): boolean | undefined {
  if (agencyId == null) return undefined;
  return memberships.find((m) => m.agency_id === agencyId)?.is_verified ?? undefined;
}

export function getAcceptedInvitationDownstreamEvents(
  history: MembershipTimelineEntry[],
  invitation: AcceptedInvitationMatch,
  viewer: { viewerUserId: number | null; viewerIsApplicant: boolean },
  windowEnd?: string | null,
): MembershipTimelineEntry[] {
  if (!invitation.accepted_at) return [];
  const acceptedTime = new Date(invitation.accepted_at).getTime();
  const windowEndTime = windowEnd == null ? null : new Date(windowEnd).getTime();
  return history
    .filter((entry) => {
      if (entry.source_type !== "audit_event") return false;
      if (entry.action == null || !ACCEPTED_DOWNSTREAM_ACTIONS.has(entry.action)) {
        return false;
      }
      if (new Date(entry.timestamp).getTime() <= acceptedTime) return false;
      if (windowEndTime != null && !Number.isNaN(windowEndTime) && new Date(entry.timestamp).getTime() >= windowEndTime) {
        return false;
      }
      if (
        invitation.agency_id != null &&
        entry.agency_id != null &&
        entry.agency_id !== invitation.agency_id
      ) {
        return false;
      }
      if (viewer.viewerIsApplicant) {
        if (viewer.viewerUserId == null) return false;
        const inviteeIsViewer =
          invitation.invited_user_id == null ||
          invitation.invited_user_id === viewer.viewerUserId;
        const subjectIsViewer =
          entry.user_id == null || entry.user_id === viewer.viewerUserId;
        return inviteeIsViewer && subjectIsViewer;
      }
      return (
        invitation.invited_user_id != null &&
        entry.user_id === invitation.invited_user_id
      );
    })
    .sort(compareTimelineEntriesAsc);
}

/* Post-anchor downstream selector lives HERE ONLY (resolve rule —
   same U-030 mechanics, generalized anchor). Membership-level events
   (joined, revoked, reinstated) on the pair's later membership,
   matched by (agency_id, user_id) strictly after the anchor, never by
   email. The anchor is the row's own terminal moment (rejected_at,
   expires_at, withdrawn_at): a resolution landing after it resolves
   the row's ambient (flip to resolved wording); a resolution before
   it is record the row post-dates, correctly ignored. The joined
   action is admitted (unlike U-030's set) because the plain
   apply-and-approve resolution has no revoke — without joined, the
   lead's primary case would leave no downstream signal. Viewer rules
   mirror U-030 exactly: agency requires the stamped invitee pair;
   applicant NULLs attest with a viewer. No anchor, no downstream. */
export interface PostAnchorDownstreamMatch {
  agency_id?: number | null;
  invited_user_id?: number | null;
  anchor_at?: string | null;
}

const POST_ANCHOR_DOWNSTREAM_ACTIONS: ReadonlySet<string> = new Set([
  "joined",
  "revoked",
  "reinstated",
]);

export function getInvitationPostAnchorDownstreamEvents(
  history: MembershipTimelineEntry[],
  match: PostAnchorDownstreamMatch,
  viewer: { viewerUserId: number | null; viewerIsApplicant: boolean },
): MembershipTimelineEntry[] {
  if (!match.anchor_at) return [];
  const anchorTime = new Date(match.anchor_at).getTime();
  return history
    .filter((entry) => {
      if (entry.source_type !== "audit_event") return false;
      if (entry.action == null || !POST_ANCHOR_DOWNSTREAM_ACTIONS.has(entry.action)) {
        return false;
      }
      if (new Date(entry.timestamp).getTime() <= anchorTime) return false;
      if (
        match.agency_id != null &&
        entry.agency_id != null &&
        entry.agency_id !== match.agency_id
      ) {
        return false;
      }
      if (viewer.viewerIsApplicant) {
        if (viewer.viewerUserId == null) return false;
        const inviteeIsViewer =
          match.invited_user_id == null ||
          match.invited_user_id === viewer.viewerUserId;
        const subjectIsViewer =
          entry.user_id == null || entry.user_id === viewer.viewerUserId;
        return inviteeIsViewer && subjectIsViewer;
      }
      return (
        match.invited_user_id != null &&
        entry.user_id === match.invited_user_id
      );
    })
    .sort(compareTimelineEntriesAsc);
}

/* Join post-anchor downstream lives HERE ONLY (thin join-shaped adapter
   over the U-030-mechanics selector). Selects the pair's winning
   downstream events (joined/revoked/reinstated strictly after the
   card anchor) for the ambient resolve signal; rows stay
   own-lifecycle. Matching is equality-only so the join user_id rides
   the invitation parameter. */
export function getJoinPostAnchorDownstreamEvents(
  history: MembershipTimelineEntry[],
  match: { agency_id?: number | null; user_id?: number | null; anchor_at?: string | null },
  viewer: { viewerUserId: number | null; viewerIsApplicant: boolean },
): MembershipTimelineEntry[] {
  return getInvitationPostAnchorDownstreamEvents(
    history,
    { agency_id: match.agency_id, invited_user_id: match.user_id, anchor_at: match.anchor_at },
    viewer,
  );
}

/* Card terminal anchor lives HERE ONLY (one anchor). The downstream edge
   for merged pair cards (Rejected/Cancelled cumulative): the latest
   lifecycle moment across the card's requests (decided, else submitted,
   else created, per row, maxed). Moments that don't parse are skipped;
   a card with none anchors nothing (no downstream). */
export interface CardTerminalAnchorRow {
  decided_at?: string | null;
  submitted_at?: string | null;
  created_at?: string | null;
}

export function resolveCardTerminalAnchor(rows: Array<CardTerminalAnchorRow>): string | null {
  const moments: number[] = [];
  for (const row of rows) {
    for (const value of [row.decided_at, row.submitted_at, row.created_at]) {
      if (value == null) continue;
      const time = new Date(value).getTime();
      if (Number.isFinite(time)) moments.push(time);
    }
  }
  if (moments.length === 0) return null;
  return new Date(Math.max(...moments)).toISOString();
}

/* Cancelled-card terminal anchor lives HERE ONLY (one anchor — Fix A).
   A cancelled card's downstream scan and pair verdict anchor on the latest
   CANCELLED row's terminal moment, never on a later reapplication row:
   the backend writes the `joined` audit before stamping the approved
   reapply row's decided_at, so maxing across all group rows would move
   the strict post-anchor boundary past the resolving audit and suppress
   the resolved scan. Delegates to the shared terminal-moment rule. */
export interface CancelledCardTerminalAnchorRow extends CardTerminalAnchorRow {
  status?: string | null;
}

export function resolveCancelledCardTerminalAnchor(
  rows: Array<CancelledCardTerminalAnchorRow>,
): string | null {
  return resolveCardTerminalAnchor(rows.filter((row) => row.status === "cancelled"));
}

/* Accepted-invitation full timeline lives HERE ONLY (U-030 as ruled:
   header plus full timeline; dates are rows, count equals rows). Column
   lifecycle rows plus invitation-scoped audit decision rows plus the
   downstream membership events. The three sources are action-disjoint by
   construction (column never emits joined/revoked/reinstated; decision
   admits only reactivation_rejected/joined; downstream admits only
   revoked/reinstated), so no dedup pass is needed. The accept moment
   itself comes from the joined audit row; legacy acceptances without one
   synthesize it from accepted_at (invitation_id set, so the canonical
   map renders Accepted, never a bare verb) — mutually exclusive with the
   real row, so synthesis can never double-render. */
export interface AcceptedInvitationTimeline {
  invitation_id: number;
  agency_id: number;
  agency_name: string;
  invited_user_id?: number | null;
  accepted_at?: string | null;
  created_at: string;
  expires_at: string;
  interest_expressed_at?: string | null;
  reactivation_requested_at?: string | null;
  reactivation_requested_by?: number | null;
  status: AgencyInvitationResponse["status"];
  withdrawn_at?: string | null;
}

export function resolveAcceptedInvitationTimeline(
  invitation: AcceptedInvitationTimeline,
  history: MembershipTimelineEntry[],
  viewer: { viewerUserId: number | null; viewerIsApplicant: boolean },
  windowEnd?: string | null,
): MembershipTimelineEntry[] {
  const requestedAt = invitation.reactivation_requested_at;
  const reactivatedAccept =
    requestedAt != null &&
    invitation.accepted_at != null &&
    new Date(invitation.accepted_at).getTime() > new Date(requestedAt).getTime();
  const rows = [
    ...resolveInvitationColumnTimeline(invitation).filter(
      (entry) => !isPreCycleRow(entry, reactivatedAccept),
    ),
    ...getInvitationDecisionResults(
      history.filter((entry) => entry.invitation_id === invitation.invitation_id),
      invitation,
    ),
    ...firstDownstreamEvent(getAcceptedInvitationDownstreamEvents(history, invitation, viewer, windowEnd)),
  ];
  if (invitation.accepted_at && !rows.some((entry) => entry.action === "joined")) {
    const synthesized: MembershipTimelineEntry & { reactivationAccepted?: boolean } = {
      source_type: "audit_event",
      action: "joined",
      author_role: "seeker",
      timestamp: invitation.accepted_at,
      agency_id: invitation.agency_id ?? undefined,
      agency_name: invitation.agency_name ?? undefined,
      user_id: invitation.invited_user_id ?? undefined,
      invitation_id: invitation.invitation_id,
    };
    if (requestedAt != null && new Date(invitation.accepted_at).getTime() > new Date(requestedAt).getTime()) {
      synthesized.reactivationAccepted = true;
    }
    rows.push(synthesized);
  }
  // Timestamp-only by design (item 4): single-source synthesized rows
  // share one identity (no distinct PKs); lifecycle push order wins
  // ties via stable sort.
  return rows.sort(
    (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime(),
  );
}

/* Shared Expired-tab narration lives HERE ONLY (canonical membershipHistory module).
   U-022d + expired-tab incident fix (2026-08-29): the Expired tab narrates its
   ENTIRE lifecycle as ONE chronological stream — submitted, expired, reactivation
   requested/accepted, approval, and downstream revoked/reinstated (U-026) — merged
   into a single array carrying real timestamps, sorted ascending, rendered as one
   banded loop. Never two separate lists (that produced out-of-order rows). */
/* Expired-narrative row entries (U-054 conversion, U-022d shape):
   reactivation sub-events ride narrative_text verbatim (actor-labeled
   sentences); submitted/expired render as canonical rows. Canonical
   action/source_type/identity fields let rows render through the shared
   timeline (badge map, keys, reveal, banding) instead of a hand loop.
   Lifecycle-scoped (U-054 §2): approved and downstream membership
   moments belong to other tabs and are never emitted here. */
export type ExpiredNarrativeEntry = MembershipTimelineEntry & {
  narrative_text?: string;
};

export function resolveExpiredNarrativeTimeline(
  request: RequestLifecycleMatch & {
    seeker_name?: string | null;
    reactivation_requested_by?: number | null;
    cover_note?: string | null;
  },
  viewer: { viewerUserId: number | null; viewerIsApplicant: boolean },
): ExpiredNarrativeEntry[] {
  const { viewerUserId, viewerIsApplicant } = viewer;
  const viewerInitiated =
    request.reactivation_requested_by != null &&
    viewerUserId != null &&
    request.reactivation_requested_by === viewerUserId;

  const agencyName = request.agency_name ?? "Agency";
  const seekerName = request.seeker_name ?? "Applicant";
  const identity = {
    agency_id: request.agency_id ?? undefined,
    agency_name: request.agency_name ?? undefined,
    user_id: request.user_id ?? undefined,
  };
  // Actor roles are absolute (mirroring the invitation column arms):
  // the requester is whoever requested_by names, the accepter the
  // other side; expiry is systemic. Unstamped rows fall back to
  // "seeker": the backend always stamps requested_by beside
  // requested_at, so null is unreachable in live data — the fallback
  // only preserves the historic "request" rendering for such rows
  // (the noun never guesses an offer).
  const requesterRole =
    request.reactivation_requested_by != null && request.reactivation_requested_by !== request.user_id
      ? "agency"
      : "seeker";
  const accepterRole = requesterRole === "seeker" ? "agency" : "seeker";

  const events: ExpiredNarrativeEntry[] = [];

  const submittedAt = request.submitted_at ?? request.created_at;
  if (submittedAt) {
    events.push({
      source_type: "join_request",
      author_role: "seeker",
      timestamp: submittedAt,
      ...(request.cover_note ? { cover_note: request.cover_note } : {}),
      // No reapplied_from forwarding: reapplied belongs to the Cancelled
      // lineage (lead ruling) — an expired row reactivates, it never
      // reapplies, so Expired anchors always read submitted.
      ...identity,
    });
  }

  if (request.originally_expired_at) {
    events.push({
      source_type: "audit_event",
      action: "expired",
      author_role: "system",
      timestamp: request.originally_expired_at,
      ...identity,
    });
  }

  if (request.reactivation_requested_at) {
    // Locked offer/request rule: the agency offers, the seeker requests.
    const offered = requesterRole === "agency";
    const actor = viewerInitiated ? (viewerIsApplicant ? "You" : agencyName) : viewerIsApplicant ? agencyName : seekerName;
    const narrative_text = `${actor} ${offered ? "offered" : "requested"} to reactivate application`;
    events.push({
      source_type: "audit_event",
      action: "reactivation_requested",
      author_role: requesterRole,
      timestamp: request.reactivation_requested_at,
      narrative_text,
      ...identity,
    });
  }

  if (request.reactivation_accepted_at) {
    // The accepter is always the non-initiator, and the artifact keeps
    // the locked noun: the viewer accepted the counterparty's offer or
    // request, or the counterparty accepted the viewer's. Unstamped
    // rows keep the historic generic text — the initiator is unknown,
    // so no side or artifact is attributed.
    const narrative_text =
      request.reactivation_requested_by == null
        ? viewerIsApplicant
          ? "You accepted reactivation request"
          : `${agencyName} accepted reactivation request`
        : viewerInitiated
          ? viewerIsApplicant
            ? `${agencyName} accepted your reactivation request`
            : `${seekerName} accepted ${agencyName}'s reactivation offer`
          : viewerIsApplicant
            ? `You accepted ${agencyName}'s reactivation offer`
            : `${agencyName} accepted ${seekerName}'s reactivation request`;
    events.push({
      source_type: "audit_event",
      action: "reactivation_accepted",
      author_role: accepterRole,
      timestamp: request.reactivation_accepted_at,
      narrative_text,
      ...identity,
    });
  }

  // U-054 §2 lifecycle scope ends here: approved and downstream
  // membership (revoked/reinstated) moments belong to the Approved and
  // Revoked/History tabs and are never emitted on Expired.

  // Timestamp-only by design (item 4): single-source synthesized rows
  // share one identity (no distinct PKs); lifecycle push order wins
  // ties via stable sort.
  return events.sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
}

/* Expired pair header badge lives HERE ONLY (Rule 20 SSOT — one
   resolver). Finality rule (staging finding 3): the badge is ALWAYS
   "expired" — the tab's finality label. It never follows the pair's
   live record (an accept/approval landing later is downstream record:
   it belongs in the ambient and the downstream row, never in the
   badge). Supersedes the earlier live-record badge. The shared badge
   map formats the raw string. */
export function resolveExpiredPairBadgeStatus(): string {
  return "expired";
}

/* Shared tab-scoped membership-history filter lives HERE ONLY (canonical
   membershipHistory module). Single implementation of the PREFLIGHT Rule 22
   discriminator contract for membership history tabs: consumes BOTH
   `source_type` and `action`. `action` parameter selects the tab scope
   ('revoked', 'left', ...). Callers: seeker Revoked/Left tabs
   (MyJoinRequestsClient), agency Revoked tab (AgencyMembersClient). */
export function getMembershipHistoryByAction(
  history: MembershipTimelineEntry[],
  match: { agency_id?: number | null; agency_name?: string | null; user_id?: number | null },
  action: string,
): MembershipTimelineEntry[] {
  return history.filter((entry) => {
    if (match.user_id != null && entry.user_id != null && entry.user_id !== match.user_id) return false;
    if (match.agency_id != null && entry.agency_id != null && entry.agency_id !== match.agency_id) return false;
    if (match.agency_name && entry.agency_name && entry.agency_name !== match.agency_name && match.agency_id == null) return false;

    return entry.source_type === "audit_event" && entry.action === action;
  });
}

/**
 * Revoked-tab scope filter (DEF-U-REVOKED-TAB-DISCRIMINATOR-001).
 * Preflight Rule 22 pre-check (2026-08-26): every entry exposed by
 * `/agencies/{id}/membership-history/` carries `source_type` + `action`;
 * this filter consumes BOTH discriminators. Only audit events whose action
 * is literally `revoked` belong on this append-only history tab — join
 * requests, review requests, and other audit actions have their own tabs,
 * and rendering them here was the discriminator gap.
 */
/* ===========================================================================
   Revoked-tab scope filter (DEF-U-REVOKED-TAB-DISCRIMINATOR-001) + U-035
   two-row appeal rendering (supersedes U-034's single-row fold).

   INTENDED SEMANTICS: the appeal (a membership-scoped review_request against
   a revocation) and its resolution are ALWAYS two distinct, permanent,
   canonical rows — structurally identical to how every event already renders
   in the History tab. The request row keeps its canonical "Review requested"
   badge permanently (never mutated in place); the resolution audit event
   (reinstated/review_declined) renders as its own row with its own badge,
   message, timestamp, and actor. The ONLY conditional element is the
   ephemeral "New" marker + ambient notice on the UNRESOLVED request row
   (agency tab only, gated via pendingReviewHighlight), which discharges on
   resolution.

   The `reviewResolution` annotation below is retained SOLELY as the
   unresolved-detection lookup (does a resolution audit exist downstream of
   this request's lineage?) — it never merges or mutates row content
   (U-035; Rule 20 SSOT).
   ========================================================================== */

/* Cumulative request-lifecycle emitter (Rule 20 SSOT for multi-cycle cards).
   One card spans N requests, so a per-request emitter cannot serve these
   tabs (calling one per row would emit N separate timelines and destroy
   the cumulative card). Produces ONE MembershipTimelineEntry[] per
   group with canonical action/source_type/identity fields, rendered through the
   canonical MembershipTimeline rich tier. Consumers: seeker + agency Cancelled
   cards, seeker + agency Rejected cards.
   Card composition (locked): the card holds ONLY its own lineage, in one
   global chronological (ascending) order — Cancelled = submitted/cancelled/
   reapplied rows; approved, reactivation and unrelated pending rows are
   filtered here, never leaked in. Per-row "No reapply"/"Not part of a cycle"
   microcopy is gone with the hand-rolled loops; per-entry Cycle rides the
   preserved cycle_number slot, and group-level CTAs/ambients stay in the
   card shell.
   U-034b terminal discriminator (fresh vs returning-appeal rejections):
   a returning-appeal rejection (reactivation_requested_at set — the U-013
   discriminator) is terminal immediately; otherwise terminal only after a
   second rejection. Cancelled groups are never terminal (Apply Again is gated
   by the cooldown ambient, not terminality). Invitation-scoped OUT. */
export interface CumulativeRequestMatch {
  join_request_id: number;
  status?: string | null;
  submitted_at?: string | null;
  created_at?: string | null;
  decided_at?: string | null;
  cancel_reason?: string | null;
  rejection_reason?: string | null;
  cover_note?: string | null;
  portfolio_details?: string | null;
  reapplication_message?: string | null;
  reapplied_from_request_id?: number | null;
  reactivation_requested_at?: string | null;
  reactivation_requested_by?: number | null;
  reactivation_accepted_at?: string | null;
  originally_expired_at?: string | null;
  agency_id?: number | null;
  agency_name?: string | null;
  user_id?: number | null;
  seeker_name?: string | null;
  cycle_number?: number | null;
}

/* Multipath supersession markers (U-055 cross-repo contract, extended).
   Closing audit rows and closed-row reason fields carry exactly one
   machine code: SYS_CLOSE:INVITE_ACCEPT (invitation-accept),
   SYS_CLOSE:JOIN_APPROVE (join-approve), SYS_CLOSE:REINSTATE (review
   accept that reinstated the member), SYS_CLOSE:BLOCK (terminal
   block). The original prose pair is still matched (transition —
   staging and production hold zero marker rows, so purely defensive).
   Frontend exact-matches the set (isLegacyMachineReason precedent) to
   exclude superseded rows from U-034b counting and CTAs. Never reword
   without a coordinated change. */
const MULTIPATH_SUPERSEDED_REASONS: ReadonlySet<string> = new Set([
  "Auto-closed: membership resolved through another path.",
  "Auto-closed: membership approved through another path.",
  "SYS_CLOSE:INVITE_ACCEPT",
  "SYS_CLOSE:JOIN_APPROVE",
  "SYS_CLOSE:REINSTATE",
  "SYS_CLOSE:BLOCK",
]);

const MULTIPATH_APPROVE_REASONS: ReadonlySet<string> = new Set([
  "Auto-closed: membership approved through another path.",
  "SYS_CLOSE:JOIN_APPROVE",
]);

export function isMultipathSupersededReason(reason: string | null | undefined): boolean {
  return reason != null && MULTIPATH_SUPERSEDED_REASONS.has(reason);
}

export type MultipathResolution = "accepted" | "approved" | "reinstated" | "blocked";

export function resolveMultipathResolution(reason: string | null | undefined): MultipathResolution | null {
  if (reason == null || !MULTIPATH_SUPERSEDED_REASONS.has(reason)) return null;
  if (reason === "SYS_CLOSE:REINSTATE") return "reinstated";
  if (reason === "SYS_CLOSE:BLOCK") return "blocked";
  return MULTIPATH_APPROVE_REASONS.has(reason) ? "approved" : "accepted";
}

/* Multipath invitation scan lives HERE ONLY (one scan). Invitations carry
   no reason column, so supersession is read off the withdrawn audit row
   in the invitation's events feed (exact marker match). Marker wins over
   status: a pending-status row carrying the marker is already closed
   server-side (stale view), so it renders superseded. */
export function resolveInvitationMultipathResolution(
  feed: MembershipTimelineEntry[],
): MultipathResolution | null {
  const closing = feed.find(
    (entry) => entry.action === "withdrawn" && isMultipathSupersededReason(entry.reason),
  );
  return closing ? resolveMultipathResolution(closing.reason) : null;
}

/* Machine-close predicate lives HERE ONLY (one predicate). An invitation
   row is machine-closed when its withdrawn audit row carries the
   multipath marker (code or transitional prose): a system event, not a
   human withdraw. Both Withdrawn cards filter their groups through this
   (the auto-close appears in History only) — nothing branches marker
   presence inline. */
export function isMachineClosedInvitation(feed: MembershipTimelineEntry[]): boolean {
  return resolveInvitationMultipathResolution(feed) != null;
}

/* Close-wording annotation lives HERE ONLY (one annotator). A
   membership appeal close is not an "Application": tokens come from
   the request-qualifier vocabulary (suspended reads appeal, revoked
   reads review, left reads rejoin); blocked keeps the terminal
   membership wording (no qualifier exists) and generic applicant
   appeals read application. Kind comes from joining loaded review
   rows on the reason code plus pair (robust — never role-sniffing);
   where no review data is loaded (seeker side) or the join misses,
   roster standing approximates through the same mapping. Pure:
   returns new objects, never mutates. */
export type AutoCloseWording = RequestCloseWording;

export interface CloseWordingReviewRow {
  reason?: string | null;
  user_id?: number | null;
  agency_id?: number | null;
  source_type?: string | null;
  prior_membership_status?: string | null;
}

export function annotateCloseWording(
  entries: MembershipTimelineEntry[],
  input: {
    memberStatus?: string | null;
    reviews?: Array<CloseWordingReviewRow>;
  },
): Array<MembershipTimelineEntry & { closeWording?: AutoCloseWording }> {
  return entries.map((entry) => {
    if (entry.action !== "review_declined" || !isMultipathSupersededReason(entry.reason)) return entry;
    const joined = (input.reviews ?? []).find(
      (row) =>
        (row.source_type === "review_request" || row.source_type === "membership_review_request") &&
        row.reason != null &&
        row.reason === entry.reason &&
        (row.agency_id == null || entry.agency_id == null || row.agency_id === entry.agency_id) &&
        (row.user_id == null || entry.user_id == null || row.user_id === entry.user_id),
    );
    if (joined != null) {
      if (joined.source_type !== "membership_review_request") return { ...entry, closeWording: "application" as const };
      const wording = membershipCloseWording(joined.prior_membership_status);
      return { ...entry, closeWording: wording === "application" ? "membership" : wording };
    }
    return { ...entry, closeWording: membershipCloseWording(input.memberStatus) };
  });
}

/* Reactivation-flavored close detection lives HERE ONLY (one rule). A
   close reads "reactivated invitation" when the resolving accept
   followed a reactivation request: the closed row carries an
   invite-accept marker and the same feed holds a flagged joined row
   at or after the close (the closer runs in the resolving accept's
   transaction, so the win is timestamp-proximate). Feeds at
   marker-rendering mounts are pair-scoped, so no pair filter is
   needed. Join-approve resolutions never flavor (lead scope). */
export function isReactivationFlavoredClose(
  entries: MembershipTimelineEntry[],
  closed: MembershipTimelineEntry,
): boolean {
  if (resolveMultipathResolution(closed.reason) !== "accepted") return false;
  const closeTime = new Date(closed.timestamp).getTime();
  return entries.some(
    (entry) =>
      (entry as { reactivationAccepted?: boolean }).reactivationAccepted === true &&
      new Date(entry.timestamp).getTime() >= closeTime,
  );
}

/* Downstream-derived resolution lives HERE ONLY (one derivation).
   Names the resolving tab from EVENTS, never stored state — and only
   from a WIN: the latest downstream row decides (an invitation-linked
   join proves the accept path, a reinstatement proves restoration, a
   bare join renders the agency-decided default). A revoked-latest (or
   empty) downstream proves no win, so it resolves nothing — never
   claim a membership was created for a revoked pair. */
export function resolveDownstreamResolution(
  downstream: MembershipTimelineEntry[],
  anchors?: DownstreamResolutionAnchors,
): MultipathResolution | null {
  if (downstream.length === 0) return null;
  const latest = [...downstream].sort(compareTimelineEntriesDesc)[0];
  if (latest == null) return null;
  if (latest.action === "joined") {
    if (latest.invitation_id != null) return "accepted";
    // Shared verdict: Rule B accept, exact join anchor approval, quiet on
    // ambiguity, plain approval when there is no invitation history at all.
    const verdict = resolveLegacyGrantVerdict(latest, anchors?.historyFeed ?? downstream, {
      invitations: anchors?.invitations,
      joinRows: anchors?.joinRows,
    });
    if (verdict === "accepted") return "accepted";
    if (verdict === "approved") return "approved";
    return null;
  }
  if (latest.action === "reinstated") return "reinstated";
  if (latest.action === "approved") return "approved";
  return null;
}

/* Shared membership-path resolution lives HERE ONLY (canonical
   membershipHistory module). Maps a pair-history feed to the channel
   its membership came through: the latest granting audit wins, an
   invitation link decides the invitation arm (same discriminator as
   resolveDownstreamResolution), legacy bare accepts infer through the
   shared invitation-accept rule, and the approval arm refines by its
   anchoring join row (U-051 split order) with a coarse fallback. Null
   means say nothing: no feed, no granting audit, or legacy rows. Cards
   hold a loading skeleton until feeds settle, so a null from an
   unloaded feed never renders as a verdict. */
export function resolveMembershipPath(
  feed: MembershipTimelineEntry[] | null | undefined,
  match: { agency_id?: number | null; user_id?: number | null },
  rows: ApprovalOriginRow[],
  invitations?: InvitationAcceptRow[],
): MembershipPath | null {
  if (feed == null || feed.length === 0) return null;
  const granting = feed.filter((entry) => {
    if (entry.source_type !== "audit_event") return false;
    if (match.agency_id != null && entry.agency_id != null && entry.agency_id !== match.agency_id) {
      return false;
    }
    if (match.user_id != null && entry.user_id != null && entry.user_id !== match.user_id) {
      return false;
    }
    return entry.action === "joined" || entry.action === "approved" || entry.action === "reinstated";
  });
  if (granting.length === 0) return null;
  const latest = [...granting].sort(compareTimelineEntriesDesc)[0];
  if (latest == null) return null;
  if (latest.action === "reinstated") return "reinstated";
  if (latest.invitation_id != null) return "accepted-invitation";
  // Shared legacy verdict: only a Rule B match proves the invitation arm;
  // genuine ambiguity says nothing (null); a plain approval falls through
  // to the anchored origin refinement below.
  const legacyVerdict = resolveLegacyGrantVerdict(latest, feed, { invitations, joinRows: rows });
  if (legacyVerdict === "accepted") return "accepted-invitation";
  if (legacyVerdict === "ambiguous") return null;
  const origin = resolveApprovalOrigin(findAnchorRow(latest, rows), feed);
  if (origin === "reapplication") return "approved-reapplication";
  if (origin === "reactivation") return "approved-reactivation";
  if (origin === "reconsideration") return "approved-reconsideration";
  return "approved-request";
}

/* Per-row ambient-resolution precedence lives HERE ONLY (one order).
   The multipath marker wins (exact server verdict), then the row's
   own live resolution (same-record accept/approval), then a downstream
   win (a later join or reinstatement — revoked-only downstream proves
   nothing), then the join-side pair verdict (sibling-list scan plus
   History markers — populated by join-Expired builders only). Null
   means unresolved: the tab-kind ambient renders (or the scan falls
   through). Every Expired/Rejected/Withdrawn builder on both sides
   funnels through this — nothing branches resolution signals inline. */
export function resolveRowAmbientResolution(input: {
  multipathResolution?: MultipathResolution | null;
  sameRecordResolution?: MultipathResolution | null;
  downstream?: MembershipTimelineEntry[];
  pairResolution?: MultipathResolution | null;
  anchors?: DownstreamResolutionAnchors;
}): MultipathResolution | null {
  return (
    input.multipathResolution ??
    input.sameRecordResolution ??
    resolveDownstreamResolution(input.downstream ?? [], input.anchors) ??
    input.pairResolution ??
    null
  );
}

/* Join pair verdict lives HERE ONLY (one scan). Resolves a join row
   or card from the pair's already-loaded records — no new queries
   (lead ruling; cross-lifecycle reads are accepted here because the
   pair's records are in hand). Signals, in order: the row's own close
   verdict (a marker on its reason field needs no anchor — it closed
   this row); then, past the caller's anchor, the latest of a sibling
   approved join, a sibling accepted invitation, a History marker row,
   or an extension-terminated reactivation (a marker-carrying
   reactivation_rejected for the pair past the request moment — the
   pair resolved elsewhere, so the marker names where). The marker
   requirement keeps human declines on their existing path. Pair
   matching mirrors the subsequent-applications arms (agency
   stamped-only, applicant NULL-attests within its own lists — never
   email across tables). Missing anchor with no own verdict means null
   (legacy rows stay conservative). All four join tabs share this
   scan; each passes its own anchor. */
export interface JoinExpiredPairRow {
  user_id?: number | null;
  agency_id?: number | null;
  originally_expired_at?: string | null;
  reactivation_requested_at?: string | null;
  rejection_reason?: string | null;
}

export interface JoinPairVerdictInput {
  user_id?: number | null;
  agency_id?: number | null;
  anchor_at?: string | null;
  reactivation_requested_at?: string | null;
  rejection_reason?: string | null;
}

export interface JoinExpiredSiblingJoin {
  user_id?: number | null;
  agency_id?: number | null;
  status?: string | null;
  decided_at?: string | null;
}

export interface JoinExpiredSiblingInvitation {
  invited_user_id?: number | null;
  agency_id?: number | null;
  status?: string | null;
  accepted_at?: string | null;
}

export function resolveJoinPairResolution(
  row: JoinPairVerdictInput,
  joins: Array<JoinExpiredSiblingJoin>,
  invitations: Array<JoinExpiredSiblingInvitation>,
  viewer: { viewerUserId: number | null; viewerIsApplicant: boolean },
  historyFeed: MembershipTimelineEntry[] = [],
): MultipathResolution | null {
  const own = resolveMultipathResolution(row.rejection_reason);
  if (own != null) return own;
  if (row.anchor_at == null) return null;
  const anchorTime = new Date(row.anchor_at).getTime();
  const entryMatchesPair = (entry: MembershipTimelineEntry): boolean => {
    if ((entry.agency_id ?? null) !== (row.agency_id ?? null)) return false;
    if (viewer.viewerIsApplicant) {
      return viewer.viewerUserId != null && (entry.user_id == null || entry.user_id === row.user_id);
    }
    return entry.user_id != null && entry.user_id === row.user_id;
  };
  const candidates: Array<{ resolution: MultipathResolution; time: number }> = [];
  for (const sibling of joins) {
    if (sibling.status !== "approved" || sibling.decided_at == null) continue;
    if (sibling.agency_id !== row.agency_id || sibling.user_id !== row.user_id) continue;
    candidates.push({ resolution: "approved", time: new Date(sibling.decided_at).getTime() });
  }
  for (const invitation of invitations) {
    if (invitation.status !== "accepted" || invitation.accepted_at == null) continue;
    if ((invitation.agency_id ?? null) !== (row.agency_id ?? null)) continue;
    const inviteeMatches = viewer.viewerIsApplicant
      ? invitation.invited_user_id == null || invitation.invited_user_id === row.user_id
      : invitation.invited_user_id != null && invitation.invited_user_id === row.user_id;
    if (!inviteeMatches) continue;
    candidates.push({ resolution: "accepted", time: new Date(invitation.accepted_at).getTime() });
  }
  for (const entry of historyFeed) {
    if (entry.source_type !== "audit_event") continue;
    // Termination rows are owned by the scan below (tighter anchor).
    if (entry.action === "reactivation_rejected") continue;
    const resolution = resolveMultipathResolution(entry.reason);
    if (resolution == null) continue;
    const entryTime = new Date(entry.timestamp).getTime();
    if (entryTime <= anchorTime) continue;
    if (!entryMatchesPair(entry)) continue;
    candidates.push({ resolution, time: entryTime });
  }
  if (row.reactivation_requested_at != null) {
    const requestTime = new Date(row.reactivation_requested_at).getTime();
    for (const entry of historyFeed) {
      if (entry.source_type !== "audit_event" || entry.action !== "reactivation_rejected") continue;
      if (entry.invitation_id != null) continue;
      const resolution = resolveMultipathResolution(entry.reason);
      if (resolution == null) continue;
      const entryTime = new Date(entry.timestamp).getTime();
      if (entryTime <= requestTime) continue;
      if (!entryMatchesPair(entry)) continue;
      candidates.push({ resolution, time: entryTime });
    }
  }
  let best: { resolution: MultipathResolution; time: number } | null = null;
  for (const candidate of candidates) {
    if (candidate.time > anchorTime && (best == null || candidate.time > best.time)) {
      best = candidate;
    }
  }
  return best == null ? null : best.resolution;
}

/* Expired anchor arm lives HERE ONLY (one delegation). The Expired
   row's own expiry moment is its anchor; the scan above does the
   work. Behavior is identical to the pre-generalization function —
   its pins hold unchanged. */
export function resolveJoinExpiredPairResolution(
  row: JoinExpiredPairRow,
  joins: Array<JoinExpiredSiblingJoin>,
  invitations: Array<JoinExpiredSiblingInvitation>,
  viewer: { viewerUserId: number | null; viewerIsApplicant: boolean },
  historyFeed: MembershipTimelineEntry[] = [],
): MultipathResolution | null {
  return resolveJoinPairResolution(
    {
      user_id: row.user_id,
      agency_id: row.agency_id,
      anchor_at: row.originally_expired_at,
      reactivation_requested_at: row.reactivation_requested_at,
      rejection_reason: row.rejection_reason,
    },
    joins,
    invitations,
    viewer,
    historyFeed,
  );
}

/* Join card verdict lives HERE ONLY (one builder). Cumulative and
   grouped join cards (Approved/Rejected/Cancelled) resolve their
   ambient win through the shared scan with the card's own anchor
   (the terminal anchor across the card's requests), the first
   marker-carrying reason in the card (a close needs no anchor),
   and the latest reactivation request moment for the termination
   arm. Callers pass their full loaded lists — no new queries. */
export interface JoinCardVerdictRequest {
  rejection_reason?: string | null;
  reactivation_requested_at?: string | null;
  decided_at?: string | null;
  submitted_at?: string | null;
  created_at?: string | null;
}

/* Open-pair-item resolver lives HERE ONLY (one liveness rule, item 3).
   Scans a pair's invitation and join rows for a live route: a fresh
   pending row, or a reactivation that was requested, never accepted,
   and never rejected after the request. Rejection is audit-only (no
   row marker), so callers pass the card's own downstream window — the
   same window the card's verdict reads, which bounds attribution to
   this pair. Single-shot markers make concurrent same-pair opens
   near-impossible; when several qualify, the viewer's actionable
   reactivation wins, then fresh pendings, then waiting reactivations,
   then row order. */
/* Dual-live route (item 7 allow-and-converge): the pair holds an
   undecided reactivation AND a live pending application. The server
   allows both (precedence: whichever resolves first closes the other),
   so the Expired cards guide to the convergence instead of guarding.
   Direction (seeker request vs agency offer) and record (application
   vs invitation) drive the copy matrix; priority is request over offer,
   application over invitation. Rejected rows flip status and accepted
   rows flip pending — status plus markers decide without a downstream
   read. Null initiator or viewer fails quiet (wrong voice is worse
   than no sentence). */
export interface DualLiveRoute {
  direction: "request" | "offer";
  record: "application" | "invitation";
}

export function resolveDualLiveRoute(input: {
  joinRequests: OpenPairRow[];
  invitations: OpenPairRow[];
  userId: number | null;
}): DualLiveRoute | null {
  if (input.userId == null) return null;
  const liveApplication = input.joinRequests.some(
    (row) => row.status === "pending" && row.reactivation_accepted_at == null,
  );
  if (!liveApplication) return null;
  const undecided = (row: OpenPairRow): boolean =>
    row.status === "expired" &&
    row.reactivation_requested_at != null &&
    row.reactivation_accepted_at == null &&
    row.reactivation_requested_by != null;
  const requested = (rows: OpenPairRow[]): boolean =>
    rows.some((row) => undecided(row) && row.reactivation_requested_by === input.userId);
  const offered = (rows: OpenPairRow[]): boolean =>
    rows.some((row) => undecided(row) && row.reactivation_requested_by !== input.userId);
  if (requested(input.joinRequests)) return { direction: "request", record: "application" };
  if (requested(input.invitations)) return { direction: "request", record: "invitation" };
  if (offered(input.joinRequests)) return { direction: "offer", record: "application" };
  if (offered(input.invitations)) return { direction: "offer", record: "invitation" };
  return null;
}

export interface OpenPairRow {
  status?: string | null;
  pending_appeal?: { review_request_id: number; created_at: string } | null;
  reactivation_requested_at?: string | null;
  reactivation_requested_by?: number | null;
  reactivation_accepted_at?: string | null;
  invited_user_id?: number | null;
  user_id?: number | null;
  invitation_id?: number | null;
  join_request_id?: number | null;
  rejection_reason?: string | null;
  /* Raw row timestamps for the latest-event rejection gate (never
     updated_at — auto-update noise). */
  created_at?: string | null;
  submitted_at?: string | null;
  accepted_at?: string | null;
  rejected_at?: string | null;
  revoked_at?: string | null;
  withdrawn_at?: string | null;
  interest_expressed_at?: string | null;
  reactivated_at?: string | null;
  expires_at?: string | null;
  decided_at?: string | null;
  decided_by?: number | null;
  originally_expired_at?: string | null;
}

export function resolveOpenPairItem(input: {
  invitations: OpenPairRow[];
  joinRequests: OpenPairRow[];
  downstream: MembershipTimelineEntry[];
  viewerIsApplicant: boolean;
  /* Cross-tab rejection report (terminal fallback only): the foreign
     lifecycle whose rejections this card cross-reports. Join cards
     pass "invitation" (ruled); invitation cards pass "application"
     (reverse direction, ruled). */
  foreignRecord?: "invitation" | "application" | null;
}): OpenPairItem | null {
  const rejectedAfter = (row: OpenPairRow, requestedAt: string, idKey: "invitation_id" | "join_request_id"): boolean => {
    const requestedMs = new Date(requestedAt).getTime();
    const rowId = row[idKey];
    return input.downstream.some(
      (entry) =>
        entry.action === "reactivation_rejected" &&
        (entry[idKey] == null || (rowId != null && entry[idKey] === rowId)) &&
        new Date(entry.timestamp).getTime() > requestedMs,
    );
  };
  const scored: Array<{ item: OpenPairItem; score: number }> = [];
  for (const invitation of input.invitations) {
    if (invitation.status === "pending") {
      scored.push({
        item: { kind: "invitation", record: "invitation", awaitingViewer: true },
        score: 1,
      });
      continue;
    }
    if (
      invitation.status === "accepted" ||
      invitation.status === "withdrawn" ||
      invitation.reactivation_requested_at == null ||
      invitation.reactivation_accepted_at != null
    ) {
      continue;
    }
    if (rejectedAfter(invitation, invitation.reactivation_requested_at, "invitation_id")) continue;
    const seekerInitiated =
      invitation.reactivation_requested_by != null &&
      invitation.reactivation_requested_by === invitation.invited_user_id;
    const awaitingViewer = input.viewerIsApplicant ? !seekerInitiated : seekerInitiated;
    scored.push({
      item: { kind: "reactivation", record: "invitation", awaitingViewer },
      score: awaitingViewer ? 0 : 2,
    });
  }
  for (const request of input.joinRequests) {
    if (request.pending_appeal != null) {
      // Reconsideration pends only with the agency; the row's own
      // reactivation stamps (if any) belong to a closed cycle, so
      // the appeal short-circuits them — never double-scored.
      const awaitingViewer = !input.viewerIsApplicant;
      scored.push({
        item: { kind: "reconsideration", record: "application", awaitingViewer },
        score: awaitingViewer ? 0 : 2,
      });
      continue;
    }
    if (request.status === "pending") {
      scored.push({
        item: { kind: "application", record: "application", awaitingViewer: true },
        score: 1,
      });
      continue;
    }
    if (request.reactivation_requested_at == null || request.reactivation_accepted_at != null) continue;
    if (rejectedAfter(request, request.reactivation_requested_at, "join_request_id")) continue;
    const seekerInitiated =
      request.reactivation_requested_by != null && request.reactivation_requested_by === request.user_id;
    const awaitingViewer = input.viewerIsApplicant ? !seekerInitiated : seekerInitiated;
    scored.push({
      item: { kind: "reactivation", record: "application", awaitingViewer },
      score: awaitingViewer ? 0 : 2,
    });
  }
  // Terminal fallback (state-transition-aware, latest-event-gated): a
  // foreign-lifecycle rejection surfaces only when no live route outranks
  // it (score below every live kind) — a pending item is hotter than a
  // settled verdict, and members never see guides at all — AND the
  // rejection is the pair's latest event (>= newest other pair event
  // across invitation rows, join rows, and downstream entries; ties count
  // as latest). Rejection evidence itself (and companion audits of the
  // same rejection) never counts as an "other" event; updated_at is
  // skipped everywhere. Rejections with no timestamp fail open. Direction
  // metadata derives from the latest evidence (omitted when unknown —
  // passive legacy fallback). awaitingViewer is false — a verdict awaits
  // nobody.
  if (input.foreignRecord === "invitation" || input.foreignRecord === "application") {
    const foreignRecord = input.foreignRecord;
    const toMs = (value: string | null | undefined): number | null => {
      if (value == null) return null;
      const ms = new Date(value).getTime();
      return Number.isNaN(ms) ? null : ms;
    };
    const pairInvitationIds = new Set<number>();
    for (const invitation of input.invitations) {
      if (invitation.invitation_id != null) pairInvitationIds.add(invitation.invitation_id);
    }
    const evidence: Array<{
      timestamp: string | null;
      rejectedBy?: RejectionDecliner;
      rejectionKind?: RejectionKind;
    }> = [];
    if (foreignRecord === "invitation") {
      for (const invitation of input.invitations) {
        if (invitation.status === "rejected") {
          evidence.push({
            timestamp: invitation.rejected_at ?? null,
            rejectedBy: "seeker",
            rejectionKind: "initial",
          });
        }
      }
      for (const entry of input.downstream) {
        if (
          entry.action !== "reactivation_rejected" ||
          entry.invitation_id == null ||
          !pairInvitationIds.has(entry.invitation_id) ||
          isMultipathSupersededReason(entry.reason)
        ) {
          continue;
        }
        const invitation = input.invitations.find(
          (row) => row.invitation_id === entry.invitation_id,
        );
        const inviteeId = invitation?.invited_user_id ?? null;
        const actorIsInvitee =
          entry.actor_id != null &&
          ((inviteeId != null && entry.actor_id === inviteeId) ||
            (entry.user_id != null && entry.actor_id === entry.user_id));
        if (actorIsInvitee) {
          evidence.push({
            timestamp: entry.timestamp,
            rejectedBy: "seeker",
            rejectionKind: "reactivation-offer",
          });
        } else {
          const interestOrigin =
            invitation?.status !== "expired" ||
            invitation.interest_expressed_at != null;
          evidence.push({
            timestamp: entry.timestamp,
            rejectedBy: "agency",
            rejectionKind: interestOrigin ? "interest" : "reactivation-request",
          });
        }
      }
    } else {
      for (const request of input.joinRequests) {
        if (
          request.status !== "rejected" ||
          isMultipathSupersededReason(request.rejection_reason)
        ) {
          continue;
        }
        const pendingReactivation =
          request.reactivation_requested_at != null && request.reactivation_accepted_at == null;
        let rejectedBy: RejectionDecliner | undefined;
        let rejectionKind: RejectionKind | undefined;
        if (pendingReactivation) {
          const requester = request.reactivation_requested_by;
          if (requester === request.user_id) {
            rejectedBy = "agency";
            rejectionKind = "reactivation-request";
          } else if (requester != null) {
            rejectedBy = "seeker";
            rejectionKind = "reactivation-offer";
          } else if (request.decided_by != null) {
            const seekerDecided =
              request.user_id != null && request.decided_by === request.user_id;
            rejectedBy = seekerDecided ? "seeker" : "agency";
            rejectionKind = seekerDecided ? "reactivation-offer" : "reactivation-request";
          }
        } else {
          rejectedBy = "agency";
          rejectionKind = "initial";
        }
        evidence.push({
          timestamp: request.decided_at ?? null,
          ...(rejectedBy != null ? { rejectedBy } : {}),
          ...(rejectionKind != null ? { rejectionKind } : {}),
        });
      }
      for (const entry of input.downstream) {
        if (
          entry.source_type === "audit_event" &&
          entry.action === "rejected" &&
          entry.invitation_id == null &&
          !isMultipathSupersededReason(entry.reason)
        ) {
          evidence.push({
            timestamp: entry.timestamp,
            rejectedBy: "agency",
            rejectionKind: "initial",
          });
        }
      }
    }
    let maxOther = Number.NEGATIVE_INFINITY;
    const includeOther = (value: string | null | undefined) => {
      const ms = toMs(value);
      if (ms != null && ms > maxOther) maxOther = ms;
    };
    for (const invitation of input.invitations) {
      includeOther(invitation.created_at);
      includeOther(invitation.accepted_at);
      includeOther(invitation.withdrawn_at);
      includeOther(invitation.revoked_at);
      includeOther(invitation.interest_expressed_at);
      includeOther(invitation.reactivation_requested_at);
      includeOther(invitation.reactivated_at);
      if (invitation.status === "expired") includeOther(invitation.expires_at);
      if (foreignRecord !== "invitation") includeOther(invitation.rejected_at);
    }
    for (const request of input.joinRequests) {
      includeOther(request.created_at);
      includeOther(request.submitted_at);
      includeOther(request.reactivation_requested_at);
      includeOther(request.reactivation_accepted_at);
      includeOther(request.originally_expired_at);
      if (request.status === "expired") includeOther(request.expires_at);
      includeOther(request.pending_appeal?.created_at);
      const decisionIsEvidence =
        foreignRecord === "application" &&
        request.status === "rejected" &&
        !isMultipathSupersededReason(request.rejection_reason);
      if (!decisionIsEvidence) includeOther(request.decided_at);
    }
    for (const entry of input.downstream) {
      if (foreignRecord === "invitation") {
        if (
          entry.action === "reactivation_rejected" &&
          entry.invitation_id != null &&
          pairInvitationIds.has(entry.invitation_id) &&
          !isMultipathSupersededReason(entry.reason)
        ) {
          continue;
        }
        if (
          entry.action === "rejected" &&
          entry.invitation_id != null &&
          pairInvitationIds.has(entry.invitation_id)
        ) {
          continue;
        }
        includeOther(entry.timestamp);
        continue;
      }
      if (
        entry.source_type === "audit_event" &&
        entry.action === "rejected" &&
        entry.invitation_id == null &&
        !isMultipathSupersededReason(entry.reason)
      ) {
        continue;
      }
      if (entry.action === "reactivation_rejected" && entry.invitation_id == null) continue;
      includeOther(entry.timestamp);
    }
    if (evidence.length > 0) {
      let latest = evidence[0] as (typeof evidence)[number];
      let latestMs = toMs(latest.timestamp);
      for (const candidate of evidence.slice(1)) {
        const ms = toMs(candidate.timestamp);
        if (ms == null) {
          if (latestMs == null) latest = candidate;
          continue;
        }
        if (latestMs == null || ms >= latestMs) {
          latest = candidate;
          latestMs = ms;
        }
      }
      const latestMsFinal = toMs(latest.timestamp);
      if (latestMsFinal == null || latestMsFinal >= maxOther) {
        scored.push({
          item: {
            kind: "rejection",
            record: foreignRecord,
            awaitingViewer: false,
            ...(latest.rejectedBy != null ? { rejectedBy: latest.rejectedBy } : {}),
            ...(latest.rejectionKind != null ? { rejectionKind: latest.rejectionKind } : {}),
          },
          score: 3,
        });
      }
    }
  }
  // Cancelled-return route (re-entry rule B): a non-deleted cancelled
  // join row is a standing pair route, not a live action — below every
  // live kind and the rejection report, and never surfaced while a live
  // route already guides the pair. Its score sits below live kinds so
  // pending/reactivation/reconsideration always win.
  if (input.joinRequests.some((request) => request.status === "cancelled")) {
    scored.push({
      item: { kind: "cancelled", record: "application", awaitingViewer: false },
      score: 4,
    });
  }
  if (scored.length === 0) return null;
  scored.sort((a, b) => a.score - b.score);
  return scored[0]?.item ?? null;
}

export function resolveJoinCardPairResolution(input: {
  userId: number | null;
  agencyId: number | null;
  requests: Array<JoinCardVerdictRequest>;
  joins: Array<JoinExpiredSiblingJoin>;
  invitations: Array<JoinExpiredSiblingInvitation>;
  viewer: { viewerUserId: number | null; viewerIsApplicant: boolean };
  historyFeed?: MembershipTimelineEntry[];
  /* Explicit anchor override (Fix A): Cancelled cards pass the
     latest-cancelled-row anchor so a later approved reapply row cannot
     move the pair-verdict boundary; other cards keep the shared
     all-requests terminal anchor default. */
  anchor_at?: string | null;
}): MultipathResolution | null {
  let requestedAt: string | null = null;
  for (const request of input.requests) {
    const moment = request.reactivation_requested_at ?? null;
    if (moment != null && (requestedAt == null || moment > requestedAt)) {
      requestedAt = moment;
    }
  }
  return resolveJoinPairResolution(
    {
      user_id: input.userId,
      agency_id: input.agencyId,
      anchor_at:
        input.anchor_at !== undefined
          ? input.anchor_at
          : resolveCardTerminalAnchor(input.requests),
      reactivation_requested_at: requestedAt,
      rejection_reason:
        input.requests.map((request) => request.rejection_reason ?? null).find(isMultipathSupersededReason) ??
        null,
    },
    input.joins,
    input.invitations,
    input.viewer,
    input.historyFeed ?? [],
  );
}

export interface CumulativeRequestLifecycle {
  entries: CumulativeRequestLifecycleEntry[];
  /** U-034b group terminality (rejected groups only; always false for
      cancelled). Terminal groups render no-op: no Apply Again, no
      reconsider CTA. */
  terminal: boolean;
  /** True when any rejected row carries the U-013 returning-appeal
      discriminator (reactivation_requested_at). Cards render the terminal
      reactivation message for such groups. */
  hasReturningAppealRejection: boolean;
  /** True when any origin in the group carries a decided appeal
      (Settlement Invariant: backend 400s a second appeal per decided
      origin, so the first decision — decline OR one-step acceptance —
      terminalizes). False without a feed. */
  hasDecidedAppeal: boolean;
}

/* Decided-appeal scan lives HERE ONLY (Settlement Invariant: the
   backend 400s a second appeal per decided origin, so the card must
   terminalize on ANY decision, not just declines). An appeal counts
   decided when a review_declined audit lands after it, when the
   closer retired it (marker), or when a joined audit lands after it
   (one-step acceptance settles through the approve path — the only
   writer of joined mid-chain; a later fresh-cycle approval implies
   a declined appeal first, so terminal stays correct either way). */
export function groupHasDecidedAppeal(
  historyFeed: MembershipTimelineEntry[],
  originIds: number[],
  pair: { agency_id?: number | null; user_id?: number | null },
): boolean {
  if (originIds.length === 0) return false;
  const origins = new Set(originIds);
  const pairMatches = (entry: MembershipTimelineEntry): boolean =>
    (pair.agency_id == null || entry.agency_id == null || entry.agency_id === pair.agency_id) &&
    (pair.user_id == null || entry.user_id == null || entry.user_id === pair.user_id);
  const appeals = historyFeed.filter(
    (entry) =>
      entry.source_type === "review_request" &&
      entry.join_request_id != null &&
      origins.has(entry.join_request_id) &&
      pairMatches(entry),
  );
  return appeals.some((appeal) => {
    if (isMultipathSupersededReason(appeal.reason)) return true;
    const appealTime = new Date(appeal.timestamp).getTime();
    return historyFeed.some(
      (other) =>
        other.source_type === "audit_event" &&
        (other.action === "review_declined" || other.action === "joined") &&
        pairMatches(other) &&
        new Date(other.timestamp).getTime() > appealTime,
    );
  });
}

/* Unresolved-appeal scan lives HERE ONLY (one scan — membership-review
   Gate 1 pending arm). A membership appeal (UNLINKED review_request
   row — join-linked rows are the reconsideration flow's own pending
   signal) is unresolved while no reinstated/review_declined audit for
   the pair lands after it (Revoked-mechanism pairing). Marker-carrying
   appeal rows count as RESOLVED here (the closer retired them —
   terminal, not pending — the inverse of the declined discriminator,
   which counts closes as terminal). Pair match is null-tolerant
   (NULL attests); feeds arrive pair-scoped from the caller. */
export function pairHasUnresolvedMembershipAppeal(
  historyFeed: MembershipTimelineEntry[],
  pair: { agency_id?: number | null; user_id?: number | null },
): boolean {
  const pairMatches = (entry: MembershipTimelineEntry): boolean =>
    (pair.agency_id == null || entry.agency_id == null || entry.agency_id === pair.agency_id) &&
    (pair.user_id == null || entry.user_id == null || entry.user_id === pair.user_id);
  return historyFeed
    .filter(
      (entry) =>
        entry.source_type === "review_request" &&
        entry.join_request_id == null &&
        pairMatches(entry) &&
        !isMultipathSupersededReason(entry.reason),
    )
    .some((appeal) => {
      const appealTime = new Date(appeal.timestamp).getTime();
      return !historyFeed.some(
        (other) =>
          other.source_type === "audit_event" &&
          (other.action === "reinstated" || other.action === "review_declined") &&
          pairMatches(other) &&
          new Date(other.timestamp).getTime() > appealTime,
      );
    });
}

/** A timeline entry annotated by the cumulative emitter with its pending-
    reapply state. Used ONLY for the ephemeral "New" marker + ambient notice
    affordance on the pending reapply's submission row (U-035 family) — never
    merges or mutates row content. Not part of the wire contract. Follows the
    MembershipTimelineEntryWithResolution precedent below. */
export type CumulativeRequestLifecycleEntry = MembershipTimelineEntry & {
  isPendingReapply?: boolean;
  /** Set on a reconsideration-appeal event row while its appeal is live
      (pending_appeal present). Drives the agency-only ephemeral "New"
      marker + ambient notice (Revoked-mechanism reuse, U-035 family) —
      never merges or mutates row content. Not part of the wire contract. */
  isPendingReconsideration?: boolean;
  /** Preserved per-entry cycle attribution (backend cycle_number). Renders
      "Cycle: N" on both rows of a numbered pair; null/undefined renders no
      label (never "Not part of a cycle" / "No reapply"). */
  cycle_number?: number | null;
  /** Carried for the shared label map: submitted anchors of reapply rows
      render "Application reapplied" instead of "Application submitted"
      (U-017 extension). */
  reapplied_from_request_id?: number | null;
  /** Multipath supersession (U-055): set on decision rows whose rejection
      reason is a locked close marker. The row renders with the
      resolved-elsewhere notice and no machine reason, and never counts
      toward the U-034b terminal discriminator. */
  multipathResolution?: MultipathResolution | null;
};

/* Shared timeline-entry key lives HERE ONLY (timelineEntryKey). Backend
   ids collide across the three source tables (U-033 found the same
   collision on queue rows), so id-carrying entries key on
   source_type:id, never the bare id — multi-source timelines now put two
   sources on one list. Synthesized entries without an id fall back to
   source+action+timestamp so same-timestamp rows (e.g. a
   null-decided_at cancel sharing its submitted anchor's timestamp) never
   collide as React keys. */
export function timelineEntryKey(entry: {
  id?: number | null;
  source_type: string;
  action?: string | null;
  timestamp: string;
}): string {
  if (entry.id != null) {
    return `${entry.source_type}:${entry.id}`;
  }

  return `${entry.source_type}:${entry.action ?? "row"}:${entry.timestamp}`;
}

/* Shared agency request-cycle grouping lives HERE ONLY (canonical
   membershipHistory module). Groups are anchored by users carrying the
   given anchor; member rows follow the anchor kind: cancelled/rejected
   keep all rows (the cumulative emitter filters each group's rows to its
   own lineage downstream); every other anchor keeps anchor rows only
   (Expired narrative blocks and Approved per-request sections are
   per-row self-contained). Order is newest-first throughout (U-054 card
   rules, mirroring the invitation groupers): groups by latest held
   request desc with the pair key (user_id) tiebreak, requests newest
   first with the row-id tiebreak — sections read newest cycle first,
   matching the rows inside them.
   Consumers: Cancelled + Rejected + Expired + Approved sub-tabs. */
export interface AgencyRequestCycleGroup {
  userId: number;
  seekerName: string;
  seekerEmail?: string | null;
  requests: AgencyJoinRequestResponse[];
}

export type AgencyRequestCycleAnchor = "cancelled" | "rejected" | "expired-history" | "approved";

/* Shared invitation-history extras lives HERE ONLY (one selector).
   History is the superset log: invitation-only pairs (never applied,
   never members) get groups too — keyed by invited_user_id on the
   agency side, by agency_id on the seeker side. Key by invited_user_id,
   never by email across tables (Rule 22): email-only invitees have no
   user_id, no attributed audits, and no pair key, so the predicate
   excludes them — they stay on Pending/Invitations until registration
   stamps invited_user_id, after which the pair appears automatically.
   Markers are the verified audit writers only (withdraw/accept/
   interest/reactivation columns): bare pending, expired-only,
   rejected-only, and revoked-only rows are excluded because audit
   existence is unverifiable client-side for them (send writes "invited"
   only when the invitee already has an account; reject writes only
   with a note) — those rows stay on their lifecycle tabs, and no
   empty group can render. */
export interface InvitationHistoryRef {
  agency_id: number;
  agency_name?: string | null;
  invited_user_id?: number | null;
  invitee_display_name?: string | null;
  email?: string | null;
  withdrawn_at?: string | null;
  accepted_at?: string | null;
  interest_expressed_at?: string | null;
  reactivation_requested_at?: string | null;
  reactivated_at?: string | null;
}

export function invitationHasHistoryEvents(invitation: InvitationHistoryRef): boolean {
  if (invitation.invited_user_id == null) return false;
  return (
    invitation.withdrawn_at != null ||
    invitation.accepted_at != null ||
    invitation.interest_expressed_at != null ||
    invitation.reactivation_requested_at != null ||
    invitation.reactivated_at != null
  );
}

export function selectInvitationHistoryExtras<Key>(
  invitations: readonly InvitationHistoryRef[],
  keyOf: (invitation: InvitationHistoryRef) => Key | null | undefined,
  isPresent: (key: Key) => boolean,
): InvitationHistoryRef[] {
  const seen = new Set<Key>();
  const extras: InvitationHistoryRef[] = [];
  for (const invitation of invitations) {
    if (!invitationHasHistoryEvents(invitation)) continue;
    const key = keyOf(invitation);
    if (key == null || isPresent(key) || seen.has(key)) continue;
    seen.add(key);
    extras.push(invitation);
  }
  return extras;
}

/* Agency request-cycle grouping lives HERE ONLY. admitUserIds extends
   admission with evidence-anchored users (Settlement Invariant: the
   Rejected tab admits approved-settled users whose feed carries a
   rejected audit — the card stays anchored on the fact of rejection
   after one-step acceptance). */
export function groupAgencyRequestCycles(
  requests: AgencyJoinRequestResponse[],
  anchor: AgencyRequestCycleAnchor,
  admitUserIds?: ReadonlySet<number>,
) {
  const isAnchorRow =
    anchor === "expired-history"
      ? (request: AgencyJoinRequestResponse) => hasExpiredHistory(request)
      : (request: AgencyJoinRequestResponse) => request.status === anchor;
  const userIdsWithAnchor = new Set([
    ...requests.filter(isAnchorRow).map((request) => request.user_id),
    ...(admitUserIds ?? []),
  ]);
  const groups = new Map<number, AgencyRequestCycleGroup>();

  for (const request of requests) {
    if (!userIdsWithAnchor.has(request.user_id)) continue;
    if (anchor !== "cancelled" && anchor !== "rejected" && !isAnchorRow(request)) continue;
    const current = groups.get(request.user_id);
    if (current) {
      current.requests.push(request);
      continue;
    }

    groups.set(request.user_id, {
      userId: request.user_id,
      seekerName: request.seeker_name ?? "Seeker",
      seekerEmail: request.seeker_email,
      requests: [request],
    });
  }

  const byRequestCreatedAtDesc = (
    first: AgencyJoinRequestResponse,
    second: AgencyJoinRequestResponse,
  ) =>
    new Date(second.created_at).getTime() - new Date(first.created_at).getTime() ||
    second.join_request_id - first.join_request_id;
  const latestRequestCreatedAt = (group: AgencyRequestCycleGroup): number =>
    group.requests.reduce(
      (max, request) => Math.max(max, new Date(request.created_at).getTime()),
      0,
    );

  return [...groups.values()]
    .map((group) => ({
      ...group,
      requests: [...group.requests].sort(byRequestCreatedAtDesc),
    }))
    .sort(
      (first, second) =>
        latestRequestCreatedAt(second) - latestRequestCreatedAt(first) ||
        first.userId - second.userId,
    );
}

/* Shared seeker request-cycle grouping lives HERE ONLY (canonical
   membershipHistory module). One group per agency; cancelledRequests,
   expiredRequests, rejectedRequests and approvedRequests subsets ride
   along; the anchor selects which subset admits the group. Order is
   newest-first throughout (U-054 card rules, mirroring the invitation
   groupers): groups by latest held request desc with the pair key
   (agency_id) tiebreak, every list newest first with the row-id
   tiebreak. Consumers: Cancelled + Expired + Rejected + Approved
   sub-tabs. */
export interface MyJoinRequestCycleGroup {
  agencyId: number;
  agencyName: string;
  requests: MyAgencyJoinRequestResponse[];
  cancelledRequests: MyAgencyJoinRequestResponse[];
  expiredRequests: MyAgencyJoinRequestResponse[];
  rejectedRequests: MyAgencyJoinRequestResponse[];
  approvedRequests: MyAgencyJoinRequestResponse[];
}

export type MyJoinRequestCycleAnchor = "cancelled" | "expired-history" | "rejected" | "approved";

export function groupMyJoinRequestCycles(
  requests: MyAgencyJoinRequestResponse[],
  anchor: MyJoinRequestCycleAnchor = "cancelled",
  admitAgencyIds?: ReadonlySet<number>,
) {
  const groups = new Map<number, MyJoinRequestCycleGroup>();

  for (const request of requests) {
    // Expired-history anchor admits ONLY rows that ever passed through expired
    // (mirrors the agency grouper) — pending/approved rows in the same agency
    // must not leak Expired sections into the card.
    if (anchor === "expired-history" && !hasExpiredHistory(request)) continue;
    // Rejected anchor admits ONLY rejected rows (card content and the
    // latest-rejection payload for reconsideration stay exact) — plus
    // approved rows for evidence-admitted agencies (Settlement
    // Invariant: one-step acceptance settles the row while the card
    // stays anchored on its rejection).
    if (anchor === "rejected" && request.status !== "rejected") {
      if (request.status !== "approved" || !(admitAgencyIds?.has(request.agency_id) ?? false)) continue;
    }
    // Approved anchor admits ONLY approved rows (per-request sections
    // inside one pair card render their own lifecycle each).
    if (anchor === "approved" && request.status !== "approved") continue;
    const current = groups.get(request.agency_id);
    if (current) {
      current.requests.push(request);
      if (request.status === "cancelled") current.cancelledRequests.push(request);
      if (hasExpiredHistory(request)) current.expiredRequests.push(request);
      if (request.status === "rejected") current.rejectedRequests.push(request);
      if (request.status === "approved") current.approvedRequests.push(request);
      continue;
    }

    groups.set(request.agency_id, {
      agencyId: request.agency_id,
      agencyName: request.agency_name,
      requests: [request],
      cancelledRequests: request.status === "cancelled" ? [request] : [],
      expiredRequests: hasExpiredHistory(request) ? [request] : [],
      rejectedRequests: request.status === "rejected" ? [request] : [],
      approvedRequests: request.status === "approved" ? [request] : [],
    });
  }

  const subsetKey =
    anchor === "expired-history"
      ? "expiredRequests"
      : anchor === "rejected"
        ? "rejectedRequests"
        : anchor === "approved"
          ? "approvedRequests"
          : "cancelledRequests";
  const bySubmittedAtDesc = (
    first: MyAgencyJoinRequestResponse,
    second: MyAgencyJoinRequestResponse,
  ) =>
    new Date(second.submitted_at).getTime() - new Date(first.submitted_at).getTime() ||
    second.join_request_id - first.join_request_id;
  const latestRequestSubmittedAt = (group: MyJoinRequestCycleGroup): number =>
    group.requests.reduce(
      (max, request) => Math.max(max, new Date(request.submitted_at).getTime()),
      0,
    );

  return [...groups.values()]
    .filter(
      (group) =>
        group[subsetKey].length > 0 ||
        // Settlement Invariant: evidence-admitted agencies keep their
        // Rejected card on the strength of their approved row alone.
        (anchor === "rejected" &&
          group.approvedRequests.length > 0 &&
          (admitAgencyIds?.has(group.agencyId) ?? false)),
    )
    .map((group) => ({
      ...group,
      requests: [...group.requests].sort(bySubmittedAtDesc),
      cancelledRequests: [...group.cancelledRequests].sort(bySubmittedAtDesc),
      expiredRequests: [...group.expiredRequests].sort(bySubmittedAtDesc),
      rejectedRequests: [...group.rejectedRequests].sort(bySubmittedAtDesc),
      approvedRequests: [...group.approvedRequests].sort(bySubmittedAtDesc),
    }))
    .sort(
      (first, second) =>
        latestRequestSubmittedAt(second) - latestRequestSubmittedAt(first) ||
        first.agencyId - second.agencyId,
    );
}

/* Invitee email normalization lives HERE ONLY (Rule 20 SSOT — one
   normalizer). Email-only invitees (NULL invited_user_id) group by this
   key until the registration stamp lands a user id; stamped rows group
   by user id and never merge into an email-keyed group (no matching by
   email across tables). */
export function normalizeInviteeEmail(email?: string | null): string {
  return (email ?? "").trim().toLowerCase();
}

/* Invite-target verdict lives HERE ONLY (one lookup — agency invite
   form pre-check). Mirrors the server's guard order exactly, so the
   client never blocks what the server allows: an active membership
   blocks first (lead ruling F), suspended and blocked hard-refuse
   next (O-002 bypass / Phase Q finality — backend 400 lands
   alongside; order assumes standing guards run before row guards
   server-side), a pending invitation refreshes (allowed — the
   success toast names the refresh), a prior withdrawn invitation
   blocks with the reactivate-instead line, and revoked/left/
   inactive proceed after a state-naming confirm (fresh decisions,
   path 10). Email matching
   is the invite flow's own dedup key on the agency's loaded lists
   (normalized both sides), the same match the server runs — never
   cross-table identity stitching. Names prefer roster display names,
   then the invitation's invitee name, then the typed email. */
export interface InviteTargetRosterRow {
  email?: string | null;
  display_name?: string | null;
  company_name?: string | null;
  membership_status?: string | null;
  user_role?: string | null;
}

export interface InviteTargetInvitationRow {
  email?: string | null;
  status?: string | null;
  invitee_display_name?: string | null;
}

export type InviteTargetVerdict =
  | { proceed: false; message: string }
  | { proceed: true; refreshed: boolean; confirm?: string };

export function resolveInviteTargetVerdict(input: {
  email: string;
  agencyName: string;
  roster: InviteTargetRosterRow[];
  invitations: InviteTargetInvitationRow[];
}): InviteTargetVerdict {
  const key = normalizeInviteeEmail(input.email);
  const matches = input.roster.filter((row) => normalizeInviteeEmail(row.email) === key);
  const member = matches[0];
  // Identity outranks pair state (server order): a roster-known admin or
  // owner refuses before standing arms. Unknown emails carry no role —
  // they proceed and the server decides.
  const roleMatch = matches.find((row) => row.user_role === "admin" || row.user_role === "agency_owner");
  if (roleMatch != null) {
    const message = resolveInviteRoleRefusalMessage(roleMatch.user_role, {
      viewerIsApplicant: false,
      action: "invite",
    });
    if (message != null) return { proceed: false, message };
  }
  if (matches.some((row) => row.membership_status === "active")) {
    const name = member?.display_name || member?.company_name || input.email;
    return { proceed: false, message: `${name} is already an active member with ${input.agencyName}.` };
  }
  const refused = matches.find(
    (row) => row.membership_status === "suspended" || row.membership_status === "blocked",
  );
  if (refused != null) {
    const name = refused.display_name || refused.company_name || input.email;
    const remedy =
      refused.membership_status === "suspended"
        ? "Reinstate them via review before inviting."
        : "Unblock them before inviting.";
    return {
      proceed: false,
      message: `${name} is currently ${refused.membership_status} with ${input.agencyName}. ${remedy}`,
    };
  }
  const sameEmail = input.invitations.filter(
    (invitation) => normalizeInviteeEmail(invitation.email) === key,
  );
  if (sameEmail.some((invitation) => invitation.status === "pending")) {
    return { proceed: true, refreshed: true };
  }
  const withdrawn = sameEmail.find((invitation) => invitation.status === "withdrawn");
  if (withdrawn != null) {
    const name =
      withdrawn.invitee_display_name ||
      member?.display_name ||
      member?.company_name ||
      input.email;
    return {
      proceed: false,
      message: `${name} already has a withdrawn invitation with ${input.agencyName}. Reactivate it instead of inviting again.`,
    };
  }
  // Revoked/left/inactive confirm before a first pending invitation
  // is created (fresh decisions, path 10): the server allows these,
  // so the verdict proceeds — but the agency sees the state first.
  // Refreshes skip the confirm (the agency already decided once on
  // the pending row). Suspended/blocked never reach here (refused
  // above); unknown statuses fail open to confirm, server decides.
  if (member?.membership_status != null && member.membership_status !== "active") {
    const name = member.display_name || member.company_name || input.email;
    return {
      proceed: true,
      refreshed: false,
      confirm: `${name} is currently ${member.membership_status} with ${input.agencyName}. Send the invite anyway?`,
    };
  }
  return { proceed: true, refreshed: false };
}

/* Membership-decision toast copy lives HERE ONLY (one composer —
   agency suspend/revoke/block/unblock success toasts). Personalized
   by member name with the seeker-side tab pointer, never the generic
   "Agent ...". Verbs follow the decision; unblock states the restored
   capability instead of a tab (no tab receives it). */
export type MembershipDecisionToastAction = "suspend" | "revoke" | "block" | "unblock";

export function resolveMembershipDecisionToast(
  action: MembershipDecisionToastAction,
  agentName: string,
): string {
  if (action === "unblock") {
    return `${agentName}'s membership has been unblocked. They can now submit a new join request.`;
  }
  const tab = action === "suspend" ? "Suspended" : action === "revoke" ? "Revoked" : "Blocked";
  const verb = action === "suspend" ? "suspended" : action === "revoke" ? "revoked" : "blocked";
  return `${agentName}'s membership has been ${verb}. They can see the reason in their ${tab} tab.`;
}

/* Shared agency invitation-cycle grouping lives HERE ONLY (canonical
   membershipHistory module, U-054). One group per invitee: stamped rows
   key on invited_user_id, email-only rows on the normalized email.
   Admission is anchor-rows-only per tab (own lifecycle, U-031); cards
   order latest-activity-first with a key tiebreak, sections ascend.
   Consumers: agency Pending/Accepted/Rejected/Expired/Withdrawn tabs. */
export interface AgencyInvitationCycleGroup {
  key: string;
  userId: number | null;
  inviteeName: string;
  inviteeEmail: string | null;
  invitations: AgencyInvitationResponse[];
}

export type InvitationCycleAnchor =
  | "pending"
  | "accepted"
  | "rejected"
  | "expired-history"
  | "withdrawn-history";

/* Invitation sections render newest-first (U-054 §3); the ambient
   slot sits with the latest (first) section. */
const byInvitationCreatedAtDesc = (
  first: AgencyInvitationResponse,
  second: AgencyInvitationResponse,
) =>
  new Date(second.created_at).getTime() - new Date(first.created_at).getTime() ||
  second.invitation_id - first.invitation_id;

function latestInvitationCreatedAt(group: { invitations: AgencyInvitationResponse[] }): number {
  return group.invitations.reduce(
    (max, invitation) => Math.max(max, new Date(invitation.created_at).getTime()),
    0,
  );
}

function isAnchorInvitation(
  invitation: AgencyInvitationResponse,
  anchor: InvitationCycleAnchor,
  viewerUserId: number | null,
  admitInvitationIds?: ReadonlySet<number>,
): boolean {
  if (anchor === "expired-history") return hasExpiredHistory(invitation);
  if (anchor === "withdrawn-history") return hasWithdrawnHistory(invitation);
  if (anchor === "pending") {
    // Seeker Pending merges agency-requested expired rows (contract);
    // agency Pending admits live pendings only (the merge predicate is
    // invitee-relative, so agency callers pass no viewer).
    return (
      invitation.status === "pending" ||
      isAgencyRequestedExpiredInvitation(invitation, viewerUserId)
    );
  }
  if (anchor === "rejected") {
    // Transition-state rule: invitee-declined rows plus reactivation-
    // rejected evidence (dual-listed; Expired/Withdrawn keep them).
    return (
      invitation.status === "rejected" ||
      (invitation.invitation_id != null &&
        (admitInvitationIds?.has(invitation.invitation_id) ?? false))
    );
  }
  return invitation.status === anchor;
}

export function groupAgencyInvitationCycles(
  invitations: AgencyInvitationResponse[],
  anchor: InvitationCycleAnchor,
  admitInvitationIds?: ReadonlySet<number>,
) {
  const groups = new Map<string, AgencyInvitationCycleGroup>();

  for (const invitation of invitations) {
    if (!isAnchorInvitation(invitation, anchor, null, admitInvitationIds)) continue;
    const userId = invitation.invited_user_id ?? null;
    const key =
      userId != null
        ? `user:${userId}`
        : `email:${normalizeInviteeEmail(invitation.email)}`;
    const current = groups.get(key);
    if (current) {
      current.invitations.push(invitation);
      continue;
    }

    groups.set(key, {
      key,
      userId,
      inviteeName: resolveInviteeName(invitation),
      inviteeEmail: invitation.email ?? null,
      invitations: [invitation],
    });
  }

  return [...groups.values()]
    .map((group) => ({
      ...group,
      invitations: [...group.invitations].sort(byInvitationCreatedAtDesc),
    }))
    .sort(
      (first, second) =>
        latestInvitationCreatedAt(second) - latestInvitationCreatedAt(first) ||
        (first.key < second.key ? -1 : first.key > second.key ? 1 : 0),
    );
}

/* Shared seeker invitation-cycle grouping lives HERE ONLY (canonical
   membershipHistory module, U-054). One group per agency; the pending
   anchor merges agency-requested expired rows per the viewer-relative
   contract (viewerUserId required for that anchor only). Consumers:
   seeker Pending/Accepted/Rejected/Expired/Withdrawn tabs. */
export interface MyInvitationCycleGroup {
  agencyId: number;
  agencyName: string;
  invitations: AgencyInvitationResponse[];
}

export function groupMyInvitationCycles(
  invitations: AgencyInvitationResponse[],
  anchor: InvitationCycleAnchor,
  viewerUserId: number | null = null,
  admitInvitationIds?: ReadonlySet<number>,
) {
  const groups = new Map<number, MyInvitationCycleGroup>();

  for (const invitation of invitations) {
    if (!isAnchorInvitation(invitation, anchor, viewerUserId, admitInvitationIds)) continue;
    const current = groups.get(invitation.agency_id);
    if (current) {
      current.invitations.push(invitation);
      continue;
    }

    groups.set(invitation.agency_id, {
      agencyId: invitation.agency_id,
      agencyName: invitation.agency_name,
      invitations: [invitation],
    });
  }

  return [...groups.values()]
    .map((group) => ({
      ...group,
      invitations: [...group.invitations].sort(byInvitationCreatedAtDesc),
    }))
    .sort(
      (first, second) =>
        latestInvitationCreatedAt(second) - latestInvitationCreatedAt(first) ||
        first.agencyId - second.agencyId,
    );
}

/* Distinct-entity counting lives HERE ONLY (Rule 20 SSOT — one
   counter). Broad container tabs count each entity once even when it
   appears in several sub-tabs (U-031 fixed placement allows that);
   sub-tab counters read their own group's length. Callers pass the
   union of visible group keys — never raw rows. */
export function countDistinctEntities(keys: Array<string | number>): number {
  return new Set(keys).size;
}

export function resolveCumulativeRequestLifecycleTimeline(
  requests: CumulativeRequestMatch[],
  entity: { kind: "cancelled" | "rejected" },
  appeals?: {
    historyFeed: MembershipTimelineEntry[];
    pair: { agency_id?: number | null; user_id?: number | null };
  },
): CumulativeRequestLifecycle {
  const submittedTimeOf = (request: CumulativeRequestMatch) =>
    request.submitted_at ?? request.created_at ?? new Date().toISOString();

  const sorted = [...requests].sort((first, second) => {
    const timeDiff =
      new Date(submittedTimeOf(first)).getTime() - new Date(submittedTimeOf(second)).getTime();
    if (timeDiff !== 0) return timeDiff;
    return first.join_request_id - second.join_request_id;
  });

  // Lineage filter: only rows belonging to this card's lifecycle. Everything
  // else (reactivation rows, unrelated pendings) has its own tab and must
  // not leak in. Cancelled lineage admits the cancelled rows plus every row
  // whose reapplication lineage descends from a cancelled row in the group
  // regardless of current status (pending/approved/rejected) — an approved
  // reapply keeps its "Application reapplied" submit anchor and cycle
  // attribution on the Cancelled ledger while the pending notice discharges.
  // Legacy pending message-only reapplies stay admitted without a parent
  // link. Rejected lineage admits approved rows too (Settlement Invariant):
  // a one-step acceptance settles the origin to approved while the card
  // stays anchored on its rejection — the row lends its submit anchor only,
  // never a synthesized decision (its decision rides feed rows appended by
  // the caller).
  let cancelledLineageIds: Set<number> | null = null;
  if (entity.kind === "cancelled") {
    cancelledLineageIds = new Set(
      sorted
        .filter((request) => request.status === "cancelled")
        .map((request) => request.join_request_id),
    );
    let grew = true;
    while (grew) {
      grew = false;
      for (const request of sorted) {
        const parentId = request.reapplied_from_request_id;
        if (
          parentId != null &&
          cancelledLineageIds.has(parentId) &&
          !cancelledLineageIds.has(request.join_request_id)
        ) {
          cancelledLineageIds.add(request.join_request_id);
          grew = true;
        }
      }
    }
  }
  const lineage =
    entity.kind === "cancelled"
      ? sorted.filter(
          (request) =>
            request.status === "cancelled" ||
            (cancelledLineageIds?.has(request.join_request_id) ?? false) ||
            (request.status === "pending" &&
              (request.reapplication_message != null || request.reapplied_from_request_id != null)),
        )
      : sorted.filter((request) => request.status === "rejected" || request.status === "approved");
  // Audit coverage (Settlement Invariant): every reject now writes its
  // own rejected audit in the same transaction, so a rejected row
  // whose decided_at sits inside the instant window of a non-marker
  // rejected audit for the pair suppresses its synthesized decision
  // row — the audit renders instead (date + reason from the source).
  // Legacy rows (no audit) and marker-covered rows keep synthesis.
  const feed = appeals?.historyFeed ?? [];
  const auditCoversRejection = (decidedAt: string | null | undefined): boolean => {
    if (decidedAt == null) return false;
    return feed.some(
      (entry) =>
        entry.source_type === "audit_event" &&
        entry.action === "rejected" &&
        entry.invitation_id == null &&
        !isMultipathSupersededReason(entry.reason) &&
        sameLifecycleMoment(entry.timestamp, decidedAt),
    );
  };

  // U-034b terminal discriminator. Returning-appeal rejections (U-013:
  // reactivation_requested_at set) are terminal immediately; fresh requests
  // stay actionable until a second rejection lands. Multipath-superseded
  // rows (U-055 locked marker) are not real rejections and never count.
  // A declined appeal on any origin terminalizes too (re-appeal
  // follow-up: the backend 400s a second appeal per origin) — matched
  // on the raw feed, machine-closed rows included.
  const rejectedRows =
    entity.kind === "rejected"
      ? lineage.filter(
          (request) => request.status === "rejected" && !isMultipathSupersededReason(request.rejection_reason),
        )
      : [];
  const hasReturningAppealRejection = rejectedRows.some(
    (request) => request.reactivation_requested_at != null,
  );
  const hasDecidedAppeal =
    entity.kind === "rejected" &&
    appeals != null &&
    groupHasDecidedAppeal(
      appeals.historyFeed,
      lineage.map((request) => request.join_request_id),
      appeals.pair,
    );
  const terminal =
    entity.kind === "rejected" &&
    (hasReturningAppealRejection || rejectedRows.length >= 2 || hasDecidedAppeal);

  const entries: CumulativeRequestLifecycleEntry[] = [];
  for (const request of lineage) {
    const submittedAt = submittedTimeOf(request);
    const identity = {
      agency_id: request.agency_id ?? undefined,
      agency_name: request.agency_name ?? undefined,
      user_id: request.user_id ?? undefined,
    };
    // Submitted anchor. Per-cycle messages ride the canonical verbatim slots
    // (rendered by the rich tier); values are raw, never prefixed — canonical
    // parity with every other timeline surface. Cycle attribution is
    // cancellation-rooted (U-048): a cycle opens at its cancel decision and
    // closes on the reapply, so an initial submission never carries a
    // number and a reapply inherits its parent's. A parent missing from
    // the lineage fails safe to bare (same as backend-unnumbered rows).
    const submitCycleNumber =
      request.reapplied_from_request_id == null
        ? null
        : (lineage.find((row) => row.join_request_id === request.reapplied_from_request_id)
            ?.cycle_number ?? null);
    entries.push({
      source_type: "join_request",
      author_role: "seeker",
      timestamp: submittedAt,
      cover_note: request.cover_note ?? null,
      portfolio_details: request.portfolio_details ?? null,
      reapplication_message: request.reapplication_message ?? null,
      cycle_number: submitCycleNumber,
      reapplied_from_request_id: request.reapplied_from_request_id ?? null,
      // Lineage marker covers message-less legacy reapplies (same pending row).
      isPendingReapply:
        entity.kind === "cancelled" &&
        request.status === "pending" &&
        (request.reapplication_message != null || request.reapplied_from_request_id != null),
      ...identity,
    });
    // Transition provenance (rejected kind only — Cancelled never
    // scopes): a rejected row with an expired/reactivation origin
    // carries its single most-recent origin event between the anchor
    // and the verdict, so the card shows where the rejection came
    // from without collecting the origin's entire lifecycle. Native
    // rows return null (anchor + verdict, unchanged).
    if (entity.kind === "rejected" && request.status === "rejected") {
      const provenance = resolveRejectedProvenanceRow(request);
      if (provenance != null) entries.push(provenance);
    }
    // Decision row. Rejected rows record the reason inline (U-026 downstream
    // extension: everything downstream of the first canonical rejection,
    // including decision reason/message, stays visible in the card).
    if (entity.kind === "cancelled" && request.status === "cancelled") {
      entries.push({
        source_type: "audit_event",
        author_role: "seeker",
        action: "cancelled",
        timestamp: request.decided_at ?? submittedAt,
        reason: request.cancel_reason ?? null,
        cycle_number: request.cycle_number ?? null,
        ...identity,
      });
    }
    if (entity.kind === "rejected" && request.status === "rejected" && !auditCoversRejection(request.decided_at)) {
      // U-055: superseded rows keep their decision row (audit trail) but the
      // machine reason never renders (U-053) — the tier shows the
      // resolved-elsewhere notice from the annotation instead.
      const multipathResolution = resolveMultipathResolution(request.rejection_reason);
      entries.push({
        source_type: "audit_event",
        author_role: "agency",
        action: "rejected",
        timestamp: request.decided_at ?? submittedAt,
        reason: multipathResolution ? null : (request.rejection_reason ?? null),
        cycle_number: request.cycle_number ?? null,
        multipathResolution,
        ...identity,
      });
    }
  }

  // One global chronological order, ascending (narrative reading order,
  // matching the migrated hand-rolled loops). Timestamp-only by design
  // (item 4): synthesized anchors carry no entry ids, so lifecycle
  // push order wins ties via stable sort.
  entries.sort(
    (first, second) => new Date(first.timestamp).getTime() - new Date(second.timestamp).getTime(),
  );
  return { entries, terminal, hasReturningAppealRejection, hasDecidedAppeal };
}

export type MembershipReviewResolutionAction = "reinstated" | "review_declined";

/** A timeline entry annotated by the Revoked-tab filter with its matched
    resolution action. Used ONLY for unresolved-detection of the ephemeral
    "New" marker / ambient notice affordance (U-035) — never merges or
    mutates row content. Not part of the wire contract. */
export type MembershipTimelineEntryWithResolution = MembershipTimelineEntry & {
  reviewResolution?: MembershipReviewResolutionAction;
};

export function getRevokedMembershipHistory(
  history: MembershipTimelineEntry[],
  match: { agency_id?: number | null; agency_name?: string | null; user_id?: number | null },
  opts?: { includeReviewRequests?: boolean },
): MembershipTimelineEntryWithResolution[] {
  const revoked = getMembershipHistoryByAction(history, match, "revoked");
  if (!opts?.includeReviewRequests) return revoked;

  const entityMatch = (entry: MembershipTimelineEntry): boolean => {
    if (match.user_id != null && entry.user_id != null && entry.user_id !== match.user_id) return false;
    if (match.agency_id != null && entry.agency_id != null && entry.agency_id !== match.agency_id) return false;
    return true;
  };

  // The appeal is a SINGLE row. Filter for membership-scoped review_request
  // rows (no join linkage — only the reconsideration flow links), then
  // annotate each with its matched resolution action (the latest
  // reinstated/review_declined audit for the same agency+user that happened
  // AFTER this appeal). Do NOT append those audit events as separate rows.
  // Join-linked reconsideration appeals belong to Rejected cards
  // (getRejectedAppealHistory), never here.
  const reviewRows: MembershipTimelineEntryWithResolution[] = history
    .filter((entry) => entry.source_type === "review_request" && entry.join_request_id == null && entityMatch(entry) && !isMultipathSupersededReason(entry.reason))
    .map((entry) => {
      const entityTime = (x: MembershipTimelineEntry) => new Date(x.timestamp).getTime();

      // Find the immediately following resolution event for this specific appeal
      const resolutionEvent = history
        .filter(
          (other) =>
            other.source_type === "audit_event" &&
            (other.action === "review_declined" || other.action === "reinstated") &&
            entityMatch(other) &&
            (other.agency_id ?? null) === (entry.agency_id ?? null) &&
            (other.user_id ?? null) === (entry.user_id ?? null) &&
            entityTime(other) > entityTime(entry),
        )
        .sort(compareTimelineEntriesAsc)[0];

      const reviewResolution =
        resolutionEvent?.action === "reinstated" || resolutionEvent?.action === "review_declined"
          ? resolutionEvent.action
          : undefined;

      return {
        ...entry,
        reviewResolution,
      };
    });

  // Resolution rows: EVERY reinstated/review_declined audit event on this
  // entity renders as its own permanent, canonical row (U-035) — with or
  // without a preceding review_request — identical in shape to how the
  // History tab already renders these events.
  const resolutionRows = history.filter(
    (entry) =>
      entry.source_type === "audit_event" &&
      (entry.action === "reinstated" || entry.action === "review_declined") &&
      entityMatch(entry) &&
      !isMultipathSupersededReason(entry.reason),
  );

  // Single uniform chronological sort by each row's OWN timestamp, descending
  // (newest first) — no resolvedAt substitution, matching MembershipTimeline's
  // default sort and the History tab exactly (U-035).
  return [...revoked, ...reviewRows, ...resolutionRows].sort(compareTimelineEntriesDesc);
}

/* Canonical rejected-appeal filter lives HERE ONLY (shared helper mirroring
   getRevokedMembershipHistory). Returns the reconsideration-appeal history
   rows for one Rejected card: source review_request rows carrying join
   linkage (the reconsideration POST is the sole linking flow), matched by
   user+agency. Machine-closed appeals are excluded (History only, like
   the Withdrawn tab). Untouched rows — the label resolves through the
   shared U-017 map, so History and Rejected render the identical row
   identically. pending_appeal stays OUT of this filter: it is only the
   gate and the ambient discharge signal, supplied by the caller as
   markLive. */
export function getRejectedAppealHistory(
  history: MembershipTimelineEntry[],
  match: { agency_id?: number | null; user_id?: number | null },
  markLive: boolean,
): CumulativeRequestLifecycleEntry[] {
  return history
    .filter(
      (entry) =>
        entry.source_type === "review_request" &&
        entry.join_request_id != null &&
        !isMultipathSupersededReason(entry.reason) &&
        (match.user_id == null || entry.user_id == null || entry.user_id === match.user_id) &&
        (match.agency_id == null || entry.agency_id == null || entry.agency_id === match.agency_id),
    )
    .map((entry) => ({
      ...entry,
      isPendingReconsideration: markLive || undefined,
    }));
}

/* Rejected-card decision rows live HERE ONLY (Settlement Invariant —
   mirrors getRevokedMembershipHistory's resolutionRows). The card's
   rejection and approval events render from the pair's own JOIN
   audit rows — non-marker rejected audits (date + reason from the
   source) and joined audits (one-step acceptance, approver note
   inline) — never synthesized, never merged. Machine rows stay
   History-only (R1); invitation-context audits stay on invitation
   surfaces. Untouched rows: the shared U-017 map renders them
   identically on History and Rejected. */
export function getRejectedDecisionHistory(
  history: MembershipTimelineEntry[],
  match: { agency_id?: number | null; user_id?: number | null },
): MembershipTimelineEntry[] {
  return history.filter(
    (entry) =>
      entry.source_type === "audit_event" &&
      (entry.action === "rejected" || entry.action === "joined") &&
      entry.invitation_id == null &&
      !isMultipathSupersededReason(entry.reason) &&
      (match.user_id == null || entry.user_id == null || entry.user_id === match.user_id) &&
      (match.agency_id == null || entry.agency_id == null || entry.agency_id === match.agency_id),
  );
}
