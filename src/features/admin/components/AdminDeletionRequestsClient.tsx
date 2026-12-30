"use client";

import Link from "next/link";
import { useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  Badge,
  Button,
  Card,
  CardBody,
  EmptyState,
  ErrorState,
  LoadingState,
  Pagination,
  Skeleton,
} from "@/components";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { PairAmbientText } from "@/features/agencies/components/MembershipHistoryList";
import { useAdminRoleGate } from "@/hooks/useAdminRoleGate";
import {
  useAdminAccountDeletionRequests,
  useDeleteAdminAccount,
  type AccountDeletionQueueStatus,
} from "@/features/admin/hooks/useAdminAccountDeletion";
import { LogDeletionRequestDialog } from "@/features/admin/components/LogDeletionRequestDialog";
import {
  ACCOUNT_DELETION_QUEUE_PAGE_SIZE,
  formatApiErrorDetail,
  type AccountDeletionRequest,
  type AdminAccountDeletionResult,
} from "@/lib/account-deletion";
import { ACCOUNT_DELETION_RETENTION_STATEMENT } from "@/lib/privacy-legal";
import { notify } from "@/lib/toast";
import {
  ADMIN_ACCOUNT_DELETED_TOAST,
  ADMIN_ACCOUNT_DELETION_FAILED_TOAST,
} from "@/lib/toast-vocabulary";

const STATUS_TABS: Array<{ value: AccountDeletionQueueStatus; label: string }> = [
  { value: "pending", label: "Pending" },
  { value: "completed", label: "Completed" },
  { value: "all", label: "All" },
];

function parseStatus(value: string | null): AccountDeletionQueueStatus {
  if (value === "completed" || value === "all") {
    return value;
  }
  return "pending";
}

function parsePage(value: string | null): number {
  const parsed = Number.parseInt(value ?? "", 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : 1;
}

function formatTimestamp(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString();
}

function sourceLabel(source: string): string {
  if (source === "self_service") return "Self-service";
  if (source === "admin_logged") return "Admin-logged";
  return source;
}

function QueueSkeleton() {
  return (
    <div className="space-y-3">
      {Array.from({ length: 4 }).map((_, index) => (
        <Skeleton key={index} className="h-32 w-full rounded-xl" />
      ))}
    </div>
  );
}

function ResultMetric({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-lg border border-gray-200 px-3 py-2 dark:border-gray-800">
      <p className="text-xs text-gray-500 dark:text-gray-400">{label}</p>
      <p className="mt-0.5 font-medium text-heading">{value}</p>
    </div>
  );
}

export function AdminDeletionRequestsClient() {
  const gate = useAdminRoleGate();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const status = parseStatus(searchParams.get("status"));
  const page = parsePage(searchParams.get("page"));

  const queueQuery = useAdminAccountDeletionRequests(status, page, gate.isAllowed);
  const deleteAccount = useDeleteAdminAccount();

  const [logDialogOpen, setLogDialogOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<AccountDeletionRequest | null>(
    null,
  );
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleteResult, setDeleteResult] =
    useState<AdminAccountDeletionResult | null>(null);

  const setStatusTab = (nextStatus: AccountDeletionQueueStatus) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set("status", nextStatus);
    params.delete("page");
    router.push(`${pathname}?${params.toString()}`);
  };

  const openDeleteDialog = (request: AccountDeletionRequest) => {
    if (request.status !== "pending") {
      return;
    }
    setDeleteError(null);
    setDeleteTarget(request);
  };

  const closeDeleteDialog = () => {
    if (deleteAccount.isPending) {
      return;
    }
    setDeleteTarget(null);
    setDeleteError(null);
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || deleteTarget.status !== "pending") {
      return;
    }
    setDeleteError(null);
    try {
      const result = await deleteAccount.mutateAsync(deleteTarget.user_id);
      setDeleteResult(result);
      setDeleteTarget(null);
      notify.success(ADMIN_ACCOUNT_DELETED_TOAST);
    } catch (error) {
      setDeleteError(
        formatApiErrorDetail(error, ADMIN_ACCOUNT_DELETION_FAILED_TOAST),
      );
    }
  };

  if (gate.isChecking) {
    return <LoadingState fullPage message="Checking admin access..." />;
  }

  if (!gate.isAllowed) {
    return null;
  }

  const queue = queueQuery.data;
  const currentPage = queue?.page ?? page;

  return (
    <div className="mx-auto max-w-5xl space-y-8">
      <div className="space-y-3">
        <Link
          href="/account/users"
          className="inline-flex items-center gap-2 text-sm font-medium text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-white"
        >
          <svg
            className="h-4 w-4"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M15.75 19.5L8.25 12l7.5-7.5"
            />
          </svg>
          Back to users
        </Link>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h1 className="text-3xl font-bold tracking-tight text-heading">
              Account deletion requests
            </h1>
            <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
              Review self-service requests and emailed deletion requests logged
              by admins.
            </p>
          </div>
          <Button
            type="button"
            variant="secondary"
            onClick={() => setLogDialogOpen(true)}
          >
            Log emailed request
          </Button>
        </div>
      </div>

      {deleteResult ? (
        <Card className="border-green-200 dark:border-green-900">
          <CardBody className="space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-lg font-semibold text-heading">
                    {deleteResult.detail}
                  </h2>
                  <Badge variant="success">Completed</Badge>
                </div>
                <p className="text-sm text-gray-500 dark:text-gray-400">
                  Request #{deleteResult.request_id} · User ID{" "}
                  {deleteResult.user_id} · Tombstone email{" "}
                  {deleteResult.tombstone_email}
                </p>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setDeleteResult(null)}
              >
                Dismiss
              </Button>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <ResultMetric
                label="Favorites deleted"
                value={deleteResult.favorites_deleted}
              />
              <ResultMetric
                label="Saved searches deleted"
                value={deleteResult.saved_searches_deleted}
              />
              <ResultMetric
                label="Verification codes deleted"
                value={deleteResult.verification_codes_deleted}
              />
              <ResultMetric
                label="Privacy acceptances deleted"
                value={deleteResult.privacy_acceptances_deleted}
              />
              <ResultMetric
                label="Avatar files removed"
                value={deleteResult.avatar_files_removed}
              />
              <ResultMetric
                label="Supabase Auth user deleted"
                value={deleteResult.auth_user_deleted ? "Yes" : "No"}
              />
            </div>

            {!deleteResult.auth_user_deleted ? (
              <PairAmbientText
                title="Operator follow-up required"
                text="The account was tombstoned, but the Supabase Auth identity was not removed (auth_user_deleted is false). Surface this for operator follow-up per the privacy runbook before claiming full cleanup."
                tone="caution"
                size="sm"
                role="alert"
              />
            ) : null}
          </CardBody>
        </Card>
      ) : null}

      <div className="flex flex-wrap gap-2 rounded-xl border border-gray-200 bg-white p-2 dark:border-gray-800 dark:bg-gray-900">
        {STATUS_TABS.map((tab) => (
          <Button
            key={tab.value}
            type="button"
            variant={status === tab.value ? "primary" : "ghost"}
            size="sm"
            onClick={() => setStatusTab(tab.value)}
          >
            {tab.label}
          </Button>
        ))}
      </div>

      {queueQuery.isLoading ? (
        <QueueSkeleton />
      ) : queueQuery.isError ? (
        <ErrorState
          title="Could not load deletion requests"
          message={formatApiErrorDetail(
            queueQuery.error,
            "There was a problem loading the account deletion request queue.",
          )}
          onRetry={() => void queueQuery.refetch()}
        />
      ) : (queue?.items ?? []).length === 0 ? (
        <EmptyState
          title="No deletion requests"
          description={
            status === "pending"
              ? "No pending account deletion requests."
              : status === "completed"
                ? "No completed account deletion requests."
                : "No account deletion requests."
          }
        />
      ) : (
        <div className="space-y-4">
          {(queue?.items ?? []).map((request) => (
            <Card key={request.request_id}>
              <CardBody className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
                <div className="min-w-0 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="truncate text-lg font-semibold text-heading">
                      {request.user_email ?? `User #${request.user_id}`}
                    </h2>
                    <Badge
                      variant={
                        request.status === "pending" ? "warning" : "success"
                      }
                    >
                      {request.status === "pending" ? "Pending" : "Completed"}
                    </Badge>
                    <Badge variant="outline">
                      {sourceLabel(request.source)}
                    </Badge>
                  </div>
                  <p className="text-sm text-gray-500 dark:text-gray-400">
                    Request #{request.request_id} · User ID {request.user_id} ·
                    Role {request.user_role ?? "unknown"} · Active:{" "}
                    {request.user_is_active === false
                      ? "No"
                      : request.user_is_active === true
                        ? "Yes"
                        : "Unknown"}
                  </p>
                  <p className="text-xs text-gray-400 dark:text-gray-500">
                    Created: {formatTimestamp(request.created_at)} · Updated:{" "}
                    {formatTimestamp(request.updated_at)}
                    {request.reviewed_at
                      ? ` · Reviewed: ${formatTimestamp(request.reviewed_at)}`
                      : ""}
                  </p>
                  {request.user_deleted_at ? (
                    <p className="text-xs text-gray-400 dark:text-gray-500">
                      User deleted: {formatTimestamp(request.user_deleted_at)}
                    </p>
                  ) : null}
                  {request.requester_email ? (
                    <p className="text-sm text-gray-600 dark:text-gray-300">
                      Requester email: {request.requester_email}
                    </p>
                  ) : null}
                  {request.note ? (
                    <p className="whitespace-pre-wrap rounded-lg bg-gray-50 px-3 py-2 text-sm text-gray-600 dark:bg-gray-900 dark:text-gray-300">
                      Note: {request.note}
                    </p>
                  ) : null}
                </div>

                <div className="flex shrink-0 flex-wrap gap-2">
                  {request.status === "pending" ? (
                    <Button
                      type="button"
                      variant="destructive"
                      size="sm"
                      onClick={() => openDeleteDialog(request)}
                    >
                      Delete account
                    </Button>
                  ) : null}
                </div>
              </CardBody>
            </Card>
          ))}
        </div>
      )}

      <Pagination
        total={queue?.total ?? 0}
        pageSize={ACCOUNT_DELETION_QUEUE_PAGE_SIZE}
        currentPage={currentPage}
      />

      {logDialogOpen ? (
        <LogDeletionRequestDialog
          open={logDialogOpen}
          onOpenChange={setLogDialogOpen}
        />
      ) : null}

      <Dialog
        open={deleteTarget !== null}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) closeDeleteDialog();
        }}
      >
        <DialogContent className="sm:max-w-lg">
          {deleteTarget ? (
            <>
              <DialogHeader>
                <DialogTitle>
                  Delete account for{" "}
                  {deleteTarget.user_email ?? `user #${deleteTarget.user_id}`}?
                </DialogTitle>
                <DialogDescription>
                  Confirm irreversible deletion for user ID{" "}
                  {deleteTarget.user_id}
                  {deleteTarget.user_email
                    ? ` (${deleteTarget.user_email})`
                    : ""}{" "}
                  under pending request #{deleteTarget.request_id}.
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-3 text-sm leading-6 text-gray-600 dark:text-gray-300">
                <div className="space-y-2 rounded-lg border border-red-200 bg-red-50 p-3 text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
                  <p>
                    This cannot be undone. The account is tombstoned in place as
                    &quot;Deleted User&quot;: the email is replaced with
                    deleted+{deleteTarget.user_id}@realtornet.com, the name,
                    phone number, avatar, and password are cleared, profile and
                    agent fields are scrubbed, the role is set to seeker, the
                    Supabase Auth identity is removed, and all sessions end so
                    login stops.
                  </p>
                  <p>
                    Favorites, saved searches, and verification codes are
                    permanently hard-deleted.
                  </p>
                  <p>{ACCOUNT_DELETION_RETENTION_STATEMENT}</p>
                </div>

                {deleteError ? (
                  <PairAmbientText
                    text={deleteError}
                    tone="danger"
                    size="sm"
                    role="alert"
                  />
                ) : null}
              </div>

              <DialogFooter>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={closeDeleteDialog}
                  disabled={deleteAccount.isPending}
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  loading={deleteAccount.isPending}
                  onClick={() => void handleConfirmDelete()}
                >
                  Delete account
                </Button>
              </DialogFooter>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
