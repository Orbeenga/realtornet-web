import type { Metadata } from "next";
import ForgotPasswordClient from "./ForgotPasswordClient";

export const metadata: Metadata = {
  title: "Forgot password",
  description: "Request a password-reset code for your RealtorNet account.",
  openGraph: {
    title: "Forgot password | RealtorNet",
    description: "Request a password-reset code for your RealtorNet account.",
    url: "/forgot-password",
    siteName: "RealtorNet",
    locale: "en_NG",
    type: "website",
  },
};

export default function ForgotPasswordPage() {
  return <ForgotPasswordClient />;
}
