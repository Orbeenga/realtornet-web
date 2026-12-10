import type { Metadata } from "next";
import VerifyEmailClient from "./VerifyEmailClient";

export const metadata: Metadata = {
  title: "Verify your email",
  description: "Enter the verification code sent to your email address.",
  openGraph: {
    title: "Verify your email | RealtorNet",
    description: "Enter the verification code sent to your email address.",
    url: "/verify-email",
    siteName: "RealtorNet",
    locale: "en_NG",
    type: "website",
  },
};

export default function VerifyEmailPage() {
  return <VerifyEmailClient />;
}
