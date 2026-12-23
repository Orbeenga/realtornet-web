/* Shared toast vocabulary (notify sweep): multi-site constants and
   composers pinned verbatim. Single-use constants move exact copy
   (verified by the migration diff, not pinned per-constant); the
   _BARE twins document punctuation drift for a copy ruling.
   Run: pnpm exec tsx src/lib/__tests__/toast-vocabulary.check.ts
*/
import {
  JOIN_REQUEST_SUBMIT_FAILED_TOAST,
  LISTING_APPROVE_FAILED_TOAST,
  LISTING_APPROVED_TO_ADMIN_TOAST,
  LISTING_REJECTED_TOAST,
  LISTING_REJECTED_TOAST_BARE,
  LISTING_SAVED_TOAST,
  LISTING_UNSAVED_TOAST,
  REJECT_LISTING_FAILED_TOAST,
  REJECT_LISTING_FAILED_TOAST_BARE,
  REVIEW_REQUEST_CONFLICT_TOAST,
  REVIEW_SUBMIT_FAILED_TOAST,
  REVIEW_SUBMITTED_TOAST,
  SAVED_LISTINGS_UPDATE_FAILED_TOAST,
  SUBMIT_REVIEW_REQUEST_FAILED_TOAST,
  resolveAgencyDecisionToast,
  resolveReasonRequiredToast,
} from "@/lib/toast-vocabulary";

let failures = 0;
function assert(condition: boolean, message: string) {
  if (!condition) {
    failures += 1;
    console.error(`FAIL: ${message}`);
  } else {
    console.log(`ok: ${message}`);
  }
}

assert(
  REVIEW_SUBMITTED_TOAST === "Review submitted" &&
    REVIEW_SUBMIT_FAILED_TOAST === "Could not submit review",
  "review submit pair shared verbatim across sections",
);
assert(
  LISTING_SAVED_TOAST === "Listing saved" &&
    LISTING_UNSAVED_TOAST === "Removed from saved listings" &&
    SAVED_LISTINGS_UPDATE_FAILED_TOAST === "Could not update saved listings",
  "favorites trio shared verbatim across card and detail",
);
assert(
  LISTING_APPROVED_TO_ADMIN_TOAST === "Listing approved and sent to admin" &&
    LISTING_APPROVE_FAILED_TOAST === "Could not approve listing",
  "approve-to-admin pair shared verbatim across dashboard and manager",
);
assert(
  REVIEW_REQUEST_CONFLICT_TOAST === "Review request already submitted - waiting for the agency to respond.",
  "409 review-request conflict shared verbatim across the three gates",
);
assert(
  SUBMIT_REVIEW_REQUEST_FAILED_TOAST === "Could not submit review request.",
  "review-request fallback shared verbatim across the three gates",
);
assert(
  JOIN_REQUEST_SUBMIT_FAILED_TOAST === "Could not submit your join request. Please try again.",
  "join submit fallback shared verbatim across toast and form sinks",
);
assert(
  REJECT_LISTING_FAILED_TOAST === "Could not reject listing." &&
    REJECT_LISTING_FAILED_TOAST_BARE === "Could not reject listing" &&
    LISTING_REJECTED_TOAST === "Listing rejected." &&
    LISTING_REJECTED_TOAST_BARE === "Listing rejected",
  "reject-listing drift twins preserved exactly pending a copy ruling",
);
assert(
  resolveReasonRequiredToast("rejecting", "this listing") ===
    "Enter a reason before rejecting this listing." &&
    resolveReasonRequiredToast("deactivating", "this user") ===
      "Enter a reason before deactivating this user." &&
    resolveReasonRequiredToast("permanently rejecting", "this listing") ===
      "Enter a reason before permanently rejecting this listing.",
  "reason-required composer covers all five call shapes",
);
assert(
  resolveAgencyDecisionToast("approved", "Email sent.") === "Agency approved. Email sent." &&
    resolveAgencyDecisionToast("approval revoked", "Logged.") === "Agency approval revoked. Logged.",
  "agency-decision composer covers verdict plus status line",
);

if (failures > 0) {
  console.error(`\n${failures} toast-vocabulary check(s) failed.`);
  process.exit(1);
} else {
  console.log("\nAll toast-vocabulary checks passed.");
}
