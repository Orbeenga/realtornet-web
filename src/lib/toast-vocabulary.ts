/* Shared toast vocabulary (notify sweep): every inline
   notify.success/error literal outside the member-decision area
   lives here — single-use constants (exact copy) plus multi-site
   shared constants and composers. Member-decision toasts stay in
   request-qualifier-vocabulary (done area, not relitigated).
   Punctuation drift is preserved exactly (see _BARE suffixes) and
   reported for a copy ruling — never silently unified. */

// --- Account / profile ---
export const PROFILE_UPDATED_TOAST = "Profile updated";
export const PROFILE_UPDATE_FAILED_TOAST = "Could not update profile";
export const VERIFICATION_RESEND_FAILED_TOAST = "Could not resend the code.";
export const PASSWORD_CHANGED_TOAST = "Password changed";

// --- Saved searches ---
export const SAVED_SEARCH_RUN_FAILED_TOAST = "Could not run saved search";
export const SAVED_SEARCH_DELETED_TOAST = "Saved search deleted";
export const SAVED_SEARCH_DELETE_FAILED_TOAST = "Could not delete saved search";
export const SEARCH_CRITERIA_OBJECT_TOAST = "Search criteria must be a JSON object";
export const SEARCH_CRITERIA_JSON_TOAST = "Search criteria must be valid JSON";
export const SAVED_SEARCH_UPDATED_TOAST = "Saved search updated";
export const SAVED_SEARCH_UPDATE_FAILED_TOAST = "Could not update saved search";
export const FILTERS_REQUIRED_TOAST = "Apply at least one filter before saving a search";
export const SEARCH_SAVED_TOAST = "Search saved";
export const SEARCH_SAVE_FAILED_TOAST = "Could not save search";

// --- Admin: users ---
export const USER_DEACTIVATED_TOAST = "User deactivated";
export const USER_DEACTIVATE_FAILED_TOAST = "Could not deactivate user";
export const USER_REACTIVATED_TOAST = "User reactivated";
export const USER_REACTIVATE_FAILED_TOAST = "Could not reactivate user";

// --- Privacy: account deletion ---
export const ACCOUNT_DELETION_REQUESTED_TOAST =
  "Account deletion request submitted";
export const ACCOUNT_DELETION_REQUEST_FAILED_TOAST =
  "Could not submit account deletion request";
export const ADMIN_DELETION_REQUEST_LOGGED_TOAST =
  "Account deletion request logged";
export const ADMIN_DELETION_REQUEST_LOG_FAILED_TOAST =
  "Could not log account deletion request";
export const ADMIN_ACCOUNT_DELETED_TOAST = "Account deleted";
export const ADMIN_ACCOUNT_DELETION_FAILED_TOAST = "Could not delete account";

// --- Admin: agencies ---
export const AGENCY_APPROVE_FAILED_TOAST = "Could not approve agency";
export const AGENCY_REJECT_FAILED_TOAST = "Could not reject agency";
export const AGENCY_REVOKE_FAILED_TOAST = "Could not revoke agency approval";
export const AGENCY_SUSPEND_FAILED_TOAST = "Could not suspend agency";
export const AGENCY_VERIFIED_TOAST = "Agency verified.";
export const AGENCY_VERIFY_FAILED_TOAST = "Could not verify agency";
export const AGENCY_ACTION_NEEDED_TOAST = "Verification marked as action needed.";
export const AGENCY_ACTION_NEEDED_FAILED_TOAST =
  "Could not mark verification as action needed";

// --- Agency apply / join ---
export const JOIN_REQUEST_SUBMITTED_TOAST = "Join request submitted";
export const AGENCY_APPLICATION_SUBMITTED_TOAST =
  "Application submitted for review.";
export const JOIN_REQUEST_SUBMIT_FAILED_TOAST =
  "Could not submit your join request. Please try again.";
export const SUBMIT_REVIEW_REQUEST_FAILED_TOAST = "Could not submit review request.";
export const REVIEW_REQUEST_CONFLICT_TOAST =
  "Review request already submitted - waiting for the agency to respond.";
export const AGENCY_LEAVE_FAILED_TOAST = "Could not leave the agency.";
export const AGENCY_LEAVE_ACTIVE_LISTINGS_TOAST =
  "Cannot leave the agency while you have active listings.";

// --- Agency dashboard ---
export const LISTING_REJECTED_TOAST = "Listing rejected.";
export const REJECT_LISTING_FAILED_TOAST = "Could not reject listing.";
export const LISTING_APPROVED_TO_ADMIN_TOAST = "Listing approved and sent to admin";
export const LISTING_APPROVE_FAILED_TOAST = "Could not approve listing";
export const LISTING_RECALLED_TOAST = "Listing recalled from admin review.";
export const LISTING_RECALL_FAILED_TOAST = "Could not recall listing.";
export const OWNERSHIP_TRANSFERRED_TOAST =
  "Ownership transferred successfully. The new role will take effect shortly.";
export const OWNERSHIP_TRANSFER_FAILED_TOAST = "Could not transfer ownership.";
export const AGENCY_PROFILE_UPDATED_TOAST = "Agency profile updated";
export const AGENCY_PROFILE_UPDATE_FAILED_TOAST = "Could not update agency profile.";
export const VERIFICATION_REQUESTED_TOAST =
  "Verification requested. An admin will review your agency.";
export const VERIFICATION_REQUEST_FAILED_TOAST =
  "Could not request verification. Please try again.";

// --- Inquiries ---
export const INQUIRY_SENT_TOAST = "Your inquiry has been sent. The agent will be in touch.";

// --- Admin: properties ---
export const LISTING_PUBLISHED_TOAST = "Listing approved and published.";
export const LISTING_VERIFY_FAILED_TOAST = "Could not verify listing.";
export const LISTING_REJECTED_TO_AGENT_TOAST = "Listing rejected and returned to agent.";
export const LISTING_REVOKED_TOAST = "Listing revoked.";
export const LISTING_REVOKE_FAILED_TOAST = "Could not revoke listing.";
export const LISTING_REINSTATED_TOAST = "Listing reinstated to admin review.";
export const LISTING_REINSTATE_FAILED_TOAST = "Could not reinstate listing.";
export const LISTING_PERMANENTLY_REJECTED_TOAST = "Listing permanently rejected.";
export const LISTING_PERMANENT_REJECT_FAILED_TOAST = "Could not permanently reject listing.";

// --- Agent listings manager ---
export const LISTING_DELETED_TOAST = "Listing deleted";
export const LISTING_DELETE_FAILED_TOAST = "Could not delete listing";
export const AGENT_REJECT_REASON_REQUIRED_TOAST = "A reason is required to reject a listing.";
export const LISTING_REJECTED_TOAST_BARE = "Listing rejected";
export const REJECT_LISTING_FAILED_TOAST_BARE = "Could not reject listing";
export const INSTRUCTION_SENT_TOAST = "Instruction sent to agent";
export const INSTRUCTION_SEND_FAILED_TOAST = "Could not send instruction";
export const LISTING_SUBMITTED_FOR_REVIEW_TOAST = "Listing submitted for agency review";
export const LISTING_SUBMIT_FOR_REVIEW_FAILED_TOAST = "Could not submit listing for review";
export const LISTING_SUBMITTED_TO_ADMIN_TOAST = "Listing submitted to admin";
export const LISTING_SUBMIT_TO_ADMIN_FAILED_TOAST = "Could not submit listing to admin";
export const LISTING_WITHDRAWN_TOAST = "Listing withdrawn to draft";
export const LISTING_WITHDRAW_FAILED_TOAST = "Could not withdraw listing";
export const LISTING_RESUBMITTED_TOAST = "Listing resubmitted";
export const LISTING_RESUBMIT_FAILED_TOAST = "Could not resubmit listing";
export const LISTING_RECALLED_TO_AGENCY_TOAST = "Listing recalled to agency review";
export const LISTING_RECALL_TO_AGENCY_FAILED_TOAST = "Could not recall listing";

// --- Amenities / create / edit ---
export const AMENITIES_UPDATE_FAILED_TOAST = "Could not update amenities";
export const LISTING_CREATED_TOAST = "Listing created. Add photos below to complete the listing.";
export const LISTING_UPDATED_TOAST = "Listing updated";

// --- Favorites ---
export const LISTING_SAVED_TOAST = "Listing saved";
export const LISTING_UNSAVED_TOAST = "Removed from saved listings";
export const SAVED_LISTINGS_UPDATE_FAILED_TOAST = "Could not update saved listings";

// --- Images ---
export const IMAGE_UPLOAD_FAILED_TOAST = "Could not upload image";
export const IMAGE_FILES_REQUIRED_TOAST = "Select valid image files to upload";
export const IMAGE_UPLOADED_TOAST = "Image uploaded";
export const IMAGES_UPLOADED_TOAST = "Images uploaded";
export const IMAGE_DELETED_TOAST = "Image deleted";
export const IMAGE_DELETE_FAILED_TOAST = "Could not delete image";
export const PRIMARY_IMAGE_UPDATED_TOAST = "Primary image updated";
export const PRIMARY_IMAGE_FAILED_TOAST = "Could not set primary image";
export const IMAGE_ORDER_UPDATED_TOAST = "Image order updated";
export const IMAGE_REORDER_FAILED_TOAST = "Could not reorder images";

// --- Reviews ---
export const REVIEW_SUBMITTED_TOAST = "Review submitted";
export const REVIEW_SUBMIT_FAILED_TOAST = "Could not submit review";
export const REVIEW_UPDATED_TOAST = "Review updated";
export const REVIEW_UPDATE_FAILED_TOAST = "Could not update review";
export const REVIEW_DELETED_TOAST = "Review deleted";
export const REVIEW_DELETE_FAILED_TOAST = "Could not delete review";

// --- Composers ---
export function resolveReasonRequiredToast(action: string, object: string): string {
  return `Enter a reason before ${action} ${object}.`;
}

export function resolveAgencyDecisionToast(verdict: string, statusLine: string): string {
  return `Agency ${verdict}. ${statusLine}`;
}
