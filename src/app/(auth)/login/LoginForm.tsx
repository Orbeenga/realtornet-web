"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useAuth } from "@/features/auth/AuthContext";
import { getPostLoginPath } from "@/features/auth/navigation";
import { getSafeNextPath, stripCredentialParams } from "@/features/auth/safeRedirect";
import { loginSchema, type LoginFormValues } from "@/features/auth/schemas";
import { PairAmbientText } from "@/features/agencies/components/MembershipHistoryList";

export default function LoginForm() {
  const { signIn, user, loading } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = searchParams.get("next");
  const safeNextPath = getSafeNextPath(nextPath);
  const [serverError, setServerError] = useState<string | null>(null);
  const [credentialStripped] = useState(() => searchParams.has("password"));
  const guardRunRef = useRef(false);

  useEffect(() => {
    if (guardRunRef.current) {
      return;
    }
    guardRunRef.current = true;
    const { stripped, target } = stripCredentialParams(searchParams);
    if (stripped) {
      router.replace(target, { scroll: false });
    }
  }, [router, searchParams]);

  useEffect(() => {
    if (!loading && user) {
      router.push(safeNextPath ?? getPostLoginPath(user.user_role));
    }
  }, [loading, router, safeNextPath, user]);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
  });

  const onSubmit = async (values: LoginFormValues) => {
    try {
      setServerError(null);
      await signIn(values.email, values.password);
    } catch (err: unknown) {
      setServerError(
        err instanceof Error ? err.message : "Login failed. Please try again.",
      );
    }
  };

  return (
    <main className="relative flex min-h-screen items-center justify-center bg-gray-50 px-4">
      <Link
        href="/"
        className="absolute left-6 top-6 text-lg font-bold text-gray-950 transition-colors hover:text-primary"
      >
        RealtorNet
      </Link>

      <div className="w-full max-w-md rounded-2xl border border-gray-200 bg-white p-8 shadow-sm">
        <p className="mb-3 text-sm font-semibold uppercase tracking-[0.18em] text-primary">
          Welcome Back
        </p>
        <h1 className="mb-2 text-4xl font-bold tracking-tight text-gray-900">
          Sign in to manage your search
        </h1>
        <p className="mb-8 text-sm text-gray-500">
          Access saved searches, favorites, inquiries, and listing tools from one
          dashboard.
        </p>
        {searchParams.get("registered") === "true" ? (
          <div className="mb-5">
            <PairAmbientText text="Account created. Sign in to continue." tone="success" size="sm" />
          </div>
        ) : null}
        {searchParams.get("passwordReset") === "true" ? (
          <div className="mb-5">
            <PairAmbientText text="Password reset. You can now sign in with your new password." tone="success" size="sm" />
          </div>
        ) : null}
        {credentialStripped ? (
          <div className="mb-5">
            <PairAmbientText
              text="Credentials were removed from the address bar. Type your email and password into the form below."
              tone="danger"
              size="sm"
              role="alert"
            />
          </div>
        ) : null}
        <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-5">
          <div>
            <label htmlFor="email" className="mb-1 block text-sm font-medium text-gray-700">
              Email
            </label>
            <input
              id="email"
              type="email"
              {...register("email")}
              aria-invalid={errors.email ? "true" : "false"}
              aria-describedby={errors.email ? "email-error" : undefined}
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:ring-2 focus:ring-ring focus:outline-none"
              placeholder="you@example.com"
              autoComplete="email"
            />
            {errors.email ? (
              <p id="email-error" className="mt-1 text-xs text-red-600" role="alert">
                {errors.email.message}
              </p>
            ) : null}
          </div>
          <div>
            <label htmlFor="password" className="mb-1 block text-sm font-medium text-gray-700">
              Password
            </label>
            <input
              id="password"
              type="password"
              {...register("password")}
              aria-invalid={errors.password ? "true" : "false"}
              aria-describedby={errors.password ? "password-error" : undefined}
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:ring-2 focus:ring-ring focus:outline-none"
              placeholder="********"
              autoComplete="current-password"
            />
            {errors.password ? (
              <p id="password-error" className="mt-1 text-xs text-red-600" role="alert">
                {errors.password.message}
              </p>
            ) : null}
          </div>
          {serverError ? (
            <PairAmbientText text={serverError} tone="danger" size="sm" role="alert" />
          ) : null}
          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full rounded-lg bg-primary py-2.5 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/80 disabled:opacity-50"
          >
            {isSubmitting ? "Signing in..." : "Sign in"}
          </button>
        </form>
        <p className="mt-6 text-sm text-gray-500">
          <Link href="/forgot-password" className="font-medium text-primary hover:underline">
            Forgot your password?
          </Link>
        </p>
        <p className="mt-2 text-sm text-gray-500">
          New here?{" "}
          <Link href="/register" className="font-medium text-primary hover:underline">
            Create an account
          </Link>
        </p>
      </div>
    </main>
  );
}
