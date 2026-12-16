"use client";

import Link from "next/link";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Button, Card, CardBody, CardFooter } from "@/components";
import { Input } from "@/components/Input";
import { useUpdateUserPassword } from "@/features/profile/hooks";
import {
  passwordChangeSchema,
  type PasswordChangeFormValues,
} from "@/features/auth/schemas";
import { PairAmbientText } from "@/features/agencies/components/MembershipHistoryList";
import { notify } from "@/lib/toast";
import { PASSWORD_CHANGED_TOAST } from "@/lib/toast-vocabulary";

export function PasswordChangeCard() {
  const updatePassword = useUpdateUserPassword();

  const form = useForm<PasswordChangeFormValues>({
    resolver: zodResolver(passwordChangeSchema),
    defaultValues: { current_password: "", new_password: "", confirmPassword: "" },
  });

  const onSubmit = async (values: PasswordChangeFormValues) => {
    try {
      await updatePassword.mutateAsync({
        password: values.new_password,
        current_password: values.current_password,
      });
      form.reset();
      notify.success(PASSWORD_CHANGED_TOAST);
    } catch (err: unknown) {
      form.setError("current_password", {
        message: err instanceof Error ? err.message : "Could not change password.",
      });
    }
  };

  return (
    <Card>
      <form onSubmit={form.handleSubmit(onSubmit)} noValidate>
        <CardBody className="space-y-5">
          <div className="space-y-1">
            <h2 className="text-lg font-semibold text-gray-900 dark:text-white">
              Reset Password
            </h2>
            <p className="text-sm text-gray-500 dark:text-gray-400">
              Changing your password requires the current one.
            </p>
          </div>

          <Input
            label="Current password"
            type="password"
            autoComplete="current-password"
            error={form.formState.errors.current_password?.message}
            {...form.register("current_password")}
          />
          {/* Lost-password escape (same flow as login): the OTP reset needs
              no session, so logged-in users who lost the current password
              recover here instead of logging out first. */}
          <div className="flex justify-end">
            <Link href="/forgot-password" className="text-sm font-medium text-primary hover:underline">
              Forgot your password?
            </Link>
          </div>
          <div className="grid gap-5 sm:grid-cols-2">
            <Input
              label="New password"
              type="password"
              autoComplete="new-password"
              error={form.formState.errors.new_password?.message}
              {...form.register("new_password")}
            />
            <Input
              label="Confirm new password"
              type="password"
              autoComplete="new-password"
              error={form.formState.errors.confirmPassword?.message}
              {...form.register("confirmPassword")}
            />
          </div>

          <PairAmbientText
            text="Use at least 8 characters."
            tone="neutral"
            size="sm"
          />
        </CardBody>
        <CardFooter className="flex justify-end">
          <Button type="submit" loading={updatePassword.isPending}>
            Change password
          </Button>
        </CardFooter>
      </form>
    </Card>
  );
}
