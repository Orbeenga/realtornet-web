"use client";

/* Canonical inline form-error text lives HERE ONLY (one style). Every
   red validation line — field errors under inputs, form-level root
   errors, click-time dialog errors — renders through this component, so
   size and dark-mode treatment cannot drift per site. Field-level lines
   use xs (under their input); dialog and form-level lines use sm. Renders
   nothing when empty. */

interface FormErrorProps {
  error?: string | null;
  size?: "xs" | "sm";
  id?: string;
}

export function FormError({ error, size = "xs", id }: FormErrorProps) {
  if (error == null || error === "") return null;
  return (
    <p
      id={id}
      role="alert"
      className={
        size === "sm"
          ? "text-sm text-red-600 dark:text-red-400"
          : "text-xs text-red-600 dark:text-red-400"
      }
    >
      {error}
    </p>
  );
}
