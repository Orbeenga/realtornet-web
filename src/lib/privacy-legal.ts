/* Privacy legal constants shared by registration, /privacy, and the
   account-deletion surfaces. The notice version must stay aligned with the
   backend ledger version (app/utils/legal_documents.py); the contact stays
   the Gmail address until an owned domain exists. The retention statement is
   the operator-approved wording from the privacy handoff/runbook — never
   replace it with a generic "some data may be retained" phrase. */

export const PRIVACY_NOTICE_VERSION = "0.1";
export const PRIVACY_CONTACT_EMAIL = "apineorbeenga@gmail.com";

export const ACCOUNT_DELETION_RETENTION_STATEMENT =
  "Reviews, inquiries/replies, notifications, membership/listing/agency decision history, and the privacy acceptance ledger are retained linked to the tombstoned user.";
