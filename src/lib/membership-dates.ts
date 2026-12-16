/* Central membership date renders (day-first en-NG medium is
   canonical). Lib home so both features/ and lib/ consumers share
   one implementation without a lib<->features module cycle;
   membershipHistory.ts re-exports both for its existing
   importers. */

export function formatMembershipDate(value: string) {
  return new Intl.DateTimeFormat("en-NG", {
    dateStyle: "medium",
  }).format(new Date(value));
}

/* Datetime sibling (item 3): day-first date plus quiet secondary
   time ("8 Dec 2026" then the viewer-local clock reading),
   viewer-local by Intl default. Every call-site renders inside an
   already-muted context, so the time reads secondary by position;
   no per-site styling split. One deliberate normalization:
   account/reviews moves from locale "en" to en-NG to match. */
export function formatMembershipDateTime(value: string) {
  return new Intl.DateTimeFormat("en-NG", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}
