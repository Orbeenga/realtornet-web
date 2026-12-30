"use client";

import { useState } from "react";
import { Badge, Button, Card, CardBody } from "@/components";
import { PairAmbientText } from "@/features/agencies/components/MembershipHistoryList";
import { useMyAccountDeletionStatus } from "@/features/profile/hooks";
import { formatApiErrorDetail } from "@/lib/account-deletion";
import { PRIVACY_CONTACT_EMAIL } from "@/lib/privacy-legal";
import type { UserProfile } from "@/types";
import { AccountDeletionDialog } from "./AccountDeletionDialog";

export function AccountDeletionCard({ user }: { user: UserProfile }) {
  const statusQuery = useMyAccountDeletionStatus();
  const [dialogOpen, setDialogOpen] = useState(false);

  const status = statusQuery.data;
  const request = status?.request ?? null;
  const isPending = request?.status === "pending";
  const isCompleted = request?.status === "completed";
  const privacyContact =
    status?.privacy_contact_email || PRIVACY_CONTACT_EMAIL;

  return (
    <Card>
      <CardBody className="space-y-5">
        <div className="space-y-1">
          <h2 className="text-lg font-semibold text-heading">Delete account</h2>
          <p className="text-sm text-gray-500 dark:text-gray-400">
            Request deletion of your RealtorNet account. Requests are reviewed
            by an admin before the account is deleted.
          </p>
        </div>

        {statusQuery.isLoading ? (
          <p className="text-sm text-gray-500 dark:text-gray-400">
            Loading deletion request status...
          </p>
        ) : statusQuery.isError ? (
          <div className="space-y-3">
            <PairAmbientText
              text={formatApiErrorDetail(
                statusQuery.error,
                "Could not load your account deletion status.",
              )}
              tone="danger"
              size="sm"
              role="alert"
            />
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => void statusQuery.refetch()}
            >
              Try again
            </Button>
          </div>
        ) : isPending ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="warning">Pending</Badge>
              <span className="text-sm font-medium text-gray-700 dark:text-gray-300">
                Awaiting admin review
              </span>
            </div>
            <p className="text-sm leading-6 text-gray-600 dark:text-gray-300">
              Your account has not been deleted yet. An admin will review your
              deletion request
              {request ? ` #${request.request_id}` : ""}; after approval, your
              sessions end and you can no longer log in.
            </p>
            <p className="text-sm leading-6 text-gray-600 dark:text-gray-300">
              To withdraw the request or ask a question, contact{" "}
              <a
                href={`mailto:${privacyContact}`}
                className="font-medium text-primary hover:underline"
              >
                {privacyContact}
              </a>
              .
            </p>
          </div>
        ) : isCompleted ? (
          <div className="space-y-2">
            <Badge variant="success">Completed</Badge>
            <p className="text-sm leading-6 text-gray-600 dark:text-gray-300">
              This account deletion request has been completed. For questions,
              contact{" "}
              <a
                href={`mailto:${privacyContact}`}
                className="font-medium text-primary hover:underline"
              >
                {privacyContact}
              </a>
              .
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-sm leading-6 text-gray-600 dark:text-gray-300">
              Select Delete account to review what deletion does, any items you
              must resolve first, and the final confirmation.
            </p>
            <Button
              type="button"
              variant="destructive"
              onClick={() => setDialogOpen(true)}
            >
              Delete account
            </Button>
          </div>
        )}
      </CardBody>

      {dialogOpen && status ? (
        <AccountDeletionDialog
          open={dialogOpen}
          onOpenChange={setDialogOpen}
          status={status}
          userEmail={user.email}
          isAdmin={user.user_role === "admin"}
        />
      ) : null}
    </Card>
  );
}
