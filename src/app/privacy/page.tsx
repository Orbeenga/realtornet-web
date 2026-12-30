import type { Metadata } from "next";
import {
  ACCOUNT_DELETION_RETENTION_STATEMENT,
  PRIVACY_CONTACT_EMAIL,
  PRIVACY_NOTICE_VERSION,
} from "@/lib/privacy-legal";

export const metadata: Metadata = {
  title: "Privacy Notice",
  description: `RealtorNet Privacy Notice version ${PRIVACY_NOTICE_VERSION}.`,
  openGraph: {
    title: "Privacy Notice | RealtorNet",
    description: `RealtorNet Privacy Notice version ${PRIVACY_NOTICE_VERSION}.`,
    url: "/privacy",
    siteName: "RealtorNet",
    locale: "en_NG",
    type: "website",
  },
};

export default function PrivacyPage() {
  return (
    <main className="mx-auto max-w-3xl px-4 py-12 sm:px-6 lg:px-8">
      <article className="space-y-8 rounded-xl border border-gray-200 bg-white p-6 shadow-sm dark:border-gray-800 dark:bg-gray-900 sm:p-8">
        <header className="space-y-2">
          <p className="text-sm font-medium text-primary">RealtorNet</p>
          <h1 className="text-3xl font-bold tracking-tight text-heading">
            Privacy Notice
          </h1>
          <p className="text-sm font-medium text-gray-700 dark:text-gray-300">
            Version {PRIVACY_NOTICE_VERSION}
          </p>
        </header>

        <section aria-labelledby="privacy-contact-heading" className="space-y-2">
          <h2
            id="privacy-contact-heading"
            className="text-lg font-semibold text-heading"
          >
            Privacy contact
          </h2>
          <p className="text-sm leading-6 text-gray-600 dark:text-gray-300">
            For privacy questions, rights requests, or questions about account
            deletion, contact{" "}
            <a
              href={`mailto:${PRIVACY_CONTACT_EMAIL}`}
              className="font-medium text-primary hover:underline"
            >
              {PRIVACY_CONTACT_EMAIL}
            </a>
            .
          </p>
        </section>

        <section aria-labelledby="privacy-deletion-heading" className="space-y-2">
          <h2
            id="privacy-deletion-heading"
            className="text-lg font-semibold text-heading"
          >
            Account deletion
          </h2>
          <p className="text-sm leading-6 text-gray-600 dark:text-gray-300">
            Account deletion requests are reviewed by an admin before the
            account is deleted. After deletion is approved, the account is
            tombstoned and no longer able to log in.
          </p>
          <p className="text-sm leading-6 text-gray-600 dark:text-gray-300">
            {ACCOUNT_DELETION_RETENTION_STATEMENT}
          </p>
        </section>

        <section
          aria-labelledby="privacy-notice-text-heading"
          className="space-y-2 border-t border-gray-200 pt-6 dark:border-gray-800"
        >
          <h2
            id="privacy-notice-text-heading"
            className="text-lg font-semibold text-heading"
          >
            Notice text
          </h2>
          <p className="text-sm leading-6 text-gray-600 dark:text-gray-300">
            The lead-approved Privacy Notice text for version{" "}
            {PRIVACY_NOTICE_VERSION} has not yet been supplied to the frontend
            repository. No legal notice wording has been drafted or substituted
            here. This page publishes the notice version and the privacy contact
            until the approved copy is supplied.
          </p>
        </section>
      </article>
    </main>
  );
}
