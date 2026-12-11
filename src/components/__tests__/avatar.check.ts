/**
 * Avatar checks: every headshot renders through the shared PersonAvatar
 * (muted-grey initial circles) or AgencyAvatar (muted-grey rounded
 * squares) — no hand-rolled colors, shapes, or initials helpers per site.
 * Source-structural sweep plus helper units.
 *
 * Run: pnpm exec tsx src/components/__tests__/avatar.check.ts
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import { avatarInitials } from "@/components/avatars";

let failures = 0;
function assert(condition: boolean, message: string) {
  if (!condition) {
    failures += 1;
    console.error(`FAIL: ${message}`);
  } else {
    console.log(`ok: ${message}`);
  }
}

function tsxFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      out.push(...tsxFiles(full));
    } else if (name.endsWith(".tsx")) {
      out.push(full);
    }
  }
  return out;
}

// 1. No hand-rolled muted headshot blocks outside the shared module (the
//    shadcn ui/avatar primitive is the only other owner of the pattern,
//    and nothing renders it).
const owned = new Set(["avatars.tsx", "avatar.tsx"]);
const strays: string[] = [];
for (const file of tsxFiles(join(process.cwd(), "src"))) {
  if (owned.has(basename(file))) continue;
  const source = readFileSync(file, "utf8");
  if (
    /rounded-full bg-muted/.test(source) ||
    /overflow-hidden rounded-(xl|2xl) bg-muted/.test(source)
  ) {
    strays.push(file);
  }
}
assert(
  strays.length === 0,
  strays.length === 0
    ? "all muted headshots render through the shared avatars"
    : `hand-rolled headshots in: ${strays.join(", ")}`,
);

// 2. No per-site initials helpers remain.
const helpers: string[] = [];
for (const file of tsxFiles(join(process.cwd(), "src"))) {
  if (readFileSync(file, "utf8").includes("function getInitials")) {
    helpers.push(file);
  }
}
assert(
  helpers.length === 0,
  helpers.length === 0
    ? "no per-site getInitials copies remain"
    : `getInitials copies in: ${helpers.join(", ")}`,
);

// 3. Every headshot surface consumes the shared components.
const consumers: Array<[string, string[]]> = [
  ["src/features/agencies/components/MembershipHistoryList.tsx", ["PersonAvatar"]],
  ["src/features/properties/components/PropertyAgentPanel.tsx", ["PersonAvatar", "AgencyAvatar"]],
  ["src/components/Navbar.tsx", ["PersonAvatar"]],
  ["src/app/(main)/account/profile/page.tsx", ["PersonAvatar"]],
  ["src/features/agencies/components/AgencyDirectoryClient.tsx", ["AgencyAvatar"]],
  ["src/features/agencies/components/AgencyProfileHeader.tsx", ["AgencyAvatar"]],
];
for (const [rel, names] of consumers) {
  const source = readFileSync(join(process.cwd(), ...rel.split("/")), "utf8");
  assert(
    names.every((name) => source.includes(`<${name}`)),
    `${rel.split("/").pop()} renders ${names.join(" + ")}`,
  );
}

// 4. Initials helper units (two-token uppercase rule).
assert(
  avatarInitials("John Doe") === "JD" &&
    avatarInitials("Madonna") === "M" &&
    avatarInitials("  John   Doe  ") === "JD" &&
    avatarInitials("") === "",
  "avatarInitials follows the two-token rule",
);

if (failures > 0) {
  console.error(`\n${failures} assertion(s) failed`);
  process.exit(1);
}
console.log("\nAll avatar checks passed.");
