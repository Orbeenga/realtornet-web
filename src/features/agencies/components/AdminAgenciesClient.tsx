"use client";

import { useState } from "react";
import Link from "next/link";
import { Badge, Button, Card, CardBody, EmptyState, ErrorState, Input, LoadingState } from "@/components";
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
import { PairAmbientText } from "@/features/agencies/components/MembershipHistoryList";
import { ApiError } from "@/lib/api/client";
import { notify } from "@/lib/toast";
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
  resolveReasonRequiredToast,
} from "@/lib/toast-vocabulary";
import type { AdminAgencyVerificationQueueItem, Agency, AgencyStatus } from "@/types";
import { formatMembershipDateTime } from "@/features/agencies/components/membershipHistory";

type AdminAgencyTab = AgencyStatus | "revocation" | "verification";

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

function getApiErrorMessage(error: unknown, fallback: string) {
  return error instanceof ApiError &&
    typeof error.detail === "string" &&
    error.detail.trim()
    ? error.detail
    : fallback;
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
  const [decisionReasons, setDecisionReasons] = useState<Record<number, string>>({});
  const [decisionErrors, setDecisionErrors] = useState<Record<number, string>>({});
  const [verificationReasons, setVerificationReasons] = useState<Record<number, string>>({});
  const [verificationErrors, setVerificationErrors] = useState<Record<number, string>>({});
  const [verificationExpiries, setVerificationExpiries] = useState<Record<number, string>>({});
  const [emailStatusMessages, setEmailStatusMessages] = useState<Record<number, string>>({});
  const [activeTab, setActiveTab] = useState<AdminAgencyTab>("pending");

  const getRequiredDecisionReason = (agencyId: number, action: string) => {
    const reason = decisionReasons[agencyId]?.trim();

    if (!reason) {
      const message = resolveReasonRequiredToast(action, "the agency");
      setDecisionErrors((current) => ({ ...current, [agencyId]: message }));
      notify.error(message);
      return null;
    }

    return reason;
  };

  const getOptionalDecisionReason = (agencyId: number, fallback: string) =>
    decisionReasons[agencyId]?.trim() || fallback;

  const clearDecisionReason = (agencyId: number) => {
    setDecisionReasons((current) => {
      const next = { ...current };
      delete next[agencyId];
      return next;
    });
    setDecisionErrors((current) => {
      const next = { ...current };
      delete next[agencyId];
      return next;
    });
  };

  const handleApprove = async (agencyId: number) => {
    const reason = getOptionalDecisionReason(agencyId, "Approved by admin.");

    try {
      const agency = await approveAgency.mutateAsync({ agencyId, payload: { reason } });
      const emailStatus = getDecisionEmailStatus(agency);
      setEmailStatusMessages((current) => ({ ...current, [agencyId]: emailStatus }));
      notify.success(resolveAgencyDecisionToast("approved", emailStatus));
      setActiveTab("approved");
      clearDecisionReason(agencyId);
    } catch (error) {
      // Verbatim backend detail (ownership-eligibility refusals name
      // their gate); the generic line stays as fallback only.
      notify.error(getApiErrorMessage(error, AGENCY_APPROVE_FAILED_TOAST));
    }
  };

  const handleReject = async (agencyId: number) => {
    const reason = getRequiredDecisionReason(agencyId, "rejecting");

    if (!reason) {
      return;
    }

    try {
      const agency = await rejectAgency.mutateAsync({
        agencyId,
        payload: { reason },
      });
      const emailStatus = getDecisionEmailStatus(agency);
      setEmailStatusMessages((current) => ({ ...current, [agencyId]: emailStatus }));
      notify.success(resolveAgencyDecisionToast("rejected", emailStatus));
      setActiveTab("rejected");
      clearDecisionReason(agencyId);
    } catch (error) {
      notify.error(getApiErrorMessage(error, AGENCY_REJECT_FAILED_TOAST));
    }
  };

  const handleRevoke = async (agencyId: number) => {
    const reason = getRequiredDecisionReason(agencyId, "revoking");

    if (!reason) {
      return;
    }

    try {
      await revokeAgency.mutateAsync({ agencyId, payload: { reason } });
      const internalStatus = getInternalDecisionStatus("Revocation");
      setEmailStatusMessages((current) => ({ ...current, [agencyId]: internalStatus }));
      notify.success(resolveAgencyDecisionToast("approval revoked", internalStatus));
      setActiveTab("revocation");
      clearDecisionReason(agencyId);
    } catch (error) {
      notify.error(getApiErrorMessage(error, AGENCY_REVOKE_FAILED_TOAST));
    }
  };

  const handleSuspend = async (agencyId: number) => {
    const reason = getRequiredDecisionReason(agencyId, "suspending");

    if (!reason) {
      return;
    }

    try {
      await suspendAgency.mutateAsync({ agencyId, payload: { reason } });
      const internalStatus = getInternalDecisionStatus("Suspension");
      setEmailStatusMessages((current) => ({ ...current, [agencyId]: internalStatus }));
      notify.success(resolveAgencyDecisionToast("suspended", internalStatus));
      setActiveTab("suspended");
      clearDecisionReason(agencyId);
    } catch (error) {
      notify.error(getApiErrorMessage(error, AGENCY_SUSPEND_FAILED_TOAST));
    }
  };

  const handleVerify = async (agencyId: number) => {
    const expiryDate = verificationExpiries[agencyId]?.trim();
    const expiresAt = expiryDate ? `${expiryDate}T23:59:59Z` : null;

    try {
      await verifyAgency.mutateAsync({ agencyId, expiresAt });
      notify.success(AGENCY_VERIFIED_TOAST);
      setVerificationExpiries((current) => {
        const next = { ...current };
        delete next[agencyId];
        return next;
      });
      setVerificationReasons((current) => {
        const next = { ...current };
        delete next[agencyId];
        return next;
      });
      setVerificationErrors((current) => {
        const next = { ...current };
        delete next[agencyId];
        return next;
      });
    } catch (error) {
      notify.error(getApiErrorMessage(error, AGENCY_VERIFY_FAILED_TOAST));
    }
  };

  const handleMarkActionNeeded = async (agencyId: number) => {
    const reason = verificationReasons[agencyId]?.trim();

    if (!reason) {
      const message = resolveReasonRequiredToast("marking action needed for", "the agency");
      setVerificationErrors((current) => ({ ...current, [agencyId]: message }));
      notify.error(message);
      return;
    }

    try {
      await markActionNeeded.mutateAsync({ agencyId, payload: { reason } });
      notify.success(AGENCY_ACTION_NEEDED_TOAST);
      setVerificationReasons((current) => {
        const next = { ...current };
        delete next[agencyId];
        return next;
      });
      setVerificationErrors((current) => {
        const next = { ...current };
        delete next[agencyId];
        return next;
      });
    } catch (error) {
      notify.error(
        getApiErrorMessage(error, AGENCY_ACTION_NEEDED_FAILED_TOAST),
      );
    }
  };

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
                            onClick={() => void handleVerify(item.agency_id)}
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
                            onClick={() => void handleMarkActionNeeded(item.agency_id)}
                          >
                            Mark action needed
                          </Button>
                          <Link
                            href={`/agencies/${item.agency_id}`}
                            className="inline-flex h-8 items-center justify-center rounded-lg bg-secondary px-2.5 text-sm font-medium text-secondary-foreground transition-colors hover:bg-secondary/80"
                          >
                            View
                          </Link>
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

                      <div className="grid gap-4 md:grid-cols-2">
                        <Input
                          label="Verification expiry (optional)"
                          type="date"
                          value={verificationExpiries[item.agency_id] ?? ""}
                          onChange={(event) =>
                            setVerificationExpiries((current) => ({
                              ...current,
                              [item.agency_id]: event.target.value,
                            }))
                          }
                        />
                        <Input
                          label="Action-needed reason"
                          placeholder="Required when marking action needed"
                          value={verificationReasons[item.agency_id] ?? ""}
                          error={verificationErrors[item.agency_id]}
                          onChange={(event) => {
                            setVerificationReasons((current) => ({
                              ...current,
                              [item.agency_id]: event.target.value,
                            }));
                            if (verificationErrors[item.agency_id]) {
                              setVerificationErrors((current) => {
                                const next = { ...current };
                                delete next[item.agency_id];
                                return next;
                              });
                            }
                          }}
                        />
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
                      onClick={() => void handleApprove(agency.agency_id)}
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
                      onClick={() => void handleReject(agency.agency_id)}
                    >
                      Reject
                    </Button>
                    ) : null}
                    {agency.status === "approved" ? (
                      <>
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          loading={
                            revokeAgency.isPending &&
                            revokeAgency.variables?.agencyId === agency.agency_id
                          }
                          onClick={() => void handleRevoke(agency.agency_id)}
                        >
                          Revoke
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          loading={
                            suspendAgency.isPending &&
                            suspendAgency.variables?.agencyId === agency.agency_id
                          }
                          onClick={() => void handleSuspend(agency.agency_id)}
                        >
                          Suspend
                        </Button>
                      </>
                    ) : null}
                    <Link
                      href={`/agencies/${agency.agency_id}`}
                      className="inline-flex h-8 items-center justify-center rounded-lg bg-secondary px-2.5 text-sm font-medium text-secondary-foreground transition-colors hover:bg-secondary/80"
                    >
                      View
                    </Link>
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

                <Input
                  label={
                    agency.status === "approved"
                      ? "Decision reason"
                      : "Approval note / rejection reason"
                  }
                  placeholder={
                    agency.status === "approved"
                      ? "Required before revoking or suspending"
                      : "Optional for approval, required for rejection"
                  }
                  value={decisionReasons[agency.agency_id] ?? ""}
                  error={decisionErrors[agency.agency_id]}
                  onChange={(event) => {
                    setDecisionReasons((current) => ({
                      ...current,
                      [agency.agency_id]: event.target.value,
                    }));
                    if (decisionErrors[agency.agency_id]) {
                      setDecisionErrors((current) => {
                        const next = { ...current };
                        delete next[agency.agency_id];
                        return next;
                      });
                    }
                  }}
                />
              </CardBody>
            </Card>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
