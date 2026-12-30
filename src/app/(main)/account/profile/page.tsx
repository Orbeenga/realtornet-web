"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import {
  Button,
  Card,
  CardBody,
  CardFooter,
  ErrorState,
  LoadingState,
  PersonAvatar,
} from "@/components";
import { Input } from "@/components/Input";
import { useUserProfile } from "@/hooks/useUserProfile";
import {
  useDeleteMyAvatar,
  useMyProfile,
  useUpdateUserMe,
  useUploadMyAvatar,
  useUpsertMyProfile,
} from "@/features/profile/hooks";
import { useAgentProfileByUser } from "@/features/properties/hooks";
import { useUpdateAgentProfile } from "@/features/agents/hooks";
import { ProfileCompletionPrompt } from "@/features/agents/components";
import {
  buildAgentProfileRepairPayload,
  buildUserMeRepairPayload,
} from "@/features/agents/lib/profile-completeness";
import { PostRevocationDashboard } from "@/features/agencies/components";
import { PairAmbientText } from "@/features/agencies/components/MembershipHistoryList";
import { useResendVerificationCode } from "@/features/auth/hooks";
import { ApiError } from "@/lib/api/client";
import { notify } from "@/lib/toast";
import {
  PROFILE_UPDATED_TOAST,
  PROFILE_UPDATE_FAILED_TOAST,
  VERIFICATION_RESEND_FAILED_TOAST,
} from "@/lib/toast-vocabulary";
import type { Agent, UserProfile } from "@/types";
import { AccountDeletionCard } from "@/features/profile/components/AccountDeletionCard";
import { EmailChangeCard } from "@/features/profile/components/EmailChangeCard";
import { PasswordChangeCard } from "@/features/profile/components/PasswordChangeCard";

interface ProfileFormValues {
  full_name: string;
  phone_number: string;
  bio: string;
  first_name: string;
  last_name: string;
  company_name: string;
  specialization: string;
}

const SERVER_ERROR_FIELDS: ReadonlyArray<keyof ProfileFormValues> = [
  "full_name",
  "phone_number",
  "bio",
  "first_name",
  "last_name",
  "company_name",
  "specialization",
];

function buildDefaultValues(input: {
  profile: ReturnType<typeof useMyProfile>["data"];
  user: UserProfile;
  agentProfile: Agent | null;
}): ProfileFormValues {
  const fallbackFullName = [input.user.first_name, input.user.last_name].filter(Boolean).join(" ").trim();

  return {
    full_name: input.profile?.full_name ?? fallbackFullName,
    phone_number: input.profile?.phone_number ?? input.user.phone_number ?? "",
    bio: input.profile?.bio ?? "",
    first_name: input.user.first_name ?? "",
    last_name: input.user.last_name ?? "",
    company_name: input.agentProfile?.company_name ?? "",
    specialization: input.agentProfile?.specialization ?? "",
  };
}

/**
 * Account profile page: one card, one form, one save. Profile picture
 * first, then personal details with the B3 account fields consolidated
 * in (display name + phone satisfy the completion gate; company and
 * specialization ride along for agents). The single phone input writes
 * both the account phone (gate) and the display phone (mirror). Avatar
 * selection/removal stages locally and applies on save with the rest.
 */
export default function AccountProfilePage() {
  const userQuery = useUserProfile();
  const profileQuery = useMyProfile(Boolean(userQuery.data));
  const isAgent = userQuery.data?.user_role === "agent";
  const agentProfileQuery = useAgentProfileByUser(
    isAgent && userQuery.data ? userQuery.data.user_id : undefined,
  );
  const upsertProfile = useUpsertMyProfile();
  const updateUserMe = useUpdateUserMe();
  const updateAgentProfile = useUpdateAgentProfile();
  const uploadAvatar = useUploadMyAvatar();
  const deleteAvatar = useDeleteMyAvatar();
  const resendVerification = useResendVerificationCode();
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [removePhoto, setRemovePhoto] = useState(false);

  const form = useForm<ProfileFormValues>({
    defaultValues: {
      full_name: "",
      phone_number: "",
      bio: "",
      first_name: "",
      last_name: "",
      company_name: "",
      specialization: "",
    },
  });

  const agentProfile = agentProfileQuery.data ?? null;
  const profileLoading = userQuery.isLoading || profileQuery.isLoading || (isAgent && agentProfileQuery.isLoading);

  useEffect(() => {
    if (!userQuery.data || profileQuery.isLoading || (isAgent && agentProfileQuery.isLoading)) {
      return;
    }

    form.reset(
      buildDefaultValues({
        profile: profileQuery.data,
        user: userQuery.data,
        agentProfile: agentProfileQuery.data ?? null,
      }),
    );
  }, [form, profileQuery.data, profileQuery.isLoading, userQuery.data, isAgent, agentProfileQuery.data, agentProfileQuery.isLoading]);

  const previewUrl = useMemo(
    () => (selectedFile ? URL.createObjectURL(selectedFile) : null),
    [selectedFile],
  );

  useEffect(() => {
    return () => {
      if (previewUrl) {
        URL.revokeObjectURL(previewUrl);
      }
    };
  }, [previewUrl]);

  const serverAvatarUrl = profileQuery.data?.profile_picture ?? userQuery.data?.profile_image_url ?? null;
  const avatarUrl = useMemo(
    () => previewUrl ?? serverAvatarUrl,
    [previewUrl, serverAvatarUrl],
  );

  if (profileLoading) {
    return <LoadingState fullPage message="Loading your profile..." />;
  }

  if (userQuery.isError || !userQuery.data || profileQuery.isError) {
    return (
      <ErrorState
        title="Could not load your profile"
        message="There was a problem loading your account profile. Please try again."
        onRetry={() => {
          void userQuery.refetch();
          void profileQuery.refetch();
        }}
      />
    );
  }

  const handleSave = form.handleSubmit(async (values) => {
    const dirty = form.formState.dirtyFields;
    const displayDirty = Boolean(dirty.full_name || dirty.phone_number || dirty.bio);
    const userDirty = Boolean(dirty.first_name || dirty.last_name || dirty.phone_number);
    const profileDirty =
      agentProfile != null && Boolean(dirty.company_name || dirty.specialization);

    try {
      if (displayDirty) {
        await upsertProfile.mutateAsync({
          payload: {
            full_name: values.full_name.trim(),
            phone_number: values.phone_number.trim() || null,
            bio: values.bio.trim() || null,
          },
          hasExistingProfile: Boolean(profileQuery.data),
        });
      }
      if (userDirty) {
        await updateUserMe.mutateAsync(buildUserMeRepairPayload(values));
      }
      if (profileDirty && agentProfile != null) {
        await updateAgentProfile.mutateAsync({
          profileId: agentProfile.profile_id,
          payload: buildAgentProfileRepairPayload(values),
        });
      }
      if (selectedFile) {
        await uploadAvatar.mutateAsync(selectedFile);
        setSelectedFile(null);
        setRemovePhoto(false);
      } else if (removePhoto) {
        await deleteAvatar.mutateAsync();
        setRemovePhoto(false);
      }
      notify.success(PROFILE_UPDATED_TOAST);
    } catch (error) {
      if (error instanceof ApiError && error.fieldErrors) {
        let mapped = false;
        for (const [field, messages] of Object.entries(error.fieldErrors)) {
          if (
            SERVER_ERROR_FIELDS.includes(field as keyof ProfileFormValues) &&
            messages.length > 0
          ) {
            form.setError(field as keyof ProfileFormValues, { message: messages[0] });
            mapped = true;
          }
        }
        if (mapped) {
          return;
        }
      }
      const detail = error instanceof ApiError ? error.detail : null;
      notify.error(typeof detail === "string" ? detail : PROFILE_UPDATE_FAILED_TOAST);
    }
  });

  const saving =
    upsertProfile.isPending ||
    updateUserMe.isPending ||
    updateAgentProfile.isPending ||
    uploadAvatar.isPending ||
    deleteAvatar.isPending;
  const isDirty = form.formState.isDirty || selectedFile != null || removePhoto;
  const companyOrSpecializationRule = (
    value: string,
    formValues: ProfileFormValues,
    self: "company_name" | "specialization",
  ) => {
    if (value.trim() !== "") {
      return true;
    }
    const other = self === "company_name" ? formValues.specialization : formValues.company_name;
    return other.trim() !== "" || "Enter a company name or a specialization.";
  };

  return (
    <div className="mx-auto max-w-[800px] space-y-8">
      <div className="space-y-2">
        <h1 className="text-3xl font-bold tracking-tight text-heading">
          Account profile
        </h1>
        <p className="text-sm text-gray-500 dark:text-gray-400">
          Manage the public details attached to your account.
        </p>
      </div>

      {userQuery.data && !userQuery.data.is_verified ? (
        <div className="space-y-3">
          <PairAmbientText
            text="Your email address is not verified. Some actions stay limited until you verify it."
            tone="caution"
            size="sm"
          />
          <div className="flex flex-wrap gap-2">
            <Link
              href={`/verify-email?email=${encodeURIComponent(userQuery.data.email)}`}
              className="inline-flex items-center justify-center rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/80"
            >
              Enter verification code
            </Link>
            <button
              type="button"
              disabled={resendVerification.isPending}
              onClick={() => {
                const email = userQuery.data?.email;
                if (!email) {
                  return;
                }
                resendVerification.mutate(
                  { email },
                  {
                    onSuccess: (data) => notify.success(data.message),
                    onError: () => notify.error(VERIFICATION_RESEND_FAILED_TOAST),
                  },
                );
              }}
              className="inline-flex items-center justify-center rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-50 disabled:opacity-50"
            >
              {resendVerification.isPending ? "Sending..." : "Resend code"}
            </button>
          </div>
        </div>
      ) : null}

      <PostRevocationDashboard />

      {agentProfileQuery.data ? (
        <ProfileCompletionPrompt
          profileComplete={agentProfileQuery.data.profile_complete}
          missingFields={agentProfileQuery.data.profile_missing_fields}
          showProfileLink={false}
        />
      ) : null}

      <Card>
        <form onSubmit={handleSave} noValidate>
          <CardBody className="space-y-8">
            <section aria-label="Profile picture" className="space-y-1">
              <h2 className="text-lg font-semibold text-heading">
                Profile picture
              </h2>
              <p className="text-sm text-gray-500 dark:text-gray-400">
                Upload a profile photo so other users can recognize your account.
              </p>
              <div className="flex flex-col gap-6 pt-4 sm:flex-row sm:items-start">
                <PersonAvatar
                  size="2xl"
                  avatarUrl={avatarUrl}
                  alt="Profile avatar preview"
                  name={
                    [userQuery.data.first_name, userQuery.data.last_name]
                      .filter(Boolean)
                      .join(" ")
                      .trim() || "User"
                  }
                />

                <div className="flex-1 space-y-3">
                  <Input
                    type="file"
                    id="profile-avatar"
                    label="Profile picture"
                    accept="image/*"
                    onChange={(event) => {
                      setSelectedFile(event.target.files?.[0] ?? null);
                      setRemovePhoto(false);
                    }}
                    hint="PNG or JPG recommended. Applies when you save."
                  />
                  {serverAvatarUrl && !selectedFile ? (
                    <label className="flex cursor-pointer items-center gap-2 text-sm text-gray-600 dark:text-gray-300">
                      <input
                        type="checkbox"
                        checked={removePhoto}
                        onChange={(event) => setRemovePhoto(event.target.checked)}
                        className="h-4 w-4 rounded border-gray-300 accent-red-600"
                      />
                      Remove current photo on save
                    </label>
                  ) : null}
                </div>
              </div>
            </section>

            <hr className="border-gray-200 dark:border-gray-800" />

            <section aria-label="Personal details" className="space-y-5">
              <div className="space-y-1">
                <h2 className="text-lg font-semibold text-heading">
                  Personal details
                </h2>
                <p className="text-sm text-gray-500 dark:text-gray-400">
                  Update your display name, phone number, and bio.
                </p>
              </div>

              <div className="grid gap-5 sm:grid-cols-2">
                <Input
                  label="Full name"
                  placeholder="Your full name"
                  autoComplete="name"
                  error={form.formState.errors.full_name?.message}
                  {...form.register("full_name", {
                    required: "Full name is required",
                  })}
                />
                <Input
                  label="Phone number"
                  placeholder="+234 800 000 0000"
                  autoComplete="tel"
                  error={form.formState.errors.phone_number?.message}
                  {...form.register("phone_number")}
                />
              </div>

              <div className="grid gap-5 sm:grid-cols-2">
                <Input
                  label="First name"
                  placeholder="Your first name"
                  autoComplete="given-name"
                  error={form.formState.errors.first_name?.message}
                  {...form.register("first_name", {
                    validate: (value) =>
                      value.trim() !== "" || "First name is required",
                  })}
                />
                <Input
                  label="Last name"
                  placeholder="Your last name"
                  autoComplete="family-name"
                  error={form.formState.errors.last_name?.message}
                  {...form.register("last_name", {
                    validate: (value) =>
                      value.trim() !== "" || "Last name is required",
                  })}
                />
              </div>

              {isAgent ? (
                agentProfile != null ? (
                  <div className="grid gap-5 sm:grid-cols-2">
                    <Input
                      label="Company name"
                      placeholder="Your agency or company"
                      autoComplete="organization"
                      error={form.formState.errors.company_name?.message}
                      {...form.register("company_name", {
                        validate: (value, formValues) =>
                          companyOrSpecializationRule(value, formValues, "company_name"),
                      })}
                    />
                    <Input
                      label="Specialization"
                      placeholder="e.g. Residential sales"
                      error={form.formState.errors.specialization?.message}
                      {...form.register("specialization", {
                        validate: (value, formValues) =>
                          companyOrSpecializationRule(value, formValues, "specialization"),
                      })}
                    />
                  </div>
                ) : (
                  <p className="text-sm text-gray-500 dark:text-gray-400">
                    Company and specialization are unavailable because this account has no
                    agent profile yet.
                  </p>
                )
              ) : null}

              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="bio"
                  className="text-sm font-medium text-gray-700 dark:text-gray-300"
                >
                  Bio / description
                </label>
                <textarea
                  id="bio"
                  rows={6}
                  placeholder="Tell people a little about yourself."
                  className="w-full resize-none rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-900 focus:ring-2 focus:ring-ring focus:outline-none dark:border-gray-700 dark:bg-gray-900 dark:text-white"
                  {...form.register("bio")}
                />
              </div>

              <div className="rounded-xl bg-gray-50 px-4 py-3 text-sm text-gray-500 dark:bg-gray-950/40 dark:text-gray-400">
                <p>Email</p>
                <p className="font-medium text-gray-900 dark:text-white">{userQuery.data.email}</p>
              </div>
            </section>
          </CardBody>
          <CardFooter className="flex justify-end">
            <Button type="submit" loading={saving} disabled={!isDirty}>
              Save profile
            </Button>
          </CardFooter>
        </form>
      </Card>

      <EmailChangeCard currentEmail={userQuery.data.email} />
      <PasswordChangeCard />
      <AccountDeletionCard user={userQuery.data} />
    </div>
  );
}
