import { ApiError } from "@/lib/api/client";
import type { components } from "@/types";

export type AccountDeletionBlocker =
  components["schemas"]["AccountDeletionBlockerResponse"];
export type AccountDeletionRequest =
  components["schemas"]["AccountDeletionRequestResponse"];
export type AccountDeletionStatusResponse =
  components["schemas"]["MyAccountDeletionStatusResponse"];
export type AccountDeletionQueueResponse =
  components["schemas"]["AccountDeletionRequestQueueResponse"];

export const ACCOUNT_DELETION_QUEUE_PAGE_SIZE = 20;

export interface AdminAccountDeletionResult {
  detail: string;
  request_id: number;
  user_id: number;
  tombstone_email: string;
  favorites_deleted: number;
  saved_searches_deleted: number;
  verification_codes_deleted: number;
  privacy_acceptances_deleted: number;
  avatar_files_removed: number;
  auth_user_deleted: boolean;
}

export interface BlockerResolutionLink {
  href: string;
  label: string;
}

/* Every backend blocker code gets an actionable route so the UI never turns
   an exact server message into generic "cannot delete account" copy. */
export function blockerResolutionLink(
  blocker: AccountDeletionBlocker,
): BlockerResolutionLink | null {
  switch (blocker.code) {
    case "agency_owner":
      return {
        href: "/account/agency",
        label: "Go to agency dashboard to transfer ownership",
      };
    case "active_membership":
      return {
        href: "/account/join-requests?tab=memberships&sub=active",
        label: "Go to active memberships",
      };
    case "live_listing":
      return {
        href: "/account/listings",
        label: "Manage your listings",
      };
    case "pending_join_request":
      return {
        href: "/account/join-requests?tab=requests&sub=pending",
        label: "Go to pending join requests",
      };
    case "pending_membership_review":
      return {
        href: "/account/join-requests?tab=memberships",
        label: "Go to your memberships",
      };
    case "pending_agency_application":
      return {
        href: "/agencies/apply",
        label: "Go to agency application",
      };
    default:
      return null;
  }
}

/* Surface the backend's own detail verbatim: string details unchanged,
   FastAPI 422 detail arrays reduced to their exact msg strings, and
   object details via their message field. */
export function formatApiErrorDetail(error: unknown, fallback: string): string {
  if (error instanceof ApiError) {
    const detail = error.detail;

    if (typeof detail === "string" && detail.trim() !== "") {
      return detail;
    }

    if (Array.isArray(detail)) {
      const messages = detail
        .map((item) => {
          if (typeof item === "string") return item;
          if (
            item !== null &&
            typeof item === "object" &&
            "msg" in item &&
            typeof (item as { msg?: unknown }).msg === "string"
          ) {
            return (item as { msg: string }).msg;
          }
          return null;
        })
        .filter((message): message is string => Boolean(message));

      if (messages.length > 0) {
        return messages.join(" ");
      }
    }

    if (
      detail !== null &&
      typeof detail === "object" &&
      "message" in detail &&
      typeof (detail as { message?: unknown }).message === "string"
    ) {
      return (detail as { message: string }).message;
    }
  }

  if (error instanceof Error && error.message) {
    return error.message;
  }

  return fallback;
}

/* Self-service POST returns 409 with {message, blockers}; recover the exact
   blocker rows so a race can still switch to the blocker step. */
export function extractAccountDeletionBlockers(
  error: unknown,
): AccountDeletionBlocker[] | null {
  if (!(error instanceof ApiError)) {
    return null;
  }

  const detail = error.detail;
  if (
    detail === null ||
    typeof detail !== "object" ||
    Array.isArray(detail) ||
    !("blockers" in detail)
  ) {
    return null;
  }

  const blockers = (detail as { blockers?: unknown }).blockers;
  if (!Array.isArray(blockers)) {
    return null;
  }

  const parsed: AccountDeletionBlocker[] = [];
  for (const blocker of blockers) {
    if (
      blocker !== null &&
      typeof blocker === "object" &&
      "code" in blocker &&
      typeof (blocker as { code?: unknown }).code === "string" &&
      "message" in blocker &&
      typeof (blocker as { message?: unknown }).message === "string"
    ) {
      const entityId =
        "entity_id" in blocker &&
        (typeof (blocker as { entity_id?: unknown }).entity_id === "number" ||
          (blocker as { entity_id?: unknown }).entity_id === null)
          ? ((blocker as { entity_id?: number | null }).entity_id ?? null)
          : null;
      parsed.push({
        code: (blocker as { code: string }).code,
        message: (blocker as { message: string }).message,
        entity_id: entityId,
      });
    }
  }

  return parsed.length > 0 ? parsed : null;
}
