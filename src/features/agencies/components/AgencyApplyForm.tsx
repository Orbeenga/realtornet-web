"use client";

import { useState } from "react";
import Link from "next/link";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Button, Card, CardBody, FormError, Input } from "@/components";
import { ConfirmDestructiveDialog } from "@/components/ui/ConfirmDestructiveDialog";
import { useApplyForAgency } from "@/features/agencies/hooks";
import { useAuth } from "@/features/auth/AuthContext";
import { useGatedAction } from "@/hooks/useGatedAction";
import { ApiError } from "@/lib/api/client";
import { emptyGate1Context } from "@/lib/gate-registry";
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
  /** Explicit consent before submission. */
  agreeToTerms: z
    .boolean()
    .refine((val) => val === true, "You must agree to the terms to apply."),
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
  const { user } = useAuth();
  const applyForAgency = useApplyForAgency();

  const {
    register,
    handleSubmit,
    setError,
    setValue,
    watch,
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
      agreeToTerms: false,
    },
  });

  // Registry confirm (agency_application, Profile A): validated
  // values seed the gate — Gate-1 refuses logged-in admins and
  // owners pre-submit with gate-naming copy, then the shared dialog
  // confirms the drafted agency name before the POST. Server errors
  // keep the form's field highlighting via mapError (plus the toast).
  const applicationGate = useGatedAction<AgencyApplicationFormValues>("agency_application", {
    buildContext: () => ({
      ...emptyGate1Context(user?.user_id ?? null, true),
      actorRole: user?.user_role ?? null,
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

  // Prior application: if the user already owns an agency, show it instead
  // of the application form.
  if (user.agency_id) {
    return (
      <Card>
        <CardBody className="space-y-5 p-8">
          <h1 className="text-2xl font-semibold text-gray-900 dark:text-white">
            You already have an agency
          </h1>
          <p className="text-sm leading-6 text-gray-600 dark:text-gray-300">
            Your account is already associated with an agency. Manage it from
            your agency dashboard.
          </p>
          <Link
            href="/account/agency"
            className="inline-flex items-center justify-center rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/80"
          >
            Go to Agency Dashboard
          </Link>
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

          <div className="space-y-2">
            <label className="flex items-start gap-2 text-sm text-gray-600 dark:text-gray-300 cursor-pointer">
              <input
                type="checkbox"
                checked={watch("agreeToTerms") === true}
                onChange={() =>
                  setValue("agreeToTerms", watch("agreeToTerms") !== true)
                }
                className="rounded border-gray-300 text-primary focus:ring-primary"
              />
              <span>
                I understand this agency application will be reviewed by admin
                before appearing publicly.
              </span>
            </label>
            {errors.agreeToTerms?.message && (
              <p className="text-sm text-red-600 dark:text-red-400">
                {errors.agreeToTerms.message}
              </p>
            )}
          </div>

          <Button
            type="submit"
            loading={applyForAgency.isPending}
            disabled={watch("agreeToTerms") !== true}
          >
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
