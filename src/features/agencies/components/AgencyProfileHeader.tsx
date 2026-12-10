"use client";

import Link from "next/link";
import { useState } from "react";
import { Badge, Button, Card, CardBody } from "@/components";
import { ConfirmDestructiveDialog } from "@/components/ui/ConfirmDestructiveDialog";
import { PairAmbientText } from "@/features/agencies/components/MembershipHistoryList";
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
import { isVerifiedAgency } from "@/features/agencies/lib/verification";
import { getStoredJwtRole } from "@/lib/jwt";
import { ApiError } from "@/lib/api/client";
import { emptyGate1Context } from "@/lib/gate-registry";
import type { Agency, MyAgencyMembershipResponse } from "@/types";
import {
  getLatestMembershipRecord,
  isReturningMembershipAction,
} from "./membershipHistory";

interface AgencyProfileHeaderProps {
  agency: Agency;
}

function getInitials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

export function AgencyProfileHeader({ agency }: AgencyProfileHeaderProps) {
  const initials = getInitials(agency.name);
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
  const isActiveMember = matchingMembership?.status === "active";
  const isBlockedMember = matchingMembership?.status === "blocked";
  const hasPendingReview =
    Boolean(matchingMembership?.pending_review_request_id) || submittedReviewRequest;
  const isReturningApplicant = isReturningMembershipAction(latestHistory?.action);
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
    title: "Leave this agency",
    description:
      "Are you sure you want to leave this agency? If you have active listings through this agency, you'll need to transfer or remove them first.",
    successToast: "You have left the agency.",
    errorFallback: "Could not leave this agency.",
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
        return "Cannot leave agency while you have active listings.";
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
    successToast: "Your request has been submitted.",
    errorFallback: "Could not submit review request.",
    onSuccess: () => setSubmittedReviewRequest(true),
    mapError: (error) => {
      const detail = error instanceof ApiError ? error.detail : null;
      const text = typeof detail === "string" ? detail.toLowerCase() : "";
      if (
        error instanceof ApiError &&
        error.status === 409 &&
        (text.includes("pending") || text.includes("already"))
      ) {
        return "Review request already submitted - waiting for agency response.";
      }
      return null;
    },
  });

  const cta = (() => {
    if (loading || shouldResolveAuthenticatedCta) {
      return null;
    }

    if (!user) {
      return (
        <Link
          href={`/agencies/${agency.agency_id}/join`}
          className="inline-flex items-center justify-center rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/80"
        >
          Apply to Join
        </Link>
      );
    }

    if (role === "agency_owner" && user.agency_id === agency.agency_id) {
      return (
        <Link
          href="/account/agency"
          className="inline-flex items-center justify-center rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/80"
        >
          Manage My Agency
        </Link>
      );
    }

    if (!isAgencyApplicantRole) {
      return null;
    }

    if (isBlockedMember) {
      return (
        <PairAmbientText text="You cannot apply to this agency." tone="danger" size="sm" />
      );
    }

    if (isActiveMember || existingRequest?.status === "approved") {
      return (
        <div className="flex flex-col items-end gap-2">
          <span className="inline-flex items-center justify-center rounded-lg bg-emerald-50 px-4 py-2 text-sm font-semibold text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-200 dark:ring-emerald-900">
            Active Member
          </span>
          <button
            type="button"
            onClick={() => {
              if (matchingMembership) leaveGate.attempt(matchingMembership.membership_id);
            }}
            className="text-sm text-red-600 underline underline-offset-2 hover:text-red-700 dark:text-red-400 dark:hover:text-red-300"
          >
            Leave this agency
          </button>
        </div>
      );
    }

    if (hasPendingReview || existingRequest?.status === "pending") {
      return (
        <Link
          href="/account/join-requests"
          className="inline-flex items-center justify-center rounded-lg bg-amber-50 px-4 py-2 text-sm font-semibold text-amber-700 ring-1 ring-amber-200 transition-colors hover:bg-amber-100 dark:bg-amber-950/40 dark:text-amber-200 dark:ring-amber-900"
        >
          Rejoin Request Pending
        </Link>
      );
    }

    if (isReturningApplicant) {
      return (
        <div className="w-full max-w-sm space-y-2">
          {latestHistory?.reason ? (
            <p className="rounded-md bg-gray-50 px-3 py-2 text-sm text-gray-600 dark:bg-gray-900 dark:text-gray-300">
              {latestHistory.reason}
            </p>
          ) : null}
          <Button
            type="button"
            size="sm"
            loading={createReviewRequest.isPending}
            onClick={() => reviewGate.attempt(agency.agency_id)}
          >
            Request to Rejoin
          </Button>
        </div>
      );
    }

    return (
      <Link
        href={`/agencies/${agency.agency_id}/join`}
        className="inline-flex items-center justify-center rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/80"
      >
        Apply to Join
      </Link>
    );
  })();

  return (
    <>
      <Card>
        <CardBody className="flex flex-col gap-6 p-6 md:flex-row md:items-start">
          <div className="flex h-20 w-20 items-center justify-center overflow-hidden rounded-2xl bg-muted text-2xl font-semibold text-muted-foreground">
            {agency.logo_url ? (
              <>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={agency.logo_url}
                  alt={agency.name}
                  className="h-full w-full object-cover"
                />
              </>
            ) : (
              initials
            )}
          </div>

          <div className="min-w-0 flex-1 space-y-4">
            <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-start">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-3xl font-bold tracking-tight text-gray-900 dark:text-white">
                  {agency.name}
                </h1>
                {isVerifiedAgency(agency) ? <Badge variant="success">Verified</Badge> : null}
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
