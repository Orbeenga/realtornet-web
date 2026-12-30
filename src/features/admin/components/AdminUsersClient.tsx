"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  Badge,
  Button,
  ButtonLink,
  Card,
  CardBody,
  EmptyState,
  ErrorState,
  LoadingState,
  Skeleton,
} from "@/components";
import { ConfirmDestructiveDialog } from "@/components/ui/ConfirmDestructiveDialog";
import { LogDeletionRequestDialog } from "@/features/admin/components/LogDeletionRequestDialog";
import { formatRoleLabel } from "@/lib/role-labels";
import {
  useAdminUsersCounts,
  useAdminUsersFiltered,
  useActivateAdminUser,
  useDeactivateAdminUser,
} from "@/features/admin/hooks/useAdminUsers";
import { useAdminRoleGate } from "@/hooks/useAdminRoleGate";
import { useGatedAction } from "@/hooks/useGatedAction";
import { emptyGate1Context } from "@/lib/gate-registry";
import {
  USER_DEACTIVATE_FAILED_TOAST,
  USER_DEACTIVATED_TOAST,
  USER_REACTIVATE_FAILED_TOAST,
  USER_REACTIVATED_TOAST,
} from "@/lib/toast-vocabulary";
import { isDormant } from "@/lib/dormancy";
import type { UserProfile } from "@/types";

type UsersTab = "all" | "seekers" | "agents" | "agency_owners" | "inactive" | "deactivated";

interface AdminUserSeed {
  userId: number;
  name: string;
}

interface TabConfig {
  value: UsersTab;
  label: string;
  role?: string;
  activityState?: string;
}

const TABS: TabConfig[] = [
  { value: "all", label: "All" },
  { value: "seekers", label: "Seekers", role: "seeker" },
  { value: "agents", label: "Agents", role: "agent" },
  { value: "agency_owners", label: "Agency Owners", role: "agency_owner" },
  { value: "inactive", label: "Inactive", activityState: "inactive" },
  { value: "deactivated", label: "Deactivated", activityState: "deactivated" },
];

function getRoleBadgeVariant(role: UserProfile["user_role"]) {
  if (role === "admin") return "danger";
  if (role === "agent") return "default";
  if (role === "agency_owner") return "warning";
  return "outline";
}

function getActivityState(user: UserProfile): { label: string; variant: "success" | "warning" | "outline" } {
  if (!user.is_active || user.deleted_at) {
    return { label: "Deactivated", variant: "outline" };
  }

  // Shared rule (user.created_at IS the account instant here — no interim
  // feed needed on this surface). Labels stay local: admin vocabulary.
  if (isDormant({ lastLogin: user.last_login, accountCreatedAt: user.created_at })) {
    return { label: "Inactive", variant: "warning" };
  }
  return { label: "Active", variant: "success" };
}

function formatLastLogin(lastLogin: string | null | undefined): string {
  if (!lastLogin) return "Never";
  const date = new Date(lastLogin).getTime();
  const now = Date.now();
  const diffMs = now - date;
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));

  if (diffDays < 1) {
    const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
    if (diffHours < 1) return "Just now";
    return `${diffHours}h ago`;
  }
  if (diffDays < 7) return `${diffDays}d ago`;
  if (diffDays < 30) return `${Math.floor(diffDays / 7)}w ago`;
  if (diffDays < 365) return `${Math.floor(diffDays / 30)}mo ago`;
  return `${Math.floor(diffDays / 365)}y ago`;
}

function userDisplayName(user: UserProfile) {
  return `${user.first_name} ${user.last_name}`.trim() || user.email;
}

function UsersListSkeleton() {
  return (
    <div className="space-y-3">
      {Array.from({ length: 5 }).map((_, index) => (
        <Skeleton key={index} className="h-28 w-full rounded-xl" />
      ))}
    </div>
  );
}

function UsersHeader() {
  return (
    <div className="space-y-3">
      <Link
        href="/properties"
        className="inline-flex items-center gap-2 text-sm font-medium text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-white"
      >
        <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={2}
            d="M15.75 19.5L8.25 12l7.5-7.5"
          />
        </svg>
        Back to properties
      </Link>

      <div>
        <h1 className="text-3xl font-bold tracking-tight text-heading">
          User management
        </h1>
        <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
          Manage platform users: view activity states, deactivate accounts, and track last login dates.
        </p>
      </div>
    </div>
  );
}

export function AdminUsersClient() {
  const gate = useAdminRoleGate();
  const [activeTab, setActiveTab] = useState<UsersTab>("all");
  const [logDeletionUser, setLogDeletionUser] = useState<{
    userId: number;
    label: string;
  } | null>(null);

  const countsQuery = useAdminUsersCounts();
  const activeTabConfig = TABS.find((t) => t.value === activeTab)!;
  const usersQuery = useAdminUsersFiltered(activeTabConfig.role, activeTabConfig.activityState);
  const deactivateUser = useDeactivateAdminUser();
  const activateUser = useActivateAdminUser();

  // Account actions run through the shared gate registry SSOT (U-052):
  // reason entry lives in the click-to-open dialog, never inline.
  const deactivateGate = useGatedAction<AdminUserSeed>("admin_deactivate_user", {
    buildContext: () => emptyGate1Context(),
    invoke: (seed, values) =>
      deactivateUser.mutateAsync({
        userId: seed.userId,
        payload: { reason: values.reason },
      }),
    title: "Deactivate user",
    successToast: USER_DEACTIVATED_TOAST,
    errorFallback: USER_DEACTIVATE_FAILED_TOAST,
  });
  const reactivateGate = useGatedAction<AdminUserSeed>("admin_reactivate_user", {
    buildContext: () => emptyGate1Context(),
    invoke: (seed) => activateUser.mutateAsync(seed.userId),
    title: "Reactivate user",
    successToast: USER_REACTIVATED_TOAST,
    errorFallback: USER_REACTIVATE_FAILED_TOAST,
  });

  const counts = countsQuery.data;
  const countsMap = useMemo<Record<UsersTab, number>>(() => {
    if (!counts) return { all: 0, seekers: 0, agents: 0, agency_owners: 0, inactive: 0, deactivated: 0 };
    return {
      all: counts.all,
      seekers: counts.seekers,
      agents: counts.agents,
      agency_owners: counts.agency_owners,
      inactive: counts.inactive,
      deactivated: counts.deactivated,
    };
  }, [counts]);

  if (gate.isChecking) {
    return <LoadingState fullPage message="Checking admin access..." />;
  }

  if (!gate.isAllowed) {
    return null;
  }

  return (
    <div className="mx-auto max-w-5xl space-y-8">
      <UsersHeader />

      <div className="flex flex-wrap gap-2 rounded-xl border border-gray-200 bg-white p-2 dark:border-gray-800 dark:bg-gray-900">
        {TABS.map(({ value, label }) => (
          <Button
            key={value}
            type="button"
            variant={activeTab === value ? "primary" : "ghost"}
            size="sm"
            onClick={() => setActiveTab(value)}
          >
            {label}
            {countsMap[value] !== undefined ? ` (${countsMap[value]})` : null}
          </Button>
        ))}
      </div>

      {usersQuery.isLoading ? (
        <UsersListSkeleton />
      ) : usersQuery.isError ? (
        <ErrorState
          title="Could not load users"
          message="There was a problem loading the admin user directory. Please try again."
          onRetry={() => void usersQuery.refetch()}
        />
      ) : (usersQuery.data ?? []).length === 0 ? (
        <EmptyState
          title="No users found"
          description="No users match the selected filter."
        />
      ) : (
        <div className="space-y-4">
          {(usersQuery.data ?? []).map((user) => {
            const activityState = getActivityState(user);
            const isPendingDeactivate =
              deactivateUser.isPending && deactivateUser.variables?.userId === user.user_id;
            const isPendingActivate =
              activateUser.isPending && activateUser.variables === user.user_id;
            const seed: AdminUserSeed = {
              userId: user.user_id,
              name: userDisplayName(user),
            };

            return (
              <Card key={user.user_id}>
                <CardBody className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
                  <div className="min-w-0 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="truncate text-lg font-semibold text-heading">
                        {user.first_name} {user.last_name}
                      </h2>
                      <Badge variant={getRoleBadgeVariant(user.user_role)}>
                        {formatRoleLabel(user.user_role)}
                      </Badge>
                      <Badge variant={activityState.variant}>
                        {activityState.label}
                      </Badge>
                    </div>
                    <p className="text-sm text-gray-500 dark:text-gray-400">
                      {user.email}
                    </p>
                    <p className="text-xs text-gray-400 dark:text-gray-500">
                      Last login: {formatLastLogin(user.last_login)}
                    </p>
                    {user.deactivation_reason ? (
                      <p className="text-xs text-gray-400 dark:text-gray-500">
                        Deactivation reason: {user.deactivation_reason}
                      </p>
                    ) : null}
                  </div>

                  <div className="flex shrink-0 flex-wrap gap-2">
                    {user.user_role === "agent" ? (
                      <ButtonLink
                        href={`/account/admin/users/${user.user_id}/memberships?name=${encodeURIComponent(`${user.first_name} ${user.last_name}`.trim())}`}
                        size="sm"
                        variant="secondary"
                      >
                        View agency membership
                      </ButtonLink>
                    ) : null}
                    {user.user_role === "agency_owner" && user.agency_id ? (
                      <ButtonLink
                        href={`/agencies/${user.agency_id}`}
                        size="sm"
                        variant="secondary"
                      >
                        View agency
                      </ButtonLink>
                    ) : null}
                    {!user.deleted_at ? (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() =>
                          setLogDeletionUser({
                            userId: user.user_id,
                            label: `${userDisplayName(user)} (${user.email})`,
                          })
                        }
                      >
                        Log deletion request
                      </Button>
                    ) : null}
                    {user.user_role !== "admin" ? (
                      user.is_active && !user.deleted_at ? (
                        <Button
                          variant="destructive"
                          size="sm"
                          loading={isPendingDeactivate}
                          onClick={() => deactivateGate.attempt(seed)}
                        >
                          Deactivate
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          loading={isPendingActivate}
                          onClick={() => reactivateGate.attempt(seed)}
                        >
                          Reactivate
                        </Button>
                      )
                    ) : null}
                  </div>
                </CardBody>
              </Card>
            );
          })}
        </div>
      )}

      <ConfirmDestructiveDialog
        {...deactivateGate.dialogProps}
        tokens={deactivateGate.seed === null ? {} : { name: deactivateGate.seed.name }}
      />
      <ConfirmDestructiveDialog
        {...reactivateGate.dialogProps}
        tokens={reactivateGate.seed === null ? {} : { name: reactivateGate.seed.name }}
      />

      {logDeletionUser ? (
        <LogDeletionRequestDialog
          open
          onOpenChange={(nextOpen) => {
            if (!nextOpen) {
              setLogDeletionUser(null);
            }
          }}
          fixedUser={logDeletionUser}
        />
      ) : null}
    </div>
  );
}
