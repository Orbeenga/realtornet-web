"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { apiClient } from "@/lib/api/client";
import { useAuth } from "@/features/auth/AuthContext";
import type { components } from "@/types";

type AuthMessage = components["schemas"]["AuthMessageResponse"];

export function useVerifyEmail() {
  const queryClient = useQueryClient();
  const { refreshUser } = useAuth();

  return useMutation({
    mutationFn: (payload: components["schemas"]["EmailVerificationRequest"]) =>
      apiClient<AuthMessage>("/api/v1/auth/verify", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    onSuccess: async () => {
      await refreshUser();
      await queryClient.invalidateQueries({ queryKey: ["userProfile"] });
    },
  });
}

export function useResendVerificationCode() {
  return useMutation({
    mutationFn: (payload: components["schemas"]["VerificationResendRequest"]) =>
      apiClient<AuthMessage>("/api/v1/auth/resend", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
  });
}

export function useForgotPassword() {
  return useMutation({
    mutationFn: (payload: components["schemas"]["PasswordForgotRequest"]) =>
      apiClient<AuthMessage>("/api/v1/auth/forgot-password", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
  });
}

export function useResetPassword() {
  return useMutation({
    mutationFn: (payload: components["schemas"]["PasswordResetRequest"]) =>
      apiClient<AuthMessage>("/api/v1/auth/reset-password", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
  });
}

export function useRequestEmailChange() {
  return useMutation({
    mutationFn: (payload: components["schemas"]["EmailChangeRequest"]) =>
      apiClient<AuthMessage>("/api/v1/auth/email-change/request", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
  });
}

export function useConfirmEmailChange() {
  const queryClient = useQueryClient();
  const { refreshUser } = useAuth();

  return useMutation({
    mutationFn: (payload: components["schemas"]["EmailChangeConfirm"]) =>
      apiClient<AuthMessage>("/api/v1/auth/email-change/confirm", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    onSuccess: async () => {
      await refreshUser();
      await queryClient.invalidateQueries({ queryKey: ["userProfile"] });
    },
  });
}
