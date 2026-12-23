"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm, useWatch } from "react-hook-form";
import { z } from "zod";
import { Button, Card, CardBody, EmptyState, ErrorState, FormError, Input, LoadingState } from "@/components";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ConfirmDestructiveDialog } from "@/components/ui/ConfirmDestructiveDialog";
import { useGatedAction } from "@/hooks/useGatedAction";
import { useAuth } from "@/features/auth/AuthContext";
import { normalizeAppRole } from "@/features/auth/navigation";
import { PairAmbientText, resolveHistoryReasonText } from "@/features/agencies/components/MembershipHistoryList";
import { REQUEST_SUBMITTED_TOAST } from "@/lib/request-qualifier-vocabulary";
import {
  useAgencyProfile,
  useCreateAgencyReviewRequest,
  useCreateAgencyJoinRequest,
  useMembershipHistory,
  useMyAgencyJoinRequests,
  useMyAgencyMemberships,
} from "@/features/agencies/hooks";
import {
  emptyGate1Context,
  extractPendingExists,
  resolveActionSpec,
  resolveStaleViewToast,
  runGate1Checks,
} from "@/lib/gate-registry";
import { ApiError } from "@/lib/api/client";
import { getStoredJwtRole } from "@/lib/jwt";
import { notify } from "@/lib/toast";
import {
  JOIN_REQUEST_SUBMIT_FAILED_TOAST,
  JOIN_REQUEST_SUBMITTED_TOAST,
  REVIEW_REQUEST_CONFLICT_TOAST,
  SUBMIT_REVIEW_REQUEST_FAILED_TOAST,
} from "@/lib/toast-vocabulary";
import {
  getLatestMembershipRecord,
  isReturningMembershipAction,
} from "./membershipHistory";

const joinRequestSchema = z.object({
  full_name: z.string().trim().min(2, "Full name is required"),
  email: z.email("Use a valid email address"),
  phone_number: z.string().trim().min(6, "Phone number is required"),
  cover_note: z.string().trim().min(10, "Add a short cover note"),
  portfolio_details: z.string().trim().optional().or(z.literal("")),
});

type JoinRequestFormValues = z.infer<typeof joinRequestSchema>;

interface AgencyJoinRequestFormProps {
  agencyId: string;
}

export function AgencyJoinRequestForm({ agencyId }: AgencyJoinRequestFormProps) {
  const { user, loading } = useAuth();
  const [reviewRequestSubmitted, setReviewRequestSubmitted] = useState(false);
  const [pendingSubmission, setPendingSubmission] = useState<JoinRequestFormValues | null>(null);
  // Gated ONLY by the mutation resolving (submitJoinRequest): RHF's
  // isSubmitSuccessful flips on validation pass, which fires when the
  // confirm dialog OPENS — rendering success then unmounts the dialog
  // with the form and the request never fires. Never gate on it here.
  const [submitSucceeded, setSubmitSucceeded] = useState(false);
  const role = normalizeAppRole(getStoredJwtRole() ?? user?.user_role);
  const agencyQuery = useAgencyProfile(agencyId);
  const requestsQuery = useMyAgencyJoinRequests(
    Boolean(user) && (role === "seeker" || role === "agent"),
  );
  const historyQuery = useMembershipHistory(Boolean(user));
  const membershipsQuery = useMyAgencyMemberships(Boolean(user));
  const createJoinRequest = useCreateAgencyJoinRequest(agencyId);
  const createReviewRequest = useCreateAgencyReviewRequest();
  const {
    register,
    handleSubmit,
    reset,
    setError,
    control,
    formState: { errors },
  } = useForm<JoinRequestFormValues>({
    resolver: zodResolver(joinRequestSchema),
    defaultValues: {
      full_name: [user?.first_name, user?.last_name].filter(Boolean).join(" "),
      email: user?.email ?? "",
      phone_number: user?.phone_number ?? "",
      cover_note: "",
      portfolio_details: "",
    },
  });
  const watchedFullName = useWatch({ control, name: "full_name" });

  useEffect(() => {
    if (!user) {
      return;
    }

    reset((current) => ({
      ...current,
      full_name:
        current.full_name ||
        [user.first_name, user.last_name].filter(Boolean).join(" "),
      email: current.email || user.email,
      phone_number: current.phone_number || user.phone_number || "",
    }));
  }, [reset, user]);

  const submitJoinRequest = async (values: JoinRequestFormValues) => {
    try {
      const profileDetails = [
        `Full name: ${values.full_name.trim()}`,
        `Email: ${values.email.trim()}`,
        `Phone: ${values.phone_number.trim()}`,
        values.portfolio_details?.trim()
          ? `Portfolio / background: ${values.portfolio_details.trim()}`
          : null,
      ]
        .filter(Boolean)
        .join("\n");

      await createJoinRequest.mutateAsync({
        cover_note: values.cover_note.trim(),
        portfolio_details: profileDetails,
      });
      notify.success(JOIN_REQUEST_SUBMITTED_TOAST);
      setPendingSubmission(null);
      setSubmitSucceeded(true);
    } catch (error) {
      // Stale-view race (created elsewhere after load): the structured
      // signal maps to the action's Gate-1 toast, like every gated
      // create — never the generic failure line.
      const signal = extractPendingExists(error);
      if (signal) {
        notify.error(
          resolveStaleViewToast(
            resolveActionSpec("apply"),
            signal.kind,
            agencyQuery.data?.name ?? "the agency",
            true,
          ) ?? JOIN_REQUEST_SUBMIT_FAILED_TOAST,
        );
        return;
      }
      const message =
        error instanceof ApiError && typeof error.detail === "string"
          ? error.detail
          : JOIN_REQUEST_SUBMIT_FAILED_TOAST;
      setError("root", {
        type: "server",
        message,
      });
    }
  };

  const onSubmit = (values: JoinRequestFormValues) => {
    // Registry Gate-1 (apply): an existing membership row refuses
    // pre-dialog with standing guidance (dialog never opens); unknown
    // standing passes and the server decides.
    const membershipStatus =
      (membershipsQuery.data ?? []).find((m) => String(m.agency_id) === agencyId)?.status ?? null;
    const agencyRequests = (requestsQuery.data ?? []).filter((r) => String(r.agency_id) === agencyId);
    const block = runGate1Checks(resolveActionSpec("apply"), {
      joinRequests: agencyRequests,
      invitations: [],
      reviewRequests: [],
      viewerUserId: user?.user_id ?? null,
      viewerIsApplicant: true,
      counterpartyName: agencyQuery.data?.name ?? "the agency",
      includeCooldownCheck: false,
      membershipStatus,
      actorRole: user?.user_role ?? null,
    });
    if (block !== null) {
      notify.error(block);
      return;
    }
    setPendingSubmission(values);
  };

  // Returning-applicant review requests run through the registry
  // (reconsideration_request, Profile C): Gate 1, then message dialog,
  // then POST (item 5 migration, was direct-fire). Mirrors the agency
  // header surface: message required per the shared spec (was an
  // optional inline note); same endpoint, no origin linkage.
  const reviewGate = useGatedAction<number>("reconsideration_request", {
    buildContext: (agencyId) => ({
      ...emptyGate1Context(user?.user_id ?? null, true),
      membershipStatus:
        membershipsQuery.data?.find((m) => m.agency_id === agencyId)?.status ?? null,
      counterpartyName: agencyQuery.data?.name ?? "the agency",
    }),
    invoke: (agencyId, values) =>
      createReviewRequest.mutateAsync({ agencyId, payload: { message: values.message } }),
    title: "Request to Rejoin",
    successToast: REQUEST_SUBMITTED_TOAST,
    errorFallback: SUBMIT_REVIEW_REQUEST_FAILED_TOAST,
    onSuccess: () => setReviewRequestSubmitted(true),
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

  if (
    loading ||
    agencyQuery.isLoading ||
    requestsQuery.isLoading ||
    historyQuery.isLoading ||
    membershipsQuery.isLoading
  ) {
    return <LoadingState />;
  }

  if (!user || !role) {
    return (
      <Card>
        <CardBody className="space-y-4 p-8">
          <h1 className="text-2xl font-semibold text-gray-900 dark:text-white">
            Sign in to request access
          </h1>
          <p className="text-sm leading-6 text-gray-600 dark:text-gray-300">
            Agent join requests are available to signed-in seekers and agents.
          </p>
          <Link
            href="/login"
            className="inline-flex items-center justify-center rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/80"
          >
            Sign in
          </Link>
        </CardBody>
      </Card>
    );
  }

  if (role !== "seeker" && role !== "agent") {
    return (
      <EmptyState
        title="Join requests are for seekers and agents"
        description="Use a seeker or agent account to request to join an agency."
      />
    );
  }

  if (agencyQuery.isError || !agencyQuery.data) {
    return (
      <ErrorState
        title="Could not load agency"
        message="There was a problem loading the agency profile before submitting your request."
        onRetry={() => {
          void agencyQuery.refetch();
        }}
      />
    );
  }

  const existingRequest = requestsQuery.data
    ?.filter((request) => String(request.agency_id) === agencyId)
    .find((request) => request.status === "approved" || request.status === "pending");
  const latestHistory = getLatestMembershipRecord(historyQuery.data ?? [], agencyId);
  // Central reason pipeline (same resolver as the rich tier): machine
  // reasons humanize, legacy machine rows suppress — never raw.
  const latestHistoryReasonText =
    latestHistory != null ? resolveHistoryReasonText(latestHistory, historyQuery.data ?? []) : null;
  const isReturningApplicant = isReturningMembershipAction(latestHistory?.action);

  if (reviewRequestSubmitted) {
    return (
      <Card>
        <CardBody className="space-y-5 p-8">
          <h1 className="text-2xl font-semibold text-gray-900 dark:text-white">
            Review request submitted
          </h1>
          <p className="text-sm leading-6 text-gray-600 dark:text-gray-300">
            Review request submitted - waiting for {agencyQuery.data.name} to respond.
          </p>
          <Link
            href="/account/join-requests"
            className="inline-flex items-center justify-center rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/80"
          >
            View My Agencies
          </Link>
        </CardBody>
      </Card>
    );
  }

  if (existingRequest?.status === "approved") {
    return (
      <Card>
        <CardBody className="space-y-5 p-8">
          <h1 className="text-2xl font-semibold text-gray-900 dark:text-white">
            You have already joined {agencyQuery.data.name}
          </h1>
          <p className="text-sm leading-6 text-gray-600 dark:text-gray-300">
            {agencyQuery.data.name} is already listed in My Agencies, so a new join
            request is not needed.
          </p>
          <div className="flex flex-wrap gap-3">
            <Link
              href="/account/join-requests"
              className="inline-flex items-center justify-center rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/80"
            >
              View My Agencies
            </Link>
            <Link
              href={`/agencies/${agencyId}`}
              className="inline-flex h-10 items-center justify-center rounded-lg bg-secondary px-4 text-sm font-medium text-secondary-foreground transition-colors hover:bg-secondary/80"
            >
              Back to {agencyQuery.data.name}
            </Link>
          </div>
        </CardBody>
      </Card>
    );
  }

  if (existingRequest?.status === "pending") {
    return (
      <Card>
        <CardBody className="space-y-5 p-8">
          <h1 className="text-2xl font-semibold text-gray-900 dark:text-white">
            Your request is pending
          </h1>
          <p className="text-sm leading-6 text-gray-600 dark:text-gray-300">
            {agencyQuery.data.name} already has your join request. Track the
            status from My Agencies instead of submitting another request.
          </p>
          <div className="flex flex-wrap gap-3">
            <Link
              href="/account/join-requests"
              className="inline-flex items-center justify-center rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/80"
            >
              View My Agencies
            </Link>
            <Link
              href={`/agencies/${agencyId}`}
              className="inline-flex h-10 items-center justify-center rounded-lg bg-secondary px-4 text-sm font-medium text-secondary-foreground transition-colors hover:bg-secondary/80"
            >
              Back to {agencyQuery.data.name}
            </Link>
          </div>
        </CardBody>
      </Card>
    );
  }

  if (isReturningApplicant) {
    return (
      <>
        <Card>
          <CardBody className="space-y-5 p-8">
            <div>
              <p className="text-sm font-semibold uppercase tracking-wide text-amber-700 dark:text-amber-300">
                Returning applicant
              </p>
              <h1 className="mt-2 text-2xl font-semibold text-gray-900 dark:text-white">
                Request to rejoin {agencyQuery.data.name}
              </h1>
            </div>
            {latestHistoryReasonText ? (
              <PairAmbientText text={latestHistoryReasonText} tone="caution" size="sm" />
            ) : null}
            <div className="flex flex-wrap gap-3">
              <Button
                type="button"
                loading={createReviewRequest.isPending}
                onClick={() => reviewGate.attempt(agencyQuery.data.agency_id)}
              >
                Request to Rejoin
              </Button>
              <Link
                href={`/agencies/${agencyId}`}
                className="inline-flex h-10 items-center justify-center rounded-lg bg-secondary px-4 text-sm font-medium text-secondary-foreground transition-colors hover:bg-secondary/80"
              >
                Back to {agencyQuery.data.name}
              </Link>
            </div>
          </CardBody>
        </Card>
        <ConfirmDestructiveDialog {...reviewGate.dialogProps} tokens={{}} />
      </>
    );
  }

  if (submitSucceeded) {
    return (
      <Card>
        <CardBody className="space-y-5 p-8">
          <h1 className="text-2xl font-semibold text-gray-900 dark:text-white">
            Request submitted
          </h1>
          <p className="text-sm leading-6 text-gray-600 dark:text-gray-300">
            Your request to join {agencyQuery.data.name} has been sent for review.
            You can track it from My Agencies.
          </p>
          <Link
            href="/account/join-requests"
            className="inline-flex items-center justify-center rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/80"
          >
            View My Agencies
          </Link>
        </CardBody>
      </Card>
    );
  }

  return (
    <>
    <Card>
      <CardBody className="space-y-6 p-6">
        <div>
          <p className="text-sm font-semibold uppercase tracking-wide text-primary ">
            {agencyQuery.data.name}
          </p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight text-gray-900 dark:text-white">
            Request to Join as Agent
          </h1>
        </div>

        <form className="space-y-5" onSubmit={(event) => void handleSubmit(onSubmit)(event)}>
          <div className="grid gap-5 md:grid-cols-2">
            <Input
              label="Full name"
              placeholder="Your full name"
              error={errors.full_name?.message}
              {...register("full_name")}
            />
            <Input
              label="Email"
              type="email"
              placeholder="you@example.com"
              error={errors.email?.message}
              {...register("email")}
            />
            <Input
              label="Phone number"
              placeholder="+234..."
              error={errors.phone_number?.message}
              {...register("phone_number")}
            />
            <div className="rounded-lg bg-gray-50 p-3 text-sm text-gray-500 dark:bg-gray-950/40 dark:text-gray-400">
              <p className="font-medium text-gray-900 dark:text-white">
                Request summary
              </p>
              <p className="mt-1">
                {watchedFullName || "Your name"} will be sent to {agencyQuery.data.name}{" "}
                with your contact details.
              </p>
            </div>
          </div>

          <div className="space-y-2">
            <label htmlFor="cover-note" className="text-sm font-medium text-gray-700 dark:text-gray-300">
              Cover note
            </label>
            <textarea
              id="cover-note"
              rows={6}
              className="min-h-36 w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-xs outline-none transition-[color,box-shadow] focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
              placeholder={`Tell ${agencyQuery.data.name} why you want to join their roster.`}
              {...register("cover_note")}
            />
            <FormError error={errors.cover_note?.message} />
          </div>

          <div className="space-y-2">
            <label htmlFor="portfolio-details" className="text-sm font-medium text-gray-700 dark:text-gray-300">
              Portfolio / background
            </label>
            <textarea
              id="portfolio-details"
              rows={5}
              className="min-h-32 w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-xs outline-none transition-[color,box-shadow] focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
              placeholder={`Share your experience, coverage areas, specialties, or links ${agencyQuery.data.name} should review.`}
              {...register("portfolio_details")}
            />
            <FormError error={errors.portfolio_details?.message} />
          </div>

          <FormError error={errors.root?.message} size="sm" />

          <div className="flex flex-wrap gap-3">
            <Button type="submit" loading={createJoinRequest.isPending}>
              Submit request
            </Button>
            <Link
              href={`/agencies/${agencyId}`}
              className="inline-flex h-10 items-center justify-center rounded-lg bg-secondary px-4 text-sm font-medium text-secondary-foreground transition-colors hover:bg-secondary/80"
            >
              Cancel
            </Link>
          </div>
        </form>
      </CardBody>
    </Card>
    <Dialog
      open={Boolean(pendingSubmission)}
      onOpenChange={(open) => {
        if (!open) setPendingSubmission(null);
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Are you sure you&apos;re ready to submit?</DialogTitle>
          <DialogDescription>
            Proceed sends this join request to {agencyQuery.data.name}. Return to editing keeps your current application open.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button type="button" variant="secondary" onClick={() => setPendingSubmission(null)}>
            Return to editing
          </Button>
          <Button
            type="button"
            loading={createJoinRequest.isPending}
            onClick={() => pendingSubmission && void submitJoinRequest(pendingSubmission)}
          >
            Proceed
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    </>
  );
}
