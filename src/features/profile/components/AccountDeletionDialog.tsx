"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Badge, Button, FormError } from "@/components";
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
import { useRequestMyAccountDeletion } from "@/features/profile/hooks";
import {
  blockerResolutionLink,
  extractAccountDeletionBlockers,
  formatApiErrorDetail,
  type AccountDeletionBlocker,
  type AccountDeletionRequest,
  type AccountDeletionStatusResponse,
} from "@/lib/account-deletion";
import {
  ACCOUNT_DELETION_RETENTION_STATEMENT,
  PRIVACY_CONTACT_EMAIL,
} from "@/lib/privacy-legal";
import { notify } from "@/lib/toast";
import {
  ACCOUNT_DELETION_REQUEST_FAILED_TOAST,
  ACCOUNT_DELETION_REQUESTED_TOAST,
} from "@/lib/toast-vocabulary";

type DeletionStep = "intro" | "blockers" | "effects" | "confirm" | "pending";

interface AccountDeletionDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  status: AccountDeletionStatusResponse;
  userEmail: string;
  isAdmin?: boolean;
}

export function AccountDeletionDialog({
  open,
  onOpenChange,
  status,
  userEmail,
  isAdmin = false,
}: AccountDeletionDialogProps) {
  const requestMutation = useRequestMyAccountDeletion();
  const [step, setStep] = useState<DeletionStep>("intro");
  const [blockers, setBlockers] = useState<AccountDeletionBlocker[]>([]);
  const [typedEmail, setTypedEmail] = useState("");
  const [understood, setUnderstood] = useState(false);
  const [touchedConfirm, setTouchedConfirm] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [submittedRequest, setSubmittedRequest] =
    useState<AccountDeletionRequest | null>(null);

  const introBlockers = useMemo(
    () =>
      status.request?.status === "pending" ? [] : status.blockers ?? [],
    [status],
  );

  const privacyContact =
    status.privacy_contact_email || PRIVACY_CONTACT_EMAIL;
  const emailMatches = typedEmail.trim() === userEmail;
  const canConfirm = emailMatches && understood && !requestMutation.isPending;

  const showStepLabel =
    step === "intro"
      ? introBlockers.length > 0
        ? "Step 1 of 2"
        : "Step 1 of 3"
      : step === "blockers"
        ? "Step 2 of 2"
        : step === "effects"
          ? "Step 2 of 3"
          : step === "confirm"
            ? "Step 3 of 3"
            : undefined;

  const handleIntroPrimary = () => {
    setServerError(null);
    setBlockers(introBlockers);
    if (introBlockers.length > 0) {
      setStep("blockers");
      return;
    }
    setStep("effects");
  };

  const handleConfirmSubmit = async () => {
    setTouchedConfirm(true);
    setServerError(null);
    if (!canConfirm) {
      return;
    }

    try {
      const created = await requestMutation.mutateAsync();
      setSubmittedRequest(created);
      setStep("pending");
      notify.success(ACCOUNT_DELETION_REQUESTED_TOAST);
    } catch (error) {
      const conflictBlockers = extractAccountDeletionBlockers(error);
      if (conflictBlockers) {
        setBlockers(conflictBlockers);
        setStep("blockers");
        return;
      }
      setServerError(
        formatApiErrorDetail(error, ACCOUNT_DELETION_REQUEST_FAILED_TOAST),
      );
    }
  };

  const title =
    step === "intro"
      ? "Delete account"
      : step === "blockers"
        ? "Leave all organizations first"
        : step === "effects"
          ? "What happens when your account is deleted"
          : step === "confirm"
            ? "Delete Personal Account"
            : "Request submitted";

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        onOpenChange(nextOpen);
      }}
    >
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          {showStepLabel ? (
            <p className="text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">
              {showStepLabel}
            </p>
          ) : null}
          <DialogTitle>{title}</DialogTitle>
          {step === "intro" ? (
            <DialogDescription>
              This requests deletion of your RealtorNet account. An admin
              reviews every request before any deletion happens, so your account
              is not deleted immediately.
            </DialogDescription>
          ) : null}
          {step === "blockers" ? (
            <DialogDescription>
              Your account cannot be deleted while these items are open. Resolve
              every item below, then return to request deletion.
            </DialogDescription>
          ) : null}
          {step === "effects" ? (
            <DialogDescription>
              Review exactly what a deletion request does before continuing.
            </DialogDescription>
          ) : null}
          {step === "confirm" ? (
            <DialogDescription>
              Confirm the request for {userEmail}. After an admin approves it,
              the deletion is irreversible.
            </DialogDescription>
          ) : null}
          {step === "pending" ? (
            <DialogDescription>
              Status: pending — Awaiting admin review. Your account has not been
              deleted yet.
            </DialogDescription>
          ) : null}
        </DialogHeader>

        {step === "intro" ? (
          <div className="space-y-3">
            <p className="text-sm leading-6 text-gray-600 dark:text-gray-300">
              If an admin approves the request, your account is tombstoned as
              &quot;Deleted User&quot; and your sessions end. Some records are
              retained as described below.
            </p>
            <p className="rounded-md bg-gray-50 px-3 py-2 text-sm leading-6 text-gray-600 dark:bg-gray-900 dark:text-gray-300">
              {ACCOUNT_DELETION_RETENTION_STATEMENT}
            </p>
          </div>
        ) : null}

        {step === "blockers" ? (
          <div className="space-y-3">
            {blockers.map((blocker, index) => {
              const link = blockerResolutionLink(blocker);
              return (
                <div
                  key={`${blocker.code}-${blocker.entity_id ?? index}`}
                  className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200"
                >
                  <p className="leading-6">{blocker.message}</p>
                  {link ? (
                    <Link
                      href={link.href}
                      className="inline-flex text-sm font-medium text-primary hover:underline"
                    >
                      {link.label}
                    </Link>
                  ) : null}
                </div>
              );
            })}
            {serverError ? (
              <PairAmbientText
                text={serverError}
                tone="danger"
                size="sm"
                role="alert"
              />
            ) : null}
          </div>
        ) : null}

        {step === "effects" ? (
          <ul className="list-disc space-y-2 pl-5 text-sm leading-6 text-gray-600 dark:text-gray-300">
            <li>
              Your request is queued for admin review. Your account is not
              deleted until an admin approves it.
            </li>
            <li>
              After admin approval, deletion is irreversible. Your account is
              tombstoned as &quot;Deleted User&quot;: your email is replaced
              with a tombstone address, your name, phone number, avatar,
              password, profile fields, and agent fields are cleared, and your
              Supabase Auth identity is removed. Your sessions end and you can
              no longer log in.
            </li>
            <li>
              Favorites, saved searches, and verification codes are permanently
              hard-deleted.
            </li>
            <li>{ACCOUNT_DELETION_RETENTION_STATEMENT}</li>
            {isAdmin ? (
              <li>
                Another admin must review and complete your request. You cannot
                approve your own deletion.
              </li>
            ) : null}
          </ul>
        ) : null}

        {step === "confirm" ? (
          <div className="space-y-4">
            <div className="space-y-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm leading-6 text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
              <p>
                This request is for <strong>{userEmail}</strong>. It is queued
                for admin review, and your account is not deleted until an
                admin approves it. Approval is irreversible: your account is
                tombstoned as &quot;Deleted User&quot;. Your email is replaced
                with a tombstone address; your name, phone number, avatar,
                password, profile fields, and agent fields are cleared; your
                Supabase Auth identity is removed; your sessions end; and you
                can no longer log in. Favorites, saved searches, and
                verification codes are permanently hard-deleted.
              </p>
              <p>{ACCOUNT_DELETION_RETENTION_STATEMENT}</p>
            </div>

            <Input
              label={`Type "${userEmail}" to confirm`}
              autoComplete="off"
              value={typedEmail}
              onChange={(event) => {
                setTypedEmail(event.target.value);
                setTouchedConfirm(true);
              }}
              error={
                touchedConfirm && typedEmail.trim() !== "" && !emailMatches
                  ? `Type "${userEmail}" exactly to confirm.`
                  : undefined
              }
            />

            <div className="space-y-1.5">
              <label className="flex items-start gap-2 text-sm text-gray-700 dark:text-gray-300">
                <input
                  type="checkbox"
                  checked={understood}
                  onChange={(event) => {
                    setUnderstood(event.target.checked);
                    setTouchedConfirm(true);
                  }}
                  className="mt-1 h-4 w-4 shrink-0 rounded border-gray-300 accent-red-600"
                />
                <span>
                  I understand this request is queued for admin review, deletion
                  is irreversible after approval, my sessions will end, and some
                  records are retained linked to the tombstoned user.
                </span>
              </label>
              <FormError
                error={
                  touchedConfirm && !understood
                    ? "Confirm that you understand the deletion effects before continuing."
                    : undefined
                }
              />
            </div>

            {serverError ? (
              <PairAmbientText
                text={serverError}
                tone="danger"
                size="sm"
                role="alert"
              />
            ) : null}
          </div>
        ) : null}

        {step === "pending" ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="warning">Pending</Badge>
              <span className="text-sm font-medium text-gray-700 dark:text-gray-300">
                Awaiting admin review
              </span>
            </div>
            <p className="text-sm leading-6 text-gray-600 dark:text-gray-300">
              Your deletion request
              {submittedRequest ? ` #${submittedRequest.request_id}` : ""} was
              submitted. Your account is not deleted yet. An admin will review
              the request; after approval, your sessions end and login stops.
            </p>
            <p className="text-sm leading-6 text-gray-600 dark:text-gray-300">
              To withdraw the request or ask a question, contact{" "}
              <a
                href={`mailto:${privacyContact}`}
                className="font-medium text-primary hover:underline"
              >
                {privacyContact}
              </a>
              . There is no in-app cancel button.
            </p>
          </div>
        ) : null}

        <DialogFooter>
          {step === "intro" ? (
            <>
              <Button
                type="button"
                variant="secondary"
                onClick={() => onOpenChange(false)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant={introBlockers.length > 0 ? "primary" : "destructive"}
                onClick={handleIntroPrimary}
              >
                Request deletion
              </Button>
            </>
          ) : null}
          {step === "blockers" ? (
            <Button
              type="button"
              variant="secondary"
              onClick={() => onOpenChange(false)}
            >
              Close
            </Button>
          ) : null}
          {step === "effects" ? (
            <>
              <Button
                type="button"
                variant="secondary"
                onClick={() => onOpenChange(false)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="destructive"
                onClick={() => setStep("confirm")}
              >
                Continue
              </Button>
            </>
          ) : null}
          {step === "confirm" ? (
            <>
              <Button
                type="button"
                variant="secondary"
                onClick={() => setStep("effects")}
                disabled={requestMutation.isPending}
              >
                Back
              </Button>
              <Button
                type="button"
                variant="destructive"
                loading={requestMutation.isPending}
                disabled={!canConfirm}
                onClick={() => void handleConfirmSubmit()}
              >
                Request deletion
              </Button>
            </>
          ) : null}
          {step === "pending" ? (
            <Button
              type="button"
              variant="primary"
              onClick={() => onOpenChange(false)}
            >
              Close
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
