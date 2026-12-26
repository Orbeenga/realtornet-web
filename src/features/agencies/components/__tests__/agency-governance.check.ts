/**
 * Agency-governance frontend checks (items 1, 2, 3, 4/7, 8, 9):
 * - owner-only route gate for /account/agency and /account/agency/members
 * - canonical verification joins in MyJoinRequestsClient
 * - apply page lists active/suspended agencies by actual name
 * - two-step application disclosure + eligibility copy (registry)
 * - request verification button hidden with no misleading copy
 *
 * Run: pnpm exec tsx src/features/agencies/components/__tests__/agency-governance.check.ts
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { GATE_REGISTRY, runGate1Checks } from "@/lib/gate-registry";

let failures = 0;
function assert(condition: boolean, message: string) {
  if (!condition) {
    failures += 1;
    console.error(`FAIL: ${message}`);
  } else {
    console.log(`ok: ${message}`);
  }
}

const read = (...parts: string[]) => readFileSync(join(process.cwd(), "src", ...parts), "utf8");

// 1. Owner-only gate (items 4/7): requires agency_owner + numeric agency id,
//    redirects logged-out callers to /login and non-owners to the member view;
//    both owner surfaces use it instead of the generic agent/admin role gate.
const ownerGateSource = read("hooks", "useAgencyOwnerGate.ts");
assert(
  ownerGateSource.includes('normalizeAppRole(user?.user_role)') &&
    ownerGateSource.includes('isAgencyOwner = role === "agency_owner"') &&
    ownerGateSource.includes('typeof user?.agency_id === "number"') &&
    ownerGateSource.includes('router.replace("/login")') &&
    ownerGateSource.includes('MEMBER_VIEW_PATH = "/account/join-requests"') &&
    ownerGateSource.includes("router.replace(MEMBER_VIEW_PATH)") &&
    ownerGateSource.includes("authLoading") &&
    !ownerGateSource.includes("localStorage.") &&
    !ownerGateSource.includes("getStoredToken") &&
    !ownerGateSource.includes("getStoredJwtRole"),
  "useAgencyOwnerGate requires agency_owner + linked numeric agency id and redirects reactively",
);

const dashboardSource = read("features", "agencies", "components", "AgencyOwnerDashboardClient.tsx");
assert(
  dashboardSource.includes("useAgencyOwnerGate") &&
    !dashboardSource.includes("useAgentRoleGate") &&
    !dashboardSource.includes("useAgencies") &&
    !dashboardSource.includes("agenciesQuery") &&
    !dashboardSource.includes("shouldLoadAgencyDirectory") &&
    !dashboardSource.includes("candidate.owner_email") &&
    dashboardSource.includes("useAgencyProfile(userAgencyId ?? \"\")") &&
    dashboardSource.includes("request_verification") &&
    dashboardSource.includes("Request verification") &&
    dashboardSource.includes("requestVerification"),
  "owner dashboard uses the owner-only gate, loads only its own agency, and wires Request verification",
);

const membersSource = read("features", "agencies", "components", "AgencyMembersClient.tsx");
assert(
  membersSource.includes("useAgencyOwnerGate") &&
    !membersSource.includes("useAgentRoleGate") &&
    !membersSource.includes("is_verified") &&
    !membersSource.includes("verified={request.") &&
    !membersSource.includes("verified={group.requests") &&
    membersSource.includes("Only the agency owner for this agency can manage its membership."),
  "AgencyMembersClient uses the owner-only gate, drops dead person is_verified props, and owner-only copy",
);

// 2. Canonical verification in member/join/history surfaces (item 8).
const joinRequestsSource = read("features", "agencies", "components", "MyJoinRequestsClient.tsx");
assert(
  joinRequestsSource.includes("useAgencies(Boolean(token))") &&
    joinRequestsSource.includes("const verifiedForAgency") &&
    joinRequestsSource.includes("return agency ? isVerifiedAgency(agency) : undefined;") &&
    joinRequestsSource.includes("agenciesQuery.isLoading") &&
    !joinRequestsSource.includes("resolveAgencyIsVerified") &&
    !joinRequestsSource.includes("is_verified") &&
    joinRequestsSource.includes("SeekerAgencyHistoryGroup"),
  "MyJoinRequestsClient resolves every verification badge from canonical agencies via isVerifiedAgency",
);
assert(
  read("features", "agencies", "components", "membershipHistory.ts").includes(
    "export function resolveAgencyStandingRow(",
  ) &&
    !read("features", "agencies", "components", "membershipHistory.ts").includes(
      "resolveAgencyIsVerified",
    ),
  "retired resolveAgencyIsVerified resolver is deleted",
);
assert(
  read("features", "agencies", "components", "AgencyDirectoryClient.tsx").includes(
    "filter((agency) => isVerifiedAgency(agency))",
  ) &&
    !read("features", "agencies", "components", "AgencyDirectoryClient.tsx").includes(
      "agency.is_verified",
    ) &&
    read("app", "page.tsx").includes("filter((agency) => isVerifiedAgency(agency))") &&
    !read("app", "page.tsx").includes("agency.is_verified"),
  "directory and home featured-agency filters use the shared verification predicate",
);

// 3. Apply page lists active/suspended agencies by actual name (item 2) and
//    removes the checkbox in favor of a two-step dialog disclosure (item 9).
const applyFormSource = read("features", "agencies", "components", "AgencyApplyForm.tsx");
assert(
  applyFormSource.includes("useMyAgencyMemberships(Boolean(user))") &&
    applyFormSource.includes("blockingMemberships") &&
    applyFormSource.includes('membership.status === "active" || membership.status === "suspended"') &&
    applyFormSource.includes("{membership.agency_name}") &&
    !applyFormSource.includes("You already have an agency") &&
    !applyFormSource.includes("user.agency_id"),
  "apply page lists each active or suspended agency by actual name and drops the generic agency card",
);
assert(
  !applyFormSource.includes("agreeToTerms") &&
    !applyFormSource.includes('type="checkbox"') &&
    !applyFormSource.includes("disabled={watch(") &&
    applyFormSource.includes("agencyMemberships: myAgencyMemberships.data ?? []") &&
    applyFormSource.includes("The application is now awaiting admin review.") &&
    applyFormSource.includes("tokens={{ agency:"),
  "apply form removes the consent checkbox, passes memberships to Gate-1, and keeps the submitted note",
);

const applicationSpec = GATE_REGISTRY.agency_application;
assert(
  applicationSpec.steps.length === 2 &&
    applicationSpec.steps[0]?.id === "intent" &&
    applicationSpec.steps[0]?.bodyTemplate ===
      "Application will be reviewed by an admin and if approved, owner account will be promoted to agency owner for managing the agency." &&
    applicationSpec.steps[1]?.id === "confirm" &&
    applicationSpec.steps[1]?.bodyTemplate ===
      "Application for {agency} will be submitted for review." &&
    applicationSpec.steps[0]?.fields.length === 0 &&
    applicationSpec.steps[1]?.fields.length === 0,
  "agency_application is a two-step disclosure + confirmation dialog (still submit-for-review only)",
);

// 4. Eligibility matrix copy (item 3).
const base = {
  joinRequests: [],
  invitations: [],
  reviewRequests: [],
  viewerUserId: 1,
  viewerIsApplicant: true,
  counterpartyName: "",
  includeCooldownCheck: false,
  actorRole: "seeker",
};
assert(
  runGate1Checks(applicationSpec, {
    ...base,
    agencyMemberships: [
      { agency_id: 1, agency_name: "Alpha Realty", status: "active" },
      { agency_id: 2, agency_name: "Beta Homes", status: "active" },
    ],
  }) === "Resolve your active membership with Alpha Realty, Beta Homes before applying." &&
    runGate1Checks(applicationSpec, {
      ...base,
      agencyMemberships: [
        { agency_id: 1, agency_name: "Alpha Realty", status: "suspended" },
        { agency_id: 2, agency_name: "Beta Homes", status: "suspended" },
      ],
    }) === "Resolve your suspended membership with Alpha Realty, Beta Homes before applying." &&
    runGate1Checks(applicationSpec, {
      ...base,
      agencyMemberships: [
        { agency_id: 1, agency_name: "Alpha Realty", status: "blocked" },
        { agency_id: 2, agency_name: "Beta Homes", status: "revoked" },
        { agency_id: 3, agency_name: "Gamma Estates", status: "left" },
      ],
    }) === null,
  "eligibility matrix: active/suspended block with comma-delimited names; blocked/revoked/left pass",
);
assert(
  runGate1Checks(applicationSpec, { ...base, actorRole: "agency_owner" }) ===
    "Current agency ownership is active on the platform" &&
    runGate1Checks(applicationSpec, { ...base, actorRole: "admin" }) ===
      "Admins cannot apply for an agency.",
  "agency application role copy is pronoun-neutral for owners and unchanged for admins",
);

// 5. Request verification mirrors the live admin queue and notification flow.
const verificationSpec = GATE_REGISTRY.request_verification;
assert(
  verificationSpec.steps[0]?.bodyTemplate ===
    "Verification is granted by an admin. Your request will be added to the admin review queue and admins will be notified." &&
    dashboardSource.includes("Request verification") &&
    dashboardSource.includes('agency.verification_status === "unverified"') &&
    dashboardSource.includes('agency.verification_status === "action_needed"') &&
    dashboardSource.includes('agency.verification_status === "needs_review"') &&
    dashboardSource.includes("awaiting admin review. Admins have been notified."),
  "request verification mirrors the backend queue, notification, and requestable statuses",
);

if (failures > 0) {
  console.error(`${failures} agency governance check(s) failed.`);
  process.exit(1);
}
console.log("All agency governance checks passed.");
