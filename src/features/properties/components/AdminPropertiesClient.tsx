"use client";

import { useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Badge, Button, Card, CardBody, EmptyState, ErrorState, FormError, Input, LoadingState } from "@/components";
import { ApiError } from "@/lib/api/client";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useAdminRoleGate } from "@/hooks/useAdminRoleGate";
import {
  useAdminApproveProperty,
  useAdminProperties,
  useAdminRejectProperty,
  useAdminRevocationHistory,
  useAdminRejectionHistory,
  useListingEvents,
  useReinstateProperty,
  useRejectPermanent,
  useRevokeProperty,
} from "@/features/properties/hooks";
import {
  MODERATION_STATUS,
  getAdminRevocationCta,
  getAdminRejectionCta,
  moderationStatusBadgeVariant,
  moderationStatusLabel,
} from "@/features/properties/lib/moderation";
import { notify } from "@/lib/toast";
import {
  LISTING_PERMANENTLY_REJECTED_TOAST,
  LISTING_PERMANENT_REJECT_FAILED_TOAST,
  LISTING_PUBLISHED_TOAST,
  LISTING_REINSTATED_TOAST,
  LISTING_REINSTATE_FAILED_TOAST,
  LISTING_REJECTED_TO_AGENT_TOAST,
  LISTING_REVOKED_TOAST,
  LISTING_REVOKE_FAILED_TOAST,
  LISTING_VERIFY_FAILED_TOAST,
  REJECT_LISTING_FAILED_TOAST,
  resolveReasonRequiredToast,
} from "@/lib/toast-vocabulary";
import type { ListingEventResponse, ModerationStatus, Property } from "@/types";
import { formatMembershipDateTime } from "@/features/agencies/components/membershipHistory";

type ModerationTab = ModerationStatus | "all";

const HISTORY_PAGE_SIZE = 20;

const MODERATION_TABS: Array<{ value: ModerationTab; label: string }> = [
  { value: MODERATION_STATUS.adminReview, label: "Review Queue" },
  { value: MODERATION_STATUS.live, label: "Live" },
  { value: MODERATION_STATUS.adminRejected, label: "Rejected" },
  { value: MODERATION_STATUS.revoked, label: "Revoked" },
  { value: "all", label: "All" },
];

function formatDateTime(value?: string | null) {
  if (!value) {
    return "Not recorded";
  }

  return formatMembershipDateTime(value);
}

function getApiErrorMessage(error: unknown, fallback: string) {
  return error instanceof ApiError &&
    typeof error.detail === "string" &&
    error.detail.trim()
    ? error.detail
    : fallback;
}

function isKnownModerationStatus(value: string | null): value is ModerationStatus {
  return (
    value !== null &&
    Object.prototype.hasOwnProperty.call(moderationStatusLabel, value)
  );
}

function resolveInitialTab(
  statusParam: string | null,
  filterParam: string | null,
): ModerationTab {
  if (isKnownModerationStatus(statusParam)) {
    return statusParam;
  }

  if (filterParam === "verified") {
    return "all";
  }

  return MODERATION_STATUS.adminReview;
}

function formatPrice(price: string, currency: string | null) {
  const amount = Number(price);

  if (Number.isNaN(amount)) {
    return `${currency ?? "NGN"} ${price}`;
  }

  return `${currency ?? "NGN"} ${amount.toLocaleString()}`;
}

function ListingEventHistory({ propertyId }: { propertyId: number }) {
  const eventsQuery = useListingEvents(propertyId);

  if (eventsQuery.isLoading) {
    return <p className="text-sm text-gray-500">Loading history...</p>;
  }

  if (eventsQuery.isError) {
    return <FormError error="Could not load event history." size="sm" />;
  }

  const events = eventsQuery.data ?? [];

  if (events.length === 0) {
    return <p className="text-sm text-gray-500">No recorded events for this listing.</p>;
  }

  return (
    <div className="space-y-2">
      {events.map((event: ListingEventResponse) => (
        <div
          key={event.event_id}
          className="flex flex-col gap-1 rounded-lg border border-border px-3 py-2 text-sm"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-gray-700 dark:text-gray-200">
              {event.from_status ? (
                <>
                  <span className="font-medium">
                    {moderationStatusLabel[event.from_status as ModerationStatus] ?? event.from_status}
                  </span>
                  {" → "}
                  <span className="font-medium">
                    {moderationStatusLabel[event.to_status as ModerationStatus] ?? event.to_status}
                  </span>
                </>
              ) : (
                <span className="font-medium">
                  {moderationStatusLabel[event.to_status as ModerationStatus] ?? event.to_status}
                </span>
              )}
            </span>
            <span className="text-xs text-gray-500">{formatDateTime(event.created_at)}</span>
          </div>
          {event.reason ? (
            <p className="text-xs text-gray-600 dark:text-gray-400">Reason: {event.reason}</p>
          ) : null}
          <p className="text-xs text-gray-500">Actor: {event.actor_display_name ?? `ID ${event.actor_id}`}</p>
        </div>
      ))}
    </div>
  );
}

interface PropertyModerationCardProps {
  property: Property;
  reason: string;
  onReasonChange: (value: string) => void;
  isActing: boolean;
  onVerify: () => void;
  onReject: () => void;
  onRevoke: () => void;
  onReinstate: () => void;
  derivedCta?: { label: string; action: string | null } | null;
  onRejectPermanent?: () => void;
  isHistorical?: boolean;
}

function PropertyModerationCard({
  property,
  reason,
  onReasonChange,
  isActing,
  onVerify,
  onReject,
  onRevoke,
  onReinstate,
  derivedCta,
  onRejectPermanent,
  isHistorical = false,
}: PropertyModerationCardProps) {
  const [showHistory, setShowHistory] = useState(false);
  const status = property.moderation_status;
  const isAdminReview = status === MODERATION_STATUS.adminReview;
  const isLive = status === MODERATION_STATUS.live;
  const isAdminRejected = status === MODERATION_STATUS.adminRejected;
  const isRevoked = status === MODERATION_STATUS.revoked;
  return (
    <Card>
      <CardBody className="space-y-4">
        <div className="flex flex-col justify-between gap-4 md:flex-row md:items-start">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <Link
                href={`/properties/${property.property_id}`}
                prefetch={false}
                className="text-lg font-semibold text-heading hover:text-primary "
              >
                {property.title}
              </Link>
              <Badge variant={moderationStatusBadgeVariant[status]}>
                {moderationStatusLabel[status]}
              </Badge>
            </div>
            {property.agency_name ? (
              <p className="text-sm text-gray-500 dark:text-gray-400">
                Agency: {property.agency_name}
              </p>
            ) : null}
            {property.moderation_reason ? (
              <p className="rounded-md border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-600 dark:border-gray-800 dark:bg-gray-950 dark:text-gray-300">
                Reason: {property.moderation_reason}
              </p>
            ) : null}
          </div>

          <div className="flex shrink-0 flex-wrap gap-2">
            {derivedCta ? (
              derivedCta.action ? (
                <Button
                  type="button"
                  size="sm"
                  loading={isActing}
                  onClick={
                    derivedCta.action === 'reinstate' ? onReinstate :
                    undefined
                  }
                >
                  {derivedCta.label}
                </Button>
              ) : (
                <Badge variant="default">{derivedCta.label}</Badge>
              )
            ) : (
              <>
                {!isHistorical ? (
                  <>
                    {isAdminReview ? (
                      <>
                        <Button
                          type="button"
                          size="sm"
                          loading={isActing}
                          onClick={onVerify}
                        >
                          Verify
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="destructive"
                          loading={isActing}
                          onClick={onReject}
                        >
                          Reject
                        </Button>
                      </>
                    ) : null}
                    {isLive ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="destructive"
                        loading={isActing}
                        onClick={onRevoke}
                      >
                        Revoke
                      </Button>
                    ) : null}
                    {isAdminRejected ? (
                      <Button
                        type="button"
                        size="sm"
                        loading={isActing}
                        onClick={onReinstate}
                      >
                        Reinstate
                      </Button>
                    ) : null}
                  </>
                ) : null}
              </>
            )}
            {isRevoked && onRejectPermanent ? (
              <Button
                type="button"
                size="sm"
                variant="destructive"
                loading={isActing}
                onClick={onRejectPermanent}
              >
                Reject permanently
              </Button>
            ) : null}
          </div>
        </div>

        <div className="grid gap-4 text-sm md:grid-cols-4">
          <div>
            <p className="text-xs font-medium tracking-wide text-gray-500 uppercase dark:text-gray-400">
              Submitted
            </p>
            <p className="mt-1 text-gray-700 dark:text-gray-200">
              {formatDateTime(property.created_at)}
            </p>
          </div>
          <div>
            <p className="text-xs font-medium tracking-wide text-gray-500 uppercase dark:text-gray-400">
              Listing type
            </p>
            <p className="mt-1 capitalize text-gray-700 dark:text-gray-200">
              {property.listing_type}
            </p>
          </div>
          <div>
            <p className="text-xs font-medium tracking-wide text-gray-500 uppercase dark:text-gray-400">
              Listing status
            </p>
            <p className="mt-1 capitalize text-gray-700 dark:text-gray-200">
              {property.listing_status}
            </p>
          </div>
          <div>
            <p className="text-xs font-medium tracking-wide text-gray-500 uppercase dark:text-gray-400">
              Price
            </p>
            <p className="mt-1 text-gray-700 dark:text-gray-200">
              {formatPrice(property.price, property.price_currency)}
            </p>
          </div>
        </div>

        {!isHistorical && (isAdminReview || isLive) ? (
          <Input
            label={
              isAdminReview
                ? "Rejection reason (required to reject)"
                : "Revocation reason (required to revoke)"
            }
            placeholder={
              isAdminReview ? "Required before rejecting" : "Required before revoking"
            }
            value={reason}
            onChange={(event) => onReasonChange(event.target.value)}
          />
        ) : null}

        <div className="border-t border-gray-200 pt-3 dark:border-gray-800">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setShowHistory((prev) => !prev)}
          >
            {showHistory ? "Hide history" : "View history"}
          </Button>
          {showHistory ? (
            <div className="mt-3">
              <ListingEventHistory propertyId={property.property_id} />
            </div>
          ) : null}
        </div>
      </CardBody>
    </Card>
  );
}

export function AdminPropertiesClient() {
  const gate = useAdminRoleGate();
  const searchParams = useSearchParams();
  const initialStatus = searchParams.get("status");
  const initialFilter = searchParams.get("filter");
  const [activeTab, setActiveTab] = useState<ModerationTab>(() =>
    resolveInitialTab(initialStatus, initialFilter),
  );
  const [verifiedOnly, setVerifiedOnly] = useState(
    () => initialFilter === "verified" && !isKnownModerationStatus(initialStatus),
  );
  const [historyPage, setHistoryPage] = useState(0);
  const moderationStatusFilter = activeTab === "all" ? null : activeTab;
  const adminPropertiesQuery = useAdminProperties(
    gate.isAllowed && activeTab !== MODERATION_STATUS.revoked && activeTab !== MODERATION_STATUS.adminRejected,
    moderationStatusFilter,
  );
  const revocationHistoryQuery = useAdminRevocationHistory(
    gate.isAllowed && activeTab === MODERATION_STATUS.revoked,
    historyPage,
    HISTORY_PAGE_SIZE,
  );
  const rejectionHistoryQuery = useAdminRejectionHistory(
    gate.isAllowed && activeTab === MODERATION_STATUS.adminRejected,
    historyPage,
    HISTORY_PAGE_SIZE,
  );
  const rejectPermanent = useRejectPermanent();
  const adminApproveProperty = useAdminApproveProperty();
  const adminRejectProperty = useAdminRejectProperty();
  const revokeProperty = useRevokeProperty();
  const reinstateProperty = useReinstateProperty();
  const [reasons, setReasons] = useState<Record<number, string>>({});
  const [rejectPermanentDialog, setRejectPermanentDialog] = useState<Property | null>(null);
  const [rejectPermanentReason, setRejectPermanentReason] = useState("");
  const [rejectPermanentError, setRejectPermanentError] = useState<string | null>(null);

  const isHistoricalTab = activeTab === MODERATION_STATUS.revoked || activeTab === MODERATION_STATUS.adminRejected;
  const activeQuery = isHistoricalTab
    ? activeTab === MODERATION_STATUS.revoked
      ? revocationHistoryQuery
      : rejectionHistoryQuery
    : adminPropertiesQuery;

  const handleTabChange = (value: ModerationTab) => {
    setActiveTab(value);
    setVerifiedOnly(false);
    setHistoryPage(0);
  };

  if (gate.isChecking) {
    return <LoadingState fullPage message="Checking admin access..." />;
  }

  if (!gate.isAllowed) {
    return null;
  }

  if (activeQuery.isLoading) {
    return <LoadingState />;
  }

  if (activeQuery.isError) {
    return (
      <ErrorState
        title="Could not load properties"
        message="There was a problem loading the property moderation queue."
        onRetry={() => void activeQuery.refetch()}
      />
    );
  }

  const activeProperties = activeQuery.data ?? [];
  const displayedProperties =
    verifiedOnly && activeTab === "all"
      ? activeProperties.filter((property) => property.is_verified)
      : activeProperties;
  const hasNextHistoryPage =
    isHistoricalTab && activeProperties.length === HISTORY_PAGE_SIZE;

  const setReason = (propertyId: number, value: string) => {
    setReasons((prev) => ({ ...prev, [propertyId]: value }));
  };

  const clearReason = (propertyId: number) => {
    setReasons((prev) => {
      const next = { ...prev };
      delete next[propertyId];
      return next;
    });
  };

  const getRequiredReason = (propertyId: number, action: string): string | null => {
    const reason = reasons[propertyId]?.trim();

    if (!reason) {
      notify.error(resolveReasonRequiredToast(action, "this listing"));
      return null;
    }

    return reason;
  };

  const handleVerify = async (propertyId: number) => {
    try {
      await adminApproveProperty.mutateAsync(propertyId);
      notify.success(LISTING_PUBLISHED_TOAST);
      setActiveTab(MODERATION_STATUS.live);
      clearReason(propertyId);
    } catch (error) {
      notify.error(getApiErrorMessage(error, LISTING_VERIFY_FAILED_TOAST));
    }
  };

  const handleReject = async (propertyId: number) => {
    const reason = getRequiredReason(propertyId, "rejecting");

    if (!reason) {
      return;
    }

    try {
      await adminRejectProperty.mutateAsync({
        propertyId,
        reason,
      });
      notify.success(LISTING_REJECTED_TO_AGENT_TOAST);
      setActiveTab(MODERATION_STATUS.adminRejected);
      clearReason(propertyId);
    } catch (error) {
      notify.error(getApiErrorMessage(error, REJECT_LISTING_FAILED_TOAST));
    }
  };

  const handleRevoke = async (propertyId: number) => {
    const reason = getRequiredReason(propertyId, "revoking");

    if (!reason) {
      return;
    }

    try {
      await revokeProperty.mutateAsync({
        propertyId,
        reason,
      });
      notify.success(LISTING_REVOKED_TOAST);
      setActiveTab(MODERATION_STATUS.revoked);
      clearReason(propertyId);
    } catch (error) {
      notify.error(getApiErrorMessage(error, LISTING_REVOKE_FAILED_TOAST));
    }
  };

  const handleReinstate = async (propertyId: number) => {
    try {
      await reinstateProperty.mutateAsync(propertyId);
      notify.success(LISTING_REINSTATED_TOAST);
      setActiveTab(MODERATION_STATUS.adminReview);
      clearReason(propertyId);
    } catch (error) {
      notify.error(getApiErrorMessage(error, LISTING_REINSTATE_FAILED_TOAST));
    }
  };

  const handleRejectPermanent = async () => {
    if (!rejectPermanentDialog) return;
    const reason = rejectPermanentReason.trim();
    if (!reason) {
      const message = resolveReasonRequiredToast(
        "permanently rejecting",
        "this listing",
      );
      setRejectPermanentError(message);
      notify.error(message);
      return;
    }
    try {
      await rejectPermanent.mutateAsync({ propertyId: rejectPermanentDialog.property_id, reason });
      notify.success(LISTING_PERMANENTLY_REJECTED_TOAST);
      setRejectPermanentDialog(null);
      setRejectPermanentReason("");
      setRejectPermanentError(null);
    } catch (error) {
      notify.error(getApiErrorMessage(error, LISTING_PERMANENT_REJECT_FAILED_TOAST));
    }
  };

  const activeTabLabel = MODERATION_TABS.find((t) => t.value === activeTab)?.label ?? activeTab;

  return (
    <div className="mx-auto max-w-5xl space-y-8">
      <div>
        <h1 className="text-3xl font-bold tracking-tight text-heading">
          Property moderation
        </h1>
        <p className="mt-2 text-sm text-gray-600 dark:text-gray-300">
          Review submitted listings and verify, reject, or revoke them.
        </p>
      </div>

      <div className="flex flex-wrap gap-2 rounded-xl border border-gray-200 bg-white p-2 dark:border-gray-800 dark:bg-gray-900">
        {MODERATION_TABS.map(({ value, label }) => (
          <Button
            key={value}
            type="button"
            variant={activeTab === value ? "primary" : "ghost"}
            size="sm"
            onClick={() => handleTabChange(value)}
          >
            {label}
          </Button>
        ))}
      </div>

      <section className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-xl font-semibold text-heading">
            {activeTabLabel}
          </h2>
          {verifiedOnly && activeTab === "all" ? (
            <>
              <Badge variant="default">Verified only</Badge>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setVerifiedOnly(false)}
              >
                Clear filter
              </Button>
            </>
          ) : null}
        </div>
        {displayedProperties.length === 0 ? (
          <EmptyState
            title={
              verifiedOnly && activeTab === "all"
                ? "No verified listings"
                : `No ${activeTabLabel.toLowerCase()} listings`
            }
            description="Listings in this moderation status will appear here."
          />
        ) : (
          <div className="space-y-4">
            {displayedProperties.map((property) => {
              const derivedCta =
                activeTab === MODERATION_STATUS.revoked
                  ? getAdminRevocationCta(property.moderation_status, property.has_instruction)
                  : activeTab === MODERATION_STATUS.adminRejected
                    ? getAdminRejectionCta(property.moderation_status, property.has_instruction)
                    : null;

              return (
                <PropertyModerationCard
                  key={property.property_id}
                  property={property}
                  reason={reasons[property.property_id] ?? ""}
                  onReasonChange={(value) => setReason(property.property_id, value)}
                  isHistorical={isHistoricalTab}
                  isActing={
                    (adminApproveProperty.isPending &&
                      adminApproveProperty.variables === property.property_id) ||
                    (adminRejectProperty.isPending &&
                      adminRejectProperty.variables?.propertyId === property.property_id) ||
                    (revokeProperty.isPending &&
                      revokeProperty.variables?.propertyId === property.property_id) ||
                    (reinstateProperty.isPending &&
                      reinstateProperty.variables === property.property_id)
                  }
                  onVerify={() => void handleVerify(property.property_id)}
                  onReject={() => void handleReject(property.property_id)}
                  onRevoke={() => void handleRevoke(property.property_id)}
                  onReinstate={() => void handleReinstate(property.property_id)}
                  derivedCta={derivedCta}
                  onRejectPermanent={() => {
                    setRejectPermanentDialog(property);
                    setRejectPermanentError(null);
                  }}
                />
              );
            })}
          </div>
        )}
        {isHistoricalTab && (historyPage > 0 || hasNextHistoryPage) ? (
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm text-gray-500 dark:text-gray-400">
              Page {historyPage + 1}
            </p>
            <div className="flex gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={historyPage === 0}
                onClick={() => setHistoryPage((page) => Math.max(0, page - 1))}
              >
                Previous
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={!hasNextHistoryPage}
                onClick={() => setHistoryPage((page) => page + 1)}
              >
                Next
              </Button>
            </div>
          </div>
        ) : null}
      </section>

      <Dialog
        open={Boolean(rejectPermanentDialog)}
        onOpenChange={(open) => {
          if (!open) {
            setRejectPermanentDialog(null);
            setRejectPermanentReason("");
            setRejectPermanentError(null);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Permanently reject listing</DialogTitle>
            <DialogDescription>
              {rejectPermanentDialog ? `This will permanently reject "${rejectPermanentDialog.title}". The agent cannot resubmit.` : ""}
            </DialogDescription>
          </DialogHeader>
          <Input
            label="Rejection reason"
            placeholder="Required reason"
            value={rejectPermanentReason}
            error={rejectPermanentError ?? undefined}
            onChange={(event) => {
              setRejectPermanentReason(event.target.value);
              if (rejectPermanentError) setRejectPermanentError(null);
            }}
          />
          <DialogFooter>
            <DialogClose render={<Button type="button" variant="secondary" />}>Cancel</DialogClose>
            <Button
              type="button"
              variant="destructive"
              loading={rejectPermanent.isPending}
              onClick={() => void handleRejectPermanent()}
            >
              Reject permanently
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
