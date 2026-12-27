"use client";

import Link from "next/link";
import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useRouter } from "next/navigation";
import { PairAmbientText } from "@/features/agencies/components/MembershipHistoryList";
import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  LoadingState,
  Skeleton,
} from "@/components";
import { useAuth } from "@/features/auth/AuthContext";
import { useAgentRoleGate } from "@/hooks/useAgentRoleGate";
import { useGatedAction } from "@/hooks/useGatedAction";
import { emptyGate1Context } from "@/lib/gate-registry";
import { ConfirmDestructiveDialog } from "@/components/ui/ConfirmDestructiveDialog";
import { useUserProfile } from "@/hooks/useUserProfile";
import { useAgencyProfiles } from "@/features/agencies/hooks";
import {
  useAgencyInventory,
  useAgencyOwnerListings,
  useAgentProfileByUser,
  useAdminProperties,
  useDeleteProperty,
  useOwnerListings,
  usePropertyImages,
  usePublicMarketplace,
  useAgencyApproveProperty,
  useAgencyRejectProperty,
  useRecallPropertyFromAdminReview,
  useResubmitProperty,
  useSubmitPropertyForReview,
  useSubmitPropertyToAdmin,
  useWithdrawPropertyFromReview,
  useInstructAgent,
} from "@/features/properties/hooks";
import { notify } from "@/lib/toast";
import {
  AGENT_REJECT_REASON_REQUIRED_TOAST,
  INSTRUCTION_SEND_FAILED_TOAST,
  INSTRUCTION_SENT_TOAST,
  LISTING_APPROVE_FAILED_TOAST,
  LISTING_APPROVED_TO_ADMIN_TOAST,
  LISTING_DELETE_FAILED_TOAST,
  LISTING_DELETED_TOAST,
  LISTING_RECALL_TO_AGENCY_FAILED_TOAST,
  LISTING_RECALLED_TO_AGENCY_TOAST,
  LISTING_REJECTED_TOAST_BARE,
  LISTING_RESUBMIT_FAILED_TOAST,
  LISTING_RESUBMITTED_TOAST,
  LISTING_SUBMIT_FOR_REVIEW_FAILED_TOAST,
  LISTING_SUBMIT_TO_ADMIN_FAILED_TOAST,
  LISTING_SUBMITTED_FOR_REVIEW_TOAST,
  LISTING_SUBMITTED_TO_ADMIN_TOAST,
  LISTING_WITHDRAW_FAILED_TOAST,
  LISTING_WITHDRAWN_TOAST,
  REJECT_LISTING_FAILED_TOAST_BARE,
} from "@/lib/toast-vocabulary";
import { resolveListingDisplayName } from "@/lib/listing-display";
import {
  MODERATION_STATUS,
  moderationStatusBadgeVariant,
  moderationStatusLabel,
  shouldShowModerationReason,
} from "@/features/properties/lib/moderation";
import type { ModerationStatus, Property } from "@/types";

function formatPrice(price: string, currency: string | null) {
  const amount = Number(price);

  if (Number.isNaN(amount)) {
    return `${currency ?? "NGN"} ${price}`;
  }

  return `${currency ?? "NGN"} ${amount.toLocaleString()}`;
}

function ListingRowsSkeleton() {
  return (
    <div className="space-y-3">
      {Array.from({ length: 4 }).map((_, index) => (
        <Skeleton key={index} className="h-24 w-full rounded-2xl" />
      ))}
    </div>
  );
}

function AgentMembershipRestrictedState({
  status,
  reason,
}: {
  status?: string | null;
  reason?: string | null;
}) {
  return (
    <ErrorState
      title="Agency access restricted"
      message={
        reason
          ? `Your agency membership is ${status ?? "restricted"}: ${reason}`
          : "Your agency membership is restricted. Visit My Agencies to review the decision or request a review."
      }
    />
  );
}

type AgentListingTab =
  | "drafts"
  | "underReview"
  | "rejected"
  | "live"
  | "revoked"
  | "agencyInventory"
  | "marketplace";

type AgencyOwnerListingTab =
  | "drafts"
  | "agencyQueue"
  | "pendingAdmin"
  | "rejected"
  | "revoked"
  | "verifiedInventory"
  | "marketplace";

const AGENT_TABS: Array<{
  value: AgentListingTab;
  label: string;
  statuses: ModerationStatus[] | null;
}> = [
  { value: "drafts", label: "Drafts", statuses: [MODERATION_STATUS.draft] },
  {
    value: "underReview",
    label: "Under Review",
    statuses: [MODERATION_STATUS.agencyReview, MODERATION_STATUS.adminReview],
  },
  {
    value: "rejected",
    label: "Rejected",
    statuses: [MODERATION_STATUS.agencyRejected, MODERATION_STATUS.adminRejected],
  },
  { value: "live", label: "Live", statuses: [MODERATION_STATUS.live] },
  { value: "revoked", label: "Revoked", statuses: [MODERATION_STATUS.revoked] },
  { value: "agencyInventory", label: "Agency Inventory", statuses: [MODERATION_STATUS.live] },
  { value: "marketplace", label: "Public Marketplace", statuses: [MODERATION_STATUS.live] },
];

const AGENCY_OWNER_TABS: Array<{
  value: AgencyOwnerListingTab;
  label: string;
  statuses: ModerationStatus[] | null;
}> = [
  { value: "drafts", label: "Drafts", statuses: [MODERATION_STATUS.draft] },
  { value: "agencyQueue", label: "Agency Queue", statuses: [MODERATION_STATUS.agencyReview] },
  { value: "pendingAdmin", label: "Pending Admin", statuses: [MODERATION_STATUS.adminReview] },
  {
    value: "rejected",
    label: "Rejected",
    statuses: [MODERATION_STATUS.agencyRejected, MODERATION_STATUS.adminRejected],
  },
  { value: "revoked", label: "Revoked", statuses: [MODERATION_STATUS.revoked] },
  { value: "verifiedInventory", label: "Verified Inventory", statuses: [MODERATION_STATUS.live] },
  { value: "marketplace", label: "Public Marketplace", statuses: [MODERATION_STATUS.live] },
];

function filterListingsByStatuses(
  listings: Property[],
  statuses: ModerationStatus[] | null,
) {
  if (!statuses) {
    return listings;
  }

  return listings.filter((property) => statuses.includes(property.moderation_status));
}

export function AgentListingsManagerClient() {
  const router = useRouter();
  const deleteProperty = useDeleteProperty();
  const agencyApproveProperty = useAgencyApproveProperty();
  const agencyRejectProperty = useAgencyRejectProperty();
  const submitForReview = useSubmitPropertyForReview();
  const submitToAdmin = useSubmitPropertyToAdmin();
  const withdrawFromReview = useWithdrawPropertyFromReview();
  const resubmitProperty = useResubmitProperty();
  const recallFromAdmin = useRecallPropertyFromAdminReview();
  const instructAgent = useInstructAgent();
  const gate = useAgentRoleGate();
  const { user } = useAuth();

  // Listing lifecycle transitions run through registry Profile-A gates
  // (item 5 migration, was direct-fire): confirm-only dialog, then POST.
  // Submit/resubmit/agency-approve/add-to-admin run the operative Gate-1;
  // withdraw/recall stay ungated. Declared with the other hooks, above the
  // loading/error early returns.
  const submitForReviewGate = useGatedAction<number>("property_submit_for_review", {
    buildContext: agencyForProperty,
    invoke: (propertyId) => submitForReview.mutateAsync(propertyId),
    title: "Submit for review",
    successToast: LISTING_SUBMITTED_FOR_REVIEW_TOAST,
    errorFallback: LISTING_SUBMIT_FOR_REVIEW_FAILED_TOAST,
  });

  const submitToAdminGate = useGatedAction<number>("property_submit_to_admin", {
    buildContext: agencyForProperty,
    invoke: (propertyId) => submitToAdmin.mutateAsync(propertyId),
    title: "Submit to admin",
    successToast: LISTING_SUBMITTED_TO_ADMIN_TOAST,
    errorFallback: LISTING_SUBMIT_TO_ADMIN_FAILED_TOAST,
  });

  const withdrawFromReviewGate = useGatedAction<number>("property_withdraw_from_review", {
    buildContext: () => emptyGate1Context(user?.user_id ?? null),
    invoke: (propertyId) => withdrawFromReview.mutateAsync(propertyId),
    title: "Withdraw from review",
    successToast: LISTING_WITHDRAWN_TOAST,
    errorFallback: LISTING_WITHDRAW_FAILED_TOAST,
  });

  const resubmitPropertyGate = useGatedAction<number>("property_resubmit", {
    buildContext: agencyForProperty,
    invoke: (propertyId) => resubmitProperty.mutateAsync(propertyId),
    title: "Resubmit listing",
    successToast: LISTING_RESUBMITTED_TOAST,
    errorFallback: LISTING_RESUBMIT_FAILED_TOAST,
  });

  const recallFromAdminGate = useGatedAction<number>("property_recall_from_admin", {
    buildContext: () => emptyGate1Context(user?.user_id ?? null),
    invoke: (propertyId) => recallFromAdmin.mutateAsync(propertyId),
    title: "Recall from admin",
    successToast: LISTING_RECALLED_TO_AGENCY_TOAST,
    errorFallback: LISTING_RECALL_TO_AGENCY_FAILED_TOAST,
  });

  const agencyApproveGate = useGatedAction<number>("property_agency_approve", {
    buildContext: agencyForProperty,
    invoke: (propertyId) => agencyApproveProperty.mutateAsync(propertyId),
    title: "Approve listing",
    successToast: LISTING_APPROVED_TO_ADMIN_TOAST,
    errorFallback: LISTING_APPROVE_FAILED_TOAST,
  });
  const isAgencyOwner = gate.isAgencyOwner;
  const [agentTab, setAgentTab] = useState<AgentListingTab>("drafts");
  const [agencyOwnerTab, setAgencyOwnerTab] = useState<AgencyOwnerListingTab>("agencyQueue");
  const [rejectDialogOpen, setRejectDialogOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState("");
  const [rejectPropertyId, setRejectPropertyId] = useState<number | null>(null);
  const [instructDialogOpen, setInstructDialogOpen] = useState(false);
  const [instructPropertyId, setInstructPropertyId] = useState<number | null>(null);
  const [instructText, setInstructText] = useState("");
  const needsAgentProfile = gate.isAllowed && !gate.isAdmin && !isAgencyOwner;
  const profileQuery = useUserProfile(needsAgentProfile);
  const agentProfileQuery = useAgentProfileByUser(
    needsAgentProfile ? profileQuery.data?.user_id : undefined,
  );
  const agentListingsQuery = useOwnerListings(
    needsAgentProfile ? profileQuery.data?.user_id : undefined,
  );
  const agencyOwnerTabStatuses = isAgencyOwner
    ? (AGENCY_OWNER_TABS.find((tab) => tab.value === agencyOwnerTab)?.statuses ?? null)
    : null;
  const agencyOwnerListingsQuery = useAgencyOwnerListings(
    isAgencyOwner ? user?.agency_id : undefined,
    agencyOwnerTabStatuses,
  );
  const adminListingsQuery = useAdminProperties(
    gate.isAllowed && gate.isAdmin,
    MODERATION_STATUS.adminReview,
  );
  const agencyInventoryQuery = useAgencyInventory(
    !gate.isAdmin && !isAgencyOwner && agentTab === "agencyInventory",
  );
  const marketplaceQuery = usePublicMarketplace(
    !gate.isAdmin && (agentTab === "marketplace" || agencyOwnerTab === "marketplace"),
  );
  const listingsQuery = gate.isAdmin
    ? adminListingsQuery
    : isAgencyOwner
      ? agencyOwnerListingsQuery
      : agentListingsQuery;
  const agencyIds = Array.from(
    new Set(
      (listingsQuery.data ?? [])
        .map((property) => property.agency_id)
        .filter((agencyId): agencyId is number => typeof agencyId === "number"),
    ),
  );
  const agencyProfilesQuery = useAgencyProfiles(agencyIds);
  const agencyProfilesById = new Map(
    agencyIds.map((agencyId, index) => [
      agencyId,
      agencyProfilesQuery[index]?.data,
    ]),
  );

  function agencyForProperty(propertyId: number) {
    const property = listingsQuery.data?.find(
      (listing) => listing.property_id === propertyId,
    );
    const agencyId = property?.agency_id;
    return {
      ...emptyGate1Context(user?.user_id ?? null),
      agency: agencyId == null ? null : agencyProfilesById.get(agencyId),
    };
  }
  const hasAgentProfileError = needsAgentProfile && agentProfileQuery.isError;
  const hasUserProfileError = needsAgentProfile && profileQuery.isError;

  if (gate.isChecking || gate.isMembershipChecking) {
    return (
      <LoadingState
        fullPage
        message={gate.role === "admin" ? "Checking admin access..." : "Checking agent access..."}
      />
    );
  }

  if (gate.isMembershipRestricted) {
    return (
      <AgentMembershipRestrictedState
        status={gate.membershipStatus?.status}
        reason={gate.membershipStatus?.reason}
      />
    );
  }

  if (!gate.isAllowed) {
    return null;
  }

  if (
    (needsAgentProfile && (profileQuery.isLoading || agentProfileQuery.isLoading)) ||
    (isAgencyOwner && agencyOwnerListingsQuery.isLoading) ||
    (gate.isAdmin && adminListingsQuery.isLoading) ||
    (!gate.isAdmin && !isAgencyOwner && agentTab === "agencyInventory" && agencyInventoryQuery.isLoading) ||
    (!gate.isAdmin && (agentTab === "marketplace" || agencyOwnerTab === "marketplace") && marketplaceQuery.isLoading)
  ) {
    return (
      <LoadingState
        message={gate.isAdmin ? "Loading property moderation..." : "Loading your listings..."}
        fullPage
      />
    );
  }

  if (
    (needsAgentProfile && hasUserProfileError) ||
    (isAgencyOwner && agencyOwnerListingsQuery.isError) ||
    (gate.isAdmin && adminListingsQuery.isError) ||
    (!gate.isAdmin && !isAgencyOwner && agentTab === "agencyInventory" && agencyInventoryQuery.isError) ||
    (!gate.isAdmin && (agentTab === "marketplace" || agencyOwnerTab === "marketplace") && marketplaceQuery.isError)
  ) {
    return (
      <ErrorState
        title="Could not load your listing dashboard"
        message={
          gate.isAdmin
            ? "There was a problem loading the admin property moderation feed."
            : "There was a problem confirming your agent profile."
        }
        onRetry={() => {
          if (gate.isAdmin) {
            void adminListingsQuery.refetch();
            return;
          }

          void profileQuery.refetch();
          void agentProfileQuery.refetch();
        }}
      />
    );
  }

  const handleDelete = async (propertyId: number) => {
    if (!window.confirm("Delete this listing? This action cannot be undone.")) {
      return;
    }

    try {
      await deleteProperty.mutateAsync(propertyId);
      notify.success(LISTING_DELETED_TOAST);
    } catch {
      notify.error(LISTING_DELETE_FAILED_TOAST);
    }
  };

  const handleSubmitForReview = (propertyId: number) => {
    submitForReviewGate.attempt(propertyId);
  };

  const handleSubmitToAdmin = (propertyId: number) => {
    submitToAdminGate.attempt(propertyId);
  };

  const handleWithdraw = (propertyId: number) => {
    withdrawFromReviewGate.attempt(propertyId);
  };

  const handleResubmit = (propertyId: number) => {
    resubmitPropertyGate.attempt(propertyId);
  };

  const handleRecall = (propertyId: number) => {
    recallFromAdminGate.attempt(propertyId);
  };

  const handleAgencyApprove = (propertyId: number) => {
    agencyApproveGate.attempt(propertyId);
  };

  const handleAgencyReject = (propertyId: number) => {
    setRejectPropertyId(propertyId);
    setRejectReason("");
    setRejectDialogOpen(true);
  };

  const handleConfirmAgencyReject = async () => {
    if (!rejectReason.trim()) {
      notify.error(AGENT_REJECT_REASON_REQUIRED_TOAST);
      return;
    }

    if (rejectPropertyId === null) {
      return;
    }

    try {
      await agencyRejectProperty.mutateAsync({
        propertyId: rejectPropertyId,
        reason: rejectReason.trim(),
      });
      notify.success(LISTING_REJECTED_TOAST_BARE);
      setRejectDialogOpen(false);
      setRejectPropertyId(null);
      setRejectReason("");
    } catch {
      notify.error(REJECT_LISTING_FAILED_TOAST_BARE);
    }
  };

  const handleInstructAgent = async () => {
    if (!instructText.trim() || instructPropertyId === null) {
      return;
    }

    try {
      await instructAgent.mutateAsync({
        propertyId: instructPropertyId,
        instructionText: instructText.trim(),
      });
      notify.success(INSTRUCTION_SENT_TOAST);
      setInstructDialogOpen(false);
      setInstructPropertyId(null);
      setInstructText("");
    } catch {
      notify.error(INSTRUCTION_SEND_FAILED_TOAST);
    }
  };

  const openInstructDialog = (propertyId: number) => {
    setInstructPropertyId(propertyId);
    setInstructText("");
    setInstructDialogOpen(true);
  };

  const allListings = listingsQuery.data ?? [];
  const activeAgentTab = AGENT_TABS.find((tab) => tab.value === agentTab) ?? AGENT_TABS[0];
  const activeAgencyOwnerTab =
    AGENCY_OWNER_TABS.find((tab) => tab.value === agencyOwnerTab) ?? AGENCY_OWNER_TABS[0];

  let visibleListings: Property[];
  if (gate.isAdmin) {
    visibleListings = allListings;
  } else if (isAgencyOwner) {
    if (agencyOwnerTab === "marketplace") {
      visibleListings = marketplaceQuery.data ?? [];
    } else {
      visibleListings = filterListingsByStatuses(allListings, activeAgencyOwnerTab.statuses);
    }
  } else if (agentTab === "agencyInventory") {
    visibleListings = agencyInventoryQuery.data ?? [];
  } else if (agentTab === "marketplace") {
    visibleListings = marketplaceQuery.data ?? [];
  } else {
    visibleListings = filterListingsByStatuses(allListings, activeAgentTab.statuses);
  }

  const countFor = (statuses: ModerationStatus[] | null) =>
    filterListingsByStatuses(allListings, statuses).length;

  return (
    <div className="mx-auto max-w-[800px] space-y-8">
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

        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-3xl font-bold tracking-tight text-heading">
              {gate.isAdmin ? "Property moderation" : "My listings"}
            </h1>
            <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
              {gate.isAdmin
                ? "Review every property, including pending listings, from one moderation queue."
                : isAgencyOwner
                  ? "Review agent listings before they reach admin. Approve to send to admin, or reject with a reason."
                  : "Manage the properties you have published on RealtorNet."}
            </p>
          </div>
          {!gate.isAdmin ? (
            <Button onClick={() => router.push("/account/listings/new")}>
              New Listing
            </Button>
          ) : null}
        </div>
      </div>

      {listingsQuery.isLoading && !gate.isAdmin && agentTab !== "agencyInventory" && agentTab !== "marketplace" && agencyOwnerTab !== "marketplace" ? <ListingRowsSkeleton /> : null}
      {!gate.isAdmin && !isAgencyOwner && agentTab === "agencyInventory" && agencyInventoryQuery.isLoading ? <ListingRowsSkeleton /> : null}
      {!gate.isAdmin && (agentTab === "marketplace" || agencyOwnerTab === "marketplace") && marketplaceQuery.isLoading ? <ListingRowsSkeleton /> : null}

      {hasAgentProfileError ? (
        <ErrorState
          title="Could not load your existing listings"
          message="Your agent profile lookup failed, so the dashboard could not fetch your current listings. You can still create a new listing."
          onRetry={() => {
            void agentProfileQuery.refetch();
          }}
        />
      ) : null}

      {!listingsQuery.isLoading && listingsQuery.isError && agentTab !== "agencyInventory" && agentTab !== "marketplace" && agencyOwnerTab !== "marketplace" ? (
        <ErrorState
          title="Could not load listings"
          message="There was a problem loading your listings. Please try again."
          onRetry={() => {
            void listingsQuery.refetch();
          }}
        />
      ) : null}
      {!gate.isAdmin && !isAgencyOwner && agentTab === "agencyInventory" && !agencyInventoryQuery.isLoading && agencyInventoryQuery.isError ? (
        <ErrorState
          title="Could not load agency inventory"
          message="There was a problem loading agency listings."
          onRetry={() => {
            void agencyInventoryQuery.refetch();
          }}
        />
      ) : null}
      {!gate.isAdmin && (agentTab === "marketplace" || agencyOwnerTab === "marketplace") && !marketplaceQuery.isLoading && marketplaceQuery.isError ? (
        <ErrorState
          title="Could not load marketplace"
          message="There was a problem loading public listings."
          onRetry={() => {
            void marketplaceQuery.refetch();
          }}
        />
      ) : null}

      {isAgencyOwner && !gate.isAdmin ? (
        <div className="flex flex-wrap gap-2 rounded-xl border border-gray-200 bg-white p-2 dark:border-gray-800 dark:bg-gray-900">
          {AGENCY_OWNER_TABS.map(({ value, label, statuses }) => (
            <Button
              key={value}
              type="button"
              variant={agencyOwnerTab === value ? "primary" : "ghost"}
              size="sm"
              onClick={() => setAgencyOwnerTab(value)}
            >
              {label} ({countFor(statuses)})
            </Button>
          ))}
        </div>
      ) : null}

      {!isAgencyOwner && !gate.isAdmin ? (
        <div className="flex flex-wrap gap-2 rounded-xl border border-gray-200 bg-white p-2 dark:border-gray-800 dark:bg-gray-900">
          {AGENT_TABS.map(({ value, label, statuses }) => (
            <Button
              key={value}
              type="button"
              variant={agentTab === value ? "primary" : "ghost"}
              size="sm"
              onClick={() => setAgentTab(value)}
            >
              {label} ({countFor(statuses)})
            </Button>
          ))}
        </div>
      ) : null}

      {!hasAgentProfileError &&
      visibleListings.length === 0 &&
      (listingsQuery.isSuccess || agentTab === "agencyInventory" || agentTab === "marketplace" || agencyOwnerTab === "marketplace") &&
      !(agentTab === "agencyInventory" && agencyInventoryQuery.isLoading) &&
      !((agentTab === "marketplace" || agencyOwnerTab === "marketplace") && marketplaceQuery.isLoading) &&
      !(agentTab === "agencyInventory" && agencyInventoryQuery.isError) &&
      !((agentTab === "marketplace" || agencyOwnerTab === "marketplace") && marketplaceQuery.isError) ? (
        <EmptyState
          title={
            gate.isAdmin
              ? "There are no properties available for moderation right now."
              : isAgencyOwner
                ? "No listings in this queue."
                : agentTab === "agencyInventory"
                  ? "No listings in your agency's inventory."
                  : agentTab === "marketplace" || agencyOwnerTab === "marketplace"
                    ? "No listings available in the marketplace."
                    : "You have no listings yet. Create your first one."
          }
          action={
            !gate.isAdmin
              ? {
                  label: "New Listing",
                  onClick: () => router.push("/account/listings/new"),
                }
              : undefined
          }
        />
      ) : null}

      {!hasAgentProfileError &&
      !listingsQuery.isLoading &&
      !listingsQuery.isError &&
      visibleListings.length > 0 ? (
        <div className="space-y-4">
          {visibleListings.map((property) => {
            const status = property.moderation_status;
            const isDraft = status === MODERATION_STATUS.draft;
            const isAgencyReview = status === MODERATION_STATUS.agencyReview;
            const isAdminReview = status === MODERATION_STATUS.adminReview;
            const isAgencyRejected = status === MODERATION_STATUS.agencyRejected;
            const isAdminRejected = status === MODERATION_STATUS.adminRejected;
            const isRevoked = status === MODERATION_STATUS.revoked;
            const isLive = status === MODERATION_STATUS.live;
            const isRevokedOrAdminRejected = isRevoked || isAdminRejected;
            const isMediated = isRevokedOrAdminRejected && !property.has_instruction;
            const hasInstruction = !!(isRevokedOrAdminRejected && property.has_instruction);
            const isCreator = user?.user_id === property.user_id;
            const showCreatorTag = isAgencyOwner
              ? agencyOwnerTab === "agencyQueue" ||
                agencyOwnerTab === "verifiedInventory" ||
                agencyOwnerTab === "pendingAdmin"
              : agentTab === "drafts" ||
                agentTab === "underReview" ||
                agentTab === "rejected";
            const tabIsPublicContext = isAgencyOwner
              ? agencyOwnerTab === "pendingAdmin" || agencyOwnerTab === "marketplace"
              : agentTab === "live" || agentTab === "marketplace";
            const agentRevokedTab = !isAgencyOwner && !gate.isAdmin && agentTab === "revoked";
            const mediationMessage = agentRevokedTab && isRevoked && !hasInstruction
              ? "Your listing has been revoked. Await agency instructions."
              : isMediated && !isAgencyOwner
                ? "Your listing has been reviewed by the platform. Your agency will provide further instructions."
                : undefined;
            const statusBadgeOverride = agentRevokedTab && isRevoked && hasInstruction
              ? "Revoked, instruction received"
              : undefined;
            return (
              <ListingRow
                key={property.property_id}
                property={property}
                showCreatorTag={showCreatorTag}
                tabIsPublicContext={tabIsPublicContext}
                mediationMessage={mediationMessage}
                statusBadgeOverride={statusBadgeOverride}
                deleting={deleteProperty.isPending}
                lifecycleActing={
                  (submitForReview.isPending &&
                    submitForReview.variables === property.property_id) ||
                  (submitToAdmin.isPending &&
                    submitToAdmin.variables === property.property_id) ||
                  (withdrawFromReview.isPending &&
                    withdrawFromReview.variables === property.property_id) ||
                  (resubmitProperty.isPending &&
                    resubmitProperty.variables === property.property_id) ||
                  (recallFromAdmin.isPending &&
                    recallFromAdmin.variables === property.property_id)
                }
                agencyActing={
                  (agencyApproveProperty.isPending || agencyRejectProperty.isPending) &&
                  (
                    agencyApproveProperty.variables === property.property_id ||
                    agencyRejectProperty.variables?.propertyId === property.property_id
                  )
                }
                canEdit={
                  isMediated
                    ? false
                    : !gate.isAdmin && (isDraft || isAgencyRejected || (hasInstruction && isCreator) || isAdminRejected)
                }
                canDelete={
                  isMediated
                    ? false
                    : !gate.isAdmin && (isDraft || isAgencyRejected || (hasInstruction && isCreator))
                }
                showPendingNote={!gate.isAdmin && !isAgencyOwner && isAgencyReview}
                statusHint={
                  isAdminReview
                    ? "Awaiting admin review"
                    : isAgencyReview
                      ? "Awaiting agency review"
                      : null
                }
                onEdit={() => router.push(`/account/listings/${property.property_id}/edit`)}
                onDelete={() => void handleDelete(property.property_id)}
                onSubmitForReview={
                  !isAgencyOwner && isDraft
                    ? () => handleSubmitForReview(property.property_id)
                    : undefined
                }
                onSubmitToAdmin={
                  isAgencyOwner && isDraft
                    ? () => handleSubmitToAdmin(property.property_id)
                    : undefined
                }
                onWithdraw={
                  !isAgencyOwner && isAgencyReview
                    ? () => handleWithdraw(property.property_id)
                    : undefined
                }
                onResubmit={
                  hasInstruction && !isAgencyOwner
                    ? () => handleResubmit(property.property_id)
                    : !isAgencyOwner && (isAgencyRejected || isAdminRejected)
                      ? () => handleResubmit(property.property_id)
                      : undefined
                }
                onRecall={
                  isAgencyOwner && isAdminReview
                    ? () => handleRecall(property.property_id)
                    : undefined
                }
                onAgencyApprove={
                  isAgencyOwner && isAgencyReview
                    ? () => void handleAgencyApprove(property.property_id)
                    : undefined
                }
                onAgencyReject={
                  isAgencyOwner && isAgencyReview
                    ? () => handleAgencyReject(property.property_id)
                    : undefined
                }
                onInstruct={
                  isAgencyOwner && agencyOwnerTab === "revoked" && isRevoked && !property.has_instruction
                    ? () => openInstructDialog(property.property_id)
                    : undefined
                }
                instructSending={
                  !!(instructAgent.isPending && instructPropertyId === property.property_id)
                }
                instructionHeading={
                  isAgencyOwner && agencyOwnerTab === "revoked" && isRevoked && property.has_instruction
                    ? "Instruction sent"
                    : undefined
                }
                publicHref={isLive ? `/properties/${property.property_id}` : undefined}
              />
            );
          })}
        </div>
      ) : null}

      <Dialog open={rejectDialogOpen} onOpenChange={setRejectDialogOpen}>
        <DialogContent finalFocus={false}>
          <DialogHeader>
            <DialogTitle>Reject listing</DialogTitle>
            <DialogDescription>
              Enter a reason for rejecting this listing. This will be visible to the agent.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <label htmlFor="reject-reason" className="text-sm font-medium">
              Reason <span className="text-red-500">*</span>
            </label>
            <textarea
              id="reject-reason"
              rows={3}
              value={rejectReason}
              onChange={(event) => setRejectReason(event.target.value)}
              placeholder="Required before rejecting"
              className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 shadow-sm focus:ring-2 focus:ring-ring focus:outline-none dark:border-gray-700 dark:bg-gray-900 dark:text-white"
            />
            {!rejectReason.trim() ? (
              <p className="text-xs text-red-500">Reason is required</p>
            ) : null}
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="secondary"
              onClick={() => setRejectDialogOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={!rejectReason.trim()}
              onClick={() => void handleConfirmAgencyReject()}
            >
              Reject
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={instructDialogOpen} onOpenChange={setInstructDialogOpen}>
        <DialogContent finalFocus={false}>
          <DialogHeader>
            <DialogTitle>Instruct agent</DialogTitle>
            <DialogDescription>
              Provide instructions for the agent on how to proceed with this listing.
              The agent will see this text and their CTAs will be unlocked.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <label htmlFor="instruct-text" className="text-sm font-medium">
              Instruction <span className="text-red-500">*</span>
            </label>
            <textarea
              id="instruct-text"
              rows={5}
              value={instructText}
              onChange={(event) => setInstructText(event.target.value)}
              placeholder="e.g. Update the description, fix the price, and resubmit."
              className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 shadow-sm focus:ring-2 focus:ring-ring focus:outline-none dark:border-gray-700 dark:bg-gray-900 dark:text-white"
            />
            {!instructText.trim() ? (
              <p className="text-xs text-red-500">Instruction text is required</p>
            ) : null}
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="secondary"
              onClick={() => setInstructDialogOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={!instructText.trim()}
              loading={instructAgent.isPending}
              onClick={() => void handleInstructAgent()}
            >
              Send Instruction
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {/* Registry-driven lifecycle confirms (item 5). Seed-dependent
          listing names resolve beside JSX from gate.seed. */}
      <ConfirmDestructiveDialog
        {...submitForReviewGate.dialogProps}
        tokens={
          submitForReviewGate.seed === null
            ? {}
            : {
                name:
                  visibleListings.find((p) => p.property_id === submitForReviewGate.seed)?.title ??
                  "this listing",
              }
        }
      />
      <ConfirmDestructiveDialog
        {...submitToAdminGate.dialogProps}
        tokens={
          submitToAdminGate.seed === null
            ? {}
            : {
                name:
                  visibleListings.find((p) => p.property_id === submitToAdminGate.seed)?.title ??
                  "this listing",
              }
        }
      />
      <ConfirmDestructiveDialog
        {...withdrawFromReviewGate.dialogProps}
        tokens={
          withdrawFromReviewGate.seed === null
            ? {}
            : {
                name:
                  visibleListings.find((p) => p.property_id === withdrawFromReviewGate.seed)?.title ??
                  "this listing",
              }
        }
      />
      <ConfirmDestructiveDialog
        {...resubmitPropertyGate.dialogProps}
        tokens={
          resubmitPropertyGate.seed === null
            ? {}
            : {
                name:
                  visibleListings.find((p) => p.property_id === resubmitPropertyGate.seed)?.title ??
                  "this listing",
              }
        }
      />
      <ConfirmDestructiveDialog
        {...recallFromAdminGate.dialogProps}
        tokens={
          recallFromAdminGate.seed === null
            ? {}
            : {
                name:
                  visibleListings.find((p) => p.property_id === recallFromAdminGate.seed)?.title ??
                  "this listing",
              }
        }
      />
      <ConfirmDestructiveDialog
        {...agencyApproveGate.dialogProps}
        tokens={
          agencyApproveGate.seed === null
            ? {}
            : {
                name:
                  visibleListings.find((p) => p.property_id === agencyApproveGate.seed)?.title ??
                  "this listing",
              }
        }
      />
    </div>
  );
}

interface ListingRowProps {
  property: Property;
  deleting: boolean;
  lifecycleActing: boolean;
  agencyActing?: boolean;
  canEdit: boolean;
  canDelete: boolean;
  showPendingNote?: boolean;
  statusHint?: string | null;
  showCreatorTag?: boolean;
  tabIsPublicContext?: boolean;
  mediationMessage?: string | null;
  statusBadgeOverride?: string;
  onEdit: () => void;
  onDelete: () => void;
  onSubmitForReview?: () => void;
  onSubmitToAdmin?: () => void;
  onWithdraw?: () => void;
  onResubmit?: () => void;
  onRecall?: () => void;
  onAgencyApprove?: () => void;
  onAgencyReject?: () => void;
  onInstruct?: () => void;
  instructSending?: boolean;
  instructionHeading?: string;
  publicHref?: string;
}

function ListingRow({
  property,
  deleting,
  lifecycleActing,
  agencyActing,
  canEdit,
  canDelete,
  showPendingNote,
  statusHint,
  tabIsPublicContext,
  mediationMessage,
  statusBadgeOverride,
  onEdit,
  onDelete,
  onSubmitForReview,
  onSubmitToAdmin,
  onWithdraw,
  onResubmit,
  onRecall,
  onAgencyApprove,
  onAgencyReject,
  onInstruct,
  instructSending,
  instructionHeading,
  publicHref,
}: ListingRowProps) {
  const imagesQuery = usePropertyImages(property.property_id);
  const displayImage = imagesQuery.data?.[0] ?? null;

  return (
    <div className="mx-auto flex w-full max-w-[800px] flex-col gap-4 rounded-2xl border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-gray-900 sm:flex-row sm:items-center">
      <div className="aspect-video w-full overflow-hidden rounded-xl bg-gray-100 dark:bg-gray-800 sm:w-32 sm:flex-none">
        {displayImage ? (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={displayImage.image_url}
              alt={displayImage.caption ?? property.title}
              className="h-full w-full object-cover"
            />
          </>
        ) : (
          <div className="flex h-full w-full items-center justify-center text-xs font-medium uppercase tracking-wide text-gray-400 dark:text-gray-500">
            <span className={imagesQuery.isLoading ? "animate-pulse" : undefined}>
              Listing
            </span>
          </div>
        )}
      </div>

      <div className="min-w-0 flex-1">
        <div className="space-y-2">
          <Link
            href={`/properties/${property.property_id}`}
            className="block text-lg font-semibold text-heading hover:text-primary "
          >
            {property.title}
          </Link>
          <div className="space-y-1 text-sm text-gray-500 dark:text-gray-400">
            <p>{formatPrice(property.price, property.price_currency)}</p>
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-gray-100 px-2.5 py-1 text-xs font-medium text-gray-600 dark:bg-gray-800 dark:text-gray-300">
                {property.listing_status}
              </span>
              <Badge variant={moderationStatusBadgeVariant[property.moderation_status]}>
                {statusBadgeOverride ?? moderationStatusLabel[property.moderation_status]}
              </Badge>
              <span>{property.listing_type}</span>
              <span className="rounded-full bg-gray-100 px-2.5 py-1 text-xs font-medium text-gray-600 dark:bg-gray-800 dark:text-gray-300">
                {resolveListingDisplayName(
                  property.moderation_status,
                  property.owner_display_name,
                  property.agency_name,
                  tabIsPublicContext ?? false,
                )}
              </span>
            </div>
            {showPendingNote ? (
              <PairAmbientText
                text="Awaiting agency review. Your listing will be sent to admin after agency approval."
                tone="caution"
                size="xs"
              />
            ) : null}
            {statusHint && !showPendingNote ? (
              <p className="text-xs font-medium text-gray-500 dark:text-gray-400">
                {statusHint}
              </p>
            ) : null}
            {mediationMessage ? (
              <p className="rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-xs text-gray-600 dark:border-gray-800 dark:bg-gray-950 dark:text-gray-300">
                {mediationMessage}
              </p>
            ) : null}
            {property.instruction_text && property.has_instruction && (property.moderation_status === 'revoked' || property.moderation_status === 'admin_rejected') ? (
              <PairAmbientText tone="info" size="xs" title={instructionHeading ?? "From your agency:"}>
                <p className="text-xs">{property.instruction_text}</p>
              </PairAmbientText>
            ) : null}
            {shouldShowModerationReason(property.moderation_status) &&
            property.moderation_reason ? (
              <p className="rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-xs text-gray-600 dark:border-gray-800 dark:bg-gray-950 dark:text-gray-300">
                {moderationStatusLabel[property.moderation_status]} reason:{" "}
                {property.moderation_reason}
              </p>
            ) : null}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap gap-2 sm:ml-auto">
        {onAgencyReject ? (
          <Button
            variant="destructive"
            size="sm"
            loading={agencyActing}
            onClick={onAgencyReject}
          >
            Reject
          </Button>
        ) : null}
        {onAgencyApprove ? (
          <Button
            size="sm"
            loading={agencyActing}
            onClick={onAgencyApprove}
          >
            Approve
          </Button>
        ) : null}
        {onSubmitForReview ? (
          <Button size="sm" loading={lifecycleActing} onClick={onSubmitForReview}>
            Submit for Review
          </Button>
        ) : null}
        {onSubmitToAdmin ? (
          <Button size="sm" loading={lifecycleActing} onClick={onSubmitToAdmin}>
            Submit to Admin
          </Button>
        ) : null}
        {onWithdraw ? (
          <Button
            variant="secondary"
            size="sm"
            loading={lifecycleActing}
            onClick={onWithdraw}
          >
            Withdraw
          </Button>
        ) : null}
        {onResubmit ? (
          <Button size="sm" loading={lifecycleActing} onClick={onResubmit}>
            Resubmit
          </Button>
        ) : null}
        {onRecall ? (
          <Button variant="secondary" size="sm" loading={lifecycleActing} onClick={onRecall}>
            Recall
          </Button>
        ) : null}
        {publicHref ? (
          <Link
            href={publicHref}
            className="inline-flex h-7 items-center justify-center rounded-lg bg-secondary px-2.5 text-[0.8rem] font-medium text-secondary-foreground transition-all hover:bg-secondary/80"
          >
            View Listing
          </Link>
        ) : null}
        {onInstruct ? (
          <Button size="sm" loading={instructSending} onClick={onInstruct}>
            Instruct agent
          </Button>
        ) : null}
        {canEdit ? (
          <Button variant="secondary" size="sm" onClick={onEdit}>
            Edit
          </Button>
        ) : null}
        {canDelete ? (
          <Button variant="destructive" size="sm" loading={deleting} onClick={onDelete}>
            Delete
          </Button>
        ) : null}
      </div>
    </div>
  );
}
