"use client";

import { requestToasterMount } from "@/components/DeferredToaster";

type ToastLevel = "success" | "error" | "info";

/* First-toast race guard: the Toaster mounts on demand (deferred for
   TBT), but a toast dispatched before it subscribes is LOST (proven:
   a first-interaction Gate-1 refusal rendered neither toast nor
   dialog). Dispatch waits for the mounted Toaster node (double-rAF so
   its subscription effects have flushed), failing open after 4s to
   today's fire-and-forget behavior. Mounted-page dispatch stays a
   microtask. */
function toasterReady(): Promise<void> {
  if (typeof document === "undefined") return Promise.resolve();
  if (document.querySelector("[data-sonner-toaster]")) return Promise.resolve();
  requestToasterMount();
  return new Promise((resolve) => {
    const finish = () => {
      window.clearTimeout(timeout);
      observer.disconnect();
      const frames =
        typeof window.requestAnimationFrame === "function"
          ? new Promise<void>((frame) =>
              window.requestAnimationFrame(() => window.requestAnimationFrame(() => frame())),
            )
          : new Promise<void>((frame) => window.setTimeout(frame, 50));
      void frames.then(resolve);
    };
    const timeout = window.setTimeout(finish, 4000);
    const observer = new MutationObserver(() => {
      if (document.querySelector("[data-sonner-toaster]")) finish();
    });
    observer.observe(document.documentElement, { childList: true, subtree: true });
  });
}

function dispatchToast(level: ToastLevel, message: string) {
  void (async () => {
    await toasterReady();
    const { toast } = await import("sonner");
    switch (level) {
      case "success":
        toast.success(message);
        break;
      case "error":
        toast.error(message);
        break;
      case "info":
        toast(message);
        break;
      default:
        break;
    }
  })();
}

export const toast = {
  success: (message: string) => dispatchToast("success", message),
  error: (message: string) => dispatchToast("error", message),
  info: (message: string) => dispatchToast("info", message),
};

export function useToast() {
  return { toast };
}
