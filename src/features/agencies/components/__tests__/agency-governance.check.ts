/**
 * Agency-governance frontend checks (owner-only slice):
 * - owner-only route gate for /account/agency and /account/agency/members
 * - canonical verification joins in MyJoinRequestsClient
 * - truthful verification-request control and needs_review state
 *
 * Apply-page eligibility and consent checks are added with the apply-page unit.
 * Run: pnpm exec tsx src/features/agencies/components/__tests__/agency-governance.check.ts
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { GATE_REGISTRY } from "@/lib/gate-registry";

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

// 3. Request verification mirrors the live admin queue and notification flow.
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
