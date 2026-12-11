/* Canonical headshots live HERE ONLY (one style per entity). Persons
   render muted-grey initial circles (photo when present); agencies render
   muted-grey rounded squares (logo when present). Sizes are a closed set —
   no ad-hoc headshot dimensions per site. Entity rule: person = circle,
   agency = rounded square. */

/** Two-token uppercase initials (first letters of the first two words). */
export function avatarInitials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

const PERSON_SIZE_CLASS = {
  xs: "h-9 w-9 text-xs",
  md: "h-12 w-12 text-sm",
  lg: "h-14 w-14 text-base",
  xl: "h-20 w-20 text-2xl",
  "2xl": "h-28 w-28 text-sm",
} as const;
export type PersonAvatarSize = keyof typeof PERSON_SIZE_CLASS;

export function PersonAvatar({
  name,
  avatarUrl,
  size = "md",
  alt = "",
  as = "div",
}: {
  name: string;
  avatarUrl?: string | null;
  size?: PersonAvatarSize;
  alt?: string;
  /** span for button-nested chips (div is invalid inside button). */
  as?: "div" | "span";
}) {
  const Tag = as;
  return (
    <Tag
      className={`flex ${PERSON_SIZE_CLASS[size]} shrink-0 items-center justify-center overflow-hidden rounded-full bg-muted font-semibold text-muted-foreground`}
    >
      {avatarUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={avatarUrl} alt={alt} className="h-full w-full object-cover" />
      ) : (
        avatarInitials(name)
      )}
    </Tag>
  );
}

const AGENCY_SIZE_CLASS = {
  sm: "h-10 w-10 rounded-xl text-xs",
  md: "h-14 w-14 rounded-xl text-base",
  xl: "h-20 w-20 rounded-2xl text-2xl",
} as const;
export type AgencyAvatarSize = keyof typeof AGENCY_SIZE_CLASS;

export function AgencyAvatar({
  name,
  logoUrl,
  size = "md",
  fallback = "AG",
}: {
  name: string;
  logoUrl?: string | null;
  size?: AgencyAvatarSize;
  fallback?: string;
}) {
  return (
    <div
      className={`flex ${AGENCY_SIZE_CLASS[size]} shrink-0 items-center justify-center overflow-hidden bg-muted font-semibold text-muted-foreground`}
    >
      {logoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={logoUrl} alt={name} className="h-full w-full object-cover" />
      ) : (
        avatarInitials(name) || fallback
      )}
    </div>
  );
}
