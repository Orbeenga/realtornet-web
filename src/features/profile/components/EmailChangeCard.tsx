"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Button, Card, CardBody } from "@/components";
import { Input } from "@/components/Input";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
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
  const [dialogOpen, setDialogOpen] = useState(false);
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
      setDialogOpen(false);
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
            Change email
          </h2>
          <p className="text-sm text-gray-500 dark:text-gray-400">
            Change email from {currentEmail}.
          </p>
          <p className="text-sm text-gray-500 dark:text-gray-400">
            Changing primary email requires code verification from new email.
          </p>
        </div>

        {doneMessage ? (
          <PairAmbientText text={doneMessage} tone="success" size="sm" />
        ) : null}

        {/* Email entry is click-to-open (same canonical dialog pattern as
            the agency invite tab): the textbox lives in the dialog, never
            inline-preset on the card. Both phases stay in the dialog; the
            card keeps only the trigger and the completion note. */}
        <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
          <DialogTrigger render={<Button type="button">Change email</Button>} />
          <DialogContent finalFocus={false}>
            <DialogHeader>
              <DialogTitle>Change email</DialogTitle>
              <DialogDescription>
                {requestedEmail
                  ? `Enter the code sent to ${requestedEmail}.`
                  : "Enter the new address. A verification code will be sent to it first."}
              </DialogDescription>
            </DialogHeader>
            {requestedEmail ? (
              <form
                id="email-confirm-form"
                onSubmit={confirmForm.handleSubmit(onConfirm)}
                noValidate
                className="space-y-4"
              >
                <Input
                  label="Confirmation code"
                  inputMode="numeric"
                  maxLength={6}
                  autoComplete="one-time-code"
                  error={confirmForm.formState.errors.code?.message}
                  {...confirmForm.register("code")}
                />
              </form>
            ) : (
              <form
                id="email-change-form"
                onSubmit={requestForm.handleSubmit(onRequest)}
                noValidate
                className="space-y-4"
              >
                <Input
                  label="New email address"
                  autoComplete="email"
                  hint="e.g. you@example.com"
                  error={requestForm.formState.errors.new_email?.message}
                  {...requestForm.register("new_email")}
                />
              </form>
            )}
            <DialogFooter>
              <DialogClose render={<Button type="button" variant="secondary" />}>
                Cancel
              </DialogClose>
              {requestedEmail ? (
                <Button type="submit" form="email-confirm-form" loading={confirm.isPending}>
                  Confirm email change
                </Button>
              ) : (
                <Button type="submit" form="email-change-form" loading={request.isPending}>
                  Send verification code
                </Button>
              )}
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </CardBody>
    </Card>
  );
}
