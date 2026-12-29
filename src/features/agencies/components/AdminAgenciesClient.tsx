"use client";

import { useState } from "react";
import {
  Badge,
  Button,
  ButtonLink,
  Card,
  CardBody,
  EmptyState,
  ErrorState,
  LoadingState,
} from "@/components";
import { ConfirmDestructiveDialog } from "@/components/ui/ConfirmDestructiveDialog";
import {
  useAdminAgencies,
  useAdminVerificationQueue,
  useApproveAgencyApplication,
  useMarkAgencyVerificationActionNeeded,
  useRejectAgencyApplication,
  useRevokeAgencyApproval,
  useSuspendAgency,
  useVerifyAgency,
} from "@/features/agencies/hooks";
import { useAdminRoleGate } from "@/hooks/useAdminRoleGate";
import { useGatedAction } from "@/hooks/useGatedAction";
import { PairAmbientText } from "@/features/agencies/components/MembershipHistoryList";
import { emptyGate1Context } from "@/lib/gate-registry";
import {
  AGENCY_ACTION_NEEDED_FAILED_TOAST,
  AGENCY_ACTION_NEEDED_TOAST,
  AGENCY_APPROVE_FAILED_TOAST,
  AGENCY_REJECT_FAILED_TOAST,
  AGENCY_REVOKE_FAILED_TOAST,
  AGENCY_SUSPEND_FAILED_TOAST,
  AGENCY_VERIFIED_TOAST,
  AGENCY_VERIFY_FAILED_TOAST,
  resolveAgencyDecisionToast,
} from "@/lib/toast-vocabulary";
import type { AdminAgencyVerificationQueueItem, Agency, AgencyStatus } from "@/types";
import { formatMembershipDateTime } from "@/lib/membership-dates";

type AdminAgencyTab = AgencyStatus | "revocation" | "verification";

interface AdminAgencyDecisionSeed {
  agencyId: number;
  name: string;
}

const ADMIN_AGENCY_TABS: Array<{ value: AdminAgencyTab; label: string }> = [
  ...Object.entries({
    pending: "Pending",
    approved: "Approved",
    rejected: "Rejected",
    suspended: "Suspended",
  } satisfies Record<AgencyStatus, string>).map(([value, label]) => ({
    value: value as AgencyStatus,
    label,
  })),
  { value: "revocation", label: "Revocation review" },
  { value: "verification", label: "Verification queue" },
];

function formatDateTime(value?: string | null) {
  if (!value) {
    return "Not recorded";
  }

  return formatMembershipDateTime(value);
}

function getStatusBadgeVariant(status: AgencyStatus) {
  if (status === "approved") {
    return "success" as const;
  }

  if (status === "pending") {
    return "warning" as const;
  }

  return "danger" as const;
}

function getStatusLabel(status: AgencyStatus) {
  return ADMIN_AGENCY_TABS.find((tab) => tab.value === status)?.label ?? status;
}

function isRevocationReviewAgency(agency: Agency) {
  return agency.status === "pending" && Boolean(agency.status_reason?.trim());
}

function getDecisionEmailStatus(agency: Agency) {
  const emailStatus = (agency as Record<string, unknown>).email_status;

  if (emailStatus === "sent") {
    return "Confirmation email sent.";
  }

  if (emailStatus === "failed") {
    return "Decision saved - email delivery needs retry.";
  }

  return "Decision saved. Confirmation email delivery has started.";
}

function getInternalDecisionStatus(action: string) {
  return `${action} saved. The agency owner can see this status and reason in their dashboard.`;
}

export function AdminAgenciesClient() {
  const gate = useAdminRoleGate();
  const pendingAgenciesQuery = useAdminAgencies("pending", gate.isAllowed);
  const approvedAgenciesQuery = useAdminAgencies("approved", gate.isAllowed);
  const rejectedAgenciesQuery = useAdminAgencies("rejected", gate.isAllowed);
  const suspendedAgenciesQuery = useAdminAgencies("suspended", gate.isAllowed);
  const verificationQueueQuery = useAdminVerificationQueue(gate.isAllowed);
  const approveAgency = useApproveAgencyApplication();
  const rejectAgency = useRejectAgencyApplication();
  const revokeAgency = useRevokeAgencyApproval();
  const suspendAgency = useSuspendAgency();
  const verifyAgency = useVerifyAgency();
  const markActionNeeded = useMarkAgencyVerificationActionNeeded();
  const [emailStatusMessages, setEmailStatusMessages] = useState<Record<number, string>>({});
  const [activeTab, setActiveTab] = useState<AdminAgencyTab>("pending");

  // Admin decisions run through the shared gate registry SSOT (U-052):
  // all reason/note/date entry lives in the click-to-open dialog, never
  // inline on the card. Backend details surface verbatim via the runner.
  const approveGate = useGatedAction<AdminAgencyDecisionSeed>("admin_approve_agency", {
    buildContext: () => emptyGate1Context(),
    invoke: (seed, values) =>
      approveAgency.mutateAsync({
        agencyId: seed.agencyId,
        payload: { reason: values.note.trim() || "Approved by admin." },
      }),
    title: "Approve agency",
    successToast: (_seed, result) =>
      resolveAgencyDecisionToast("approved", getDecisionEmailStatus(result as Agency)),
    errorFallback: AGENCY_APPROVE_FAILED_TOAST,
    onSuccess: (seed, result) => {
      const emailStatus = getDecisionEmailStatus(result as Agency);
      setEmailStatusMessages((current) => ({ ...current, [seed.agencyId]: emailStatus }));
      setActiveTab("approved");
    },
  });
  const rejectGate = useGatedAction<AdminAgencyDecisionSeed>("admin_reject_agency", {
    buildContext: () => emptyGate1Context(),
    invoke: (seed, values) =>
      rejectAgency.mutateAsync({
        agencyId: seed.agencyId,
        payload: { reason: values.reason },
      }),
    title: "Reject agency application",
    successToast: (_seed, result) =>
      resolveAgencyDecisionToast("rejected", getDecisionEmailStatus(result as Agency)),
    errorFallback: AGENCY_REJECT_FAILED_TOAST,
    onSuccess: (seed, result) => {
      const emailStatus = getDecisionEmailStatus(result as Agency);
      setEmailStatusMessages((current) => ({ ...current, [seed.agencyId]: emailStatus }));
      setActiveTab("rejected");
    },
  });
  const revokeGate = useGatedAction<AdminAgencyDecisionSeed>("admin_revoke_agency", {
    buildContext: () => emptyGate1Context(),
    invoke: (seed, values) =>
      revokeAgency.mutateAsync({
        agencyId: seed.agencyId,
        payload: { reason: values.reason },
      }),
    title: "Revoke agency approval",
    successToast: resolveAgencyDecisionToast(
      "approval revoked",
      getInternalDecisionStatus("Revocation"),
    ),
    errorFallback: AGENCY_REVOKE_FAILED_TOAST,
    onSuccess: (seed) => {
      setEmailStatusMessages((current) => ({
        ...current,
        [seed.agencyId]: getInternalDecisionStatus("Revocation"),
      }));
      setActiveTab("revocation");
    },
  });
  const suspendGate = useGatedAction<AdminAgencyDecisionSeed>("admin_suspend_agency", {
    buildContext: () => emptyGate1Context(),
    invoke: (seed, values) =>
      suspendAgency.mutateAsync({
        agencyId: seed.agencyId,
        payload: { reason: values.reason },
      }),
    title: "Suspend agency",
    successToast: resolveAgencyDecisionToast(
      "suspended",
      getInternalDecisionStatus("Suspension"),
    ),
    errorFallback: AGENCY_SUSPEND_FAILED_TOAST,
    onSuccess: (seed) => {
      setEmailStatusMessages((current) => ({
        ...current,
        [seed.agencyId]: getInternalDecisionStatus("Suspension"),
      }));
      setActiveTab("suspended");
    },
  });
  const verifyGate = useGatedAction<AdminAgencyDecisionSeed>("admin_verify_agency", {
    buildContext: () => emptyGate1Context(),
    invoke: (seed, values) => {
      const expiryDate = values.date.trim();
      const expiresAt = expiryDate ? `${expiryDate}T23:59:59Z` : null;
      return verifyAgency.mutateAsync({ agencyId: seed.agencyId, expiresAt });
    },
    title: "Verify agency",
    successToast: AGENCY_VERIFIED_TOAST,
    errorFallback: AGENCY_VERIFY_FAILED_TOAST,
  });
  const actionNeededGate = useGatedAction<AdminAgencyDecisionSeed>(
    "admin_mark_agency_action_needed",
    {
      buildContext: () => emptyGate1Context(),
      invoke: (seed, values) =>
        markActionNeeded.mutateAsync({
          agencyId: seed.agencyId,
          payload: { reason: values.reason },
        }),
      title: "Mark action needed",
      successToast: AGENCY_ACTION_NEEDED_TOAST,
      errorFallback: AGENCY_ACTION_NEEDED_FAILED_TOAST,
    },
  );

  if (gate.isChecking) {
    return <LoadingState fullPage message="Checking admin access..." />;
  }

  if (!gate.isAllowed) {
    return null;
  }

  const agencyQueries = [
    pendingAgenciesQuery,
    approvedAgenciesQuery,
    rejectedAgenciesQuery,
    suspendedAgenciesQuery,
    verificationQueueQuery,
  ];

  if (agencyQueries.some((query) => query.isLoading)) {
    return <LoadingState />;
  }

  if (agencyQueries.some((query) => query.isError)) {
    return (
      <ErrorState
        title="Could not load agencies"
        message="There was a problem loading agency review data."
        onRetry={() => {
          void pendingAgenciesQuery.refetch();
          void approvedAgenciesQuery.refetch();
          void rejectedAgenciesQuery.refetch();
          void suspendedAgenciesQuery.refetch();
          void verificationQueueQuery.refetch();
        }}
      />
    );
  }

  const pendingAgencies = pendingAgenciesQuery.data ?? [];
  const approvedAgencies = approvedAgenciesQuery.data ?? [];
  const rejectedAgencies = rejectedAgenciesQuery.data ?? [];
  const suspendedAgencies = suspendedAgenciesQuery.data ?? [];
  const verificationQueue: AdminAgencyVerificationQueueItem[] =
    verificationQueueQuery.data ?? [];
  const revocationReviewAgencies = pendingAgencies.filter(isRevocationReviewAgency);
  const agenciesByStatus: Record<Exclude<AdminAgencyTab, "verification">, Agency[]> = {
    pending: pendingAgencies,
    approved: approvedAgencies,
    rejected: rejectedAgencies,
    suspended: suspendedAgencies,
    revocation: revocationReviewAgencies,
  };
  const tabCounts: Record<AdminAgencyTab, number> = {
    pending: pendingAgencies.length,
    approved: approvedAgencies.length,
    rejected: rejectedAgencies.length,
    suspended: suspendedAgencies.length,
    revocation: revocationReviewAgencies.length,
    verification: verificationQueue.length,
  };
  const activeAgencies = activeTab === "verification" ? [] : agenciesByStatus[activeTab];
  const activeTabLabel =
    ADMIN_AGENCY_TABS.find((tab) => tab.value === activeTab)?.label ?? activeTab;

  return (
    <div className="mx-auto max-w-5xl space-y-8">
      <div>
        <h1 className="text-3xl font-bold tracking-tight text-heading">
          Agency applications
        </h1>
        <p className="mt-2 text-sm text-gray-600 dark:text-gray-300">
          Review pending agencies and approve or reject their public profile.
        </p>
      </div>

      <div className="flex flex-wrap gap-2 rounded-xl border border-gray-200 bg-white p-2 dark:border-gray-800 dark:bg-gray-900">
        {ADMIN_AGENCY_TABS.map(({ value, label }) => (
          <Button
            key={value}
            type="button"
            variant={activeTab === value ? "primary" : "ghost"}
            size="sm"
            onClick={() => setActiveTab(value)}
          >
            {label} ({tabCounts[value]})
          </Button>
        ))}
      </div>

      <section className="space-y-4">
        <h2 className="text-xl font-semibold text-heading">
          {activeTab === "verification" ? "Verification queue" : `${activeTabLabel} agencies`}
        </h2>
        {activeTab === "verification" ? (
          verificationQueue.length === 0 ? (
            <EmptyState
              title="No agencies awaiting verification"
              description="Agencies whose owners request verification appear here for manual admin review."
            />
          ) : (
            <div className="space-y-4">
              {verificationQueue.map((item) => {
                const verifyVariables = verifyAgency.variables;
                const verifyingThis =
                  verifyAgency.isPending &&
                  (typeof verifyVariables === "number"
                    ? verifyVariables === item.agency_id
                    : verifyVariables?.agencyId === item.agency_id);
                return (
                  <Card key={item.agency_id}>
                    <CardBody className="space-y-5">
                      <div className="flex flex-col justify-between gap-4 md:flex-row md:items-start">
                        <div className="space-y-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-lg font-semibold text-heading">
                              {item.agency_name}
                            </h3>
                            <Badge variant={getStatusBadgeVariant(item.status)}>
                              {getStatusLabel(item.status)}
                            </Badge>
                            <Badge variant="warning">Needs review</Badge>
                          </div>
                          <p className="text-xs text-muted-foreground">
                            Verification is granted manually by an admin. Mark action needed if more information is required.
                          </p>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <Button
                            type="button"
                            size="sm"
                            loading={verifyingThis}
                            onClick={() =>
                              verifyGate.attempt({
                                agencyId: item.agency_id,
                                name: item.agency_name,
                              })
                            }
                          >
                            Verify
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="destructive"
                            loading={
                              markActionNeeded.isPending &&
                              markActionNeeded.variables?.agencyId === item.agency_id
                            }
                            onClick={() =>
                              actionNeededGate.attempt({
                                agencyId: item.agency_id,
                                name: item.agency_name,
                              })
                            }
                          >
                            Mark action needed
                          </Button>
                          <ButtonLink
                            href={`/agencies/${item.agency_id}`}
                            size="sm"
                            variant="secondary"
                          >
                            View
                          </ButtonLink>
                        </div>
                      </div>

                      <div className="grid gap-4 text-sm md:grid-cols-3">
                        <div>
                          <p className="text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">
                            Owner
                          </p>
                          <p className="mt-1 font-medium text-gray-900 dark:text-white">
                            {item.owner_name ?? "Not provided"}
                          </p>
                          <p className="text-gray-500 dark:text-gray-400">
                            {item.owner_email ?? "Email unavailable"}
                          </p>
                          {item.owner_user_id != null ? (
                            <p className="text-xs text-muted-foreground">
                              Owner ID: {item.owner_user_id}
                            </p>
                          ) : null}
                        </div>
                        <div>
                          <p className="text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">
                            Application snapshot
                          </p>
                          <p className="mt-1 text-gray-700 dark:text-gray-200">
                            {item.application_id != null
                              ? `Application #${item.application_id} (${item.application_status ?? "unknown"})`
                              : "No linked application"}
                          </p>
                          <p className="text-gray-500 dark:text-gray-400">
                            Submitted {formatDateTime(item.application_submitted_at)}
                          </p>
                        </div>
                        <div>
                          <p className="text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">
                            Request snapshot
                          </p>
                          <p className="mt-1 text-gray-700 dark:text-gray-200">
                            Requested {formatDateTime(item.requested_at)}
                          </p>
                          {item.request_event_id != null ? (
                            <p className="text-xs text-muted-foreground">
                              Event ID: {item.request_event_id}
                            </p>
                          ) : null}
                        </div>
                      </div>
                    </CardBody>
                  </Card>
                );
              })}
            </div>
          )
        ) : activeAgencies.length === 0 ? (
          <EmptyState
            title={`No ${activeTab} agencies`}
            description={
              activeTab === "revocation"
                ? "Agencies whose approval was revoked move back to pending review and appear here with their revocation reason."
                : "Agency records for this status will appear here."
            }
          />
        ) : (
          <div className="space-y-4">
            {activeAgencies.map((agency) => (
            <Card key={agency.agency_id}>
              <CardBody className="space-y-5">
                <div className="flex flex-col justify-between gap-4 md:flex-row md:items-start">
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-lg font-semibold text-heading">
                        {agency.name}
                      </h2>
                      <Badge variant={getStatusBadgeVariant(agency.status)}>
                        {getStatusLabel(agency.status)}
                      </Badge>
                    </div>
                    {agency.description ? (
                      <p className="max-w-3xl text-sm leading-6 text-gray-600 dark:text-gray-300">
                        {agency.description}
                      </p>
                    ) : null}
                    {agency.status_reason ? (
                      <p className="text-sm text-gray-500 dark:text-gray-400">
                        {isRevocationReviewAgency(agency)
                          ? "Revocation reason"
                          : "Last decision reason"}
                        : {agency.status_reason}
                      </p>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {agency.status !== "approved" ? (
                    <Button
                      type="button"
                      size="sm"
                      loading={
                        approveAgency.isPending &&
                        approveAgency.variables?.agencyId === agency.agency_id
                      }
                      onClick={() =>
                        approveGate.attempt({ agencyId: agency.agency_id, name: agency.name })
                      }
                    >
                      Approve
                    </Button>
                    ) : null}
                    {agency.status === "pending" ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="destructive"
                      loading={
                        rejectAgency.isPending &&
                        rejectAgency.variables?.agencyId === agency.agency_id
                      }
                      onClick={() =>
                        rejectGate.attempt({ agencyId: agency.agency_id, name: agency.name })
                      }
                    >
                      Reject
                    </Button>
                    ) : null}
                    {agency.status === "approved" ? (
                      <>
                        <Button
                          type="button"
                          size="sm"
                          variant="destructive"
                          loading={
                            revokeAgency.isPending &&
                            revokeAgency.variables?.agencyId === agency.agency_id
                          }
                          onClick={() =>
                            revokeGate.attempt({ agencyId: agency.agency_id, name: agency.name })
                          }
                        >
                          Revoke
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="destructive"
                          loading={
                            suspendAgency.isPending &&
                            suspendAgency.variables?.agencyId === agency.agency_id
                          }
                          onClick={() =>
                            suspendGate.attempt({ agencyId: agency.agency_id, name: agency.name })
                          }
                        >
                          Suspend
                        </Button>
                      </>
                    ) : null}
                    <ButtonLink
                      href={`/agencies/${agency.agency_id}`}
                      size="sm"
                      variant="secondary"
                    >
                      View
                    </ButtonLink>
                  </div>
                </div>

                <div className="grid gap-4 text-sm md:grid-cols-4">
                  <div>
                    <p className="text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">
                      Owner
                    </p>
                    <p className="mt-1 font-medium text-gray-900 dark:text-white">
                      {agency.owner_name ?? "Not provided"}
                    </p>
                    <p className="text-gray-500 dark:text-gray-400">
                      {agency.owner_email ?? "Email unavailable"}
                    </p>
                    {agency.owner_phone_number ? (
                      <p className="text-gray-500 dark:text-gray-400">
                        {agency.owner_phone_number}
                      </p>
                    ) : null}
                  </div>
                  <div>
                    <p className="text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">
                      Agency contact
                    </p>
                    <p className="mt-1 text-gray-700 dark:text-gray-200">
                      {agency.email ?? "Email unavailable"}
                    </p>
                    <p className="text-gray-500 dark:text-gray-400">
                      {agency.phone_number ?? "Phone unavailable"}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">
                      Address
                    </p>
                    <p className="mt-1 text-gray-700 dark:text-gray-200">
                      {agency.address ?? "Address unavailable"}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">
                      Timeline
                    </p>
                    <p className="mt-1 text-gray-700 dark:text-gray-200">
                      Submitted {formatDateTime(agency.created_at)}
                    </p>
                    <p className="text-gray-500 dark:text-gray-400">
                      Updated {formatDateTime(agency.updated_at)}
                    </p>
                  </div>
                </div>

                {emailStatusMessages[agency.agency_id] ? (
                  <PairAmbientText text={emailStatusMessages[agency.agency_id]} tone="info" size="sm" />
                ) : null}
              </CardBody>
            </Card>
            ))}
          </div>
        )}
      </section>

      {/* Registry-driven admin decisions: seed-dependent tokens compute here
          from gate.seed (TDZ note in useGatedAction). */}
      <ConfirmDestructiveDialog
        {...approveGate.dialogProps}
        tokens={approveGate.seed === null ? {} : { name: approveGate.seed.name }}
      />
      <ConfirmDestructiveDialog
        {...rejectGate.dialogProps}
        tokens={rejectGate.seed === null ? {} : { name: rejectGate.seed.name }}
      />
      <ConfirmDestructiveDialog
        {...revokeGate.dialogProps}
        tokens={revokeGate.seed === null ? {} : { name: revokeGate.seed.name }}
      />
      <ConfirmDestructiveDialog
        {...suspendGate.dialogProps}
        tokens={suspendGate.seed === null ? {} : { name: suspendGate.seed.name }}
      />
      <ConfirmDestructiveDialog
        {...verifyGate.dialogProps}
        tokens={verifyGate.seed === null ? {} : { name: verifyGate.seed.name }}
      />
      <ConfirmDestructiveDialog
        {...actionNeededGate.dialogProps}
        tokens={actionNeededGate.seed === null ? {} : { name: actionNeededGate.seed.name }}
      />
    </div>
  );
}
