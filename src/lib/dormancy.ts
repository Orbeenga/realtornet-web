/* Dormancy threshold lives HERE ONLY (one number). Mirrors the server's
   INACTIVE_DAYS: a member with no login for longer counts as dormant.
   Every dormancy derivation on every surface reads this — never a local
   90. */

/** Days without a login after which a member counts as dormant. Mirrors server INACTIVE_DAYS. */
export const INACTIVE_DAYS = 90;

const INACTIVE_WINDOW_MS = INACTIVE_DAYS * 86_400_000;

/* Dormancy predicate lives HERE ONLY (one rule). NULL-aware per the
   server contract: a login older than the threshold counts; a null login
   falls back to the ACCOUNT instant (user_created_at — NOT the membership
   row's created_at, which mis-resolves recently-joined members of old
   accounts); a null login with a fresh or unknown-age account gets grace
   (not dormant). Takes instants, never rows, so membership, roster, and
   admin surfaces all feed the same rule. Answers activity only — status
   stays authoritative elsewhere, so callers gate on status first (the
   agency Inactive tab slices actives; admin gates on is_active). */
export function isDormant(input: {
  /** Last login instant (ISO); null/undefined when never recorded. */
  lastLogin?: string | null;
  /** Account creation instant (user_created_at); null/undefined when unknown. */
  accountCreatedAt?: string | null;
  /** Injectable clock (epoch ms) for deterministic checks; defaults to now. */
  now?: number;
}): boolean {
  const cutoff = (input.now ?? Date.now()) - INACTIVE_WINDOW_MS;
  if (input.lastLogin != null) return new Date(input.lastLogin).getTime() < cutoff;
  if (input.accountCreatedAt != null) return new Date(input.accountCreatedAt).getTime() < cutoff;
  return false;
}
