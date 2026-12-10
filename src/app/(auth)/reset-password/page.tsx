import type { Metadata } from "next";
import ResetPasswordClient from "./ResetPasswordClient";

export const metadata: Metadata = {
  title: "Reset password",
  description: "Set a new password with the code sent to your email.",
  openGraph: {
    title: "Reset password | RealtorNet",
    description: "Set a new password with the code sent to your email.",
    url: "/reset-password",
    siteName: "RealtorNet",
    locale: "en_NG",
    type: "website",
  },
};

export default function ResetPasswordPage() {
  return <ResetPasswordClient />;
}
