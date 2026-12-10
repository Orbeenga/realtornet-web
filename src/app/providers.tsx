"use client";

import {
  QueryClient,
  QueryClientProvider,
} from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { AuthProvider } from "@/features/auth/AuthContext";
import {
  EMAIL_VERIFICATION_REQUIRED_MESSAGE,
  isEmailVerificationRequiredError,
} from "@/lib/api/client";
import { notify } from "@/lib/toast";

export function Providers({ children }: { children: ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 60_000,
            retry: 1,
          },
          mutations: {
            // Verified-mutation gate: surface the 403 once, centrally, for
            // mutations without their own error UI. Narrow predicate: every
            // other error passes through untouched.
            onError: (error) => {
              if (isEmailVerificationRequiredError(error)) {
                notify.error(
                  `${EMAIL_VERIFICATION_REQUIRED_MESSAGE} Open your account profile to verify.`,
                );
              }
            },
          },
        },
      }),
  );

  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>{children}</AuthProvider>
    </QueryClientProvider>
  );
}
