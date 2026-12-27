"use client";

import { useState } from "react";
import Link from "next/link";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Badge, Button, Card, CardBody, FormError, Input, LoadingState } from "@/components";
import { ConfirmDestructiveDialog } from "@/components/ui/ConfirmDestructiveDialog";
import { useApplyForAgency, useMyAgencyMemberships } from "@/features/agencies/hooks";
import { useAuth } from "@/features/auth/AuthContext";
import { normalizeAppRole } from "@/features/auth/navigation";
import { useGatedAction } from "@/hooks/useGatedAction";
import { groupBlockingAgencyMemberships } from "@/lib/agency-application-eligibility";
import { ApiError } from "@/lib/api/client";
import { emptyGate1Context, resolveActionSpec, runGate1Checks } from "@/lib/gate-registry";
import { AGENCY_APPLICATION_SUBMITTED_TOAST } from "@/lib/toast-vocabulary";

const agencyApplicationSchema = z.object({
  name: z.string().trim().min(2, "Agency name is required"),
  description: z.string().trim().optional().or(z.literal("")),
  address: z.string().trim().optional().or(z.literal("")),
  website_url: z.url("Use a valid website URL").optional().or(z.literal("")),
  owner_email: z.email("Use a valid owner email"),
  owner_name: z.string().trim().min(2, "Owner contact name is required"),
  owner_phone_number: z.string().trim().optional().or(z.literal("")),
  email: z.email("Use a valid agency email").optional().or(z.literal("")),
  phone_number: z.string().trim().optional().or(z.literal("")),
});

type AgencyApplicationFormValues = z.infer<typeof agencyApplicationSchema>;

function optionalValue(value?: string) {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

function stringifyApiDetail(detail: unknown) {
  if (typeof detail === "string") {
    return detail;
  }

  if (Array.isArray(detail)) {
    return detail
      .map((item) => {
        if (
          typeof item === "object" &&
          item !== null &&
          "msg" in item &&
          typeof item.msg === "string"
        ) {
          return item.msg;
        }

        return null;
      })
      .filter((message): message is string => Boolean(message))
      .join(" ");
  }

  if (typeof detail === "object" && detail !== null && "message" in detail) {
    const message = detail.message;
    return typeof message === "string" ? message : null;
  }

  return null;
}

function getAgencyApplicationErrorMessage(error: ApiError) {
  const detailMessage = stringifyApiDetail(error.detail);

  if (detailMessage) {
    return detailMessage;
  }

  if (error.status >= 500) {
    return "The application service had a server error. Please try again shortly.";
  }

  if (error.status === 409) {
    return "An agency application with these details already exists.";
  }

  if (error.status === 422) {
    return "Some application details were not accepted. Please review the highlighted fields.";
  }

  return "Could not submit the application. Please try again.";
}

export function AgencyApplyForm() {
  const [submitted, setSubmitted] = useState(false);
  const { user, loading: authLoading } = useAuth();
  const role = normalizeAppRole(user?.user_role);
  const roleRefusal = user
    ? runGate1Checks(resolveActionSpec("agency_application"), {
        ...emptyGate1Context(user.user_id ?? null, true),
        actorRole: user.user_role ?? null,
      })
    : null;
  const isRoleBlocked = roleRefusal !== null;
  const applyForAgency = useApplyForAgency();
  const myAgencyMemberships = useMyAgencyMemberships(Boolean(user) && !isRoleBlocked);

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<AgencyApplicationFormValues>({
    resolver: zodResolver(agencyApplicationSchema),
    defaultValues: {
      name: "",
      description: "",
      address: "",
      website_url: "",
      owner_email: "",
      owner_name: "",
      owner_phone_number: "",
      email: "",
      phone_number: "",
    },
  });

  // Registry dialog (agency_application, Profile A two-step): Gate-1
  // refuses admins, agency owners, and active/suspended agency memberships
  // pre-submit; step 1 discloses admin review + promotion, step 2 confirms
  // the drafted agency submission. Server errors keep the form's field
  // highlighting via mapError (plus the toast).
  const applicationGate = useGatedAction<AgencyApplicationFormValues>("agency_application", {
    buildContext: () => ({
      ...emptyGate1Context(user?.user_id ?? null, true),
      actorRole: user?.user_role ?? null,
      agencyMemberships: myAgencyMemberships.data ?? [],
    }),
    invoke: (seed) =>
      applyForAgency.mutateAsync({
        name: seed.name.trim(),
        description: optionalValue(seed.description),
        address: optionalValue(seed.address),
        website_url: optionalValue(seed.website_url),
        owner_email: seed.owner_email.trim(),
        owner_name: seed.owner_name.trim(),
        owner_phone_number: optionalValue(seed.owner_phone_number),
        email: optionalValue(seed.email),
        phone_number: optionalValue(seed.phone_number),
      }),
    title: "Submit application",
    successToast: AGENCY_APPLICATION_SUBMITTED_TOAST,
    errorFallback: "Could not submit the application. Please try again.",
    onSuccess: () => setSubmitted(true),
    mapError: (error) => {
      if (!(error instanceof ApiError)) return null;
      if (error.fieldErrors) {
        let matchedFieldError = false;

        Object.entries(error.fieldErrors).forEach(([field, messages]) => {
          if (field in agencyApplicationSchema.shape) {
            matchedFieldError = true;
            setError(field as keyof AgencyApplicationFormValues, {
              type: "server",
              message: messages[0] ?? "Invalid value",
            });
          }
        });

        if (matchedFieldError) {
          const message = getAgencyApplicationErrorMessage(error);
          setError("root", { type: "server", message });
          return message;
        }
      }

      return getAgencyApplicationErrorMessage(error);
    },
  });

  const onSubmit = (values: AgencyApplicationFormValues) => {
    applicationGate.attempt(values);
  };

  if (authLoading) {
    return <LoadingState />;
  }

  // Login gate: the apply endpoint requires authentication. Logged-out
  // visitors see a sign-in prompt instead of the form.
  if (!user) {
    return (
      <Card>
        <CardBody className="space-y-5 p-8">
          <h1 className="text-2xl font-semibold text-gray-900 dark:text-white">
            Sign in to apply
          </h1>
          <p className="text-sm leading-6 text-gray-600 dark:text-gray-300">
            You need to be signed in to submit an agency application.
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

  // Page-level role pre-gate: owner and admin identities outrank membership
  // state and never see a dead form or membership-resolution vocabulary.
  if (roleRefusal !== null) {
    const isAdmin = role === "admin";
    return (
      <Card>
        <CardBody className="space-y-5 p-8">
          <h1 className="text-2xl font-semibold text-muted-foreground">
            {isAdmin ? "Agency applications unavailable for admins" : "Agency ownership already active"}
          </h1>
          <p className="text-sm leading-6 text-gray-600 dark:text-gray-300">
            {roleRefusal}
          </p>
          <Link
            href={isAdmin ? "/account/admin/agencies" : "/account/agency"}
            className="inline-flex items-center justify-center rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/80"
          >
            {isAdmin ? "Go to Agency Applications" : "Go to Agency Dashboard"}
          </Link>
        </CardBody>
      </Card>
    );
  }

  // Active and suspended agency memberships block a fresh agency application:
  // group separately by standing so each group renders its own unambiguous
  // message and per-agency navigation card (blocked/revoked/left/inactive pass).
  const blockingMembershipGroups = groupBlockingAgencyMemberships(
    myAgencyMemberships.data ?? [],
  );

  if (myAgencyMemberships.isLoading) {
    return <LoadingState />;
  }

  if (blockingMembershipGroups.length > 0) {
    return (
      <Card>
        <CardBody className="space-y-6 p-8">
          <h1 className="text-2xl font-semibold text-muted-foreground">
            Resolve your agency membership before applying
          </h1>
          <div className="space-y-6">
            {blockingMembershipGroups.map((group) => (
              <section key={group.standing} className="space-y-3">
                <p className="text-sm leading-6 text-gray-600 dark:text-gray-300">
                  {group.message}
                </p>
                <ul className="space-y-2">
                  {group.memberships.map((membership) => (
                    <li
                      key={membership.membership_id}
                      className="flex flex-col gap-3 rounded-lg border border-gray-200 px-4 py-3 text-sm sm:flex-row sm:items-center sm:justify-between dark:border-gray-800"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium text-gray-900 dark:text-white">
                            {membership.agency_name}
                          </span>
                          <Badge variant={group.standing === "active" ? "success" : "warning"}>
                            {group.statusLabel}
                          </Badge>
                        </div>
                        <p className="text-xs text-muted-foreground">
                          {group.standingLabel}
                        </p>
                      </div>
                      <Link
                        href={`/account/join-requests?tab=memberships&sub=${group.subTab}`}
                        className="inline-flex shrink-0 items-center text-sm font-medium text-primary hover:underline"
                      >
                        Go to My Agencies →
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </CardBody>
      </Card>
    );
  }

  if (submitted) {
    return (
      <Card>
        <CardBody className="space-y-5 p-8">
          <h1 className="text-2xl font-semibold text-gray-900 dark:text-white">
            Application submitted
          </h1>
          <p className="text-sm leading-6 text-gray-600 dark:text-gray-300">
            The application is now awaiting admin review.
          </p>
          <Link
            href="/agencies"
            className="inline-flex items-center justify-center rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/80"
          >
            Back to Agencies
          </Link>
        </CardBody>
      </Card>
    );
  }

  return (
    <>
    <Card>
      <CardBody className="p-6">
        <form className="space-y-6" onSubmit={(event) => void handleSubmit(onSubmit)(event)}>
          <div className="grid gap-5 md:grid-cols-2">
            <Input
              label="Agency name"
              placeholder="Example Realty"
              error={errors.name?.message}
              {...register("name")}
            />
            <Input
              label="Agency email"
              type="email"
              placeholder="office@example.com"
              error={errors.email?.message}
              {...register("email")}
            />
            <Input
              label="Agency phone"
              placeholder="+234..."
              error={errors.phone_number?.message}
              {...register("phone_number")}
            />
            <Input
              label="Owner contact name"
              placeholder="Full name"
              error={errors.owner_name?.message}
              {...register("owner_name")}
            />
            <Input
              label="Owner contact email"
              type="email"
              placeholder="owner@example.com"
              error={errors.owner_email?.message}
              {...register("owner_email")}
            />
            <Input
              label="Owner contact phone"
              placeholder="+234..."
              error={errors.owner_phone_number?.message}
              {...register("owner_phone_number")}
            />
          </div>

          <div className="space-y-2">
            <label htmlFor="agency-address" className="text-sm font-medium text-gray-700 dark:text-gray-300">
              Address
            </label>
            <textarea
              id="agency-address"
              rows={3}
              className="min-h-24 w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-xs outline-none transition-[color,box-shadow] focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
              {...register("address")}
            />
            <FormError error={errors.address?.message} />
          </div>

          <Input
            label="Website URL"
            type="url"
            placeholder="https://example.com"
            error={errors.website_url?.message}
            {...register("website_url")}
          />

          <div className="space-y-2">
            <label htmlFor="agency-description" className="text-sm font-medium text-gray-700 dark:text-gray-300">
              Description
            </label>
            <textarea
              id="agency-description"
              rows={5}
              className="min-h-32 w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-xs outline-none transition-[color,box-shadow] focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
              {...register("description")}
            />
            <FormError error={errors.description?.message} />
          </div>

          <FormError error={errors.root?.message} size="sm" />

          <Button type="submit" loading={applyForAgency.isPending}>
            Submit application
          </Button>
        </form>
      </CardBody>
    </Card>
    <ConfirmDestructiveDialog
      {...applicationGate.dialogProps}
      tokens={{ agency: applicationGate.seed?.name ?? "" }}
    />
    </>
  );
}
