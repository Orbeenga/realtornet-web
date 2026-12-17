"use client";

import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { useState } from "react";
import { Button, Card, CardBody, LoadingState } from "@/components";
import { ConfirmDestructiveDialog } from "@/components/ui/ConfirmDestructiveDialog";
import {
  useCreateAgencyReviewRequest,
  useMembershipHistory,
  useMyAgencyMemberships,
} from "@/features/agencies/hooks";
import { useGatedAction } from "@/hooks/useGatedAction";
import { emptyGate1Context } from "@/lib/gate-registry";
import {
  formatMembershipDateTime,
  getLatestRevocation,
} from "@/features/agencies/components/membershipHistory";
import { PairAmbientText, resolveHistoryReasonText } from "@/features/agencies/components/MembershipHistoryList";
import { REQUEST_SUBMITTED_TOAST } from "@/lib/request-qualifier-vocabulary";
import {
  REVIEW_REQUEST_CONFLICT_TOAST,
  SUBMIT_REVIEW_REQUEST_FAILED_TOAST,
} from "@/lib/toast-vocabulary";
import { useAuth } from "@/features/auth/AuthContext";
import { ApiError } from "@/lib/api/client";

export function PostRevocationDashboard() {
  const { user } = useAuth();
  const searchParams = useSearchParams();
  const [submittedAgencyIds, setSubmittedAgencyIds] = useState<Set<number>>(
    () => new Set(),
  );
  const historyQuery = useMembershipHistory(Boolean(user));
  const membershipsQuery = useMyAgencyMemberships(Boolean(user));
  const createReviewRequest = useCreateAgencyReviewRequest();
  // Revoked-seeker review requests run through the registry
  // (reconsideration_request, Profile C): Gate 1, then message dialog,
  // then POST (item 5 migration, was direct-fire). Message now required
  // per the shared spec (was an optional inline note); same endpoint,
  // no origin linkage (unchanged payload shape).
  const reviewGate = useGatedAction<number>("reconsideration_request", {
    buildContext: (agencyId) => ({
      ...emptyGate1Context(user?.user_id ?? null, true),
      membershipStatus:
        membershipsQuery.data?.find((m) => m.agency_id === agencyId)?.status ?? null,
    }),
    invoke: (agencyId, values) =>
      createReviewRequest.mutateAsync({ agencyId, payload: { message: values.message } }),
    title: "Request Review",
    successToast: REQUEST_SUBMITTED_TOAST,
    errorFallback: SUBMIT_REVIEW_REQUEST_FAILED_TOAST,
    onSuccess: (agencyId) => setSubmittedAgencyIds((current) => new Set(current).add(agencyId)),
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

  if (user?.user_role !== "seeker") {
    return null;
  }

  if (searchParams.get("membership") !== "revoked") {
    return null;
  }

  if (historyQuery.isLoading) {
    return <LoadingState message="Checking agency membership history..." />;
  }

  const latestRevocation = getLatestRevocation(historyQuery.data ?? []);
  // Central reason pipeline (same resolver as the rich tier): machine
  // reasons humanize, legacy machine rows suppress — never raw.
  const revocationReasonText =
    latestRevocation != null ? resolveHistoryReasonText(latestRevocation, historyQuery.data ?? []) : null;

  if (!latestRevocation || latestRevocation.agency_id == null) {
    return null;
  }

  const agencyId = latestRevocation.agency_id;
  const hasPendingReview = submittedAgencyIds.has(agencyId);
  const canRequestReview =
    !hasPendingReview &&
    !createReviewRequest.isPending;

  return (
    <>
    <Card>
      <CardBody className="space-y-5 p-6">
        <div className="space-y-2">
          <p className="text-sm font-semibold uppercase tracking-wide text-amber-700 dark:text-amber-300">
            Agency membership update
          </p>
          <h2 className="text-2xl font-semibold text-gray-900 dark:text-white">
            Your membership with{" "}
            {latestRevocation.agency_name ?? `Agency #${latestRevocation.agency_id}`}{" "}
            has been revoked.
          </h2>
          <p className="text-sm leading-6 text-gray-600 dark:text-gray-300">
            You are currently browsing as a seeker. This change was recorded on{" "}
            {formatMembershipDateTime(latestRevocation.timestamp)}.
          </p>
        </div>

        {revocationReasonText ? (
          <PairAmbientText text={revocationReasonText} tone="caution" size="sm" />
        ) : null}

        {hasPendingReview ? (
          <PairAmbientText text="Review request already submitted - waiting for agency response." tone="info" size="sm" />
        ) : null}

        <div className="flex flex-wrap gap-3">
          <Link
            href="/agencies"
            className="inline-flex h-10 items-center justify-center rounded-lg bg-secondary px-4 text-sm font-medium text-secondary-foreground transition-colors hover:bg-secondary/80"
          >
            Browse Agencies
          </Link>
          <Button
            type="button"
            loading={createReviewRequest.isPending}
            disabled={!canRequestReview || hasPendingReview}
            onClick={() => reviewGate.attempt(agencyId)}
          >
            Request Review
          </Button>
        </div>
      </CardBody>
    </Card>
    <ConfirmDestructiveDialog {...reviewGate.dialogProps} tokens={{}} />
    </>
  );
}
