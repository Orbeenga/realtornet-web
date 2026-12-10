"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useAuth } from "@/features/auth/AuthContext";
import {
  useResendVerificationCode,
  useVerifyEmail,
} from "@/features/auth/hooks";
import { getSafeNextPath } from "@/features/auth/safeRedirect";
import {
  verifyEmailSchema,
  type VerifyEmailFormValues,
} from "@/features/auth/schemas";
import { PairAmbientText } from "@/features/agencies/components/MembershipHistoryList";
import { notify } from "@/lib/toast";

export default function VerifyEmailClient() {
  return (
    <Suspense fallback={null}>
      <VerifyEmailContent />
    </Suspense>
  );
}

function VerifyEmailContent() {
  const { user } = useAuth();
  const searchParams = useSearchParams();
  const nextPath = getSafeNextPath(searchParams.get("next"));
  const paramEmail = searchParams.get("email") ?? "";
  const [doneMessage, setDoneMessage] = useState<string | null>(null);
  const [resendMessage, setResendMessage] = useState<string | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const verify = useVerifyEmail();
  const resend = useResendVerificationCode();

  const {
    register,
    handleSubmit,
    getValues,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<VerifyEmailFormValues>({
    resolver: zodResolver(verifyEmailSchema),
    defaultValues: { email: paramEmail, code: "" },
  });

  useEffect(() => {
    if (user?.email && !getValues("email")) {
      setValue("email", user.email, { shouldValidate: true });
    }
  }, [getValues, setValue, user?.email]);

  const continueHref = nextPath ?? (user ? "/account/profile" : "/login");

  const onSubmit = async (values: VerifyEmailFormValues) => {
    try {
      setServerError(null);
      const data = await verify.mutateAsync(values);
      setDoneMessage(data.message);
      notify.success(data.message);
    } catch (err: unknown) {
      setServerError(
        err instanceof Error ? err.message : "Verification failed. Please try again.",
      );
    }
  };

  const onResend = async () => {
    const email = getValues("email").trim();
    if (!email) {
      setServerError("Enter your email address first.");
      return;
    }
    try {
      setServerError(null);
      const data = await resend.mutateAsync({ email });
      setResendMessage(data.message);
    } catch {
      setServerError("Could not resend the code. Please try again.");
    }
  };

  if (user && user.is_verified && !doneMessage) {
    return (
      <main className="relative flex min-h-screen items-center justify-center bg-gray-50 px-4">
        <div className="w-full max-w-md rounded-2xl border border-gray-200 bg-white p-8 shadow-sm">
          <h1 className="mb-2 text-2xl font-bold text-gray-900">Email verified</h1>
          <p className="mb-8 text-sm text-gray-500">
            Your email address is already verified.
          </p>
          <Link
            href={continueHref}
            className="inline-flex w-full items-center justify-center rounded-lg bg-primary py-2.5 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/80"
          >
            Continue
          </Link>
        </div>
      </main>
    );
  }

  return (
    <main className="relative flex min-h-screen items-center justify-center bg-gray-50 px-4">
      <Link
        href="/"
        className="absolute left-6 top-6 text-lg font-bold text-gray-950 transition-colors hover:text-primary"
      >
        RealtorNet
      </Link>

      <div className="w-full max-w-md rounded-2xl border border-gray-200 bg-white p-8 shadow-sm">
        <h1 className="mb-2 text-2xl font-bold text-gray-900">Verify your email</h1>
        <p className="mb-8 text-sm text-gray-500">
          Enter the 6-digit code sent to your email address.
        </p>

        {doneMessage ? (
          <div className="space-y-5">
            <PairAmbientText text={doneMessage} tone="success" size="sm" />
            <Link
              href={continueHref}
              className="inline-flex w-full items-center justify-center rounded-lg bg-primary py-2.5 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/80"
            >
              Continue
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-5">
            <div>
              <label htmlFor="email" className="mb-1 block text-sm font-medium text-gray-700">
                Email
              </label>
              <input
                id="email"
                type="email"
                {...register("email")}
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:ring-2 focus:ring-ring focus:outline-none"
                placeholder="you@example.com"
                autoComplete="email"
              />
              {errors.email ? (
                <p className="mt-1 text-xs text-red-600">{errors.email.message}</p>
              ) : null}
            </div>
            <div>
              <label htmlFor="code" className="mb-1 block text-sm font-medium text-gray-700">
                Verification code
              </label>
              <input
                id="code"
                type="text"
                inputMode="numeric"
                maxLength={6}
                {...register("code")}
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:ring-2 focus:ring-ring focus:outline-none"
                placeholder="123456"
                autoComplete="one-time-code"
              />
              {errors.code ? (
                <p className="mt-1 text-xs text-red-600">{errors.code.message}</p>
              ) : null}
            </div>
            {resendMessage ? (
              <PairAmbientText text={resendMessage} tone="info" size="sm" />
            ) : null}
            {serverError ? (
              <PairAmbientText text={serverError} tone="danger" size="sm" role="alert" />
            ) : null}
            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full rounded-lg bg-primary py-2.5 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/80 disabled:opacity-50"
            >
              {isSubmitting ? "Verifying..." : "Verify email"}
            </button>
            <button
              type="button"
              onClick={() => void onResend()}
              disabled={resend.isPending}
              className="w-full rounded-lg border border-gray-300 py-2.5 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-50 disabled:opacity-50"
            >
              {resend.isPending ? "Sending..." : "Resend code"}
            </button>
          </form>
        )}
        <p className="mt-6 text-sm text-gray-500">
          <Link href="/login" className="font-medium text-primary hover:underline">
            Back to sign in
          </Link>
        </p>
      </div>
    </main>
  );
}
