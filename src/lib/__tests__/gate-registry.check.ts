/**
 * Gate-registry enforcement + conformance (U-052).
 *
 * 1. Enforcement: every mutation hook under the src feature hooks dirs
 *    must have a registry entry or a documented allowlist reason — the suite fails
 *    otherwise. Both directions are stale-checked (unknown hook fails,
 *    orphaned allowlist/registry name fails), so the classification cannot
 *    rot. Factories are resolved: a hook delegating to a same-file
 *    useMutation factory counts as a mutation hook; cross-file wrappers must
 *    carry their own useMutation (asserted limitation, see below).
 * 2. Conformance: registry shape, migrated ratchet, Gate-2 validation,
 *    envelope-tolerant pending_exists extraction, stale-view toast mapping.
 *
 * Run: pnpm exec tsx src/lib/__tests__/gate-registry.check.ts
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { ApiError } from "@/lib/api/client";
import {
  pendingDuplicateNounForKind,
  resolvePendingDuplicateToast,
  validateDoubleGateMessage,
} from "@/lib/membership-lifecycle-messages";
import { membershipReviewBodyFor } from "@/lib/request-qualifier-vocabulary";
import { formatMembershipDate } from "@/lib/membership-dates";
import type { Agency } from "@/types";
import {
  declineRequestKind,
  extractPendingExists,
  GATE_REGISTRY,
  KNOWN_COPY_TOKENS,
  pendingExistsMessage,
  REGISTRY_HOOK_NAMES,
  resolveCopyTemplate,
  resolveStaleViewToast,
  runGate1Checks,
  templateTokens,
  validateStepFields,
  type ActionGateSpec,
  type Gate1Context,
  type GateActionKind,
  type GateFieldValues,
  type GateStepId,
} from "@/lib/gate-registry";

function stepBody(spec: ActionGateSpec, id?: GateStepId): string | undefined {
  const step = id == null ? spec.steps[0] : spec.steps.find((s) => s.id === id);
  return step?.bodyTemplate;
}

function stepTitle(spec: ActionGateSpec, id?: GateStepId): string | undefined {
  const step = id == null ? spec.steps[0] : spec.steps.find((s) => s.id === id);
  return step?.titleTemplate;
}

let failures = 0;
function assert(condition: boolean, message: string) {
  if (!condition) {
    failures += 1;
    console.error(`FAIL: ${message}`);
  } else {
    console.log(`ok: ${message}`);
  }
}

function agencyForGate(overrides: Partial<Agency> = {}): Agency {
  return {
    agency_id: 1,
    name: "Acme",
    status: "approved",
    verification_status: "verified",
    verification_expires_at: null,
    is_verified: true,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    agent_count: 0,
    property_count: 0,
    ...overrides,
  } as Agency;
}

/* ------------------------------------------------------------------ */
/* Extractor                                                           */
/* ------------------------------------------------------------------ */

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:"'A-Za-z0-9_])\/\/.*$/gm, "$1");
}

interface DeclBlock {
  name: string;
  exported: boolean;
  isHook: boolean;
  body: string;
}

function parseDecls(source: string): DeclBlock[] {
  const clean = stripComments(source);
  const starts: { index: number; exported: boolean; name: string }[] = [];
  const re = /^(export\s+)?(function\s+([A-Za-z0-9_]+)|const\s+([A-Za-z0-9_]+)\s*=)/gm;
  let m: RegExpExecArray | null;
  while ((m = re.exec(clean)) !== null) {
    starts.push({
      index: m.index,
      exported: m[1] != null,
      name: m[3] ?? m[4] ?? "",
    });
  }
  return starts.map((s, i) => ({
    name: s.name,
    exported: s.exported,
    isHook: /^use[A-Z]/.test(s.name),
    body: clean.slice(s.index, i + 1 < starts.length ? starts[i + 1].index : undefined),
  }));
}

/** Exported hooks that mutate: direct useMutation or same-file delegation to
    a useMutation factory. */
export function findMutationHooks(source: string): string[] {
  const decls = parseDecls(source);
  const direct = new Set(
    decls.filter((d) => d.body.includes("useMutation(")).map((d) => d.name),
  );
  const found: string[] = [];
  for (const decl of decls) {
    if (!decl.exported || !decl.isHook) continue;
    if (direct.has(decl.name)) {
      found.push(decl.name);
      continue;
    }
    for (const factory of direct) {
      if (!/^use[A-Z]/.test(factory)) continue;
      if (new RegExp(`\\b${factory}\\b`).test(decl.body)) {
        found.push(decl.name);
        break;
      }
    }
  }
  return found;
}

function walkHookFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      walkHookFiles(full, out);
    } else if (
      /\.(ts|tsx)$/.test(entry) &&
      !/(__tests__|\.check\.|\.test\.|\.spec\.)/.test(full) &&
      entry !== "index.ts"
    ) {
      out.push(full);
    }
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Extractor self-tests (prove the failure mode on fixtures)           */
/* ------------------------------------------------------------------ */

const FIXTURE = `
import { useMutation } from "@tanstack/react-query";
function useLocalFactory() {
  return useMutation({ mutationFn: async () => null });
}
export function useDirect() {
  return useMutation({ mutationFn: async () => null });
}
export function useDelegated() {
  return useLocalFactory();
}
export function useQueryOnly() {
  return useQuery({ queryKey: ["x"] });
}
// useMutation( mentioned here must not trip the extractor
export function useCommentTrap() {
  return useQuery({ queryKey: ["y"] });
}
`;

const fixtureFound = findMutationHooks(FIXTURE);
assert(fixtureFound.includes("useDirect"), "extractor finds direct useMutation");
assert(
  fixtureFound.includes("useDelegated"),
  "extractor finds same-file factory delegates",
);
assert(!fixtureFound.includes("useQueryOnly"), "extractor skips query hooks");
assert(
  !fixtureFound.includes("useCommentTrap"),
  "extractor ignores useMutation in comments",
);
assert(
  !fixtureFound.includes("useLocalFactory"),
  "extractor reports exported hooks only",
);

/* ------------------------------------------------------------------ */
/* Allowlist: mutation hooks with no registry entry, each with a reason */
/* ------------------------------------------------------------------ */

/* Outside-gate tiers (item 5 enforcement). Every mutation hook is either
   registry-gated or carries one tier tag below; anything else fails. Tiers
   are a closed vocabulary — [operator], [own-confirm], [form], [micro] —
   each entry audited this turn:
   - [operator]: admin/operator console actions. Audited, audit-logged,
     reversible via reverse actions, inline reasons where destructive.
     Operator consoles fire directly industry-wide; migrating them is a
     lead-ordered follow-up, not this turn.
   - [own-confirm]: end-user action with a verified bespoke confirm
     (native confirm, own dialog, token pre-check, join-form dialog).
     Verified present at every call site this turn.
   - [form]: dedicated validated form; explicit submit IS the confirm.
   - [micro]: toggles, flags, syncs, probes, uploads, navigation runs —
     direct manipulation no confirm could sanely gate.
   Shrink this list at each migration step — never grow it without a
   lead ruling. */
const UNGATED_ALLOWLIST: Record<string, string> = {
  // Admin console (operator tier): remaining hooks with no admin-surface call
  // site. Every live admin-console mutation migrated to the gate registry
  // (useGatedAction + ConfirmDestructiveDialog); only unused/other-surface
  // hooks stay here.
  useUpdateAdminUserRole: "[operator] admin role assignment; audited, reversible",
  useAssignAgentAgency: "[operator] admin agency assignment; audited, reversible",
  useRestoreProperty: "[operator] operator restore; audited, reversible",
  useVerifyProperty: "[operator] operator moderation flag; audited, reversible",
  // Own-confirm tier (verified bespoke confirms, all call sites audited).
  useInviteAgencyAgent: "[own-confirm] invite form with verdict Gate-1 plus native confirm",
  useAcceptAgencyInvite: "[own-confirm] token page auto-submit with role pre-check (no dialog possible on landing)",
  useCreateAgencyJoinRequest: "[own-confirm] join form with Gate-1 plus own confirm dialog (Task A, e2e-pinned); registry migration would rewrite the form flow",
  useAgencyRejectProperty: "[own-confirm] reason dialog on both surfaces verified",
  useDeleteProperty: "[own-confirm] native confirm verified",
  useInstructAgent: "[own-confirm] composer dialog verified",
  useTransferOwnership: "[own-confirm] multi-step high-consequence dialog verified",
  useDeletePropertyReview: "[own-confirm] native confirm verified",
  useDeleteAgentReview: "[own-confirm] native confirm verified",
  // Form tier (dedicated validated forms; submit is the confirm).
  useUpdateAgencyProfile: "[form] settings form",
  useCreateProperty: "[form] listing create form",
  useUpdateProperty: "[form] listing edit form",
  useCreateSavedSearch: "[form] save flow with name input",
  useUpdateSavedSearch: "[form] inline edit form",
  useCreatePropertyReview: "[form] review composer",
  useUpdatePropertyReview: "[form] review edit",
  useCreateAgentReview: "[form] review composer",
  useUpdateAgentReview: "[form] review edit",
  useCreateAgencyReview: "[form] review composer",
  useEditReply: "[form] reply edit",
  useReplyToInquiry: "[form] reply composer",
  useSubmitInquiry: "[form] inquiry create form",
  useUpsertMyProfile: "[form] settings form",
  useUpdateUserMe: "[form] B3 profile-page CRUD",
  useUpdateAgentProfile: "[form] B3 profile-page CRUD",
  useUploadMyAvatar: "[form] avatar picker inside profile save",
  useDeleteMyAvatar: "[form] remove-photo flag inside profile save",
  useUploadPropertyImage: "[form] image manager upload flow",
  useSetPrimaryImage: "[form] image manager selection",
  useReorderPropertyImages: "[form] image manager drag-drop",
  useUpdateImageMetadata: "[form] image manager metadata",
  useSyncPropertyAmenities: "[form] amenity checkbox sync",
  useVerifyEmail: "[form] verify-email code form",
  useResendVerificationCode: "[form] verify resend button",
  useForgotPassword: "[form] forgot-password email form",
  useResetPassword: "[form] reset-password code form",
  useRequestEmailChange: "[form] profile email-change form",
  useConfirmEmailChange: "[form] profile email-change confirm form",
  useUpdateUserPassword: "[form] profile password form",
  // Micro tier (no confirm sane).
  useAddFavorite: "[micro] favorite toggle",
  useRemoveFavorite: "[micro] favorite toggle",
  useFavoriteToggle: "[micro] delegates to favorite primitives",
  useUpdateInquiryStatus: "[micro] inquiry workflow flag",
  useMarkInquiryViewed: "[micro] inquiry workflow flag",
  useMarkNotificationRead: "[micro] notification flag",
  useMarkAllNotificationsRead: "[micro] notification flag",
  useExecuteSavedSearch: "[micro] navigation run, no state change",
};

/* ------------------------------------------------------------------ */
/* Enforcement run                                                     */
/* ------------------------------------------------------------------ */

const HOOKS_ROOT = join(process.cwd(), "src", "features");
const hookFiles = walkHookFiles(HOOKS_ROOT).filter((f) => {
  const segments = f.split(/[/\\]/);
  return segments.includes("hooks") || segments[segments.length - 1] === "hooks.ts";
});
assert(hookFiles.length > 20, `hook scan covers feature hooks (found ${hookFiles.length} files)`);

const foundHooks = new Map<string, string>();
for (const file of hookFiles) {
  for (const name of findMutationHooks(readFileSync(file, "utf8"))) {
    if (!foundHooks.has(name)) foundHooks.set(name, file);
  }
}

// Canaries: known direct, factory-delegated, and query hooks.
for (const name of [
  "useReapplyAgencyJoinRequest",
  "useSuspendAgencyMembership",
  "useTransferOwnership",
  "useSubmitPropertyForReview",
  "useDeletePropertyReview",
]) {
  assert(foundHooks.has(name), `extractor finds ${name}`);
}
for (const name of ["useAgencyReviewRequests", "useMyAgencyJoinRequests", "useAgencies"]) {
  assert(!foundHooks.has(name), `extractor skips query hook ${name}`);
}

// Every mutation hook is registered or allowlisted.
const unclassified: string[] = [];
for (const [name, file] of foundHooks) {
  if (!REGISTRY_HOOK_NAMES.has(name) && !(name in UNGATED_ALLOWLIST)) {
    unclassified.push(`${name} (${file})`);
  }
}
assert(
  unclassified.length === 0,
  unclassified.length === 0
    ? `all ${foundHooks.size} mutation hooks classified (registry or allowlist)`
    : `unclassified mutation hooks: ${unclassified.join("; ")}`,
);

// No rot in either direction.
for (const name of Object.keys(UNGATED_ALLOWLIST)) {
  assert(foundHooks.has(name), `allowlist entry still mutates: ${name}`);
}
for (const name of REGISTRY_HOOK_NAMES) {
  assert(foundHooks.has(name), `registry hook still exists: ${name}`);
}
// Fail-closed both ways (item 5): a hook behind a registry DIALOG must
// leave the allowlist on migration. Overlap is allowed only for
// dialog-less specs, where the registry contributes Gate-1 checks while
// the owner keeps its own UI (apply: the join form owns the dialog and
// runs the spec's Gate-1 pre-submit).
const allSpecs = Object.values(GATE_REGISTRY);
const specByHook = new Map<string, (typeof allSpecs)[number][]>();
for (const spec of allSpecs) {
  for (const hook of spec.hooks) {
    const list = specByHook.get(hook) ?? [];
    list.push(spec);
    specByHook.set(hook, list);
  }
}
const bothWays = Object.keys(UNGATED_ALLOWLIST).filter((name) =>
  (specByHook.get(name) ?? []).some((spec) => spec.dialog),
);
assert(
  bothWays.length === 0,
  bothWays.length === 0
    ? "no dialog-gated hook stays allowlisted"
    : `dialog-gated hooks left in allowlist: ${bothWays.join(", ")}`,
);
const untagged = Object.entries(UNGATED_ALLOWLIST).filter(
  ([, reason]) => !/^\[(operator|own-confirm|form|micro)\] /.test(reason),
);
assert(
  untagged.length === 0,
  untagged.length === 0
    ? "every allowlist reason carries a tier tag"
    : `untagged allowlist reasons: ${untagged.map(([name]) => name).join(", ")}`,
);

/* Gate routing (item 5): every fire of a registered hook resolves
   inside a useGatedAction call span or an invoke-referenced helper
   span. Spans come from brace matching over literal-stripped source
   (newline-preserving, so offsets map back to real lines); strings
   and comments can never shift a span. */
function stripForSpans(source: string): string {
  const keepLines = (m: string) => m.replace(/[^\n]/g, "");
  return source
    .replace(/\/\*[\s\S]*?\*\//g, keepLines)
    .replace(/(^|[^:"'A-Za-z0-9_])\/\/.*$/gm, "$1")
    .replace(/"(?:[^"\\\n]|\\.)*"/g, `""`)
    .replace(/'(?:[^'\\\n]|\\.)*'/g, `''`)
    .replace(/`(?:[^`\\]|\\.)*`/g, keepLines);
}
function matchForward(source: string, open: number, openCh: string, closeCh: string): number {
  let depth = 0;
  for (let i = open; i < source.length; i += 1) {
    if (source[i] === openCh) depth += 1;
    else if (source[i] === closeCh) {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}
interface FireSite {
  file: string;
  line: number;
  callee: string;
  hook: string | null;
  gated: boolean;
}
function gatedSpans(stripped: string): Array<[number, number]> {
  const spans: Array<[number, number]> = [];
  const gateRe = /useGatedAction\s*(<[^()]*>)?\s*\(/g;
  let m: RegExpExecArray | null;
  while ((m = gateRe.exec(stripped)) !== null) {
    const end = matchForward(stripped, m.index + m[0].length - 1, "(", ")");
    if (end !== -1) spans.push([m.index, end]);
  }
  const helperNames = new Set<string>();
  const invokeRefRe = /invoke:\s*([A-Za-z0-9_]+)\s*,/g;
  while ((m = invokeRefRe.exec(stripped)) !== null) helperNames.add(m[1]);
  for (const name of helperNames) {
    const decl = new RegExp(`const\\s+${name}\\s*=(?!=|>)`).exec(stripped);
    if (!decl) continue;
    const arrow = stripped.indexOf("=>", decl.index);
    if (arrow === -1) continue;
    const bodyStart = stripped.slice(arrow + 2).search(/\S/);
    if (bodyStart === -1) continue;
    const first = arrow + 2 + bodyStart;
    const ch = stripped[first];
    if (ch === "{") {
      const end = matchForward(stripped, first, "{", "}");
      if (end !== -1) spans.push([decl.index, end]);
    } else if (ch === "(") {
      const end = matchForward(stripped, first, "(", ")");
      if (end !== -1) spans.push([decl.index, end]);
    } else {
      const semi = stripped.indexOf(";", first);
      if (semi !== -1) spans.push([decl.index, semi]);
    }
  }
  return spans;
}
const SRC_ROOT = join(process.cwd(), "src");
const routedFiles = walkHookFiles(SRC_ROOT);
assert(routedFiles.length > 50, `routing scan covers src (found ${routedFiles.length} files)`);
const fireSites: FireSite[] = [];
const lineOf = (source: string, offset: number) => source.slice(0, offset).split("\n").length;
for (const file of routedFiles) {
  const source = readFileSync(file, "utf8");
  const stripped = stripForSpans(source);
  const binding = new Map<string, string>();
  const bindRe = /const\s+([A-Za-z0-9_]+)\s*=\s*(use[A-Z][A-Za-z0-9_]*)\s*\(/g;
  let b: RegExpExecArray | null;
  while ((b = bindRe.exec(stripped)) !== null) binding.set(b[1], b[2]);
  const spans = gatedSpans(stripped);
  const fireRe = /([A-Za-z0-9_]+)\.mutate(Async)?\(/g;
  let f: RegExpExecArray | null;
  while ((f = fireRe.exec(stripped)) !== null) {
    const callee = f[1];
    const hook = binding.get(callee) ?? null;
    const gated = spans.some(([start, end]) => f!.index >= start && f!.index <= end);
    fireSites.push({ file, line: lineOf(source, f.index), callee, hook, gated });
  }
}
/* Dialog-less specs (apply: the form owns the dialog) contribute
   Gate-1 only, so their hooks never appear inside a gate span — the
   bothWays rule above already pins that overlap shape. */
const dialogGatedHooks = new Set<string>();
for (const [hook, list] of specByHook) {
  if (list.some((spec) => spec.dialog)) dialogGatedHooks.add(hook);
}
const ungatedFires = fireSites.filter(
  (s) => s.hook != null && dialogGatedHooks.has(s.hook) && !s.gated,
);
assert(
  ungatedFires.length === 0,
  ungatedFires.length === 0
    ? `all ${fireSites.filter((s) => s.hook != null && dialogGatedHooks.has(s.hook)).length} dialog-gated fires route through a gate`
    : `fires outside a gate: ${ungatedFires.map((s) => `${s.hook} (${s.file}:${s.line})`).join("; ")}`,
);
const unresolvedFires = fireSites.filter(
  (s) => s.hook == null || (!REGISTRY_HOOK_NAMES.has(s.hook) && !(s.hook in UNGATED_ALLOWLIST)),
);
assert(
  unresolvedFires.length === 0,
  unresolvedFires.length === 0
    ? `all ${fireSites.length} fire sites resolve to a classified hook`
    : `unresolved fire sites: ${unresolvedFires.map((s) => `${s.callee} (${s.file}:${s.line})`).join("; ")}`,
);
/* Every dialog spec is wired: at least one useGatedAction call site
   names the action, so no spec lands without a caller. */
const wiredActions = new Set<string>();
const wireRe = /useGatedAction\s*(<[^()]*>)?\s*\(\s*"([a-z_0-9]+)"/g;
for (const file of routedFiles) {
  /* Comment-stripped only: the action names live in string literals. */
  const code = stripComments(readFileSync(file, "utf8"));
  let w: RegExpExecArray | null;
  while ((w = wireRe.exec(code)) !== null) wiredActions.add(w[2]);
}
/* Dialog specs must be wired once their backend capability is live. */
const DORMANT_DIALOG_ACTIONS = new Set<string>();
const unwired = allSpecs.filter(
  (spec) => spec.dialog && !wiredActions.has(spec.action) && !DORMANT_DIALOG_ACTIONS.has(spec.action),
);
assert(
  unwired.length === 0,
  unwired.length === 0
    ? `all active dialog specs have a call site (dormant: ${[...DORMANT_DIALOG_ACTIONS].join(", ")})`
    : `dialog specs without a call site: ${unwired.map((s) => s.action).join(", ")}`,
);
assert(
  wiredActions.has("request_verification"),
  "request_verification has a live UI call site",
);

/* ------------------------------------------------------------------ */
/* Registry conformance                                                */
/* ------------------------------------------------------------------ */

const specs = Object.values(GATE_REGISTRY);
assert(specs.length === 51, `registry holds 51 actions (found ${specs.length})`);

const stepIds = (spec: (typeof specs)[number]) => spec.steps.map((s) => s.id).join(",");
const SEVERE = new Set([
  "block_membership",
  "revoke_membership",
  "suspend_membership",
  "admin_revoke_agency",
  "admin_suspend_agency",
  "admin_revoke_property",
  "admin_reject_permanent_property",
  "admin_deactivate_user",
]);

const seenHooks = new Set<string>();
for (const spec of specs) {
  assert(["A", "B", "C", "D"].includes(spec.profile), `${spec.action}: valid profile`);
  assert(spec.hooks.length > 0, `${spec.action}: declares hooks`);
  assert(
    /^(GET|POST|PATCH|PUT|DELETE) \//.test(spec.endpoint),
    `${spec.action}: declares endpoint (${spec.endpoint})`,
  );
  for (const hook of spec.hooks) {
    assert(!seenHooks.has(hook), `hook ${hook} in exactly one action`);
    seenHooks.add(hook);
  }
  // Steps shape per U-053 (dialog:false ⟺ no steps).
  if (!spec.dialog) {
    assert(spec.steps.length === 0, `${spec.action}: no dialog means no steps`);
  } else {
    assert(spec.steps.length > 0, `${spec.action}: dialog means steps`);
  }
  const ids = stepIds(spec);
  if (spec.profile === "A") {
    assert(
      ids === "confirm" || ids === "intent,confirm",
      `${spec.action}: Profile A is a single confirm, or intent+confirm for a permanent warning (${ids})`,
    );
  } else if (spec.profile === "B") {
    assert(
      ids === (SEVERE.has(spec.action) ? "intent,fields,review" : "fields,review"),
      `${spec.action}: B ${SEVERE.has(spec.action) ? "severe" : "plain"} step shape (${ids})`,
    );
  } else if (spec.profile === "C" && spec.dialog) {
    assert(
      ids === "fields,review" || ids === "confirm",
      `${spec.action}: Profile C is message+confirm or confirm-only (${ids})`,
    );
  } else if (spec.profile === "D") {
    assert(ids === "intent,fields,review", `${spec.action}: Profile D is intent+reason+typename (${ids})`);
  }
  // Per-step rules.
  for (const [i, step] of spec.steps.entries()) {
    const last = i === spec.steps.length - 1;
    assert(step.primaryLabel.length > 0, `${spec.action}: step ${i} names its primary`);
    if (!last) {
      assert(step.primaryLabel === "Proceed", `${spec.action}: non-final primary is Proceed`);
    } else {
      assert(
        step.primaryLabel === spec.confirmLabel,
        `${spec.action}: final primary matches confirm label`,
      );
    }
    if (step.id === "intent") {
      assert(step.fields.length === 0, `${spec.action}: intent step has no fields`);
      assert(!step.echo?.length, `${spec.action}: intent step has no echo`);
    }
    if (step.id === "review") {
      assert((step.echo?.length ?? 0) > 0, `${spec.action}: review step echoes drafted input`);
    }
    if (step.id === "confirm") {
      for (const field of step.fields) {
        assert(
          (field.kind === "note" || field.kind === "date") && !field.required,
          `${spec.action}: confirm-step fields are optional notes or date only`,
        );
        if (field.kind === "date") {
          assert(
            spec.action === "admin_verify_agency",
            `${spec.action}: date belongs to admin_verify_agency only`,
          );
        }
      }
    }
    for (const field of step.fields) {
      assert(
        ["message", "reason", "typename", "note", "date"].includes(field.kind),
        `${spec.action}: valid field kind ${field.kind}`,
      );
      if (field.kind === "typename") {
        assert(
          spec.action === "block_membership",
          `${spec.action}: type-the-name belongs to block only`,
        );
      }
      if (field.kind === "note") {
        assert(spec.profile === "A", `${spec.action}: notes belong to Profile A only`);
      }
      if (field.kind === "date") {
        assert(
          spec.action === "admin_verify_agency" && spec.profile === "A",
          `${spec.action}: date belongs to admin_verify_agency (Profile A) only`,
        );
      }
    }
    // Template token hygiene.
    for (const template of [step.titleTemplate, step.bodyTemplate]) {
      if (template == null) continue;
      assert(template.length > 0, `${spec.action}: template is non-empty`);
      for (const token of templateTokens(template)) {
        assert(
          KNOWN_COPY_TOKENS.includes(token),
          `${spec.action}: template token {${token}} is known`,
        );
      }
      const rendered = resolveCopyTemplate(template, { name: "N", agency: "A", target: "T", kind: "K" });
      assert(!rendered.includes("{"), `${spec.action}: sample render leaves no braces`);
    }
  }
  if (spec.profile === "D") {
    const allKinds = spec.steps.flatMap((s) => s.fields.map((f) => f.kind));
    assert(
      allKinds.includes("reason") && allKinds.includes("typename"),
      `${spec.action}: Profile D renders reason + type-the-name`,
    );
  }
}

// Verbatim locked copy (U-053): any drift fails.
assert(
  stepBody(GATE_REGISTRY.accept_review) === "Confirm membership for {name}.",
  "copy: accept review body verbatim",
);
assert(
  stepBody(GATE_REGISTRY.block_membership, "intent") ===
    "This will block {name}. This action cannot be undone.",
  "copy: block intent body verbatim",
);
assert(
  stepTitle(GATE_REGISTRY.revoke_membership, "intent") === "Revoke {name}'s membership?",
  "copy: revoke intent title verbatim",
);
assert(
  stepBody(GATE_REGISTRY.revoke_membership, "review") ===
    "{name}'s membership will be revoked from {agency}.",
  "copy: revoke final body verbatim",
);
assert(
  stepTitle(GATE_REGISTRY.suspend_membership, "intent") === "Suspend {name}?",
  "copy: suspend intent title verbatim",
);
assert(
  stepBody(GATE_REGISTRY.suspend_membership, "review") ===
    "{name} will be suspended from {agency}.",
  "copy: suspend final body verbatim",
);
assert(
  GATE_REGISTRY.revoke_membership.confirmLabel === "Revoke membership",
  "copy: revoke renamed (Remove from agency is gone)",
);
assert(
  stepBody(GATE_REGISTRY.invitation_reject, "fields") ===
    "Rejecting ends the invitation. Enter a reason for rejecting your invitation for {agency}.",
  "copy: invitation reject step 1 verbatim (warning plus optional reason)",
);
assert(
  stepBody(GATE_REGISTRY.invitation_reject, "review") ===
    "Invitation from {agency} will be rejected.",
  "copy: invitation reject step 2 verbatim (consequence line)",
);
assert(
  stepBody(GATE_REGISTRY.invitation_reject, "fields") ===
    stepBody(GATE_REGISTRY.invitation_reactivation_reject, "fields") &&
    stepBody(GATE_REGISTRY.invitation_reject, "review") ===
      stepBody(GATE_REGISTRY.invitation_reactivation_reject, "review"),
  "copy: inbox and reactivation reject flows stay identical",
);
assert(
  stepBody(GATE_REGISTRY.invitation_reactivation_accept) ===
    "Accept the reactivation offer from {agency}?",
  "copy: invitation reactivation accept body verbatim",
);
assert(
  stepBody(GATE_REGISTRY.invitation_reactivation_reject, "fields") ===
    "Rejecting ends the invitation. Enter a reason for rejecting your invitation for {agency}.",
  "copy: invitation reactivation reject step 1 verbatim (warning plus optional reason)",
);
assert(
  stepBody(GATE_REGISTRY.invitation_reactivation_reject, "review") ===
    "Invitation from {agency} will be rejected.",
  "copy: invitation reactivation reject step 2 verbatim (consequence line)",
);
assert(
  stepBody(GATE_REGISTRY.withdraw_invitation, "intent") ===
    "Withdrawing invitations is permanent. Confirm withdrawal to proceed.",
  "copy: withdraw intent body verbatim (permanent warning locked)",
);
assert(
  stepBody(GATE_REGISTRY.withdraw_invitation, "confirm") ===
    "Invitations to {name} will not be possible anymore. {target} can see their withdrawn invitation and can express interest.",
  "copy: withdraw final body verbatim (no-second-invitation plus invitee return path, ruling e)",
);
// Item 5 new-spec copy (Profile A confirm-only): body names the
// consequence, primary names the verb. Any drift fails.
assert(
  stepBody(GATE_REGISTRY.invitation_reactivation_offer) ===
    "Invitation to {name} will be reactivated." &&
    GATE_REGISTRY.invitation_reactivation_offer.confirmLabel === "Reactivate",
  "copy: invitation reactivation offer body+primary verbatim",
);
assert(
  stepBody(GATE_REGISTRY.join_reactivation_reject) ===
    "The reactivation offer from {agency} will be rejected." &&
    GATE_REGISTRY.join_reactivation_reject.confirmLabel === "Reject",
  "copy: join reactivation reject body+primary verbatim",
);
assert(
  stepBody(GATE_REGISTRY.property_submit_for_review) ===
    "{name} will be submitted for agency review." &&
    GATE_REGISTRY.property_submit_for_review.confirmLabel === "Submit",
  "copy: property submit-for-review body+primary verbatim",
);
assert(
  stepBody(GATE_REGISTRY.property_submit_to_admin) ===
    "{name} will be submitted to admin review." &&
    GATE_REGISTRY.property_submit_to_admin.confirmLabel === "Submit",
  "copy: property submit-to-admin body+primary verbatim",
);
assert(
  stepBody(GATE_REGISTRY.property_withdraw_from_review) ===
    "{name} will be withdrawn to draft." &&
    GATE_REGISTRY.property_withdraw_from_review.confirmLabel === "Withdraw",
  "copy: property withdraw-from-review body+primary verbatim",
);
assert(
  stepBody(GATE_REGISTRY.property_resubmit) ===
    "{name} will be resubmitted for agency review." &&
    GATE_REGISTRY.property_resubmit.confirmLabel === "Resubmit",
  "copy: property resubmit body+primary verbatim",
);
assert(
  stepBody(GATE_REGISTRY.property_recall_from_admin) ===
    "{name} will be recalled to agency review." &&
    GATE_REGISTRY.property_recall_from_admin.confirmLabel === "Recall",
  "copy: property recall-from-admin body+primary verbatim",
);
assert(
  stepBody(GATE_REGISTRY.property_agency_approve) ===
    "{name} will be approved and sent to admin." &&
    GATE_REGISTRY.property_agency_approve.confirmLabel === "Approve",
  "copy: property agency-approve body+primary verbatim",
);
assert(
  stepBody(GATE_REGISTRY.property_image_delete) ===
    "This image will be permanently deleted." &&
    GATE_REGISTRY.property_image_delete.confirmLabel === "Delete" &&
    GATE_REGISTRY.property_image_delete.destructive === true,
  "copy: property image delete body+primary verbatim (destructive)",
);
assert(
  stepBody(GATE_REGISTRY.saved_search_delete) === "{name} will be permanently deleted." &&
    GATE_REGISTRY.saved_search_delete.confirmLabel === "Delete" &&
    GATE_REGISTRY.saved_search_delete.destructive === true,
  "copy: saved search delete body+primary verbatim (destructive)",
);
assert(
  stepBody(GATE_REGISTRY.member_nudge) === "{name} will receive a reminder to log back in." &&
    GATE_REGISTRY.member_nudge.confirmLabel === "Send nudge" &&
    GATE_REGISTRY.member_nudge.destructive !== true &&
    GATE_REGISTRY.member_nudge.endpoint ===
      "POST /api/v1/agencies/{agencyId}/agents/{membershipId}/nudge/",
  "copy: member nudge body+primary verbatim (grey final — a bell ping, not destructive)",
);
assert(
  stepBody(GATE_REGISTRY.request_verification) ===
    "Verification is granted by an admin. Your request will be added to the admin review queue and admins will be notified." &&
    GATE_REGISTRY.request_verification.confirmLabel === "Request verification" &&
    GATE_REGISTRY.request_verification.endpoint ===
      "POST /api/v1/agencies/{agencyId}/request-verification/",
  "copy: request verification body+primary names the queue and notifications",
);
// Nudge surface: the button renders on dormant roster rows with budget
// (hidden at terminal), the Inactive tab lists the dormant union
// ever-nudged transcript with per-row nudge counts, and the bell
// delegates routing to resolveNotificationLink (member_nudge itself is
// unit-pinned in notification-links.check.ts).
{
  const agencyNudgeSource = readFileSync(
    join(process.cwd(), "src", "features", "agencies", "components", "AgencyMembersClient.tsx"),
    "utf8",
  );
  const bellSource = readFileSync(
    join(process.cwd(), "src", "features", "notifications", "components", "NotificationBell.tsx"),
    "utf8",
  );
  assert(
    agencyNudgeSource.includes('useGatedAction<number>("member_nudge"') &&
      agencyNudgeSource.includes("nudgeGate.attempt(agent.membership_id)") &&
      agencyNudgeSource.includes("(agent.nudges_remaining ?? 0) > 0"),
    "nudge button fires through the registry gate on budget-holding dormant rows",
  );
  assert(
    agencyNudgeSource.includes(
      '(a) => a.membership_status === "active" && (isRosterDormant(a) || (a.nudges_total ?? 0) > 0)',
    ) && agencyNudgeSource.includes("inactiveTranscriptAgents.map((agent) => ("),
    "Inactive tab lists the dormant union ever-nudged transcript",
  );
  assert(
    agencyNudgeSource.includes("Nudged ${agent.nudges_total} time"),
    "transcript rows carry their lifetime nudge count",
  );
  assert(
    bellSource.includes("resolveNotificationLink(item") &&
      bellSource.includes("viewerRole={user?.user_role}"),
    "bell delegates routing to the shared resolver with the viewer role",
  );
}

// Operator-approved step copy (surgical tune-up): severe reason steps name
// the action; block final states the technical outcome; decline is
// event-aware via the kind token.
assert(
  stepBody(GATE_REGISTRY.block_membership, "fields") ===
    "Confirm blocking {name}. A reason is required and will be visible in membership history.",
  "copy: block reason body verbatim",
);
assert(
  stepBody(GATE_REGISTRY.block_membership, "review") ===
    "Confirm blocking {name}. Membership with {agency} will be blocked with no path to appeal.",
  "copy: block final body verbatim",
);
assert(
  stepBody(GATE_REGISTRY.revoke_membership, "fields") ===
    "Confirm revocation of {name}'s membership. A reason is required and will be visible in membership history.",
  "copy: revoke reason body verbatim",
);
assert(
  stepBody(GATE_REGISTRY.suspend_membership, "fields") ===
    "Confirm suspension for {name}. A reason is required and will be visible in membership history.",
  "copy: suspend reason body verbatim",
);
assert(
  stepTitle(GATE_REGISTRY.decline_review, "fields") === "Decline {kind}" &&
    stepBody(GATE_REGISTRY.decline_review, "fields") ===
      "Confirm decline for {name}'s {kind}. A reason is required for decline and will be visible in membership history." &&
    stepTitle(GATE_REGISTRY.decline_review, "review") === "Decline {kind}" &&
    stepBody(GATE_REGISTRY.decline_review, "review") === "{name}'s {kind} will be declined.",
  "copy: decline event-aware title+bodies verbatim (review states the consequence)",
);
assert(
  stepTitle(GATE_REGISTRY.accept_review) === "Accept {kind}" &&
    stepBody(GATE_REGISTRY.accept_review) === "Confirm membership for {name}.",
  "copy: accept title names the kind, body the outcome",
);
assert(
  declineRequestKind({ source_type: "review_request", join_request_id: 9 }) ===
    "reconsideration request",
  "kind: linked review row is a reconsideration request",
);
assert(
  declineRequestKind({ source_type: "review_request", join_request_id: null }) ===
    "review request",
  "kind: unlinked review row falls back to review request",
);
assert(
  declineRequestKind({ source_type: "join_request", reapplied_from_request_id: 4 }) ===
    "reapplication",
  "kind: reapplied row is a reapplication",
);
assert(
  declineRequestKind({ source_type: "join_request", reactivation_requested_by: 2 }) ===
    "reactivation",
  "kind: reactivation row is a reactivation",
);
assert(
  declineRequestKind({ source_type: "membership_review_request" }) === "review request",
  "kind: membership rows fall back to review request",
);
assert(
  declineRequestKind({ source_type: "invitation", origin: "withdrawn_interest" }) ===
    "interest request",
  "kind: withdrawn-interest rows name the interest",
);
assert(
  declineRequestKind({ source_type: "invitation", origin: "reactivation" }) ===
    "invitation reactivation request",
  "kind: invitation reactivation rows name the lifecycle",
);
assert(
  declineRequestKind({ source_type: "invitation" }) === "review request",
  "kind: unknown invitation origin falls back to review request",
);

// Message blank copy stays canonical (single source in messages lib).
assert(
  validateDoubleGateMessage(" ") === "Enter a message before continuing.",
  "message blank copy canonical",
);
for (const spec of specs) {
  for (const step of spec.steps) {
    for (const field of step.fields) {
      if (field.kind !== "message") continue;
      assert(
        field.blankError === validateDoubleGateMessage(" "),
        `${spec.action}: message blankError matches canonical copy`,
      );
    }
  }
}

// Migrated ratchet: steps 1-4 land 15 actions; U-053 adds invitation_accept
// (Profile A + note, the only consumer of the new invitation note body);
// the invitations crossover adds invitation_reject (Profile A confirm-only)
// plus the in-tab reactivation pair (accept with note, reject confirm-only);
// membership review requests migrate as Profile C (message+review, pending
// Gate-1, titles per tab).
const migrated = specs.filter((s) => s.migrated).map((s) => s.action);
for (const action of [
  "cancel_join",
  "reapply",
  "reconsideration_request",
  "reactivation_request",
  "accept_review",
  "decline_review",
  "approve_join",
  "reject_join",
  "accept_reactivation",
  "suspend_membership",
  "revoke_membership",
  "block_membership",
  "leave_membership",
  "withdraw_invitation",
  "invitation_reactivation_request",
  "invitation_accept",
  "invitation_reject",
  "invitation_reactivation_accept",
  "invitation_reactivation_reject",
  "membership_review_request",
  "apply",
  "unblock_membership",
  "invitation_reactivation_offer",
  "join_reactivation_reject",
  "property_submit_for_review",
  "property_submit_to_admin",
  "property_withdraw_from_review",
  "property_resubmit",
  "property_recall_from_admin",
  "property_agency_approve",
  "property_image_delete",
  "saved_search_delete",
  "member_nudge",
  "agency_application",
  "request_verification",
  "admin_approve_agency",
  "admin_reject_agency",
  "admin_revoke_agency",
  "admin_suspend_agency",
  "admin_verify_agency",
  "admin_mark_agency_action_needed",
  "admin_verify_property",
  "admin_reject_property",
  "admin_revoke_property",
  "admin_reinstate_property",
  "admin_reject_permanent_property",
  "admin_deactivate_user",
  "admin_reactivate_user",
  "request_account_deletion",
  "admin_log_account_deletion_request",
  "admin_delete_account",
] as GateActionKind[]) {
  assert(migrated.includes(action), `migrated: ${action}`);
}
assert(
  migrated.length === 51,
  `exactly 51 migrated actions (found ${migrated.length}) — flip flags only at their migration step`,
);
for (const spec of specs) {
  if (spec.profile === "C" && spec.dialog && spec.migrated) {
    assert(spec.gate1.length > 0, `${spec.action}: migrated Profile C runs Gate 1`);
  }
}
assert(GATE_REGISTRY.apply.dialog === false, "apply: form owns UI, no dialog");
/* Unblock migration (Profile B, restorative): reason-final steps, no
   bespoke dialog or handler left on the agency client. */
{
  const spec = GATE_REGISTRY.unblock_membership;
  assert(
    spec.profile === "B" &&
      spec.steps.length === 2 &&
      spec.steps[0].id === "fields" &&
      spec.steps[0].fields.length === 1 &&
      spec.steps[0].fields[0].kind === "reason" &&
      spec.steps[0].fields[0].required === true &&
      spec.steps[1].id === "review" &&
      spec.steps[1].echo?.includes("reason") === true &&
      spec.confirmLabel === "Unblock" &&
      spec.destructive !== true,
    "unblock: Profile B reason-final shape, restorative (no destructive flag)",
  );
  const agencySource = readFileSync(
    join(process.cwd(), "src", "features", "agencies", "components", "AgencyMembersClient.tsx"),
    "utf8",
  );
  assert(
    agencySource.includes('useGatedAction<MembershipDecisionSeed>("unblock_membership"') &&
      agencySource.includes("unblockGate.attempt({") &&
      agencySource.includes("{...unblockGate.dialogProps}"),
    "unblock gate instance, trigger, and dialog render wired",
  );
  assert(
    !agencySource.includes("setPendingMembershipDecision") &&
      !agencySource.includes("handleUnblockMembership") &&
      !agencySource.includes("membershipReasons"),
    "unblock bespoke dialog, handler, and reason state deleted",
  );
}
/* Verification-request migration (verification gate, was direct-fire):
   Profile A confirm-only spec mirrors the live queue and notification flow. */
{
  const spec = GATE_REGISTRY.request_verification;
  assert(
    spec.profile === "A" &&
      spec.dialog === true &&
      spec.destructive !== true &&
      spec.hooks.includes("useRequestVerification") &&
      spec.steps.length === 1 &&
      spec.steps[0]?.id === "confirm" &&
      spec.steps[0]?.fields.length === 0 &&
      spec.steps[0]?.bodyTemplate ===
        "Verification is granted by an admin. Your request will be added to the admin review queue and admins will be notified.",
    "request_verification: Profile A confirm-only shape with live queue copy",
  );
  const dashboardSource = readFileSync(
    join(process.cwd(), "src", "features", "agencies", "components", "AgencyOwnerDashboardClient.tsx"),
    "utf8",
  );
  assert(
    dashboardSource.includes("request_verification") &&
      dashboardSource.includes("Request verification") &&
      dashboardSource.includes("requestVerification") &&
      dashboardSource.includes("useRequestVerification") &&
      dashboardSource.includes("VERIFICATION_REQUESTED_TOAST") &&
      dashboardSource.includes("VERIFICATION_REQUEST_FAILED_TOAST") &&
      dashboardSource.includes('agency.verification_status === "unverified"') &&
      dashboardSource.includes('agency.verification_status === "action_needed"') &&
      dashboardSource.includes('agency.verification_status === "needs_review"'),
    "owner dashboard offers verification only for requestable statuses and explains needs_review",
  );
  assert(
    wiredActions.has("request_verification") &&
      dashboardSource.includes("requestVerification.mutateAsync(targetAgencyId)"),
    "request verification is wired through the shared gate",
  );
}

/* ------------------------------------------------------------------ */
/* Gate-2 validation                                                   */
/* ------------------------------------------------------------------ */

const EMPTY: GateFieldValues = { message: "", reason: "", typename: "", note: "", date: "" };

function fieldsOf(action: GateActionKind, id: GateStepId) {
  return GATE_REGISTRY[action].steps.find((s) => s.id === id)?.fields ?? [];
}

assert(
  Object.keys(validateStepFields(fieldsOf("reapply", "fields"), EMPTY)).length === 0,
  "Gate 2: blank reapply message passes (optional payload)",
);
assert(
  Object.keys(validateStepFields(fieldsOf("cancel_join", "fields"), EMPTY)).length === 0,
  "Gate 2: blank cancel reason passes (optional withdrawal)",
);
assert(
  fieldsOf("cancel_join", "fields").some((f) => f.kind === "reason" && !f.required),
  "cancel_join carries the optional reason field",
);
assert(
  fieldsOf("reapply", "fields").some((f) => f.kind === "message" && !f.required),
  "reapply carries the optional message field",
);
assert(
  validateStepFields(fieldsOf("reconsideration_request", "fields"), EMPTY).message ===
    "Enter a message before continuing.",
  "Gate 2: blank reconsideration message still blocks (adverse-decision appeal)",
);
assert(
  Object.keys(validateStepFields(fieldsOf("invitation_reject", "fields"), EMPTY)).length === 0,
  "Gate 2: blank inbox-reject reason passes (optional)",
);
assert(
  fieldsOf("invitation_reject", "fields").some((f) => f.kind === "reason" && !f.required),
  "invitation reject carries the optional reason field",
);
assert(
  Object.keys(
    validateStepFields(fieldsOf("reapply", "fields"), { ...EMPTY, message: " hi " }),
  ).length === 0,
  "Gate 2: non-blank message passes",
);
assert(
  validateStepFields(fieldsOf("block_membership", "review"), EMPTY, "Ada").typename ===
    'Type "Ada" to continue.',
  "Gate 2: blank typename blocks with target copy",
);
assert(
  validateStepFields(
    fieldsOf("block_membership", "review"),
    { ...EMPTY, reason: "x", typename: "ada" },
    "Ada",
  ).typename === 'Type "Ada" exactly to confirm.',
  "Gate 2: typename mismatch blocks (case-sensitive)",
);
assert(
  Object.keys(
    validateStepFields(
      fieldsOf("block_membership", "review"),
      { ...EMPTY, reason: "x", typename: "Ada" },
      "Ada",
    ),
  ).length === 0,
  "Gate 2: exact typename passes",
);
assert(
  Object.keys(
    validateStepFields(fieldsOf("accept_review", "confirm"), EMPTY),
  ).length === 0,
  "Gate 2: blank optional note passes (no gate)",
);

/* ------------------------------------------------------------------ */
/* pending_exists extraction + stale-view mapping                      */
/* ------------------------------------------------------------------ */

const signal = { code: "pending_exists", kind: "join_request", message: "stale" };
assert(
  extractPendingExists(new ApiError(409, signal))?.kind === "join_request",
  "extract: bare dict signal",
);
assert(
  extractPendingExists(new ApiError(409, { Detail: signal }))?.kind === "join_request",
  "extract: capital-Detail envelope (production)",
);
assert(
  extractPendingExists(new ApiError(409, { detail: signal }))?.kind === "join_request",
  "extract: lowercase-detail envelope (test transport)",
);
assert(
  extractPendingExists(new ApiError(409, "plain string")) === null,
  "extract: string detail is not a signal",
);
assert(
  extractPendingExists(new ApiError(422, [{ loc: ["x"], msg: "bad" }])) === null,
  "extract: 422 array is not a signal",
);
assert(
  extractPendingExists(
    new ApiError(409, { code: "pending_exists", kind: "nope", message: "x" }),
  ) === null,
  "extract: unknown kind is not a signal",
);
assert(extractPendingExists(new Error("boom")) === null, "extract: non-ApiError is not a signal");

for (const spec of specs.filter((s) => s.profile === "C" && s.migrated)) {
  for (const kind of ["join_request", "review_request", "reactivation", "invitation"] as const) {
    const noun = pendingDuplicateNounForKind(kind)!;
    assert(
      resolveStaleViewToast(spec, kind, "Acme", true) === resolvePendingDuplicateToast(true, noun, "Acme"),
      `stale-view: ${spec.action} + ${kind} maps to Gate-1 toast`,
    );
    assert(
      resolveStaleViewToast(spec, kind, "Zed", false) === resolvePendingDuplicateToast(false, noun, "Zed"),
      `stale-view: ${spec.action} + ${kind} renders the agency variant`,
    );
  }
}
assert(
  resolveStaleViewToast(GATE_REGISTRY.apply, "join_request", "Acme", true) ===
    "You already have a pending application with Acme.",
  "stale-view: migrated apply maps the duplicate to its Gate-1 toast",
);
assert(
  pendingDuplicateNounForKind("reactivation") === "reactivation",
  "stale-view: the kind-only reactivation noun stays neutral (no initiator on the kind)",
);

/* Invitation Gate-1 same-kind check (target-only; the UI hides the button
   once requested, so this path is spec-covered, not browser-covered). */
{
  const spec = GATE_REGISTRY.invitation_reactivation_request;
  const base: {
    joinRequests: Gate1Context["joinRequests"];
    reviewRequests: Gate1Context["reviewRequests"];
    viewerUserId: number;
    viewerIsApplicant: boolean;
    counterpartyName: string;
    includeCooldownCheck: boolean;
  } = {
    joinRequests: [],
    reviewRequests: [],
    viewerUserId: 1,
    viewerIsApplicant: true,
    counterpartyName: "Acme",
    includeCooldownCheck: false,
  };
  assert(
    runGate1Checks(spec, {
      ...base,
      invitations: [{ status: "expired", reactivation_requested_at: "2026-11-19T00:00:00Z" }],
    }) === "You already have a pending reactivation request with Acme.",
    "Gate 1: legacy invitation without requested_by reads request",
  );
  assert(
    runGate1Checks(spec, {
      ...base,
      invitations: [
        { status: "expired", reactivation_requested_at: "2026-11-19T00:00:00Z", reactivation_requested_by: 99 },
      ],
    }) === "You already have a pending reactivation offer with Acme.",
    "Gate 1: agency-initiated invitation names the artifact an offer",
  );
  assert(
    runGate1Checks(spec, {
      ...base,
      invitations: [
        { status: "expired", reactivation_requested_at: "2026-11-19T00:00:00Z", reactivation_requested_by: 1 },
      ],
    }) === "You already have a pending reactivation request with Acme.",
    "Gate 1: seeker-initiated invitation names the artifact a request",
  );
  assert(
    runGate1Checks(spec, {
      ...base,
      invitations: [{ status: "expired", reactivation_requested_at: null }],
    }) === null,
    "Gate 1: fresh invitation is clear",
  );
  assert(
    runGate1Checks(spec, { ...base, invitations: [] }) === null,
    "Gate 1: missing target is clear (server authoritative)",
  );
}
/* Membership-review Gate-1 pending check (target-only; the button stays
   clickable and the runner toasts on click, so this path is spec-covered,
   not browser-covered). */
{
  const spec = GATE_REGISTRY.membership_review_request;
  const base: Gate1Context = {
    joinRequests: [],
    invitations: [],
    reviewRequests: [],
    viewerUserId: 1,
    viewerIsApplicant: true,
    counterpartyName: "Acme",
    includeCooldownCheck: false,
    pendingMembershipReviewId: null,
  };
  assert(
    runGate1Checks(spec, { ...base, pendingMembershipReviewId: 9 }) ===
      "Review request already submitted - waiting for the agency to respond.",
    "Gate 1: pending review blocks with pending toast",
  );
  assert(
    runGate1Checks(spec, base) === null,
    "Gate 1: fresh membership is clear",
  );
  assert(
    runGate1Checks(spec, { ...base, expectedMembershipStatus: "suspended", membershipStatus: "active" }) ===
      "Your membership with Acme is no longer suspended. You are now an active member." &&
      runGate1Checks(spec, { ...base, expectedMembershipStatus: "revoked", membershipStatus: "active" }) ===
        "Your membership with Acme is no longer revoked. You are now an active member." &&
      runGate1Checks(spec, { ...base, expectedMembershipStatus: "revoked", membershipStatus: "suspended" }) ===
        "Your membership with Acme is no longer revoked. It is now suspended." &&
      runGate1Checks(spec, { ...base, expectedMembershipStatus: "left", membershipStatus: null }) ===
        "Your membership with Acme is no longer left. Its current standing could not be verified." &&
      runGate1Checks(spec, { ...base, counterpartyName: "", expectedMembershipStatus: "left", membershipStatus: "active" }) ===
        "Your membership is no longer left. You are now an active member.",
    "Gate 1: moved-on standing blocks before pending (all three tabs)",
  );
  assert(
    runGate1Checks(spec, { ...base, expectedMembershipStatus: "revoked", membershipStatus: "revoked" }) === null,
    "Gate 1: matching standing passes to pending",
  );
  assert(
    runGate1Checks(spec, { ...base, hasUnresolvedMembershipAppeal: true }) ===
      "Review request already submitted - waiting for the agency to respond.",
    "Gate 1: feed-derived unresolved appeal blocks with the same toast",
  );
  assert(
    runGate1Checks(spec, { ...base, reviewCooldownUnlockAt: "2027-01-18T12:00:00Z" }) ===
      `You can request another review of this membership on ${formatMembershipDate("2027-01-18T12:00:00Z")}.`,
    "Gate 1: active review cooldown blocks with verbatim copy and shared date format",
  );
  assert(
    runGate1Checks(spec, { ...base, reviewCooldownUnlockAt: null }) === null,
    "Gate 1: absent review cooldown passes",
  );
  assert(
    spec.steps.map((s) => s.id).join(",") === "fields,review" &&
      spec.confirmLabel === "Send request",
    "membership review: Profile C message-plus-review shape",
  );
  assert(
    GATE_REGISTRY.membership_review_request.gate1.map((c) => c.id).join(",") ===
      "membership-review-status,membership-review-pending,membership-review-cooldown",
    "Gate 1: standing runs before pending, then cooldown",
  );
}
/* Reapply Gate-1 standing check (the new refuses land pre-dialog; the
   button stays clickable and the runner toasts on click, so this path
   is spec-covered, not browser-covered). */
{
  const spec = GATE_REGISTRY.reapply;
  const base: Gate1Context = {
    joinRequests: [],
    invitations: [],
    reviewRequests: [],
    viewerUserId: 1,
    viewerIsApplicant: true,
    counterpartyName: "Acme",
    includeCooldownCheck: false,
  };
  assert(
    spec.gate1.map((c) => c.id).join(",") ===
      "reapply-role,agency-operative,reapply-standing,nudge-ordered:reapplication",
    "Gate 1: reapply role runs before operative standing before the nudge unit",
  );
  assert(
    runGate1Checks(spec, { ...base, membershipStatus: "active" }) ===
      "You are already an active member of Acme." &&
      runGate1Checks(spec, { ...base, membershipStatus: "suspended" }) ===
        "Your membership with Acme is currently suspended. You can appeal from the Suspended tab." &&
      runGate1Checks(spec, { ...base, membershipStatus: "blocked" }) ===
        "Your membership with Acme is currently blocked." &&
      runGate1Checks(spec, { ...base, membershipStatus: "revoked" }) ===
        "Your membership with Acme is currently revoked. You can request a review from the Revoked tab.",
    "Gate 1: reapply refuses active/suspended/blocked/revoked with standing copy",
  );
  assert(
    runGate1Checks(spec, { ...base, membershipStatus: "left" }) === null &&
      runGate1Checks(spec, { ...base, membershipStatus: "inactive" }) === null &&
      runGate1Checks(spec, { ...base, membershipStatus: null }) === null &&
      runGate1Checks(spec, base) === null,
    "Gate 1: reapply passes the return path and unknown standing",
  );
  const pendingReapply = [{ status: "pending", reapplication_message: "back again" }];
  assert(
    runGate1Checks(spec, { ...base, joinRequests: pendingReapply }) ===
      "You already have a pending application with Acme.",
    "Gate 1: pending reapply still blocks without standing (control)",
  );
  assert(
    runGate1Checks(spec, { ...base, joinRequests: pendingReapply, membershipStatus: "revoked" }) ===
      "Your membership with Acme is currently revoked. You can request a review from the Revoked tab.",
    "Gate 1: standing wins over pending on reapply (server order)",
  );
  assert(
    runGate1Checks(spec, { ...base, actorRole: "admin" }) ===
      "Admins cannot reapply to agencies." &&
      runGate1Checks(spec, { ...base, actorRole: "agency_owner" }) ===
        "Agency owners cannot reapply to agencies.",
    "Gate 1: reapply refuses admin/owner roles with gate-naming copy",
  );
  assert(
    runGate1Checks(spec, { ...base, actorRole: "admin", membershipStatus: "revoked" }) ===
      "Admins cannot reapply to agencies.",
    "Gate 1: reapply role wins over standing (server order)",
  );
  assert(
    runGate1Checks(spec, { ...base, actorRole: "seeker" }) === null &&
      runGate1Checks(spec, { ...base, actorRole: "agent" }) === null &&
      runGate1Checks(spec, { ...base, actorRole: null }) === null &&
      runGate1Checks(spec, base) === null,
    "Gate 1: reapply role passes seekers, agents, and unknown roles",
  );
}
/* Fresh-apply Gate-1 standing check: the create endpoint refuses ANY
   membership row, so only none/unknown pass. Spec-covered (the form
   toasts pre-dialog); the e2e spec covers the active-refuse click. */
{
  const spec = GATE_REGISTRY.apply;
  const base: Gate1Context = {
    joinRequests: [],
    invitations: [],
    reviewRequests: [],
    viewerUserId: 1,
    viewerIsApplicant: true,
    counterpartyName: "Acme",
    includeCooldownCheck: false,
  };
  assert(
    runGate1Checks(spec, { ...base, membershipStatus: "active" }) ===
      "You are already an active member of Acme." &&
      runGate1Checks(spec, { ...base, membershipStatus: "revoked" }) ===
        "Your membership with Acme is currently revoked. You can request a review from the Revoked tab." &&
      runGate1Checks(spec, { ...base, membershipStatus: "suspended" }) ===
        "Your membership with Acme is currently suspended. You can appeal from the Suspended tab." &&
      runGate1Checks(spec, { ...base, membershipStatus: "left" }) ===
        "You have left Acme. You can rejoin from the Left tab.",
    "Gate 1: apply refuses active/revoked/suspended/left with standing copy",
  );
  assert(
    runGate1Checks(spec, { ...base, membershipStatus: "blocked" }) ===
      "Your membership with Acme is currently blocked. Acme must unblock it first." &&
      runGate1Checks(spec, { ...base, membershipStatus: "inactive" }) ===
        "Your membership with Acme is currently inactive. You can request a review from the Unblocked tab.",
    "Gate 1: apply blocked/inactive carry their own pointers (no invented destination)",
  );
  assert(
    runGate1Checks(spec, { ...base, membershipStatus: null }) === null &&
      runGate1Checks(spec, base) === null,
    "Gate 1: apply passes none/unknown standing (server decides)",
  );
  const coolerToast = runGate1Checks(spec, {
    ...base,
    joinRequests: [{ status: "cancelled", cooldown_unlock_at: "2027-06-15T12:00:00Z" }],
  });
  assert(
    coolerToast !== null &&
      coolerToast.startsWith("Limit exceeded. Apply again after ") &&
      coolerToast.endsWith(".") &&
      coolerToast.includes("2027"),
    `Gate 1: apply refuses cooler-active pairs with the shared check-3 copy, got ${JSON.stringify(coolerToast)}`,
  );
  assert(
    runGate1Checks(spec, {
      ...base,
      joinRequests: [{ status: "cancelled", cooldown_unlock_at: "2027-06-15T12:00:00Z" }],
      membershipStatus: "revoked",
    }) === coolerToast,
    "Gate 1: apply cooler wins over standing (server order)",
  );
  assert(
    runGate1Checks(spec, {
      ...base,
      joinRequests: [{ status: "rejected", cooldown_unlock_at: null }],
    }) === null,
    "Gate 1: apply passes rows without a served unlock",
  );
  const cancelledToast = runGate1Checks(spec, {
    ...base,
    joinRequests: [{ status: "cancelled", cooldown_unlock_at: null }],
  });
  assert(
    cancelledToast ===
      "You have a cancelled join request for Acme. Reapply from the Cancelled tab.",
    `Gate 1: apply refuses cancelled rows with the Cancelled-tab pointer, got ${JSON.stringify(cancelledToast)}`,
  );
  assert(
    runGate1Checks(spec, {
      ...base,
      joinRequests: [
        { status: "cancelled", cooldown_unlock_at: null },
        { status: "pending", cooldown_unlock_at: null },
      ],
    }) === cancelledToast &&
      runGate1Checks(spec, {
        ...base,
        joinRequests: [{ status: "pending", cooldown_unlock_at: null }],
      }) === null,
    "Gate 1: apply cancelled check triggers on any cancelled row and passes other statuses",
  );
  assert(
    runGate1Checks(spec, {
      ...base,
      joinRequests: [
        { status: "cancelled", cooldown_unlock_at: null },
        { status: "cancelled", cooldown_unlock_at: "2027-06-15T12:00:00Z" },
      ],
    }) === coolerToast,
    "Gate 1: apply cooler wins over cancelled (server order)",
  );
  assert(
    runGate1Checks(spec, {
      ...base,
      membershipStatus: "revoked",
      joinRequests: [{ status: "cancelled", cooldown_unlock_at: null }],
    }) ===
      "Your membership with Acme is currently revoked. You can request a review from the Revoked tab." &&
      runGate1Checks(spec, {
        ...base,
        actorRole: "admin",
        joinRequests: [{ status: "cancelled", cooldown_unlock_at: null }],
      }) === "Admins cannot apply to join agencies.",
    "Gate 1: apply standing and role win over cancelled (server order)",
  );
  assert(
    runGate1Checks(spec, { ...base, actorRole: "admin" }) ===
      "Admins cannot apply to join agencies." &&
      runGate1Checks(spec, { ...base, actorRole: "agency_owner" }) ===
        "Agency owners cannot apply to join agencies.",
    "Gate 1: apply refuses admin/owner roles with gate-naming copy",
  );
  assert(
    runGate1Checks(spec, { ...base, actorRole: "admin", membershipStatus: "revoked" }) ===
      "Admins cannot apply to join agencies.",
    "Gate 1: apply role wins over standing (server order)",
  );
  assert(
    runGate1Checks(spec, { ...base, actorRole: "seeker" }) === null &&
      runGate1Checks(spec, { ...base, actorRole: "agent" }) === null &&
      runGate1Checks(spec, { ...base, actorRole: null }) === null,
    "Gate 1: apply role passes seekers, agents, and unknown roles",
  );
  assert(
    GATE_REGISTRY.apply.migrated === true &&
      GATE_REGISTRY.apply.gate1.map((c) => c.id).join(",") ===
      "apply-role,agency-operative,apply-cooler,apply-standing,apply-cancelled-request",
    "apply runs role-then-operative-then-cooler-then-standing-then-cancelled pre-submit (server order; form-owned UI, no dialog)",
  );
}
// Structural: the form actually runs the apply spec pre-submit.
const applyFormSource = readFileSync(
  join(process.cwd(), "src", "features", "agencies", "components", "AgencyJoinRequestForm.tsx"),
  "utf8",
);
assert(
  applyFormSource.includes('resolveActionSpec("apply")') &&
    applyFormSource.includes("runGate1Checks(") &&
    applyFormSource.includes("useMyAgencyMemberships") &&
    applyFormSource.includes("actorRole: user?.user_role"),
  "apply form runs the registry Gate-1 with live membership standing and the viewer role",
);
/* Agency-application Gate-1 eligibility (item 3): the public intake refuses
   admins and agency owners first, then blocks active and suspended agency
   memberships (comma-delimited agency names); blocked/revoked/left/none
   pass. Profile A two-step: disclosure intent step, then confirm naming the
   drafted agency. */
{
  const spec = GATE_REGISTRY.agency_application;
  const seeker: Gate1Context = {
    joinRequests: [],
    invitations: [],
    reviewRequests: [],
    viewerUserId: 1,
    viewerIsApplicant: true,
    counterpartyName: "",
    includeCooldownCheck: false,
    actorRole: "seeker",
  };
  assert(
    runGate1Checks(spec, { ...seeker, actorRole: "admin" }) ===
      "Admins cannot apply for an agency." &&
      runGate1Checks(spec, { ...seeker, actorRole: "agency_owner" }) ===
        "Current agency ownership is active on the platform. Resolve your existing agency ownership before applying for another agency.",
    "Gate 1: agency_application refuses admin/owner roles with full canonical copy",
  );
  assert(
    runGate1Checks(spec, { ...seeker, actorRole: "agent" }) === null &&
      runGate1Checks(spec, { ...seeker, actorRole: null }) === null &&
      runGate1Checks(spec, { ...seeker, actorRole: undefined }) === null &&
      runGate1Checks(spec, seeker) === null,
    "Gate 1: agency_application passes seekers, agents, and unknown roles",
  );
  assert(
    runGate1Checks(spec, {
      ...seeker,
      agencyMemberships: [{ agency_id: 1, agency_name: "Alpha Realty", status: "active" }],
    }) ===
      "Your account has an active membership with Alpha Realty. Resolve your active membership with this agency before submitting a new agency application." &&
      runGate1Checks(spec, {
        ...seeker,
        agencyMemberships: [
          { agency_id: 1, agency_name: "Alpha Realty", status: "active" },
          { agency_id: 2, agency_name: "Beta Homes", status: "active" },
        ],
      }) ===
        "Your account has active memberships with Alpha Realty and Beta Homes. Resolve your active memberships with these agencies before submitting a new agency application." &&
      runGate1Checks(spec, {
        ...seeker,
        agencyMemberships: [
          { agency_id: 1, agency_name: "Alpha Realty", status: "active" },
          { agency_id: 2, agency_name: "Beta Homes", status: "active" },
          { agency_id: 3, agency_name: "Gamma Estates", status: "active" },
        ],
      }) ===
        "Your account has active memberships with Alpha Realty, Beta Homes and Gamma Estates. Resolve your active memberships with these agencies before submitting a new agency application.",
    "Gate 1: agency_application blocks active memberships with singular/plural grammar and 'and' delimiter",
  );
  assert(
    runGate1Checks(spec, {
      ...seeker,
      agencyMemberships: [{ agency_id: 1, agency_name: "Alpha Realty", status: "suspended" }],
    }) ===
      "Your account has a suspended membership with Alpha Realty. Resolve your suspended membership with this agency before submitting a new agency application." &&
      runGate1Checks(spec, {
        ...seeker,
        agencyMemberships: [
          { agency_id: 1, agency_name: "Alpha Realty", status: "suspended" },
          { agency_id: 2, agency_name: "Beta Homes", status: "suspended" },
        ],
      }) ===
        "Your account has suspended memberships with Alpha Realty and Beta Homes. Resolve your suspended memberships with these agencies before submitting a new agency application.",
    "Gate 1: agency_application blocks suspended memberships with singular/plural grammar and 'and' delimiter",
  );
  assert(
    runGate1Checks(spec, {
      ...seeker,
      agencyMemberships: [
        { agency_id: 1, agency_name: "Alpha Realty", status: "active" },
        { agency_id: 2, agency_name: "Beta Homes", status: "suspended" },
      ],
    }) ===
      "Your account has an active membership with Alpha Realty. Resolve your active membership with this agency before submitting a new agency application. Your account has a suspended membership with Beta Homes. Resolve your suspended membership with this agency before submitting a new agency application.",
    "Gate 1: agency_application returns two distinct messages when active and suspended both exist",
  );
  assert(
    runGate1Checks(spec, {
      ...seeker,
      agencyMemberships: [
        { agency_id: 1, agency_name: "Alpha Realty", status: "blocked" },
        { agency_id: 2, agency_name: "Beta Homes", status: "revoked" },
        { agency_id: 3, agency_name: "Gamma Estates", status: "left" },
        { agency_id: 4, agency_name: "Delta Properties", status: "inactive" },
      ],
    }) === null &&
      runGate1Checks(spec, { ...seeker, agencyMemberships: [] }) === null &&
      runGate1Checks(spec, { ...seeker, agencyMemberships: undefined }) === null,
    "Gate 1: agency_application passes blocked/revoked/left/inactive/none memberships",
  );
  assert(
    runGate1Checks(spec, {
      ...seeker,
      actorRole: "agency_owner",
      agencyMemberships: [{ agency_id: 1, agency_name: "Alpha Realty", status: "active" }],
    }) ===
      "Current agency ownership is active on the platform. Resolve your existing agency ownership before applying for another agency." &&
      runGate1Checks(spec, {
        ...seeker,
        actorRole: "admin",
        agencyMemberships: [{ agency_id: 1, agency_name: "Alpha Realty", status: "active" }],
      }) === "Admins cannot apply for an agency.",
    "Gate 1: agency_application role checks run before membership eligibility",
  );
  assert(
    spec.migrated === true &&
      spec.dialog === true &&
      spec.profile === "A" &&
      spec.gate1.map((c) => c.id).join(",") ===
        "agency-application-role,agency-application-membership" &&
      spec.hooks.includes("useApplyForAgency") &&
      spec.steps.length === 2 &&
      spec.steps[0]?.id === "intent" &&
      spec.steps[0]?.fields.length === 0 &&
      spec.steps[0]?.echo === undefined &&
      spec.steps[0]?.titleTemplate === "Before you apply" &&
      spec.steps[0]?.bodyTemplate ===
        "Application will be reviewed by an admin and if approved, owner account will be promoted to agency owner for managing the agency." &&
      spec.steps[1]?.id === "confirm" &&
      spec.steps[1]?.fields.length === 0 &&
      spec.steps[1]?.bodyTemplate ===
        "Application for {agency} will be submitted for review." &&
      spec.confirmLabel === "Submit application",
    "agency_application runs role+eligibility Gate-1 then intent disclosure + submission confirm (Profile A two-step)",
  );
}
// Structural: the registration form actually runs the spec pre-submit.
const agencyApplicationFormSource = readFileSync(
  join(process.cwd(), "src", "features", "agencies", "components", "AgencyApplyForm.tsx"),
  "utf8",
);
assert(
  agencyApplicationFormSource.includes('"agency_application"') &&
    agencyApplicationFormSource.includes("useGatedAction<AgencyApplicationFormValues>") &&
    agencyApplicationFormSource.includes("ConfirmDestructiveDialog") &&
    agencyApplicationFormSource.includes("tokens={{ agency:") &&
    agencyApplicationFormSource.includes("actorRole: user?.user_role") &&
    agencyApplicationFormSource.includes("agencyMemberships:"),
  "agency-application form confirms Submit through the registry dialog with the viewer role and memberships",
);
assert(
  agencyApplicationFormSource.includes("useMyAgencyMemberships") &&
    agencyApplicationFormSource.includes("groupBlockingAgencyMemberships") &&
    agencyApplicationFormSource.includes("roleRefusal") &&
    agencyApplicationFormSource.includes("membership.agency_name") &&
    agencyApplicationFormSource.includes("/account/join-requests?tab=memberships&sub=") &&
    agencyApplicationFormSource.includes("Go to My Agencies →") &&
    agencyApplicationFormSource.includes("text-muted-foreground") &&
    !agencyApplicationFormSource.includes("agreeToTerms") &&
    !agencyApplicationFormSource.includes('type="checkbox"') &&
    !agencyApplicationFormSource.includes("You already have an agency") &&
    !agencyApplicationFormSource.includes("user.agency_id"),
  "agency-application form pre-gates roles, groups blocking memberships with deep links, and uses muted-foreground",
);
// Structural: the homepage entry runs the same spec at click time (fail
// fast for logged-in admins/owners; anonymous navigates untouched).
const agencyApplyEntrySource = readFileSync(
  join(process.cwd(), "src", "features", "agencies", "components", "AgencyApplyEntryLink.tsx"),
  "utf8",
);
const homePageSource = readFileSync(join(process.cwd(), "src", "app", "page.tsx"), "utf8");
assert(
  agencyApplyEntrySource.includes('resolveActionSpec("agency_application")') &&
    agencyApplyEntrySource.includes("runGate1Checks(") &&
    agencyApplyEntrySource.includes("actorRole: user?.user_role") &&
    agencyApplyEntrySource.includes("preventDefault") &&
    homePageSource.includes("<AgencyApplyEntryLink"),
  "agency-application entry link gates the click with the viewer role",
);
/* Resolve-time standing (item 4): approve/accept refuse revoked/suspended/
   blocked pairs pre-dialog, both viewers, with the locked sentence plus
   the return-path suggestion; blocked takes the backend's own unblock
   pointer per viewer. Everything else (including active) passes. */
{
  const agencyBase: Gate1Context = {
    joinRequests: [],
    invitations: [],
    reviewRequests: [],
    viewerUserId: 2,
    viewerIsApplicant: false,
    counterpartyName: "Zed",
    includeCooldownCheck: false,
  };
  const seekerBase: Gate1Context = {
    joinRequests: [],
    invitations: [],
    reviewRequests: [],
    viewerUserId: 7,
    viewerIsApplicant: true,
    counterpartyName: "Acme",
    includeCooldownCheck: false,
  };
  for (const action of ["approve_join"] as GateActionKind[]) {
    assert(
      GATE_REGISTRY[action].gate1.map((c) => c.id).join(",") ===
        "agency-operative,resolve-standing",
      `${action} runs operative before resolve-standing`,
    );
  }
  for (const action of [
    "accept_review",
    "invitation_accept",
    "invitation_reactivation_accept",
  ] as GateActionKind[]) {
    assert(
      GATE_REGISTRY[action].gate1.map((c) => c.id).join(",") ===
        "agency-operative,invite-role,resolve-standing",
      `${action} runs operative before invite-role and resolve-standing`,
    );
  }
  assert(
    GATE_REGISTRY.accept_reactivation.gate1.map((c) => c.id).join(",") ===
      "agency-operative",
    "application reactivation accept runs the operative Gate-1",
  );
  for (const action of [
    "property_submit_for_review",
    "property_submit_to_admin",
    "property_resubmit",
    "property_agency_approve",
  ] as GateActionKind[]) {
    assert(
      GATE_REGISTRY[action].gate1.map((c) => c.id).join(",") === "agency-operative",
      `${action} runs the operative Gate-1`,
    );
  }
  const operativeSpec = GATE_REGISTRY.apply;
  assert(
    runGate1Checks(operativeSpec, {
      ...seekerBase,
      agency: agencyForGate({ status: "pending" }),
    }) === "Acme is not yet approved." &&
      runGate1Checks(operativeSpec, {
        ...seekerBase,
        agency: agencyForGate({ verification_status: "needs_review" }),
      }) === "Acme is not verified." &&
      runGate1Checks(operativeSpec, {
        ...seekerBase,
        agency: agencyForGate({ verification_expires_at: "2000-01-01T00:00:00Z" }),
      }) === "Acme's verification has expired.",
    "Gate 1: operative predicate explains pending, unverified, and expired standing",
  );
  assert(
    runGate1Checks(operativeSpec, {
      ...seekerBase,
      agency: agencyForGate(),
    }) === null,
    "Gate 1: operative agency passes",
  );
  const incompleteAgency = agencyForGate();
  delete incompleteAgency.verification_status;
  assert(
    runGate1Checks(operativeSpec, {
      ...seekerBase,
      agency: incompleteAgency,
    }) === null,
    "Gate 1: missing verification_status defers to the server",
  );
  const incompleteStatusAgency = agencyForGate();
  delete (incompleteStatusAgency as Partial<Agency>).status;
  assert(
    runGate1Checks(operativeSpec, {
      ...seekerBase,
      agency: incompleteStatusAgency,
    }) === null,
    "Gate 1: missing status defers to the server",
  );
  const incompleteExpiryAgency = agencyForGate();
  delete incompleteExpiryAgency.verification_expires_at;
  assert(
    runGate1Checks(operativeSpec, {
      ...seekerBase,
      agency: incompleteExpiryAgency,
    }) === null,
    "Gate 1: missing verification_expires_at defers to the server",
  );
  assert(
    runGate1Checks(GATE_REGISTRY.invitation_accept, { ...seekerBase, actorRole: "admin" }) ===
      "Administrators cannot accept agency invitations." &&
      runGate1Checks(GATE_REGISTRY.invitation_accept, { ...seekerBase, actorRole: "agency_owner" }) ===
        "Agency owners cannot accept agency invitations." &&
      runGate1Checks(GATE_REGISTRY.accept_review, { ...agencyBase, actorRole: "admin" }) ===
        "Cannot accept: administrators cannot join agencies." &&
      runGate1Checks(GATE_REGISTRY.accept_review, { ...agencyBase, actorRole: "agency_owner" }) ===
        "Cannot accept: agency owners cannot join agencies.",
    "Gate 1: invite-role refuses admins and owners with the server-verbatim copy, both viewers",
  );
  assert(
    runGate1Checks(GATE_REGISTRY.invitation_accept, { ...seekerBase, actorRole: "admin", membershipStatus: "blocked" }) ===
      "Administrators cannot accept agency invitations." &&
      runGate1Checks(GATE_REGISTRY.invitation_accept, seekerBase) === null &&
      runGate1Checks(GATE_REGISTRY.invitation_accept, { ...seekerBase, actorRole: "agent" }) === null &&
      runGate1Checks(GATE_REGISTRY.invitation_accept, { ...seekerBase, actorRole: null }) === null,
    "Gate 1: invite-role wins over standing; unknown and non-governance roles pass to the server",
  );
  const spec = GATE_REGISTRY.approve_join;
  assert(
    runGate1Checks(spec, { ...agencyBase, membershipStatus: "revoked" }) ===
      "Zed is currently revoked. They can request a review." &&
      runGate1Checks(spec, { ...agencyBase, membershipStatus: "suspended" }) ===
        "Zed is currently suspended. They can appeal." &&
      runGate1Checks(spec, { ...agencyBase, membershipStatus: "blocked" }) ===
        "Zed is currently blocked. Unblock them first.",
    "Gate 1: resolve refuses revoked/suspended/blocked for the agency viewer",
  );
  assert(
    runGate1Checks(spec, { ...seekerBase, membershipStatus: "revoked" }) ===
      "Your membership with Acme is currently revoked. You can request a review from the Revoked tab." &&
      runGate1Checks(spec, { ...seekerBase, membershipStatus: "suspended" }) ===
        "Your membership with Acme is currently suspended. You can appeal from the Suspended tab." &&
      runGate1Checks(spec, { ...seekerBase, membershipStatus: "blocked" }) ===
        "Your membership with Acme is currently blocked. Acme must unblock it first.",
    "Gate 1: resolve refuses revoked/suspended/blocked for the applicant viewer",
  );
  assert(
    runGate1Checks(spec, { ...agencyBase, membershipStatus: "active" }) === null &&
      runGate1Checks(spec, { ...agencyBase, membershipStatus: "left" }) === null &&
      runGate1Checks(spec, { ...agencyBase, membershipStatus: "inactive" }) === null &&
      runGate1Checks(spec, { ...agencyBase, membershipStatus: null }) === null &&
      runGate1Checks(spec, agencyBase) === null,
    "Gate 1: resolve passes active/left/inactive/none/unknown (return path open)",
  );
}
// Structural: operative payloads reach every required Gate-1 surface.
{
  const agencySource = readFileSync(
    join(process.cwd(), "src", "features", "agencies", "components", "AgencyMembersClient.tsx"),
    "utf8",
  );
  const seekerSource = readFileSync(
    join(process.cwd(), "src", "features", "agencies", "components", "MyJoinRequestsClient.tsx"),
    "utf8",
  );
  const applyFormSource = readFileSync(
    join(process.cwd(), "src", "features", "agencies", "components", "AgencyJoinRequestForm.tsx"),
    "utf8",
  );
  const profileHeaderSource = readFileSync(
    join(process.cwd(), "src", "features", "agencies", "components", "AgencyProfileHeader.tsx"),
    "utf8",
  );
  const propertySource = readFileSync(
    join(process.cwd(), "src", "features", "properties", "components", "AgentListingsManagerClient.tsx"),
    "utf8",
  );
  assert(
    applyFormSource.includes("agency: agencyQuery.data"),
    "authenticated apply passes the live agency payload to the operative Gate-1",
  );
  const approveStart = agencySource.indexOf('("approve_join", {');
  const approveEnd = agencySource.indexOf('("reject_join", {', approveStart);
  assert(
    approveStart !== -1 &&
      approveEnd > approveStart &&
      agencySource.slice(approveStart, approveEnd).includes("membershipStatus:") &&
      agencySource.slice(approveStart, approveEnd).includes("agency: agencyProfileQuery.data"),
    "approve gate builds context with live roster standing and agency operative payload",
  );
  assert(
    agencySource.includes("agents.find((a) => a.user_id === seed.userId)?.membership_status") &&
      agencySource.includes('seed.sourceType === "membership_review_request"') &&
      agencySource.includes("agency: agencyProfileQuery.data"),
    "queue accept resolves standing per row, passes membership-review rows, and supplies agency standing",
  );
  const reapplyStart = seekerSource.indexOf('("reapply", {');
  const reapplyEnd = seekerSource.indexOf('("invitation_accept", {', reapplyStart);
  const applicationReactivationStart = seekerSource.indexOf('("accept_reactivation", {');
  const applicationReactivationEnd = seekerSource.indexOf(
    '("join_reactivation_reject", {',
    applicationReactivationStart,
  );
  const inviteAcceptStart = seekerSource.indexOf('("invitation_accept", {');
  const inviteAcceptEnd = seekerSource.indexOf('("invitation_reject", {', inviteAcceptStart);
  const inviteReactivationStart = seekerSource.indexOf('("invitation_reactivation_accept", {');
  const inviteReactivationEnd = seekerSource.indexOf(
    '("invitation_reactivation_reject", {',
    inviteReactivationStart,
  );
  assert(
    reapplyStart !== -1 &&
      reapplyEnd > reapplyStart &&
      seekerSource.slice(reapplyStart, reapplyEnd).includes("agency: agenciesById.get(agencyId)") &&
      inviteAcceptStart !== -1 &&
      inviteAcceptEnd > inviteAcceptStart &&
      seekerSource.slice(inviteAcceptStart, inviteAcceptEnd).includes(
        "agency: agencyId == null ? null : agenciesById.get(agencyId)",
      ) &&
      inviteReactivationStart !== -1 &&
      inviteReactivationEnd > inviteReactivationStart &&
      seekerSource.slice(inviteReactivationStart, inviteReactivationEnd).includes(
        "agency: agencyId == null ? null : agenciesById.get(agencyId)",
      ) &&
      applicationReactivationStart !== -1 &&
      applicationReactivationEnd > applicationReactivationStart &&
      seekerSource.slice(applicationReactivationStart, applicationReactivationEnd).includes(
        "agency: agencyId == null ? null : agenciesById.get(agencyId)",
      ),
    "reapply and applicant accept surfaces pass their agency operative payload",
  );
  assert(
    propertySource.includes("useAgencyProfiles(agencyIds)") &&
      propertySource.includes("buildContext: agencyForProperty") &&
      propertySource.includes(
        "agency: agencyId == null ? null : agencyProfilesById.get(agencyId)",
      ),
    "property gates resolve the listing's own agency payload",
  );
  assert(
    !profileHeaderSource.includes("disabled={!operative}") &&
      !profileHeaderSource.includes("disabled"),
    "profile Apply and rejoin controls stay clickable",
  );
  assert(
    !agencySource.includes("disabled={!operative}") &&
      agencySource.includes("open={inviteDialogOpen && operative}") &&
      agencySource.includes("if (open && !operative)") &&
      agencySource.includes("notify.error(inoperativeReason") &&
      agencySource.includes("{inoperativeReason} Invitations, join approvals"),
    "Send invite and join approve stay clickable with stated reason; inoperative invite cannot open dialog",
  );
  assert(
    !seekerSource.includes('text.includes("pending")') &&
      !seekerSource.includes("409/400 pending-sniff"),
    "membership-review string sniff is gone (envelope reads only)",
  );
}
// Envelope message reader: signal message passes through; anything else null.
assert(
  pendingExistsMessage(new ApiError(400, { Detail: { code: "pending_exists", kind: "invitation", message: "Withdrawn row; reactivate instead." } })) ===
    "Withdrawn row; reactivate instead." &&
    pendingExistsMessage(new ApiError(400, "plain string")) === null &&
    pendingExistsMessage(new ApiError(400, { Detail: { code: "pending_exists", kind: "invitation", message: "" } })) === null &&
    pendingExistsMessage(new Error("boom")) === null,
  "pendingExistsMessage passes the envelope sentence, null otherwise",
);
/* Blocked-terminal filing check (lead ruling, Phase Q addendum): blocked
   members file nothing — reconsideration appeals and both reactivation
   requests refuse pre-dialog. Only blocked refuses; every other standing
   (including revoked/suspended, which keep their own return paths)
   passes through to the row guards. */
{
  const agencyBase: Gate1Context = {
    joinRequests: [],
    invitations: [],
    reviewRequests: [],
    viewerUserId: 2,
    viewerIsApplicant: false,
    counterpartyName: "Zed",
    includeCooldownCheck: false,
  };
  const seekerBase: Gate1Context = {
    joinRequests: [],
    invitations: [],
    reviewRequests: [],
    viewerUserId: 7,
    viewerIsApplicant: true,
    counterpartyName: "Acme",
    includeCooldownCheck: false,
  };
  for (const action of [
    "reconsideration_request",
    "reactivation_request",
    "invitation_reactivation_request",
  ] as GateActionKind[]) {
    assert(
      GATE_REGISTRY[action].gate1[0]?.id === "blocked-terminal",
      `${action} runs the blocked-terminal Gate-1 first (server order)`,
    );
  }
  const spec = GATE_REGISTRY.reconsideration_request;
  assert(
    runGate1Checks(spec, { ...seekerBase, membershipStatus: "blocked" }) ===
      "Your membership with Acme is currently blocked. Acme must unblock it first." &&
      runGate1Checks(spec, { ...agencyBase, membershipStatus: "blocked" }) ===
        "Zed is currently blocked. Unblock them first.",
    "Gate 1: blocked-terminal refuses both viewers with the unblock pointer",
  );
  assert(
    runGate1Checks(spec, { ...seekerBase, membershipStatus: "revoked" }) === null &&
      runGate1Checks(spec, { ...seekerBase, membershipStatus: "suspended" }) === null &&
      runGate1Checks(spec, { ...seekerBase, membershipStatus: "active" }) === null &&
      runGate1Checks(spec, { ...seekerBase, membershipStatus: null }) === null &&
      runGate1Checks(spec, seekerBase) === null,
    "Gate 1: blocked-terminal passes every non-blocked standing (server decides the rest)",
  );
}
// Structural: the three applicant filing gates build context with live
// pair standing (the agency-initiated request gate keeps the empty
// context — terminality binds the member, not the agency).
{
  const seekerSource = readFileSync(
    join(process.cwd(), "src", "features", "agencies", "components", "MyJoinRequestsClient.tsx"),
    "utf8",
  );
  const gateBounds: Array<[string, string]> = [
    ['"reconsideration_request"', "buildMembershipReviewContext"],
    ['"reactivation_request"', "requestJoinRequestReactivationAsApplicant"],
    ['"invitation_reactivation_request"', "requestReactivation"],
  ];
  for (const [startMarker, endMarker] of gateBounds) {
    const start = seekerSource.indexOf(startMarker);
    const end = seekerSource.indexOf(endMarker, start);
    const name = startMarker.slice(1, -1);
    assert(
      start !== -1 && end > start && seekerSource.slice(start, end).includes("membershipStatus:"),
      `${name} gate builds context with live pair standing`,
    );
  }
  const reapplyStart = seekerSource.indexOf('"reapply", {');
  const reapplyEnd = seekerSource.indexOf("useGatedAction", reapplyStart + 1);
  assert(
    reapplyStart !== -1 &&
      reapplyEnd > reapplyStart &&
      seekerSource.slice(reapplyStart, reapplyEnd).includes("actorRole:"),
    "reapply gate builds context with the viewer role",
  );
}
assert(
  resolveStaleViewToast(GATE_REGISTRY.cancel_join, "join_request", "Acme", true) === null,
  "stale-view: non-C actions fall back to server-verbatim",
);

// Step-2 copy never repeats step 1: the review line is static, while
// step-1 bodies are origin-aware caller descriptions (one spec, four
// origins — the static spec cannot hold them), so the no-repeat rule
// pins the vocabulary lines against the static review line instead.
assert(
  stepBody(GATE_REGISTRY.membership_review_request, "fields") === undefined,
  "review-request fields step carries no static body (caller descriptions own step 1)",
);
const REVIEW_STEP1: Array<[string, string, string]> = [
  [
    "revoked",
    "review",
    "Explain why the decision to revoke your membership with Beta should be reviewed. This will make your case to Beta for the review.",
  ],
  [
    "suspended",
    "appeal",
    "Explain why the decision to suspend your membership with Beta should be reviewed. This will make your case to Beta for the appeal.",
  ],
  [
    "left",
    "rejoin",
    "Explain why you want to rejoin Beta. This will make your case to Beta for the rejoin.",
  ],
  [
    "inactive",
    "review",
    "Explain why your inactive membership with Beta should be reinstated. This will make your case to Beta for the review.",
  ],
];
for (const [origin, noun, verbatim] of REVIEW_STEP1) {
  const fields = membershipReviewBodyFor(origin as "revoked" | "suspended" | "left" | "inactive", "Beta");
  const review = resolveCopyTemplate(
    stepBody(GATE_REGISTRY.membership_review_request, "review") ?? "",
    { kind: noun },
  );
  assert(
    fields === verbatim &&
      review !== "" &&
      fields !== review &&
      !fields.includes("{") &&
      !review.includes("{"),
    `review-request steps render distinct brace-free copy for ${origin}`,
  );
}
{
  const reviewDialogSource = readFileSync(
    join(process.cwd(), "src", "features", "agencies", "components", "MyJoinRequestsClient.tsx"),
    "utf8",
  );
  const gates: Array<[string, string]> = [
    ["membershipReviewGate", "revoked"],
    ["appealGate", "suspended"],
    ["rejoinGate", "left"],
    ["inactiveReviewGate", "inactive"],
  ];
  for (const [gate, origin] of gates) {
    const start = reviewDialogSource.indexOf(`${gate}.dialogProps`);
    const end = reviewDialogSource.indexOf("/>", start);
    const block = start === -1 || end === -1 ? "" : reviewDialogSource.slice(start, end);
    assert(
      block.includes("description=") && block.includes(`membershipReviewBodyFor("${origin}"`),
      `${gate} passes its origin-aware step-1 line (no static fallback)`,
    );
  }
}
assert(
  resolveCopyTemplate(
    stepBody(GATE_REGISTRY.membership_review_request, "review") ?? "",
    { kind: "appeal" },
  ) === "Your appeal will be sent.",
  "review-request review step names the action outcome",
);
{
  const seekerCards = readFileSync(
    join(process.cwd(), "src", "features", "agencies", "components", "MyJoinRequestsClient.tsx"),
    "utf8",
  );
  const start = seekerCards.indexOf("reconsiderGate.dialogProps");
  const end = seekerCards.indexOf("/>", start);
  const block = start === -1 || end === -1 ? "" : seekerCards.slice(start, end);
  assert(
    block.includes("reviewDescription=") &&
      block.includes("Your reconsideration request will be sent to"),
    "reconsider dialog passes its own step-2 line (no step-1 repeat)",
  );
}

// Action-aware decision copy lives in the specs (decline_review precedent):
// reject and unblock name their action per step, and no call site overrides
// them with the generic "Confirm this action" line.
assert(
  resolveCopyTemplate(stepBody(GATE_REGISTRY.reject_join, "fields") ?? "", { name: "Zed" }) ===
    "Confirm application rejection for Zed. A reason is required and will be visible to Zed." &&
    resolveCopyTemplate(stepBody(GATE_REGISTRY.reject_join, "review") ?? "", { name: "Zed" }) ===
      "The application from Zed will be rejected." &&
    resolveCopyTemplate(stepBody(GATE_REGISTRY.unblock_membership, "fields") ?? "", {
      name: "Zed",
    }) ===
      "Confirm unblock for Zed. A reason is required and will be visible in membership history." &&
    resolveCopyTemplate(stepBody(GATE_REGISTRY.unblock_membership, "review") ?? "", {
      name: "Zed",
    }) === "Zed will be unblocked.",
  "reject/unblock specs name their action on both steps",
);
{
  const agencyCards = readFileSync(
    join(process.cwd(), "src", "features", "agencies", "components", "AgencyMembersClient.tsx"),
    "utf8",
  );
  assert(
    !agencyCards.includes("Confirm this action for"),
    "no call site overrides decision copy with the generic line",
  );
}

if (failures > 0) {
  console.error(`\n${failures} gate-registry check(s) failed.`);
  process.exit(1);
} else {
  console.log("\nAll gate-registry checks passed.");
}

