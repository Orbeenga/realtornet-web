import { z } from "zod";

export const loginSchema = z.object({
  email: z.string().email("Enter a valid email address"),
  password: z.string().min(8, "Password must be at least 8 characters"),
});

export const registerSchema = z
  .object({
    first_name: z.string().min(1, "First name is required"),
    last_name: z.string().min(1, "Last name is required"),
    email: z.string().email("Enter a valid email address"),
    password: z.string().min(8, "Password must be at least 8 characters"),
    user_role: z.enum(["buyer", "agent", "admin"]),
    confirmPassword: z.string(),
    privacy_accepted: z.boolean().refine((value) => value === true, {
      message: "You must accept the Privacy Notice to register.",
    }),
    privacy_version: z.string().optional(),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  });

export type LoginFormValues = z.infer<typeof loginSchema>;
export type RegisterFormValues = z.infer<typeof registerSchema>;

const emailField = z.string().email("Enter a valid email address");
const codeField = z.string().regex(/^\d{6}$/, "Enter the 6-digit code");
const newPasswordField = z.string().min(8, "Password must be at least 8 characters");

export const verifyEmailSchema = z.object({
  email: emailField,
  code: codeField,
});

export const resendSchema = z.object({
  email: emailField,
});

export const forgotPasswordSchema = z.object({
  email: emailField,
});

export const resetPasswordSchema = z
  .object({
    email: emailField,
    code: codeField,
    newPassword: newPasswordField,
    confirmPassword: z.string(),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  });

export const emailChangeRequestSchema = z.object({
  new_email: emailField,
});

export const emailChangeConfirmSchema = z.object({
  code: codeField,
});

export const passwordChangeSchema = z
  .object({
    current_password: z.string().min(1, "Enter your current password"),
    new_password: newPasswordField,
    confirmPassword: z.string(),
  })
  .refine((data) => data.new_password === data.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  });

export type VerifyEmailFormValues = z.infer<typeof verifyEmailSchema>;
export type ForgotPasswordFormValues = z.infer<typeof forgotPasswordSchema>;
export type ResetPasswordFormValues = z.infer<typeof resetPasswordSchema>;
export type EmailChangeRequestFormValues = z.infer<typeof emailChangeRequestSchema>;
export type EmailChangeConfirmFormValues = z.infer<typeof emailChangeConfirmSchema>;
export type PasswordChangeFormValues = z.infer<typeof passwordChangeSchema>;
