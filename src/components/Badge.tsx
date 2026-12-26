import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

interface BadgeProps {
  children: ReactNode;
  variant?: "default" | "success" | "warning" | "danger" | "outline";
  className?: string;
}

const baseClasses =
  "inline-flex h-5 w-fit shrink-0 items-center justify-center gap-1 overflow-hidden rounded-4xl border border-transparent px-2 py-0.5 text-xs font-medium whitespace-nowrap transition-all focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 aria-invalid:border-destructive aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 [&>svg]:pointer-events-none [&>svg]:size-3!";

const variantClasses = {
  default: "bg-secondary text-secondary-foreground",
  success:
    "bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200",
  // DESIGN.md warning token (#d97706) with white foreground.
  warning: "bg-[#d97706] text-white",
  danger: "bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-200",
  outline:
    "border-border text-foreground",
} as const;

export function Badge({
  children,
  variant = "default",
  className,
}: BadgeProps) {
  return (
    <span
      data-slot="badge"
      data-variant={variant}
      className={cn(baseClasses, variantClasses[variant], className)}
    >
      {children}
    </span>
  );
}
