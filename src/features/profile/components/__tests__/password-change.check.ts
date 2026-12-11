/**
 * Password-change checks: the profile card keeps the current-password gate
 * but offers the logged-in lost-password escape — the same sessionless OTP
 * flow login links — so users who lost the current password recover without
 * logging out first. Source-structural, same pattern as label-scope.check.ts.
 *
 * Run: pnpm exec tsx src/features/profile/components/__tests__/password-change.check.ts
 */
import { readFileSync } from "node:fs";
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

const cardSource = readFileSync(
  join(process.cwd(), "src", "features", "profile", "components", "PasswordChangeCard.tsx"),
  "utf8",
);
const loginSource = readFileSync(
  join(process.cwd(), "src", "app", "(auth)", "login", "LoginForm.tsx"),
  "utf8",
);
const authLayoutSource = readFileSync(
  join(process.cwd(), "src", "app", "(auth)", "layout.tsx"),
  "utf8",
);

// 1. The profile card links the forgot-password flow.
assert(
  cardSource.includes('href="/forgot-password"'),
  "profile password card links /forgot-password",
);

// 2. Same escape copy as login (one wording for the flow entry).
assert(
  cardSource.includes("Forgot your password?") &&
    loginSource.includes("Forgot your password?"),
  "profile card and login share the forgot-password copy",
);

// 3. The auth group stays pass-through: no logged-in redirect may bounce
//    profile users away from the reset flow.
assert(
  !authLayoutSource.includes("redirect") && !authLayoutSource.includes("useAuth"),
  "auth layout keeps the reset flow reachable while logged in",
);

// 4. The current-password gate itself stays (the escape adds a route,
//    it never removes the gate).
assert(
  cardSource.includes('name="current_password"') ||
    cardSource.includes('"current_password"') ||
    cardSource.includes("current_password"),
  "profile card still requires the current password",
);

if (failures > 0) {
  console.error(`\n${failures} assertion(s) failed`);
  process.exit(1);
}
console.log("\nAll password-change checks passed.");
