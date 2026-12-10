"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Badge, Button, Card, CardBody, EmptyState, ErrorState, Skeleton } from "@/components";
import { SearchInput } from "@/components/search/SearchInput";
import { useAuth } from "@/features/auth/AuthContext";
import { normalizeAppRole } from "@/features/auth/navigation";
import { useAgencies } from "@/features/agencies/hooks";
import { isVerifiedAgency } from "@/features/agencies/lib/verification";
import { getStoredJwtRole } from "@/lib/jwt";
import type { Agency } from "@/types";

const PAGE_SIZE = 9;

function getInitials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

function AgencyDirectoryCard({ agency }: { agency: Agency }) {
  const initials = getInitials(agency.name);
  const { user } = useAuth();
  const role = normalizeAppRole(getStoredJwtRole() ?? user?.user_role);
  const isOwner =
    role === "agency_owner" && user?.agency_id != null && user.agency_id === agency.agency_id;
  const hasPropertyCount =
    agency.property_count !== null && agency.property_count !== undefined;
  const hasAgentCount = agency.agent_count !== null && agency.agent_count !== undefined;

  return (
    <Card hoverable className="h-full">
      <CardBody className="flex h-full flex-col gap-5">
        <div className="flex items-start gap-4">
          <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-muted text-base font-semibold text-muted-foreground">
            {agency.logo_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={agency.logo_url} alt={agency.name} className="h-full w-full object-cover" />
            ) : (
              initials || "AG"
            )}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="line-clamp-1 text-base font-semibold text-gray-900 dark:text-white">
                {agency.name}
              </h2>
              {isVerifiedAgency(agency) ? <Badge variant="success">Verified</Badge> : null}
            </div>
            {agency.address ? (
              <p className="mt-1 line-clamp-1 text-sm text-gray-500 dark:text-gray-400">
                {agency.address}
              </p>
            ) : null}
          </div>
        </div>

        {agency.description ? (
          <p className="line-clamp-2 text-sm leading-6 text-gray-600 dark:text-gray-300">
            {agency.description}
          </p>
        ) : null}

        {hasPropertyCount || hasAgentCount ? (
          <div className="grid grid-cols-2 gap-3 text-sm">
            {hasPropertyCount ? (
              <div className="rounded-lg border border-gray-200 p-3 dark:border-gray-800">
                <p className="text-xs text-gray-500 dark:text-gray-300">Listings</p>
                <p className="mt-1 font-semibold text-gray-900 dark:text-white">
                  {agency.property_count} listing{agency.property_count === 1 ? "" : "s"}
                </p>
              </div>
            ) : null}
            {hasAgentCount ? (
              <div className="rounded-lg border border-gray-200 p-3 dark:border-gray-800">
                <p className="text-xs text-gray-500 dark:text-gray-300">Agents</p>
                <p className="mt-1 font-semibold text-gray-900 dark:text-white">
                  {agency.agent_count} agent{agency.agent_count === 1 ? "" : "s"}
                </p>
              </div>
            ) : null}
          </div>
        ) : null}

        <div className="mt-auto space-y-2">
          {isOwner ? (
            <Link
              href="/account/agency"
              prefetch={false}
              className="inline-flex h-10 w-full items-center justify-center rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/80"
            >
              Manage My Agency
            </Link>
          ) : null}
          <Link
            href={`/agencies/${agency.agency_id}`}
            prefetch={false}
            className="inline-flex h-10 w-full items-center justify-center rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/80"
          >
            View agency
          </Link>
        </div>
      </CardBody>
    </Card>
  );
}

export function AgencyDirectoryClient({
  compact = false,
  initialData,
}: {
  compact?: boolean;
  initialData?: Agency[] | null;
}) {
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const agenciesQuery = useAgencies(true, initialData);

  const approvedAgencies = useMemo(
    () => (agenciesQuery.data ?? []).filter((agency) => agency.is_verified),
    [agenciesQuery.data],
  );

  const filteredAgencies = useMemo(() => {
    const query = search.trim().toLowerCase();

    if (!query) {
      return approvedAgencies;
    }

    return approvedAgencies.filter((agency) =>
      [agency.name, agency.description, agency.address]
        .filter(Boolean)
        .some((value) => value?.toLowerCase().includes(query)),
    );
  }, [approvedAgencies, search]);

  const totalPages = Math.max(1, Math.ceil(filteredAgencies.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const visibleAgencies = filteredAgencies.slice(
    compact ? 0 : (safePage - 1) * PAGE_SIZE,
    compact ? 3 : safePage * PAGE_SIZE,
  );

  if (agenciesQuery.isLoading) {
    return (
      <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
        {Array.from({ length: compact ? 3 : 6 }).map((_, index) => (
          <Skeleton key={index} className="h-72 w-full rounded-2xl" />
        ))}
      </div>
    );
  }

  if (agenciesQuery.isError) {
    return (
      <ErrorState
        title="Could not load agencies"
        message="There was a problem loading the agency directory."
        onRetry={() => {
          void agenciesQuery.refetch();
        }}
      />
    );
  }

  return (
    <div className="space-y-6">
      {!compact ? (
        <div className="mx-auto mb-6 w-full max-w-2xl">
          <SearchInput
            value={search}
            onChange={(nextValue) => {
              setSearch(nextValue);
              setPage(1);
            }}
            ariaLabel="Search agencies"
            placeholder="Search agencies by name, address, or description..."
          />
        </div>
      ) : null}

      {visibleAgencies.length === 0 ? (
        <EmptyState
          title="No agencies found"
          description="Try a different search or check back as new agencies are approved."
        />
      ) : (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
          {visibleAgencies.map((agency) => (
            <AgencyDirectoryCard key={agency.agency_id} agency={agency} />
          ))}
        </div>
      )}

      {!compact && totalPages > 1 ? (
        <div className="flex items-center justify-between gap-4">
          <p className="text-sm text-gray-500 dark:text-gray-400">
            Page {safePage} of {totalPages}
          </p>
          <div className="flex gap-2">
            <Button
              type="button"
              variant="secondary"
              disabled={safePage <= 1}
              onClick={() => setPage((current) => Math.max(1, current - 1))}
            >
              Previous
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={safePage >= totalPages}
              onClick={() => setPage((current) => Math.min(totalPages, current + 1))}
            >
              Next
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
