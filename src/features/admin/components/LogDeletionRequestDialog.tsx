"use client";

import { useState } from "react";
import { Button, FormError } from "@/components";
import { Input } from "@/components/Input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { PairAmbientText } from "@/features/agencies/components/MembershipHistoryList";
import { useCreateAdminAccountDeletionRequest } from "@/features/admin/hooks/useAdminAccountDeletion";
import { formatApiErrorDetail } from "@/lib/account-deletion";
import { notify } from "@/lib/toast";
import {
  ADMIN_DELETION_REQUEST_LOGGED_TOAST,
  ADMIN_DELETION_REQUEST_LOG_FAILED_TOAST,
} from "@/lib/toast-vocabulary";

const NOTE_MAX_LENGTH = 2000;

interface LogDeletionRequestDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  fixedUser?: { userId: number; label?: string } | null;
}

export function LogDeletionRequestDialog({
  open,
  onOpenChange,
  fixedUser = null,
}: LogDeletionRequestDialogProps) {
  const mutation = useCreateAdminAccountDeletionRequest();
  const [userIdInput, setUserIdInput] = useState(
    fixedUser ? String(fixedUser.userId) : "",
  );
  const [note, setNote] = useState("");
  const [requesterEmail, setRequesterEmail] = useState("");
  const [fieldErrors, setFieldErrors] = useState<{
    userId?: string;
    note?: string;
    requesterEmail?: string;
  }>({});
  const [serverError, setServerError] = useState<string | null>(null);

  if (!open) {
    return null;
  }

  const handleSubmit = async () => {
    const errors: {
      userId?: string;
      note?: string;
      requesterEmail?: string;
    } = {};
    const parsedUserId = fixedUser?.userId ?? Number.parseInt(userIdInput, 10);
    if (
      !fixedUser &&
      (!Number.isInteger(parsedUserId) || parsedUserId <= 0)
    ) {
      errors.userId = "Enter a valid user ID.";
    }
    const trimmedNote = note.trim();
    if (trimmedNote === "") {
      errors.note = "A note documenting the emailed request is required.";
    } else if (note.length > NOTE_MAX_LENGTH) {
      errors.note = `Note must be ${NOTE_MAX_LENGTH} characters or fewer.`;
    }
    const trimmedEmail = requesterEmail.trim();
    if (
      trimmedEmail !== "" &&
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)
    ) {
      errors.requesterEmail = "Enter a valid email address.";
    }

    setFieldErrors(errors);
    setServerError(null);
    if (Object.keys(errors).length > 0) {
      return;
    }

    try {
      await mutation.mutateAsync({
        userId: parsedUserId,
        note: trimmedNote,
        requesterEmail: trimmedEmail || null,
      });
      notify.success(ADMIN_DELETION_REQUEST_LOGGED_TOAST);
      onOpenChange(false);
    } catch (error) {
      setServerError(
        formatApiErrorDetail(error, ADMIN_DELETION_REQUEST_LOG_FAILED_TOAST),
      );
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        onOpenChange(nextOpen);
      }}
    >
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Log emailed deletion request</DialogTitle>
          <DialogDescription>
            Record an emailed account deletion request in the pending admin
            queue. The request can be logged while deletion blockers still
            exist.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {fixedUser ? (
            <div className="rounded-lg bg-gray-50 px-3 py-2 text-sm text-gray-600 dark:bg-gray-900 dark:text-gray-300">
              <p className="font-medium text-heading">
                {fixedUser.label ?? `User #${fixedUser.userId}`}
              </p>
              <p>User ID: {fixedUser.userId}</p>
            </div>
          ) : (
            <Input
              label="User ID"
              inputMode="numeric"
              value={userIdInput}
              onChange={(event) => setUserIdInput(event.target.value)}
              error={fieldErrors.userId}
            />
          )}

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="deletion-request-note"
              className="text-sm font-medium text-gray-700 dark:text-gray-300"
            >
              Note
            </label>
            <textarea
              id="deletion-request-note"
              value={note}
              onChange={(event) => setNote(event.target.value)}
              maxLength={NOTE_MAX_LENGTH}
              placeholder="Document the emailed request (required)"
              className="h-40 w-full resize-none overflow-y-auto rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-900 focus:ring-2 focus:ring-ring focus:outline-none dark:border-gray-700 dark:bg-gray-900 dark:text-white"
            />
            <div className="flex items-center justify-between gap-2">
              <FormError error={fieldErrors.note} />
              <span className="ml-auto text-xs text-gray-400">
                {note.length}/{NOTE_MAX_LENGTH}
              </span>
            </div>
          </div>

          <Input
            label="Requester email (optional)"
            type="email"
            autoComplete="off"
            placeholder="name@example.com"
            value={requesterEmail}
            onChange={(event) => setRequesterEmail(event.target.value)}
            error={fieldErrors.requesterEmail}
          />

          {serverError ? (
            <PairAmbientText
              text={serverError}
              tone="danger"
              size="sm"
              role="alert"
            />
          ) : null}
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="secondary"
            onClick={() => onOpenChange(false)}
            disabled={mutation.isPending}
          >
            Cancel
          </Button>
          <Button
            type="button"
            loading={mutation.isPending}
            onClick={() => void handleSubmit()}
          >
            Log request
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
