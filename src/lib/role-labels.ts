/* Role display labels live HERE ONLY (one mapping). Backend role enums
   (seeker/agent/agency_owner/admin, plus legacy buyer) render as UI
   wording everywhere: member headers, admin tables, reply threads.
   Known roles map explicitly; anything else Title-Cases generically
   (underscores to spaces) so a future enum never leaks raw — and the
   label never guesses Seeker for an unknown value. */
const ROLE_LABELS: Record<string, string> = {
  seeker: "Seeker",
  buyer: "Seeker",
  agent: "Agent",
  agency_owner: "Agency Owner",
  admin: "Admin",
};

export function formatRoleLabel(role: string): string {
  const known = ROLE_LABELS[role];
  if (known != null) return known;
  return role
    .split("_")
    .map((part) => (part.length > 0 ? part[0].toUpperCase() + part.slice(1) : part))
    .join(" ");
}
