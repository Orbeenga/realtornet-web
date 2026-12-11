/**
 * Form-error checks: all inline red validation text renders through the
 * shared FormError component (one style, dark-mode included), and the
 * profile email change follows the click-to-open dialog pattern — the
 * email entry lives in the dialog, never inline-preset on the card.
 * Source-structural sweep plus dialog-pattern asserts.
 *
 * Run: pnpm exec tsx src/components/__tests__/form-error.check.ts
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, sep } from "node:path";

let failures = 0;
function assert(condition: boolean, message: string) {
  if (!condition) {
    failures += 1;
    console.error(`FAIL: ${message}`);
  } else {
    console.log(`ok: ${message}`);
  }
}

function tsxFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      out.push(...tsxFiles(full));
    } else if (name.endsWith(".tsx")) {
      out.push(full);
    }
  }
  return out;
}

// 1. No hand-rolled red error <p> survives anywhere outside FormError
//    itself (the one style; size + dark mode cannot drift per site).
const handRolled: string[] = [];
for (const file of tsxFiles(join(process.cwd(), "src"))) {
  if (file.endsWith(`components${sep}FormError.tsx`)) continue;
  const source = readFileSync(file, "utf8");
  if (/<p[^>]*text-(xs|sm) text-red-600/.test(source)) {
    handRolled.push(file);
  }
}
assert(
  handRolled.length === 0,
  handRolled.length === 0
    ? "no hand-rolled red error text outside FormError"
    : `hand-rolled red error text in: ${handRolled.join(", ")}`,
);

// 2. FormError carries the alert role and the dark variant.
const formErrorSource = readFileSync(
  join(process.cwd(), "src", "components", "FormError.tsx"),
  "utf8",
);
assert(
  formErrorSource.includes('role="alert"') &&
    formErrorSource.includes("dark:text-red-400"),
  "FormError renders role=alert with dark-mode treatment",
);

// 3. Email change is click-to-open: trigger + dialog forms, no inline
//    email entry on the card.
const emailCard = readFileSync(
  join(process.cwd(), "src", "features", "profile", "components", "EmailChangeCard.tsx"),
  "utf8",
);
assert(
  emailCard.includes("DialogTrigger") &&
    emailCard.includes("email-change-form") &&
    emailCard.includes("email-confirm-form"),
  "email change opens its entry forms from a dialog trigger",
);
assert(
  emailCard.indexOf("New email address") > emailCard.indexOf("<DialogContent") &&
    emailCard.indexOf("Confirmation code") > emailCard.indexOf("<DialogContent"),
  "email change keeps both entry inputs inside the dialog",
);

if (failures > 0) {
  console.error(`\n${failures} assertion(s) failed`);
  process.exit(1);
}
console.log("\nAll form-error checks passed.");
