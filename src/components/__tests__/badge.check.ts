/**
 * Badge checks (item 1): one shared Badge owns its base classes, the warning
 * variant uses the DESIGN.md warning token (#d97706) with white foreground,
 * the unused parallel shadcn badge primitive is deleted, and
 * MembershipHistoryList renders verification through the shared Badge.
 *
 * Run: pnpm exec tsx src/components/__tests__/badge.check.ts
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

let failures = 0;
function assert(condition: boolean, message: string) {
  if (!condition) {
    failures += 1;
    console.error(`FAIL: ${message}`);
  } else {
    console.log(`ok: ${message}`);
  }
}

const badgeSource = readFileSync(
  join(process.cwd(), "src", "components", "Badge.tsx"),
  "utf8",
);
assert(
  badgeSource.includes('warning: "bg-[#d97706] text-white"') &&
    badgeSource.includes("bg-green-100 text-green-800") &&
    badgeSource.includes("bg-red-100 text-red-800"),
  "shared Badge warning variant uses the DESIGN.md warning token with white foreground",
);
assert(
  !badgeSource.includes("@/components/ui/badge") &&
    badgeSource.includes("<span") &&
    badgeSource.includes('data-slot="badge"') &&
    badgeSource.includes("data-variant={variant}"),
  "shared Badge is self-contained and owns its base classes",
);
assert(
  !existsSync(join(process.cwd(), "src", "components", "ui", "badge.tsx")),
  "parallel src/components/ui/badge.tsx is deleted",
);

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
const sourceFiles: string[] = [];
walk(sourceFiles, join(process.cwd(), "src"));
const staleBadgeImports = sourceFiles.filter((file) =>
  readFileSync(file, "utf8").includes("@/components/ui/badge"),
);
assert(
  staleBadgeImports.length === 0,
  staleBadgeImports.length === 0
    ? "no source file imports the deleted parallel badge"
    : `stale badge imports: ${staleBadgeImports.join(", ")}`,
);

const historySource = readFileSync(
  join(
    process.cwd(),
    "src",
    "features",
    "agencies",
    "components",
    "MembershipHistoryList.tsx",
  ),
  "utf8",
);
assert(
  historySource.includes('<Badge variant={verified ? "success" : "warning"}>') &&
    historySource.includes('{verified ? "Verified" : "Unverified"}') &&
    !historySource.includes('text-xs ${verified ? "text-green-700'),
  "MembershipHistoryList replaces the raw verification span with the shared Badge",
);

if (failures > 0) {
  console.error(`${failures} badge check(s) failed.`);
  process.exit(1);
}
console.log("All badge checks passed.");
