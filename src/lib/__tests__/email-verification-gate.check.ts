/**
 * Email-verification gate predicate check: the shared 403 detail and its
 * narrow predicate (status plus exact detail match only). Guards the
 * global mutation toast against over-firing on unrelated 403s.
 *
 * Run: pnpm exec tsx src/lib/__tests__/email-verification-gate.check.ts
 */
import {
  ApiError,
  EMAIL_VERIFICATION_REQUIRED_MESSAGE,
  isEmailVerificationRequiredError,
} from "../api/client";

let failures = 0;

function assert(condition: boolean, message: string) {
  if (!condition) {
    failures++;
    console.error(`FAIL: ${message}`);
  } else {
    console.log(`ok: ${message}`);
  }
}

assert(
  EMAIL_VERIFICATION_REQUIRED_MESSAGE === "Verify your email address to continue.",
  "gate detail pins the backend 403 copy verbatim",
);
assert(
  isEmailVerificationRequiredError(new ApiError(403, "Verify your email address to continue.")) === true &&
    isEmailVerificationRequiredError(new ApiError(401, "Verify your email address to continue.")) === false &&
    isEmailVerificationRequiredError(new ApiError(403, "Something else.")) === false &&
    isEmailVerificationRequiredError(new ApiError(403, { detail: "x" })) === false &&
    isEmailVerificationRequiredError(new Error("nope")) === false &&
    isEmailVerificationRequiredError(null) === false &&
    isEmailVerificationRequiredError(undefined) === false,
  "predicate matches 403 plus exact detail only",
);

if (failures > 0) {
  console.error(`${failures} email-verification-gate check(s) failed.`);
  process.exit(1);
} else {
  console.log("All email-verification-gate checks passed.");
}
