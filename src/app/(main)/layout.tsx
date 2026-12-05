import { DeferredToaster } from "@/components/DeferredToaster";
import { Navbar } from "@/components/Navbar";
import { ProfileCompletionBanner } from "@/features/agents/components";

export default function MainLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-950">
      <Navbar />
      {/* Navbar-docked notice (single mount): direct child of the tall
          layout root so the sticky dock can travel; null-height when no
          agent notice is active. */}
      <ProfileCompletionBanner />
      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        {children}
      </main>
      <DeferredToaster />
    </div>
  );
}
