"use client";

import Link from "next/link";
import { useState } from "react";
import { AgencyAvatar, Badge, Button, Card, CardBody } from "@/components";
import { ConfirmDestructiveDialog } from "@/components/ui/ConfirmDestructiveDialog";
import { PairAmbientText, resolveHistoryReasonText } from "@/features/agencies/components/MembershipHistoryList";
import { useGatedAction } from "@/hooks/useGatedAction";
import { useAuth } from "@/features/auth/AuthContext";
import { normalizeAppRole } from "@/features/auth/navigation";
import {
  useCreateAgencyReviewRequest,
  useLeaveAgencyMembership,
  useMembershipHistory,
  useMyAgencyJoinRequests,
  useMyAgencyMemberships,
} from "@/features/agencies/hooks";
import {
  isVerifiedAgency,
  isAgencyOperative,
  agencyInoperativeReason,
} from "@/features/agencies/lib/verification";
import { getStoredJwtRole } from "@/lib/jwt";
import { ApiError } from "@/lib/api/client";
import { emptyGate1Context } from "@/lib/gate-registry";
import { notify } from "@/lib/toast";
import { REQUEST_SUBMITTED_TOAST } from "@/lib/request-qualifier-vocabulary";
import {
  AGENCY_LEAVE_ACTIVE_LISTINGS_TOAST,
  AGENCY_LEAVE_FAILED_TOAST,
  REVIEW_REQUEST_CONFLICT_TOAST,
  SUBMIT_REVIEW_REQUEST_FAILED_TOAST,
} from "@/lib/toast-vocabulary";
import type { Agency, MyAgencyMembershipResponse } from "@/types";
import {
  getLatestMembershipRecord,
  isReturningMembershipAction,
} from "./membershipHistory";

interface AgencyProfileHeaderProps {
  agency: Agency;
}

export function AgencyProfileHeader({ agency }: AgencyProfileHeaderProps) {
  const { user, loading } = useAuth();
  const [submittedReviewRequest, setSubmittedReviewRequest] = useState(false);
  const role = normalizeAppRole(getStoredJwtRole() ?? user?.user_role);
  const isAgencyApplicantRole = role === "seeker" || role === "agent";
  const requestsQuery = useMyAgencyJoinRequests(
    !loading && Boolean(user) && isAgencyApplicantRole,
  );
  const membershipsQuery = useMyAgencyMemberships(!loading && Boolean(user));
  const historyQuery = useMembershipHistory(!loading && Boolean(user));
  const createReviewRequest = useCreateAgencyReviewRequest();
  const existingRequest = requestsQuery.data
    ?.filter((request) => request.agency_id === agency.agency_id)
    .find((request) => request.status === "approved" || request.status === "pending");
  const matchingMembership = membershipsQuery.data?.find(
    (membership) => membership.agency_id === agency.agency_id,
  );
  const latestHistory = getLatestMembershipRecord(
    historyQuery.data ?? [],
    agency.agency_id,
  );
  // Central reason pipeline (same resolver as the rich tier): machine
  // reasons humanize, legacy machine rows suppress — never raw.
  const latestHistoryReasonText =
    latestHistory != null ? resolveHistoryReasonText(latestHistory, historyQuery.data ?? []) : null;
  const isActiveMember = matchingMembership?.status === "active";
  const isSuspendedMember = matchingMembership?.status === "suspended";
  const isBlockedMember = matchingMembership?.status === "blocked";
  const hasPendingReview =
    Boolean(matchingMembership?.pending_review_request_id) || submittedReviewRequest;
  const isReturningApplicant = isReturningMembershipAction(latestHistory?.action);
  const operative = isAgencyOperative(agency);
  const inoperativeReason = agencyInoperativeReason(agency);
  const shouldResolveAuthenticatedCta =
    Boolean(user) &&
    (requestsQuery.isLoading || membershipsQuery.isLoading || historyQuery.isLoading);

  const leaveMutation = useLeaveAgencyMembership();

  // Registry Profile B (U-052 step 3): reason, then confirm. Preserved
  // behaviors: role_changed redirect (via result-aware onSuccess), 409
  // active-listings mapping (via mapError), hook-owned invalidations.
  const leaveGate = useGatedAction<number>("leave_membership", {
    buildContext: () => emptyGate1Context(user?.user_id ?? null, false),
    invoke: (membershipId, values) =>
      leaveMutation.mutateAsync({ membershipId, reason: values.reason }),
    title: `Leave ${agency.name}`,
    description: `Are you sure you want to leave ${agency.name}? If you have active listings through ${agency.name}, you'll need to transfer or remove them first.`,
    successToast: () => `You have left ${agency.name}.`,
    errorFallback: AGENCY_LEAVE_FAILED_TOAST,
    onSuccess: (_seed, result) => {
      const response = result as MyAgencyMembershipResponse;
      if (response.role_changed && response.new_role === "seeker") {
        window.location.assign("/");
      }
    },
    mapError: (error) => {
      const detail = error instanceof ApiError ? error.detail : null;
      const text = typeof detail === "string" ? detail.toLowerCase() : "";
      if (
        error instanceof ApiError &&
        error.status === 409 &&
        (text.includes("active") || text.includes("listings"))
      ) {
        return AGENCY_LEAVE_ACTIVE_LISTINGS_TOAST;
      }
      return null;
    },
  });

  // Returning-applicant review requests run through the registry
  // (reconsideration_request, Profile C): Gate 1, then message dialog,
  // then POST (item 5 migration, was direct-fire). Message now required
  // per the shared spec (was an optional inline note); same endpoint,
  // no origin linkage (unchanged payload shape).
  const reviewGate = useGatedAction<number>("reconsideration_request", {
    buildContext: (agencyId) => ({
      ...emptyGate1Context(user?.user_id ?? null, true),
      membershipStatus: membershipsQuery.data?.find((m) => m.agency_id === agencyId)?.status ?? null,
      counterpartyName: agency.name,
    }),
    invoke: (agencyId, values) =>
      createReviewRequest.mutateAsync({ agencyId, payload: { message: values.message } }),
    title: "Request to Rejoin",
    successToast: REQUEST_SUBMITTED_TOAST,
    errorFallback: SUBMIT_REVIEW_REQUEST_FAILED_TOAST,
    onSuccess: () => setSubmittedReviewRequest(true),
    mapError: (error) => {
      const detail = error instanceof ApiError ? error.detail : null;
      const text = typeof detail === "string" ? detail.toLowerCase() : "";
      if (
        error instanceof ApiError &&
        error.status === 409 &&
        (text.includes("pending") || text.includes("already"))
      ) {
        return REVIEW_REQUEST_CONFLICT_TOAST;
      }
      return null;
    },
  });

  // Leave is available for every current membership row, regardless of
  // standing or pending-review/application state. A membership already in
  // `left` has nothing left to sever, so the control hides there.
  const leaveControl =
    matchingMembership && matchingMembership.status !== "left" ? (
      <button
        type="button"
        onClick={() => leaveGate.attempt(matchingMembership.membership_id)}
        className="text-sm text-red-600 underline underline-offset-2 hover:text-red-700 dark:text-red-400 dark:hover:text-red-300"
      >
        Leave {agency.name}
      </button>
    ) : null;

  const cta = (() => {
    if (loading || shouldResolveAuthenticatedCta) {
      return null;
    }

    if (!user) {
      return (
        <div className="w-full max-w-sm space-y-2">
          {operative ? (
            <Link
              href={`/agencies/${agency.agency_id}/join`}
              className="inline-flex items-center justify-center rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/80"
            >
              Apply to Join
            </Link>
          ) : (
            <Button
              type="button"
              onClick={() =>
                notify.error(inoperativeReason ?? "Agency is not operative.")
              }
              className="inline-flex items-center justify-center rounded-lg bg-gray-300 px-4 py-2 text-sm font-semibold text-gray-600"
            >
              Apply to Join
            </Button>
          )}
          {!operative && (
            <PairAmbientText text={inoperativeReason ?? undefined} tone="danger" size="sm" />
          )}
        </div>
      );
    }

    if (role === "agency_owner" && user.agency_id === agency.agency_id) {
      return (
        <Link
          href="/account/agency"
          className="inline-flex items-center justify-center rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/80"
        >
          Manage Agency
        </Link>
      );
    }

    if (!isAgencyApplicantRole) {
      return null;
    }

    if (isBlockedMember) {
      return (
        <div className="flex flex-col items-end gap-2">
          <PairAmbientText text={`You cannot apply to ${agency.name}.`} tone="danger" size="sm" />
          {leaveControl}
        </div>
      );
    }

    if (isActiveMember || existingRequest?.status === "approved") {
      return (
        <div className="flex flex-col items-end gap-2">
          <span className="inline-flex items-center justify-center rounded-lg bg-emerald-50 px-4 py-2 text-sm font-semibold text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-200 dark:ring-emerald-900">
            Active Member
          </span>
          {leaveControl}
        </div>
      );
    }

    if (isSuspendedMember) {
      return (
        <div className="flex flex-col items-end gap-2">
          <Badge variant="warning">Suspended</Badge>
          <Link
            href="/account/join-requests?tab=memberships&sub=suspended"
            className="text-sm font-medium text-primary hover:underline"
          >
            Go to My Agencies →
          </Link>
          {leaveControl}
        </div>
      );
    }

    if (hasPendingReview || existingRequest?.status === "pending") {
      return (
        <div className="flex flex-col items-end gap-2">
          <Link
            href="/account/join-requests"
            className="inline-flex items-center justify-center rounded-lg bg-amber-50 px-4 py-2 text-sm font-semibold text-amber-700 ring-1 ring-amber-200 transition-colors hover:bg-amber-100 dark:bg-amber-950/40 dark:text-amber-200 dark:ring-amber-900"
          >
            Rejoin Request Pending
          </Link>
          {leaveControl}
        </div>
      );
    }

    if (isReturningApplicant) {
      return (
        <div className="w-full max-w-sm space-y-2">
          {latestHistoryReasonText ? (
            <p className="rounded-md bg-gray-50 px-3 py-2 text-sm text-gray-600 dark:bg-gray-900 dark:text-gray-300">
              {latestHistoryReasonText}
            </p>
          ) : null}
          <Button
            type="button"
            size="sm"
            loading={createReviewRequest.isPending}
            onClick={() => {
              if (!operative) {
                notify.error(inoperativeReason ?? "Agency is not operative.");
                return;
              }
              reviewGate.attempt(agency.agency_id);
            }}
          >
            Request to Rejoin
          </Button>
          {leaveControl}
          {!operative && (
            <PairAmbientText text={inoperativeReason ?? undefined} tone="danger" size="sm" />
          )}
        </div>
      );
    }

    return (
      <div className="flex flex-col items-end gap-2">
        <Link
          href={`/agencies/${agency.agency_id}/join`}
          className="inline-flex items-center justify-center rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/80"
        >
          Apply to Join
        </Link>
        {leaveControl}
      </div>
    );
  })();

  return (
    <>
      <Card>
        <CardBody className="flex flex-col gap-6 p-6 md:flex-row md:items-start">
          <AgencyAvatar name={agency.name} logoUrl={agency.logo_url} size="xl" />

          <div className="min-w-0 flex-1 space-y-4">
            <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-start">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-3xl font-bold tracking-tight text-heading">
                  {agency.name}
                </h1>
                {isVerifiedAgency(agency) ? (
                  <Badge variant="success">Verified</Badge>
                ) : (
                  <Badge variant="warning">Unverified</Badge>
                )}
              </div>
              {cta}
            </div>

            {agency.description ? (
              <p className="max-w-3xl text-sm leading-6 text-gray-600 dark:text-gray-300">
                {agency.description}
              </p>
            ) : null}

            <div className="grid gap-3 text-sm text-gray-600 dark:text-gray-300 sm:grid-cols-2">
              {agency.email ? (
                <div>
                  <p className="text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">
                    Email
                  </p>
                  <p className="mt-1 font-medium text-gray-900 dark:text-white">
                    {agency.email}
                  </p>
                </div>
              ) : null}
              {agency.phone_number ? (
                <div>
                  <p className="text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">
                    Phone
                  </p>
                  <p className="mt-1 font-medium text-gray-900 dark:text-white">
                    {agency.phone_number}
                  </p>
                </div>
              ) : null}
              {agency.address ? (
                <div>
                  <p className="text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">
                    Address
                  </p>
                  <p className="mt-1 font-medium text-gray-900 dark:text-white">
                    {agency.address}
                  </p>
                </div>
              ) : null}
              {agency.website_url ? (
                <div>
                  <p className="text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">
                    Website
                  </p>
                  <a
                    href={agency.website_url}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-1 inline-block font-medium text-primary hover:underline "
                  >
                    Visit website
                  </a>
                </div>
              ) : null}
            </div>
          </div>
        </CardBody>
      </Card>

      <ConfirmDestructiveDialog {...leaveGate.dialogProps} tokens={{}} />
      <ConfirmDestructiveDialog {...reviewGate.dialogProps} tokens={{}} />
    </>
  );
}
