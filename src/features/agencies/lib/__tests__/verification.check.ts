/**
 * Agency verification predicate checks (item 8): one shared helper treats
 * both `verified` and `legacy_manual` as publicly verified; every display
 * surface uses it and no component reads the legacy `is_verified` column.
 *
 * Run: pnpm exec tsx src/features/agencies/lib/__tests__/verification.check.ts
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { Agency } from "@/types";
import {
  VERIFIED_AGENCY_STATUSES,
  agencyInoperativeReason,
  isAgencyOperative,
  isUnverifiedAgency,
  isVerifiedAgency,
  isVerifiedAgencyStatus,
} from "../verification";

let failures = 0;
function assert(condition: boolean, message: string) {
  if (!condition) {
    failures += 1;
    console.error(`FAIL: ${message}`);
  } else {
    console.log(`ok: ${message}`);
  }
}

// 1. Shared predicate: verified + legacy_manual count; everything else does not.
assert(
  VERIFIED_AGENCY_STATUSES.join(",") === "verified,legacy_manual",
  "verified statuses are exactly verified + legacy_manual",
);
assert(
  isVerifiedAgencyStatus("verified") === true &&
    isVerifiedAgencyStatus("legacy_manual") === true &&
    isVerifiedAgencyStatus("unverified") === false &&
    isVerifiedAgencyStatus("needs_review") === false &&
    isVerifiedAgencyStatus("action_needed") === false &&
    isVerifiedAgencyStatus("expired") === false &&
    isVerifiedAgencyStatus(null) === false &&
    isVerifiedAgencyStatus(undefined) === false,
  "isVerifiedAgencyStatus treats verified and legacy_manual as verified",
);
assert(
  isVerifiedAgency({ verification_status: "verified" }) === true &&
    isVerifiedAgency({ verification_status: "legacy_manual" }) === true &&
    isVerifiedAgency({ verification_status: "unverified" }) === false &&
    isVerifiedAgency({ verification_status: "needs_review" }) === false &&
    isVerifiedAgency(null) === false &&
    isVerifiedAgency(undefined) === false,
  "isVerifiedAgency reads canonical verification_status only",
);
assert(
  isUnverifiedAgency({ verification_status: "verified" }) === false &&
    isUnverifiedAgency({ verification_status: "legacy_manual" }) === false &&
    isUnverifiedAgency({ verification_status: "unverified" }) === true &&
    isUnverifiedAgency(null) === true,
  "isUnverifiedAgency is the exact inverse of isVerifiedAgency",
);

// 2. Operative predicate consumes the shared helper.
const future = new Date(Date.now() + 86_400_000).toISOString();
const past = new Date(Date.now() - 86_400_000).toISOString();
const agencyWith = (overrides: Partial<Agency>): Agency =>
  ({
    agency_id: 1,
    name: "Alpha Realty",
    status: "approved",
    verification_status: "verified",
    verification_expires_at: null,
    ...overrides,
  }) as Agency;
assert(
  isAgencyOperative(agencyWith({ verification_status: "verified" })) === true &&
    isAgencyOperative(agencyWith({ verification_status: "legacy_manual" })) === true &&
    isAgencyOperative(
      agencyWith({ verification_status: "legacy_manual", verification_expires_at: future }),
    ) === true &&
    isAgencyOperative(agencyWith({ verification_status: "needs_review" })) === false &&
    isAgencyOperative(
      agencyWith({ verification_status: "verified", verification_expires_at: past }),
    ) === false &&
    isAgencyOperative(agencyWith({ status: "pending" })) === false,
  "isAgencyOperative requires approved + verified (or legacy_manual) + unexpired",
);
assert(
  agencyInoperativeReason(agencyWith({ status: "pending" })) ===
    "Alpha Realty is not yet approved." &&
    agencyInoperativeReason(agencyWith({ verification_status: "action_needed" })) ===
      "Alpha Realty is not verified." &&
    agencyInoperativeReason(
      agencyWith({ verification_status: "verified", verification_expires_at: past }),
    ) === "Alpha Realty's verification has expired." &&
    agencyInoperativeReason(agencyWith({ verification_status: "legacy_manual" })) === null,
  "agencyInoperativeReason uses the same verification predicate",
);

// 3. No display read of the legacy is_verified column or retired resolver.
function walk(files: string[], dir: string) {
  for (const name of readdirSync(dir)) {
    if (name === "__tests__") continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      walk(files, full);
    } else if (name.endsWith(".ts") || name.endsWith(".tsx")) {
      files.push(full);
    }
  }
}
const componentFiles: string[] = [];
walk(componentFiles, join(process.cwd(), "src", "features", "agencies", "components"));
const legacyReads = componentFiles.filter((file) => {
  const source = readFileSync(file, "utf8");
  return /\bis_verified\b/.test(source) || source.includes("resolveAgencyIsVerified");
});
assert(
  legacyReads.length === 0,
  legacyReads.length === 0
    ? "agency components have no legacy is_verified display read or resolveAgencyIsVerified"
    : `legacy verification reads remain: ${legacyReads.join(", ")}`,
);

const readComponent = (name: string) =>
  readFileSync(join(process.cwd(), "src", "features", "agencies", "components", name), "utf8");
assert(
  readComponent("AgencyProfileHeader.tsx").includes("isVerifiedAgency(agency)") &&
    readComponent("AgencyDirectoryClient.tsx").includes("isVerifiedAgency(agency)") &&
    readComponent("AgencyOwnerDashboardClient.tsx").includes("isVerifiedAgency(agency)") &&
    readComponent("MyJoinRequestsClient.tsx").includes("isVerifiedAgency(agency)") &&
    readComponent("MembershipHistoryList.tsx").includes('<Badge variant={verified ? "success" : "warning"}>') &&
    readFileSync(join(process.cwd(), "src", "app", "page.tsx"), "utf8").includes(
      "isVerifiedAgency(agency)",
    ),
  "every verification surface routes through the shared helper and Badge",
);

if (failures > 0) {
  console.error(`${failures} verification check(s) failed.`);
  process.exit(1);
}
console.log("All verification checks passed.");
