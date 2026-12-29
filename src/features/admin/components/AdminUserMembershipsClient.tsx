"use client";

import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { Badge, Card, CardBody, EmptyState, ErrorState, LoadingState } from "@/components";
import { useAdminUserMemberships } from "@/features/admin/hooks/useAdminUsers";
import { useAdminRoleGate } from "@/hooks/useAdminRoleGate";
import { formatMembershipDateTime } from "@/features/agencies/components/membershipHistory";
import { resolveStatusBadge } from "@/lib/membership-lifecycle-messages";

function formatOptionalMembershipDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  return formatMembershipDateTime(value);
}

export function AdminUserMembershipsClient() {
  const gate = useAdminRoleGate();
  const params = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const userId = Number(params.id);
  const userName = searchParams.get("name");
  const { data: memberships, isLoading, isError, refetch } = useAdminUserMemberships(userId);

  if (gate.isChecking) {
    return <LoadingState fullPage message="Checking admin access..." />;
  }

  if (!gate.isAllowed) {
    return null;
  }

  if (Number.isNaN(userId)) {
    return (
      <div className="mx-auto max-w-3xl space-y-6">
        <EmptyState title="Invalid user ID" description="The requested user ID is not valid." />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="space-y-2">
        <Link
          href="/account/users"
          className="inline-flex items-center gap-2 text-sm font-medium text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-white"
        >
          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.75 19.5L8.25 12l7.5-7.5" />
          </svg>
          Back to user management
        </Link>
        <h1 className="text-3xl font-bold tracking-tight text-heading">
          Agency memberships
        </h1>
        <p className="text-sm text-gray-500 dark:text-gray-400">
          {userName ?? `User #${userId}`} — all current and past agency affiliations.
        </p>
      </div>

      <Card>
        <CardBody className="space-y-4">
          {isLoading ? (
            <LoadingState message="Loading memberships..." />
          ) : isError ? (
            <ErrorState
              title="Could not load memberships"
              message="There was a problem loading agency memberships for this user."
              onRetry={() => void refetch()}
            />
          ) : !memberships || memberships.length === 0 ? (
            <EmptyState
              title="No memberships"
              description="This user has no agency memberships on record."
            />
          ) : (
            <div className="space-y-3">
              {memberships.map((membership) => {
                const statusBadge = resolveStatusBadge(membership.status);

                return (
                  <div
                    key={membership.membership_id}
                    className="flex flex-col justify-between gap-3 rounded-lg border border-border p-4 sm:flex-row sm:items-center"
                  >
                    <div className="min-w-0 space-y-1">
                      <Link
                        href={`/agencies/${membership.agency_id}`}
                        className="text-sm font-medium text-heading hover:text-primary"
                      >
                        {membership.agency_name}
                      </Link>
                      <p className="text-xs text-gray-500 dark:text-gray-400">
                        Joined {formatOptionalMembershipDateTime(membership.created_at)}
                      </p>
                      {membership.deleted_at ? (
                        <p className="text-xs text-gray-400 dark:text-gray-500">
                          Ended {formatOptionalMembershipDateTime(membership.deleted_at)}
                        </p>
                      ) : null}
                    </div>
                    <Badge variant={statusBadge.variant}>
                      {statusBadge.label}
                    </Badge>
                  </div>
                );
              })}
            </div>
          )}
        </CardBody>
      </Card>
    </div>
  );
}
