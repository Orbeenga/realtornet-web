import type { ReactNode } from "react";

/* Shared sticky-dock wrapper lives HERE ONLY (canonical component).
   Docks an in-flow notice directly under the sticky navbar the moment it
   would scroll off, and holds it there while its page scrolls beneath.
   Pure CSS `position: sticky` — no JS, no portal, no scroll listeners:
   banners stay in flow per UI-004 (they are not overlays), so the standard
   method is sticky, not fixed. z-10 per the UI-002 sticky-header scale:
   below the navbar (z-40 in code) and every overlay, above page content.
   `top-16` matches the navbar's h-16 exactly — if the navbar height ever
   changes, this offset changes with it (single coupling point, documented
   here so future banners never hand-roll their own dock values).
   The strip carries the page background (MainLayout tones) so scrolled
   content cannot ghost through a translucent banner fill; against the page
   it is invisible, so the undocked banner looks exactly as before.
   Mounting rule: render this as a direct child of a TALL container (the
   layout root, a page root) — never wrap it in a shrink-to-fit div. A
   sticky element travels only within its parent's box, so a banner-height
   wrapper pins it in place and it scrolls off like normal content.
   Width rides this element for the same reason (a sizing wrapper would
   become the travel box): `column` mirrors <main>'s content column
   exactly; `full` spans edge to edge. */
export function StickyBanner({
  children,
  width = "column",
}: {
  children: ReactNode;
  width?: "column" | "full";
}) {
  return (
    <div
      className={
        width === "column"
          ? "sticky top-16 z-10 mx-auto max-w-7xl rounded-lg bg-gray-50 px-4 sm:px-6 lg:px-8 dark:bg-gray-950"
          : "sticky top-16 z-10 bg-gray-50 px-4 sm:px-6 lg:px-8 dark:bg-gray-950"
      }
    >
      {children}
    </div>
  );
}
