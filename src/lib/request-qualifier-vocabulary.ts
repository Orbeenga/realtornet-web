/**
 * Request-qualifier vocabulary lives HERE ONLY (one table — the U-051
 * successor). Every request the platform names — Pending badges,
 * Review Requests queue rows, History origin/close labels, ambient
 * subjects — reads its qualifier from this table, never a local
 * string. Mapping is by the request the person made (origin state),
 * never by live membership standing, so the same event reads the
 * same in History, Review Requests, Pending, and either party's
 * tabs. Blocked is deliberately absent: it is terminal-only
 * ("Membership blocked") and generates no request. Unknown/legacy
 * rows fall back to LEGACY_UNKNOWN_* (conforming rows always
 * resolve). Outcome verbs follow U-053 (agency decides → approved,
 * seeker agrees → accepted, restoration → reinstated); both Expired
 * rows are direction-aware because reactivation has two deciders.
 */

export type RequestOrigin =
  | "suspended"
  | "revoked"
  | "left"
  | "rejected"
  | "cancelled"
  | "expired-application"
  | "expired-invitation"
  | "withdrawn";

export type QualifierDecider = "agency" | "seeker";

export type QualifierOutcome = "approved" | "accepted" | "reinstated";

export interface RequestQualifierEntry {
  qualifier: string;
  requestVerb: "requested" | "expressed" | "submitted";
  agencyDecides: QualifierOutcome;
  seekerAgrees: QualifierOutcome | null;
}

export const REQUEST_QUALIFIERS: Record<RequestOrigin, RequestQualifierEntry> = {
  suspended: { qualifier: "Appeal", requestVerb: "requested", agencyDecides: "reinstated", seekerAgrees: null },
  revoked: { qualifier: "Review", requestVerb: "requested", agencyDecides: "reinstated", seekerAgrees: null },
  left: { qualifier: "Rejoin", requestVerb: "requested", agencyDecides: "approved", seekerAgrees: null },
  rejected: { qualifier: "Reconsideration", requestVerb: "requested", agencyDecides: "approved", seekerAgrees: null },
  cancelled: { qualifier: "Reapplication", requestVerb: "submitted", agencyDecides: "approved", seekerAgrees: null },
  "expired-application": { qualifier: "Application reactivation", requestVerb: "requested", agencyDecides: "approved", seekerAgrees: "accepted" },
  "expired-invitation": { qualifier: "Invitation reactivation", requestVerb: "requested", agencyDecides: "approved", seekerAgrees: "accepted" },
  withdrawn: { qualifier: "Interest", requestVerb: "expressed", agencyDecides: "approved", seekerAgrees: null },
};

export function qualifierFor(origin: RequestOrigin): string {
  return REQUEST_QUALIFIERS[origin].qualifier;
}

/** "{Qualifier} {requested|expressed|submitted}" — queue narrative events. */
export function requestEventFor(origin: RequestOrigin): string {
  const entry = REQUEST_QUALIFIERS[origin];
  return `${entry.qualifier} ${entry.requestVerb}`;
}

/** "{Qualifier} {outcome}" — the same composition on every surface.
    Seeker deciders fall back to the agency outcome where the seeker
    can never decide (single-decider rows). */
export function composeQualifierOutcome(origin: RequestOrigin, decider: QualifierDecider): string {
  const entry = REQUEST_QUALIFIERS[origin];
  const outcome = decider === "seeker" ? (entry.seekerAgrees ?? entry.agencyDecides) : entry.agencyDecides;
  return `${entry.qualifier} ${outcome}`;
}

/** "{Qualifier} rejected" — declines read Rejected on every surface
    (R4), composed here so no caller hardcodes the pairing. The
    agency is the only request decliner; the seeker's in-tab
    reactivation reject is action chrome around the same outcome. */
export function composeQualifierDecline(origin: RequestOrigin): string {
  return `${REQUEST_QUALIFIERS[origin].qualifier} rejected`;
}

/** Requester CTA labels per origin (Title Case render). Shapes follow
    the action, not the qualifier noun: suspended appeals its
    suspension, left asks to rejoin, expired rows stay scope-bare
    (their tabs disambiguate), withdrawn expresses. Cancelled is
    deliberately absent — "Apply Again" stays until the lead rules on
    the "Reapply" reframe (locked CTA, cooldown-integrated). Agency
    offer-side labels ("Reactivate Application/Invitation") live
    outside this table: the agency offers, it does not request. */
export type CtaOrigin = Exclude<RequestOrigin, "cancelled">;

export const REQUESTER_CTAS: Record<CtaOrigin, string> = {
  suspended: "Appeal suspension",
  revoked: "Request review",
  left: "Request to rejoin",
  rejected: "Request reconsideration",
  "expired-application": "Request reactivation",
  "expired-invitation": "Request reactivation",
  withdrawn: "Express interest",
};

export function requesterCtaFor(origin: CtaOrigin): string {
  return REQUESTER_CTAS[origin];
}

/** Legacy fallback (unresolvable origin only). "Review" is the family
    word every queue fallback shared before the table existed. */
export const LEGACY_UNKNOWN_QUALIFIER = "Review";

export function legacyUnknownRequestEvent(): string {
  return "Review requested";
}

/** Machine-close wording token per prior membership standing: the
    three membership qualifiers lowercase, plus the two non-request
    wordings (blocked keeps the terminal membership wording — no
    qualifier exists; unknown standings read the generic application
    wording). */
export type RequestCloseWording = "appeal" | "review" | "rejoin" | "membership" | "application";

export function membershipCloseWording(
  priorStatus: string | null | undefined,
): RequestCloseWording {
  if (priorStatus === "suspended") return "appeal";
  if (priorStatus === "revoked") return "review";
  if (priorStatus === "left") return "rejoin";
  if (priorStatus === "blocked") return "membership";
  return "application";
}
