"use client";

import { useMemo, useState } from "react";
import { formatMembershipDate } from "@/features/agencies/components/membershipHistory";
import { PairAmbientText } from "@/features/agencies/components/MembershipHistoryList";
import Link from "next/link";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { z } from "zod";
import {
  Building2,
  CheckCircle2,
  Clock,
  Home,
  List,
  Users,
  XCircle,
  AlertCircle,
  ArrowUpRight,
  FileText,
  Activity,
  Eye,
  BarChart,
} from "lucide-react";
import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  FormError,
  Input,
} from "@/components";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { useAuth } from "@/features/auth/AuthContext";
import { useAgentRoleGate } from "@/hooks/useAgentRoleGate";
import { notify } from "@/lib/toast";
import {
  AGENCY_PROFILE_UPDATE_FAILED_TOAST,
  AGENCY_PROFILE_UPDATED_TOAST,
  LISTING_APPROVE_FAILED_TOAST,
  LISTING_APPROVED_TO_ADMIN_TOAST,
  LISTING_RECALL_FAILED_TOAST,
  LISTING_RECALLED_TOAST,
  LISTING_REJECTED_TOAST,
  OWNERSHIP_TRANSFER_FAILED_TOAST,
  OWNERSHIP_TRANSFERRED_TOAST,
  REJECT_LISTING_FAILED_TOAST,
  VERIFICATION_REQUESTED_TOAST,
  VERIFICATION_REQUEST_FAILED_TOAST,
  resolveReasonRequiredToast,
} from "@/lib/toast-vocabulary";
import { ApiError } from "@/lib/api/client";
import {
  useAgencies,
  useAgencyAgents,
  useAgencyStats,
  useAgencyProfile,
  useUpdateAgencyProfile,
  useTransferOwnership,
  useRequestVerification,
} from "@/features/agencies/hooks";
import {
  useAgencyApproveProperty,
  useAgencyQueue,
  useAgencyInventory,
  usePendingAdmin,
  useAgencyRejectProperty,
  useRecallPropertyFromAdminReview,
} from "@/features/properties/hooks";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ConfirmDestructiveDialog } from "@/components/ui/ConfirmDestructiveDialog";
import { useGatedAction } from "@/hooks/useGatedAction";
import { emptyGate1Context } from "@/lib/gate-registry";
import {
  isVerifiedAgency,
  isUnverifiedAgency,
  agencyInoperativeReason,
} from "@/features/agencies/lib/verification";
import { AgencyOwnerDashboardSkeleton } from "./AgencyOwnerDashboardSkeleton";
const CLICKABLE_CARD_CLASS =
  "cursor-pointer transition-colors hover:bg-gray-50 dark:hover:bg-gray-800/50";

const agencyProfileSchema = z.object({
  name: z.string().trim().min(2, "Agency name is required"),
  description: z.string().trim().optional(),
  address: z.string().trim().optional(),
  website_url: z.union([z.url("Use a valid website URL"), z.literal("")]).optional(),
  logo_url: z.union([z.url("Use a valid logo URL"), z.literal("")]).optional(),
});

type AgencyProfileFormValues = z.infer<typeof agencyProfileSchema>;

type RejectDialogState = {
  propertyId: number;
  propertyTitle: string;
};

export function AgencyOwnerDashboardClient() {
  const gate = useAgentRoleGate();
  const { user } = useAuth();
  const [isEditingAgencyProfile, setIsEditingAgencyProfile] = useState(false);
  const [rejectDialog, setRejectDialog] = useState<RejectDialogState | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [isTransferDialogOpen, setIsTransferDialogOpen] = useState(false);
  const [transferTargetUserId, setTransferTargetUserId] = useState<number | null>(null);
  const [transferReason, setTransferReason] = useState("");
  const [transferDemoteChoice, setTransferDemoteChoice] = useState<"agent" | "seeker" | null>(null);
  const [transferConfirmStep, setTransferConfirmStep] = useState(false);
  const userAgencyId = user?.agency_id;
  const userEmail = user?.email;
  const shouldLoadAgencyDirectory = gate.isAllowed && typeof userAgencyId !== "number";
  const agencyProfileQuery = useAgencyProfile(userAgencyId ?? "");
  const agenciesQuery = useAgencies(shouldLoadAgencyDirectory);
  const transferOwnership = useTransferOwnership();
  const requestVerification = useRequestVerification();

  const agency = useMemo(() => {
    if (typeof userAgencyId === "number") {
      return agencyProfileQuery.data;
    }

    const email = userEmail?.toLowerCase();

    if (!email) {
      return undefined;
    }

    return (agenciesQuery.data ?? []).find(
      (candidate) => candidate.owner_email?.toLowerCase() === email,
    );
  }, [agenciesQuery.data, agencyProfileQuery.data, userAgencyId, userEmail]);

  const agencyId = agency?.agency_id;
  const agencyAgentsQuery = useAgencyAgents(agencyId ?? "", "all", Boolean(agencyId));
  const statsQuery = useAgencyStats(agencyId ?? undefined, Boolean(agencyId), "include");
  const agencyQueueQuery = useAgencyQueue(Boolean(agencyId));
  const pendingAdminQuery = usePendingAdmin(Boolean(agencyId));
  const agencyInventoryQuery = useAgencyInventory(Boolean(agencyId));
  const approveListing = useAgencyApproveProperty();
  const rejectListing = useAgencyRejectProperty();
  const recallListing = useRecallPropertyFromAdminReview();
  const updateAgencyProfile = useUpdateAgencyProfile(agencyId);
  const agencyProfileForm = useForm<AgencyProfileFormValues>({
    resolver: zodResolver(agencyProfileSchema),
    defaultValues: {
      name: "",
      description: "",
      address: "",
      website_url: "",
      logo_url: "",
    },
  });

  const handleStartAgencyProfileEdit = () => {
    if (!agency) {
      return;
    }

    agencyProfileForm.reset({
      name: agency.name,
      description: agency.description ?? "",
      address: agency.address ?? "",
      website_url: agency.website_url ?? "",
      logo_url: agency.logo_url ?? "",
    });
    setIsEditingAgencyProfile(true);
  };

  const handleRejectListing = async () => {
    if (!rejectDialog) return;
    const reason = rejectReason.trim();
    if (!reason) {
      notify.error(resolveReasonRequiredToast("rejecting", "this listing"));
      return;
    }
    try {
      await rejectListing.mutateAsync({ propertyId: rejectDialog.propertyId, reason });
      notify.success(LISTING_REJECTED_TOAST);
      setRejectDialog(null);
      setRejectReason("");
    } catch {
      notify.error(REJECT_LISTING_FAILED_TOAST);
    }
  };

  // Queue approve + recall run through registry Profile-A gates (item 5
  // migration, was direct-fire): confirm-only dialog, then POST.
  const approveListingGate = useGatedAction<number>("property_agency_approve", {
    buildContext: () => emptyGate1Context(user?.user_id ?? null),
    invoke: (propertyId) => approveListing.mutateAsync(propertyId),
    title: "Approve listing",
    successToast: LISTING_APPROVED_TO_ADMIN_TOAST,
    errorFallback: LISTING_APPROVE_FAILED_TOAST,
  });

  const recallListingGate = useGatedAction<number>("property_recall_from_admin", {
    buildContext: () => emptyGate1Context(user?.user_id ?? null),
    invoke: (propertyId) => recallListing.mutateAsync(propertyId),
    title: "Recall from admin",
    successToast: LISTING_RECALLED_TOAST,
    errorFallback: LISTING_RECALL_FAILED_TOAST,
  });

  const requestVerificationGate = useGatedAction<number>("request_verification", {
    buildContext: () => emptyGate1Context(user?.user_id ?? null),
    invoke: (targetAgencyId) => requestVerification.mutateAsync(targetAgencyId),
    title: "Request verification",
    successToast: VERIFICATION_REQUESTED_TOAST,
    errorFallback: VERIFICATION_REQUEST_FAILED_TOAST,
  });

  const handleRecallListing = (propertyId: number) => {
    recallListingGate.attempt(propertyId);
  };

  const handleTransferOwnership = async () => {
    if (!agencyId || !transferTargetUserId || !transferReason.trim() || !transferDemoteChoice) {
      return;
    }
    try {
      await transferOwnership.mutateAsync({
        agencyId,
        payload: {
          new_owner_user_id: transferTargetUserId,
          reason: transferReason.trim(),
          demote_existing_owner_to_agent: transferDemoteChoice === "agent",
        },
      });
      notify.success(OWNERSHIP_TRANSFERRED_TOAST);
      setIsTransferDialogOpen(false);
      setTransferTargetUserId(null);
      setTransferReason("");
      setTransferDemoteChoice(null);
      setTransferConfirmStep(false);
    } catch (error) {
      const message =
        error instanceof ApiError && typeof error.detail === "string"
          ? error.detail
          : OWNERSHIP_TRANSFER_FAILED_TOAST;
      notify.error(message);
    }
  };

  const activeAgents = useMemo(() => {
    return (agencyAgentsQuery.data ?? []).filter(
      (agent) => agent.membership_status === "active" && !agent.is_agency_owner,
    );
  }, [agencyAgentsQuery.data]);

  const handleCancelAgencyProfileEdit = () => {
    setIsEditingAgencyProfile(false);
    agencyProfileForm.clearErrors();
  };

  const handleUpdateAgencyProfile = async (values: AgencyProfileFormValues) => {
    try {
      await updateAgencyProfile.mutateAsync({
        name: values.name,
        description: values.description?.trim() || null,
        address: values.address?.trim() || null,
        website_url: values.website_url?.trim() || null,
        logo_url: values.logo_url?.trim() || null,
      });
      notify.success(AGENCY_PROFILE_UPDATED_TOAST);
      setIsEditingAgencyProfile(false);
    } catch (error) {
      const message =
        error instanceof ApiError && typeof error.detail === "string"
          ? error.detail
          : AGENCY_PROFILE_UPDATE_FAILED_TOAST;
      agencyProfileForm.setError("root", {
        type: "server",
        message,
      });
    }
  };

  const isAgencyLoading =
    typeof userAgencyId === "number"
      ? agencyProfileQuery.isLoading
      : agenciesQuery.isLoading;
  const isAgencyError =
    typeof userAgencyId === "number"
      ? agencyProfileQuery.isError
      : agenciesQuery.isError;

  if (gate.isChecking || !gate.isAllowed || isAgencyLoading) {
    return <AgencyOwnerDashboardSkeleton />;
  }

  if (isAgencyError) {
    return (
      <ErrorState
        title="Could not load agency dashboard"
        message="There was a problem loading the agency profile."
        onRetry={() => {
          if (typeof userAgencyId === "number") {
            void agencyProfileQuery.refetch();
            return;
          }

          void agenciesQuery.refetch();
        }}
      />
    );
  }

  if (!agency) {
    return (
      <EmptyState
        title="No agency profile found"
        description="Agency owner account is active, but no approved agency profile was matched to the account email."
      />
    );
  }

  const statsData = statsQuery.data;
  const statsListingCount = agency.property_count;
  const statsAgentCount = agency.agent_count;

  return (
    <div className="mx-auto max-w-[1440px] space-y-10 px-6">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-sm font-semibold uppercase tracking-wide text-primary ">
            Agency dashboard
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-gray-900 dark:text-white">
            {agency.name}
          </h1>
        </div>
      </div>

      <section className="rounded-xl border border-gray-200 bg-white p-6 dark:border-gray-800 dark:bg-gray-900">
        <div className="flex flex-col justify-between gap-4 md:flex-row md:items-start">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <Building2 className="h-5 w-5 text-gray-400" />
              <span className="text-lg font-semibold text-gray-900 dark:text-white">
                {agency.name}
              </span>
              <Badge>{agency.status}</Badge>
              {isVerifiedAgency(agency) ? (
                <Badge variant="success">Verified</Badge>
              ) : (
                <Badge variant="warning">Unverified</Badge>
              )}
            </div>
            {agency.description ? (
              <p className="max-w-2xl text-sm leading-6 text-gray-500 dark:text-gray-400">
                {agency.description}
              </p>
            ) : null}
            {agency.status_reason ? (
              <div className="max-w-2xl">
                <PairAmbientText text={agency.status_reason} tone="caution" size="xs" />
              </div>
            ) : null}
          </div>
          <div className="flex shrink-0 gap-2">
            <Link
              href={`/agencies/${agency.agency_id}`}
              className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3.5 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700"
            >
              View profile <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
            <Button type="button" variant="secondary" size="sm" onClick={handleStartAgencyProfileEdit}>
              Edit profile
            </Button>
            <Button type="button" variant="destructive" size="sm" onClick={() => setIsTransferDialogOpen(true)}>
              Transfer ownership
            </Button>
          </div>
        </div>
        <div className="mt-5 grid gap-5 border-t border-gray-100 pt-5 text-sm md:grid-cols-3 dark:border-gray-800">
          <div className="space-y-1">
            <p className="text-xs font-medium uppercase tracking-wide text-gray-400">Contact</p>
            <p className="text-gray-900 dark:text-white">{agency.email ?? "Email unavailable"}</p>
            <p className="text-gray-500">{agency.phone_number ?? "Phone unavailable"}</p>
          </div>
          <div className="space-y-1">
            <p className="text-xs font-medium uppercase tracking-wide text-gray-400">Owner</p>
            <p className="text-gray-900 dark:text-white">{agency.owner_name ?? user?.first_name ?? "Owner"}</p>
            <p className="text-gray-500">{agency.owner_email ?? user?.email ?? "Email unavailable"}</p>
          </div>
          <div className="space-y-1">
            <p className="text-xs font-medium uppercase tracking-wide text-gray-400">Address</p>
            <p className="text-gray-900 dark:text-white">{agency.address ?? "Address unavailable"}</p>
          </div>
        </div>
      </section>

      {isUnverifiedAgency(agency) && (
        <section className="rounded-xl border border-amber-200 bg-amber-50 p-6 dark:border-amber-900/30 dark:bg-amber-950/20">
          <div className="flex items-start gap-3">
            <AlertCircle className="h-6 w-6 text-amber-600 dark:text-amber-400 shrink-0" />
            <div className="space-y-1">
              <p className="text-sm font-semibold text-amber-900 dark:text-amber-100">
                {agency.name} is not yet verified
              </p>
              <p className="text-sm text-amber-800 dark:text-amber-200">
                Verified agencies can send invitations and accept join requests.{" "}
                {agencyInoperativeReason(agency)}
              </p>
            </div>
          </div>
          <div className="mt-4 flex items-center gap-2">
            <Button
              type="button"
              variant="primary"
              loading={requestVerification.isPending}
              onClick={() => requestVerificationGate.attempt(agency.agency_id)}
            >
              Request verification
            </Button>
          </div>
        </section>
      )}

      <section>
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          <Link
            href="/account/listings"
            className={`flex h-[120px] items-center gap-4 rounded-xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-gray-900 ${CLICKABLE_CARD_CLASS}`}
            aria-label="Open Live listings drilldown"
          >
            <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-muted ">
              <Home className="h-6 w-6 text-primary " />
            </div>
            <div>
              <p className="text-3xl font-bold text-gray-900 dark:text-white">{statsListingCount}</p>
              <p className="text-sm font-medium text-gray-500">Live listings</p>
            </div>
          </Link>
          <Link
            href="/account/agency/members"
            className={`flex h-[120px] items-center gap-4 rounded-xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-gray-900 ${CLICKABLE_CARD_CLASS}`}
            aria-label="Open Roster agents drilldown"
          >
            <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-emerald-50 dark:bg-emerald-950/40">
              <Users className="h-6 w-6 text-emerald-600 dark:text-emerald-400" />
            </div>
            <div>
              <p className="text-3xl font-bold text-gray-900 dark:text-white">{statsAgentCount}</p>
              <p className="text-sm font-medium text-gray-500">Roster agents</p>
            </div>
          </Link>
          {statsData?.property_count !== undefined ? (
            <Link
              href="/account/listings"
              className={`flex h-[120px] items-center gap-4 rounded-xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-gray-900 ${CLICKABLE_CARD_CLASS}`}
              aria-label="Open Total properties drilldown"
            >
              <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-violet-50 dark:bg-violet-950/40">
                <Building2 className="h-6 w-6 text-violet-600 dark:text-violet-400" />
              </div>
              <div>
                <p className="text-3xl font-bold text-gray-900 dark:text-white">{statsData.property_count}</p>
                <p className="text-sm font-medium text-gray-500">Total properties</p>
              </div>
            </Link>
          ) : null}
          <div
            className={`flex h-[120px] items-center gap-4 rounded-xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-gray-900 ${CLICKABLE_CARD_CLASS}`}
            role="button"
            tabIndex={0}
            onClick={() => {
              const agencyQueueSection = document.getElementById("agency-queue");
              if (agencyQueueSection) {
                agencyQueueSection.scrollIntoView({ behavior: "smooth" });
              }
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                const agencyQueueSection = document.getElementById("agency-queue");
                if (agencyQueueSection) {
                  agencyQueueSection.scrollIntoView({ behavior: "smooth" });
                }
              }
            }}
            aria-label="Scroll to Agency Queue section"
          >
            <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-amber-50 dark:bg-amber-950/40">
              <Activity className="h-6 w-6 text-amber-600 dark:text-amber-400" />
            </div>
            <div>
              <p className="text-3xl font-bold text-gray-900 dark:text-white">
                {statsData?.listings_by_status
                  ? Object.entries(statsData.listings_by_status)
                      .filter(([s]) => s !== "live")
                      .reduce((sum, [, c]) => sum + c, 0)
                  : 0}
              </p>
              <p className="text-sm font-medium text-gray-500">Pending actions</p>
            </div>
          </div>
        </div>
      </section>

      {statsData?.listings_by_status ? (
        <section>
          <h2 className="mb-5 text-lg font-semibold text-gray-900 dark:text-white">
            Listings by status
          </h2>
          {Object.entries(statsData.listings_by_status)
            .filter(([s]) => s !== "live")
            .sort(([a], [b]) => a.localeCompare(b)).length > 0 ? (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {Object.entries(statsData.listings_by_status)
                .filter(([s]) => s !== "live")
                .sort(([a], [b]) => a.localeCompare(b))
                .map(([status, count]) => {
                  const statusMeta = {
                    draft: { icon: FileText, color: "text-gray-500 bg-gray-100 dark:bg-gray-800", label: "Draft, not yet submitted for agency review" },
                    agency_review: { icon: Clock, color: "text-amber-600 bg-amber-50 dark:bg-amber-950/40", label: "Awaiting decision" },
                    agency_rejected: { icon: XCircle, color: "text-red-600 bg-red-50 dark:bg-red-950/40", label: "Rejected at agency level" },
                    admin_review: { icon: Eye, color: "text-primary bg-muted ", label: "Awaiting admin decision" },
                    admin_rejected: { icon: AlertCircle, color: "text-red-600 bg-red-50 dark:bg-red-950/40", label: "Rejected by admin" },
                    revoked: { icon: XCircle, color: "text-red-600 bg-red-50 dark:bg-red-950/40", label: "Revoked from live" },
                  }[status] ?? { icon: List, color: "text-gray-500 bg-gray-100 dark:bg-gray-800", label: status.replace(/_/g, " ") };
                  const Icon = statusMeta.icon;
                  return (
                    <Link
                      key={status}
                      href={`/account/listings?status=${encodeURIComponent(status)}`}
                      className={`flex items-center gap-4 rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-gray-900 ${CLICKABLE_CARD_CLASS}`}
                      aria-label={`Open ${status.replace(/_/g, " ")} listings drilldown`}
                    >
                      <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${statusMeta.color}`}>
                        <Icon className="h-5 w-5" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-lg font-bold text-gray-900 dark:text-white">{count}</p>
                        <p className="text-xs font-medium uppercase tracking-wide text-gray-500">
                          {status.replace(/_/g, " ")}
                        </p>
                        <p className="mt-0.5 text-xs text-gray-400">{statusMeta.label}</p>
                      </div>
                    </Link>
                  );
                })}
            </div>
          ) : (
            <div className="rounded-xl border border-gray-200 bg-gray-50 p-6 text-center dark:border-gray-800 dark:bg-gray-900/50">
              <FileText className="mx-auto h-8 w-8 text-gray-300" />
              <p className="mt-2 text-sm font-medium text-gray-700 dark:text-gray-300">All listings are live</p>
              <p className="mt-1 text-xs text-gray-400 max-w-md mx-auto">
                This section breaks down the properties for {agency?.name ?? "the agency"} by moderation status &mdash;
                draft, awaiting agency review, rejected, awaiting admin review, or revoked.
                These cards populate automatically when listings enter non-live statuses.
              </p>
            </div>
          )}
        </section>
      ) : (
        <section>
          <h2 className="mb-5 text-lg font-semibold text-gray-900 dark:text-white">
            Listings by status
          </h2>
          <div className="rounded-xl border border-gray-200 bg-gray-50 p-6 text-center dark:border-gray-800 dark:bg-gray-900/50">
            <BarChart className="mx-auto h-8 w-8 text-gray-300" />
            <p className="mt-2 text-sm font-medium text-gray-700 dark:text-gray-300">Breakdown data loading</p>
            <p className="mt-1 text-xs text-gray-400 max-w-md mx-auto">
              Once loaded, each card here counts the properties for {agency?.name ?? "the agency"} in a given moderation
              status &mdash; draft, agency review, admin review, rejected, or revoked &mdash; enabling
              pipeline health tracking at a glance.
            </p>
          </div>
        </section>
      )}

      <section id="agency-queue">
        <div className="mb-4 flex items-center gap-3">
          <h2 className="text-lg font-semibold text-gray-900 dark:text-white">Agency Queue</h2>
          {agencyQueueQuery.data && agencyQueueQuery.data.length > 0 ? (
            <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-primary px-2.5 text-xs font-bold text-primary-foreground">
              {agencyQueueQuery.data.length}
            </span>
          ) : null}
        </div>
        {agencyQueueQuery.isLoading ? (
          <div className="flex items-center justify-center rounded-xl border border-gray-200 bg-white py-12 dark:border-gray-800 dark:bg-gray-900">
            <Clock className="h-5 w-5 animate-pulse text-gray-300" />
            <span className="ml-2 text-sm text-gray-400">Loading...</span>
          </div>
        ) : agencyQueueQuery.isError ? (
          <PairAmbientText text="Could not load agency queue." tone="danger" size="sm" />
        ) : !agencyQueueQuery.data || agencyQueueQuery.data.length === 0 ? (
          <div className="rounded-xl border border-gray-200 bg-gray-50 p-6 text-center dark:border-gray-800 dark:bg-gray-900/50">
            <CheckCircle2 className="mx-auto h-8 w-8 text-gray-300" />
            <p className="mt-2 text-sm text-gray-500">No listings awaiting review.</p>
            <p className="text-xs text-gray-400">New submissions from agents will appear here.</p>
          </div>
        ) : (
          <div className="overflow-hidden rounded-xl border border-gray-200 dark:border-gray-800">
            <div className="divide-y divide-gray-100 dark:divide-gray-800">
              {agencyQueueQuery.data.map((listing, index) => (
                <div
                  key={listing.property_id}
                  className={`flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between ${index % 2 === 0 ? "bg-white dark:bg-gray-900" : "bg-gray-50/80 dark:bg-gray-900/60"}`}
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-2">
                      <p className="truncate font-medium text-gray-900 dark:text-white">{listing.title}</p>
                      <Badge>Agency review</Badge>
                    </div>
                    {listing.owner_display_name ? (
                      <p className="text-sm text-gray-500">Agent: {listing.owner_display_name}</p>
                    ) : null}
                    <p className="text-xs text-gray-400">
                      Submitted {listing.created_at ? formatMembershipDate(listing.created_at) : "Unknown"}
                    </p>
                  </div>
                  <div className="flex shrink-0 gap-2">
                    <Button
                      type="button" size="sm"
                      loading={approveListing.isPending && approveListing.variables === listing.property_id}
                      onClick={() => approveListingGate.attempt(listing.property_id)}
                    >
                      Approve
                    </Button>
                    <Button
                      type="button" size="sm" variant="destructive"
                      onClick={() => { setRejectDialog({ propertyId: listing.property_id, propertyTitle: listing.title }); setRejectReason(""); }}
                    >
                      Reject
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      <section>
        <div className="mb-4 flex items-center gap-3">
          <h2 className="text-lg font-semibold text-gray-900 dark:text-white">
            Pending Admin
          </h2>
          {pendingAdminQuery.data && pendingAdminQuery.data.length > 0 ? (
            <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-violet-600 px-2.5 text-xs font-bold text-white">
              {pendingAdminQuery.data.length}
            </span>
          ) : null}
        </div>
        {pendingAdminQuery.isLoading ? (
          <div className="flex items-center justify-center rounded-xl border border-gray-200 bg-white py-12 dark:border-gray-800 dark:bg-gray-900">
            <Clock className="h-5 w-5 animate-pulse text-gray-300" />
            <span className="ml-2 text-sm text-gray-400">Loading...</span>
          </div>
        ) : pendingAdminQuery.isError ? (
          <PairAmbientText text="Could not load pending admin listings." tone="danger" size="sm" />
        ) : !pendingAdminQuery.data || pendingAdminQuery.data.length === 0 ? (
          <div className="rounded-xl border border-gray-200 bg-gray-50 p-6 text-center dark:border-gray-800 dark:bg-gray-900/50">
            <CheckCircle2 className="mx-auto h-8 w-8 text-gray-300" />
            <p className="mt-2 text-sm text-gray-500">No listings awaiting admin review.</p>
            <p className="text-xs text-gray-400">Listings approved by {agency?.name ?? "the agency"} will automatically enter admin review.</p>
          </div>
        ) : (
          <div className="overflow-hidden rounded-xl border border-gray-200 dark:border-gray-800">
            <div className="divide-y divide-gray-100 dark:divide-gray-800">
              {pendingAdminQuery.data.map((listing, index) => (
                <div
                  key={listing.property_id}
                  className={`flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between ${index % 2 === 0 ? "bg-white dark:bg-gray-900" : "bg-gray-50/80 dark:bg-gray-900/60"}`}
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-2">
                      <p className="truncate font-medium text-gray-900 dark:text-white">{listing.title}</p>
                      <Badge>Admin review</Badge>
                    </div>
                    {listing.owner_display_name ? (
                      <p className="text-sm text-gray-500">Agent: {listing.owner_display_name}</p>
                    ) : null}
                    <p className="text-xs text-gray-400">Approved for admin review</p>
                  </div>
                  <div className="flex shrink-0 gap-2">
                    <Button
                      type="button" size="sm" variant="secondary"
                      loading={recallListing.isPending && recallListing.variables === listing.property_id}
                      onClick={() => void handleRecallListing(listing.property_id)}
                    >
                      Recall
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      <section>
        <div className="mb-4 flex items-center gap-3">
          <h2 className="text-lg font-semibold text-gray-900 dark:text-white">
            Agency Inventory
          </h2>
          {agencyInventoryQuery.data && agencyInventoryQuery.data.length > 0 ? (
            <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-gray-200 px-2.5 text-xs font-bold text-gray-700 dark:bg-gray-700 dark:text-gray-200">
              {agencyInventoryQuery.data.length}
            </span>
          ) : null}
        </div>
        {agencyInventoryQuery.isLoading ? (
          <div className="flex items-center justify-center rounded-xl border border-gray-200 bg-white py-12 dark:border-gray-800 dark:bg-gray-900">
            <Clock className="h-5 w-5 animate-pulse text-gray-300" />
            <span className="ml-2 text-sm text-gray-400">Loading...</span>
          </div>
        ) : agencyInventoryQuery.isError ? (
          <PairAmbientText text="Could not load agency inventory." tone="danger" size="sm" />
        ) : !agencyInventoryQuery.data || agencyInventoryQuery.data.length === 0 ? (
          <div className="rounded-xl border border-gray-200 bg-gray-50 p-6 text-center dark:border-gray-800 dark:bg-gray-900/50">
            <Home className="mx-auto h-8 w-8 text-gray-300" />
            <p className="mt-2 text-sm text-gray-500">No live listings for {agency?.name ?? "the agency"}.</p>
            <p className="text-xs text-gray-400">Approved listings will appear here once they go live.</p>
          </div>
        ) : (
          <div className="overflow-hidden rounded-xl border border-gray-200 dark:border-gray-800">
            <table className="w-full">
              <thead>
                <tr className="border-b border-gray-100 bg-gray-50 text-left text-xs font-bold uppercase tracking-wide text-gray-500 dark:border-gray-800 dark:bg-gray-900/80 dark:text-gray-400">
                  <th className="px-4 py-3">Listing</th>
                  <th className="px-4 py-3">Agent</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                {agencyInventoryQuery.data.map((listing) => (
                  <tr key={listing.property_id} className="transition-colors hover:bg-gray-50 dark:hover:bg-gray-900/60">
                    <td className="px-4 py-3">
                      <Link
                        href={`/properties/${listing.property_id}`}
                        className="text-sm font-medium text-gray-900 hover:text-primary dark:text-white "
                      >
                        {listing.title}
                      </Link>
                    </td>
                    <td className="px-4 py-3 text-sm text-gray-500">
                      {listing.owner_display_name ?? "—"}
                    </td>
                    <td className="px-4 py-3">
                      <Badge variant="success">Live</Badge>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Link
                        href={`/properties/${listing.property_id}`}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-600 dark:hover:bg-gray-800 dark:hover:text-gray-300"
                      >
                        <Eye className="h-4 w-4" />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <Dialog
        open={Boolean(rejectDialog)}
        onOpenChange={(open) => { if (!open) { setRejectDialog(null); setRejectReason(""); } }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reject listing</DialogTitle>
            <DialogDescription>
              {rejectDialog ? `Provide a reason for rejecting "${rejectDialog.propertyTitle}".` : ""}
            </DialogDescription>
          </DialogHeader>
          <Input
            label="Rejection reason"
            placeholder="Required reason shown to the listing agent"
            value={rejectReason}
            onChange={(event) => setRejectReason(event.target.value)}
          />
          <DialogFooter>
            <DialogClose render={<Button type="button" variant="secondary" />}>Cancel</DialogClose>
            <Button
              type="button"
              variant="destructive"
              loading={rejectListing.isPending}
              disabled={!rejectReason.trim()}
              onClick={() => void handleRejectListing()}
            >
              Reject
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Sheet open={isEditingAgencyProfile} onOpenChange={setIsEditingAgencyProfile}>
        <SheetContent side="right" className="sm:max-w-lg">
          <SheetHeader>
            <SheetTitle>Edit agency profile</SheetTitle>
            <SheetDescription>
              Update the public fields shown on your agency profile page.
            </SheetDescription>
          </SheetHeader>
          <form
            className="space-y-4"
            onSubmit={(event) => void agencyProfileForm.handleSubmit(handleUpdateAgencyProfile)(event)}
          >
            <div className="grid gap-4">
              <Input label="Agency name" error={agencyProfileForm.formState.errors.name?.message} {...agencyProfileForm.register("name")} />
              <Input label="Website URL" placeholder="https://example.com" error={agencyProfileForm.formState.errors.website_url?.message} {...agencyProfileForm.register("website_url")} />
              <Input label="Logo URL" placeholder="https://example.com/logo.png" error={agencyProfileForm.formState.errors.logo_url?.message} {...agencyProfileForm.register("logo_url")} />
              <Input label="Address" error={agencyProfileForm.formState.errors.address?.message} {...agencyProfileForm.register("address")} />
            </div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-200">
              Description
              <textarea
                rows={4}
                className="mt-1 block w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:border-ring focus:ring-2 focus:ring-ring/20 focus:outline-none dark:border-gray-700 dark:bg-gray-950 dark:text-white"
                {...agencyProfileForm.register("description")}
              />
            </label>
            <FormError error={agencyProfileForm.formState.errors.root?.message} size="sm" />
            <div className="flex flex-wrap gap-2">
              <Button type="submit" loading={updateAgencyProfile.isPending}>Save profile</Button>
              <Button type="button" variant="secondary" onClick={handleCancelAgencyProfileEdit}>Cancel</Button>
            </div>
          </form>
        </SheetContent>
      </Sheet>

      <Dialog open={isTransferDialogOpen} onOpenChange={(open) => {
        setIsTransferDialogOpen(open);
        if (!open) {
          setTransferTargetUserId(null);
          setTransferReason("");
          setTransferDemoteChoice(null);
          setTransferConfirmStep(false);
        }
      }}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Transfer agency ownership</DialogTitle>
            <DialogDescription>
              {transferConfirmStep
                ? "This action is immediate and irreversible. Full agency ownership will be reassigned."
                : `Transfer ownership of ${agency?.name ?? "the agency"} to an active agent member.`}
            </DialogDescription>
          </DialogHeader>
          {!transferConfirmStep ? (
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-200">
                  Select new owner (active agent)
                </label>
                <select
                  className="mt-1 block w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:border-ring focus:ring-2 focus:ring-ring/20 focus:outline-none dark:border-gray-700 dark:bg-gray-950 dark:text-white"
                  value={transferTargetUserId ?? ""}
                  onChange={(e) => setTransferTargetUserId(e.target.value ? Number(e.target.value) : null)}
                >
                  <option value="">Choose an agent...</option>
                  {activeAgents.map((agent) => (
                    <option key={agent.user_id} value={agent.user_id}>
                      {agent.display_name} ({agent.email})
                    </option>
                  ))}
                </select>
                {activeAgents.length === 0 ? (
                  <p className="mt-1 text-xs text-amber-600 dark:text-amber-400">
                    No active agents available. Add agents to {agency?.name ?? "the agency"} first.
                  </p>
                ) : null}
              </div>
              <Input
                label="Reason for transfer"
                placeholder="Required, shown in audit trail"
                value={transferReason}
                onChange={(e) => setTransferReason(e.target.value)}
              />
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-200 mb-2">
                  What happens to access?
                </label>
                <div className="space-y-2">
                  <label className="flex items-start gap-2 cursor-pointer">
                    <input
                      type="radio"
                      name="demoteChoice"
                      value="agent"
                      checked={transferDemoteChoice === "agent"}
                      onChange={() => setTransferDemoteChoice("agent")}
                      className="mt-0.5"
                    />
                    <div>
                      <p className="text-sm font-medium text-gray-900 dark:text-white">Continue as an agent at {agency?.name ?? "the agency"}</p>
                      <p className="text-xs text-gray-500 dark:text-gray-400">
                        Membership is retained and property listing remains available.
                      </p>
                    </div>
                  </label>
                  <label className="flex items-start gap-2 cursor-pointer">
                    <input
                      type="radio"
                      name="demoteChoice"
                      value="seeker"
                      checked={transferDemoteChoice === "seeker"}
                      onChange={() => setTransferDemoteChoice("seeker")}
                      className="mt-0.5"
                    />
                    <div>
                      <p className="text-sm font-medium text-gray-900 dark:text-white">Step down from {agency?.name ?? "the agency"} entirely</p>
                      <p className="text-xs text-gray-500 dark:text-gray-400">
                        Role reverts to seeker and your agency affiliation is cleared.
                      </p>
                    </div>
                  </label>
                </div>
              </div>
              <DialogFooter>
                <DialogClose render={<Button type="button" variant="secondary" />}>Cancel</DialogClose>
                <Button
                  type="button"
                  variant="destructive"
                  disabled={!transferTargetUserId || !transferReason.trim() || !transferDemoteChoice}
                  onClick={() => setTransferConfirmStep(true)}
                >
                  Continue to confirmation
                </Button>
              </DialogFooter>
            </div>
          ) : (
            <div className="space-y-4">
              <PairAmbientText tone="danger" size="sm" title="High-consequence action">
                <p className="text-xs">
                  Full ownership of <strong>{agency?.name}</strong> is transferred to{" "}
                  <strong>{activeAgents.find((a) => a.user_id === transferTargetUserId)?.display_name}</strong>.
                  This is immediate and cannot be undone — only admin intervention can reverse it.
                </p>
              </PairAmbientText>
              <DialogFooter>
                <Button type="button" variant="secondary" onClick={() => setTransferConfirmStep(false)}>
                  Go back
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  loading={transferOwnership.isPending}
                  onClick={() => void handleTransferOwnership()}
                >
                  Confirm transfer
                </Button>
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Registry-driven lifecycle confirms (item 5). */}
      <ConfirmDestructiveDialog
        {...approveListingGate.dialogProps}
        tokens={
          approveListingGate.seed === null
            ? {}
            : {
                name:
                  agencyQueueQuery.data?.find((p) => p.property_id === approveListingGate.seed)
                    ?.title ?? "this listing",
              }
        }
      />
      <ConfirmDestructiveDialog
        {...recallListingGate.dialogProps}
        tokens={
          recallListingGate.seed === null
            ? {}
            : {
                name:
                  pendingAdminQuery.data?.find((p) => p.property_id === recallListingGate.seed)
                    ?.title ?? "this listing",
              }
        }
      />
      <ConfirmDestructiveDialog
        {...requestVerificationGate.dialogProps}
        tokens={{ agency: agency.name }}
      />
    </div>
  );
}
