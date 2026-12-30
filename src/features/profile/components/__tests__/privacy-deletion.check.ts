/**
 * Privacy foundations / account-deletion checks: legal constants, exact
 * blocker copy routing, registration consent contract, seeker multi-step
 * flow, admin queue/action endpoints, and no premature /terms route.
 *
 * Run: pnpm exec tsx src/features/profile/components/__tests__/privacy-deletion.check.ts
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ApiError } from "@/lib/api/client";
import {
  ACCOUNT_DELETION_QUEUE_PAGE_SIZE,
  blockerResolutionLink,
  extractAccountDeletionBlockers,
  formatApiErrorDetail,
  type AccountDeletionBlocker,
} from "@/lib/account-deletion";
import {
  ACCOUNT_DELETION_RETENTION_STATEMENT,
  PRIVACY_CONTACT_EMAIL,
  PRIVACY_NOTICE_VERSION,
} from "@/lib/privacy-legal";

let failures = 0;
function assert(condition: boolean, message: string) {
  if (!condition) {
    failures += 1;
    console.error(`FAIL: ${message}`);
  } else {
    console.log(`ok: ${message}`);
  }
}

function source(...parts: string[]) {
  return readFileSync(join(process.cwd(), ...parts), "utf8");
}

const registerSchema = source("src", "features", "auth", "schemas.ts");
const registerClient = source("src", "app", "(auth)", "register", "RegisterClient.tsx");
const authContext = source("src", "features", "auth", "AuthContext.tsx");
const privacyPage = source("src", "app", "privacy", "page.tsx");
const profilePage = source("src", "app", "(main)", "account", "profile", "page.tsx");
const deletionCard = source(
  "src",
  "features",
  "profile",
  "components",
  "AccountDeletionCard.tsx",
);
const deletionDialog = source(
  "src",
  "features",
  "profile",
  "components",
  "AccountDeletionDialog.tsx",
);
const profileHooks = source("src", "features", "profile", "hooks.ts");
const adminHooks = source(
  "src",
  "features",
  "admin",
  "hooks",
  "useAdminAccountDeletion.ts",
);
const adminQueue = source(
  "src",
  "features",
  "admin",
  "components",
  "AdminDeletionRequestsClient.tsx",
);
const adminLogDialog = source(
  "src",
  "features",
  "admin",
  "components",
  "LogDeletionRequestDialog.tsx",
);
const adminUsers = source(
  "src",
  "features",
  "admin",
  "components",
  "AdminUsersClient.tsx",
);

// 1. Legal constants SSOT.
assert(
  PRIVACY_NOTICE_VERSION === "0.1" &&
    PRIVACY_CONTACT_EMAIL === "apineorbeenga@gmail.com",
  "privacy version and Gmail contact pinned",
);
assert(
  ACCOUNT_DELETION_RETENTION_STATEMENT ===
    "Reviews, inquiries/replies, notifications, membership/listing/agency decision history, and the privacy acceptance ledger are retained linked to the tombstoned user.",
  "account-deletion retention statement pinned verbatim",
);
assert(
  privacyPage.includes("PRIVACY_CONTACT_EMAIL") &&
    privacyPage.includes("PRIVACY_NOTICE_VERSION") &&
    privacyPage.includes("ACCOUNT_DELETION_RETENTION_STATEMENT"),
  "/privacy renders version, contact, and exact retention statement",
);
// 2. Registration consent contract.
assert(
  registerSchema.includes("privacy_accepted") &&
    registerSchema.includes("value === true") &&
    registerSchema.includes("privacy_version"),
  "registerSchema requires privacy_accepted true and accepts privacy_version",
);
assert(
  !registerSchema.toLowerCase().includes("terms") &&
    !registerClient.toLowerCase().includes("terms"),
  "registration does not require terms acceptance yet",
);
assert(
  registerClient.includes("privacy_accepted: false") &&
    registerClient.includes('href="/privacy"') &&
    registerClient.includes("Privacy Notice") &&
    registerClient.includes("version 0.1") &&
    registerClient.includes("FormError") &&
    registerClient.includes("role=\"alert\""),
  "register renders unchecked-by-default privacy checkbox, /privacy link, and server error alert",
);
assert(
  authContext.includes("privacy_accepted: privacyAccepted") &&
    authContext.includes("privacy_version: privacyVersion ?? \"0.1\"") &&
    authContext.includes("privacyAccepted: boolean"),
  "signUp posts privacy acceptance and version 0.1",
);

// 3. Seeker deletion hooks/UI.
assert(
  profileHooks.includes("/api/v1/users/me/account-deletion-request/") &&
    profileHooks.includes("useMyAccountDeletionStatus") &&
    profileHooks.includes("useRequestMyAccountDeletion"),
  "seeker deletion status/request hooks use exact endpoints",
);
assert(
  profilePage.includes("AccountDeletionCard") &&
    deletionCard.includes("AccountDeletionCard") &&
    deletionCard.includes("useMyAccountDeletionStatus"),
  "account profile mounts the deletion card",
);
assert(
  deletionDialog.includes("\"Delete account\"") &&
    deletionDialog.includes("\"Leave all organizations first\"") &&
    deletionDialog.includes("\"Delete Personal Account\"") &&
    deletionDialog.includes("Request deletion") &&
    deletionDialog.includes("ACCOUNT_DELETION_RETENTION_STATEMENT") &&
    deletionDialog.includes("Awaiting admin review") &&
    deletionDialog.includes("not deleted yet") &&
    deletionDialog.includes("no in-app cancel"),
  "seeker dialog pins step titles, exact retention, pending status, and no cancel promise",
);
assert(
  deletionDialog.includes("to confirm") &&
    deletionDialog.includes("typedEmail.trim() === userEmail"),
  "seeker final step types exact account email",
);
assert(
  deletionDialog.includes("privacyContact") &&
    deletionDialog.includes("PRIVACY_CONTACT_EMAIL"),
  "seeker flow surfaces privacy contact",
);

// 4. Blocker routing covers every backend blocker code.
const blockerCases: AccountDeletionBlocker[] = [
  { code: "agency_owner", message: "m1", entity_id: 1 },
  { code: "active_membership", message: "m2", entity_id: 2 },
  { code: "live_listing", message: "m3", entity_id: 3 },
  { code: "pending_join_request", message: "m4", entity_id: 4 },
  { code: "pending_membership_review", message: "m5", entity_id: 5 },
  { code: "pending_agency_application", message: "m6", entity_id: 6 },
];
assert(
  blockerCases.every((blocker) => blockerResolutionLink(blocker) !== null),
  "every backend blocker code has a resolution link",
);
assert(
  blockerResolutionLink({ code: "unknown", message: "x", entity_id: null }) === null,
  "unknown blocker code has no fabricated link",
);

// 5. Error/blocker extraction helpers.
assert(
  formatApiErrorDetail(new ApiError(409, "Exact backend detail"), "fallback") ===
    "Exact backend detail",
  "string API detail returned verbatim",
);
assert(
  formatApiErrorDetail(
    new ApiError(422, [{ msg: "Value error, note is required" }]),
    "fallback",
  ) === "Value error, note is required",
  "422 detail array reduced to exact msg",
);
const structured = extractAccountDeletionBlockers(
  new ApiError(409, {
    message: "Blocked.",
    blockers: [{ code: "live_listing", message: "Live listing", entity_id: 9 }],
  }),
);
assert(
  structured !== null &&
    structured.length === 1 &&
    structured[0].code === "live_listing" &&
    structured[0].entity_id === 9,
  "structured blockers extracted from 409 detail",
);
assert(
  extractAccountDeletionBlockers(new ApiError(409, "Already deleted.")) === null,
  "string 409 detail is not mistaken for blocker rows",
);

// 6. Admin queue/actions/log form.
assert(
  ACCOUNT_DELETION_QUEUE_PAGE_SIZE === 20,
  "admin deletion queue page size fixed at 20",
);
assert(
  adminHooks.includes("/api/v1/admin/account-deletion-requests/?") &&
    adminHooks.includes('status,') &&
    adminHooks.includes("skip: String(skip)") &&
    adminHooks.includes("limit: String(ACCOUNT_DELETION_QUEUE_PAGE_SIZE)") &&
    adminHooks.includes("/api/v1/admin/users/${userId}/account-deletion-requests/") &&
    adminHooks.includes("/api/v1/admin/users/${userId}/account-deletion/") &&
    adminHooks.includes("POST"),
  "admin hooks use exact queue/log/delete endpoints with skip/limit pagination",
);
assert(
  adminQueue.includes('{ value: "pending", label: "Pending" }') &&
    adminQueue.includes('{ value: "completed", label: "Completed" }') &&
    adminQueue.includes('{ value: "all", label: "All" }') &&
    adminQueue.includes("request.status === \"pending\"") &&
    adminQueue.includes("ACCOUNT_DELETION_RETENTION_STATEMENT") &&
    adminQueue.includes("auth_user_deleted") &&
    adminQueue.includes("favorites_deleted") &&
    adminQueue.includes("formatApiErrorDetail"),
  "admin queue pins status tabs, pending-only delete, result counts/flags, and exact errors",
);
assert(
  adminQueue.includes("deleteTarget.user_email") &&
    adminQueue.includes("deleteTarget.user_id") &&
    adminQueue.includes("cannot be undone"),
  "admin delete confirmation names exact user email/id and irreversibility",
);
assert(
  adminLogDialog.includes("NOTE_MAX_LENGTH = 2000") &&
    adminLogDialog.includes("trimmedNote === \"\"") &&
    adminLogDialog.includes("requesterEmail") &&
    adminLogDialog.includes("formatApiErrorDetail"),
  "admin log form requires nonblank 1-2000 note and optional requester email",
);
assert(
  adminUsers.includes("LogDeletionRequestDialog") &&
    adminUsers.includes("Log deletion request"),
  "admin users surface exposes per-user log deletion request action",
);

// 7. /terms route remains unpublished and Footer untouched.
assert(
  !(() => {
    try {
      readFileSync(join(process.cwd(), "src", "app", "terms", "page.tsx"), "utf8");
      return true;
    } catch {
      return false;
    }
  })(),
  "no placeholder /terms route is published",
);

if (failures > 0) {
  console.error(`\n${failures} privacy-deletion check(s) failed.`);
  process.exit(1);
} else {
  console.log("\nAll privacy-deletion checks passed.");
}
