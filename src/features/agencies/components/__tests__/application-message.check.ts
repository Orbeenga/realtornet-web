/**
 * Pending-card message checks (item 3): a pending reapply carries
 * reapplication_message (cover_note stays canonical on the original
 * application per U-032), so pending surfaces prefer it over cover_note
 * and label by the field that wins. Also pins the agency Review Requests
 * queue cards rendering the backend-resolved `message` (which serves
 * reapplication_message when present, else cover_note).
 *
 * Run: pnpm exec tsx src/features/agencies/components/__tests__/application-message.check.ts
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { resolveApplicationMessage } from "../membershipHistory";

let failures = 0;
function assert(condition: boolean, message: string) {
  if (!condition) {
    failures += 1;
    console.error(`FAIL: ${message}`);
  } else {
    console.log(`ok: ${message}`);
  }
}

// 1. Pending card message preference.
assert(
  JSON.stringify(
    resolveApplicationMessage({
      cover_note: "Original cover note",
      reapplication_message: "Trying again",
    }),
  ) ===
    JSON.stringify({
      label: "Reapplication message",
      text: "Trying again",
      isReapplication: true,
    }),
  "reapply message wins when a row carries both fields",
);
assert(
  JSON.stringify(resolveApplicationMessage({ reapplication_message: "Trying again" })) ===
    JSON.stringify({
      label: "Reapplication message",
      text: "Trying again",
      isReapplication: true,
    }),
  "reapply-only pending row renders as Reapplication message",
);
assert(
  JSON.stringify(resolveApplicationMessage({ cover_note: "Original cover note" })) ===
    JSON.stringify({
      label: "Cover note",
      text: "Original cover note",
      isReapplication: false,
    }),
  "fresh pending row keeps Cover note label and text",
);
assert(
  resolveApplicationMessage({
    cover_note: "Original cover note",
    reapplication_message: "",
  })?.text === "Original cover note",
  "blank reapply message falls back to cover note",
);
assert(
  resolveApplicationMessage({ cover_note: null, reapplication_message: null }) === null &&
    resolveApplicationMessage({}) === null,
  "message-less pending row renders no block",
);

// 2. Structural pins: both pending cards resolve through the shared helper
//    (no cover_note-only render remains); queue cards render served message
//    on primary and prior rows.
const agencySource = readFileSync(
  join(process.cwd(), "src", "features", "agencies", "components", "AgencyMembersClient.tsx"),
  "utf8",
);
const seekerSource = readFileSync(
  join(process.cwd(), "src", "features", "agencies", "components", "MyJoinRequestsClient.tsx"),
  "utf8",
);
assert(
  agencySource.includes("resolveApplicationMessage(request)") &&
    !agencySource.includes("{request.cover_note ? ("),
  "agency pending card renders the shared application message",
);
assert(
  seekerSource.includes("resolveApplicationMessage(request)") &&
    !seekerSource.includes("{request.cover_note ? (") &&
    !seekerSource.includes("{applicationMessage.label}"),
  "seeker pending card renders the shared application message text without a title label",
);
assert(
  agencySource.includes("{primaryRequest.message ? (") &&
    agencySource.includes("{req.message ? ("),
  "agency Review Requests queue cards render served message on primary and prior rows",
);

if (failures > 0) {
  console.error(`\n${failures} assertion(s) failed`);
  process.exit(1);
}
console.log("\nAll application-message checks passed.");
