"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Button, Card, CardBody } from "@/components";
import { Input } from "@/components/Input";
import {
  useConfirmEmailChange,
  useRequestEmailChange,
} from "@/features/auth/hooks";
import {
  emailChangeConfirmSchema,
  emailChangeRequestSchema,
  type EmailChangeConfirmFormValues,
  type EmailChangeRequestFormValues,
} from "@/features/auth/schemas";
import { PairAmbientText } from "@/features/agencies/components/MembershipHistoryList";
import { notify } from "@/lib/toast";

export function EmailChangeCard({ currentEmail }: { currentEmail: string }) {
  const [requestedEmail, setRequestedEmail] = useState<string | null>(null);
  const [doneMessage, setDoneMessage] = useState<string | null>(null);
  const request = useRequestEmailChange();
  const confirm = useConfirmEmailChange();

  const requestForm = useForm<EmailChangeRequestFormValues>({
    resolver: zodResolver(emailChangeRequestSchema),
    defaultValues: { new_email: "" },
  });
  const confirmForm = useForm<EmailChangeConfirmFormValues>({
    resolver: zodResolver(emailChangeConfirmSchema),
    defaultValues: { code: "" },
  });

  const onRequest = async (values: EmailChangeRequestFormValues) => {
    try {
      const data = await request.mutateAsync(values);
      setRequestedEmail(values.new_email);
      setDoneMessage(null);
      notify.success(data.message);
    } catch (err: unknown) {
      requestForm.setError("new_email", {
        message: err instanceof Error ? err.message : "Could not send the code.",
      });
    }
  };

  const onConfirm = async (values: EmailChangeConfirmFormValues) => {
    try {
      const data = await confirm.mutateAsync(values);
      setDoneMessage(data.message);
      setRequestedEmail(null);
      requestForm.reset();
      confirmForm.reset();
      notify.success(data.message);
    } catch (err: unknown) {
      confirmForm.setError("code", {
        message: err instanceof Error ? err.message : "Confirmation failed. Please try again.",
      });
    }
  };

  return (
    <Card>
      <CardBody className="space-y-5">
        <div className="space-y-1">
          <h2 className="text-lg font-semibold text-gray-900 dark:text-white">
            Email address
          </h2>
          <p className="text-sm text-gray-500 dark:text-gray-400">
            Current address: <span className="font-medium text-gray-900 dark:text-white">{currentEmail}</span>
            {" "}Changing it sends a code to the new address first.
          </p>
        </div>

        {doneMessage ? (
          <PairAmbientText text={doneMessage} tone="success" size="sm" />
        ) : null}

        <form onSubmit={requestForm.handleSubmit(onRequest)} noValidate className="space-y-4">
          <Input
            label="New email address"
            placeholder="you@example.com"
            autoComplete="email"
            error={requestForm.formState.errors.new_email?.message}
            {...requestForm.register("new_email")}
          />
          <Button type="submit" loading={request.isPending}>
            Send verification code
          </Button>
        </form>

        {requestedEmail ? (
          <form onSubmit={confirmForm.handleSubmit(onConfirm)} noValidate className="space-y-4">
            <p className="text-sm text-gray-500 dark:text-gray-400">
              Enter the code sent to {requestedEmail}.
            </p>
            <Input
              label="Confirmation code"
              placeholder="123456"
              inputMode="numeric"
              maxLength={6}
              autoComplete="one-time-code"
              error={confirmForm.formState.errors.code?.message}
              {...confirmForm.register("code")}
            />
            <Button type="submit" loading={confirm.isPending}>
              Confirm email change
            </Button>
          </form>
        ) : null}
      </CardBody>
    </Card>
  );
}
