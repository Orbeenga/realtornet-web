import { expect, test } from "@playwright/test";

/**
 * Unblock migration spec (backlog item 3): the Blocked-tab trigger runs the
 * Profile-B gate (reason step, echo review, submit) and fires the unblock
 * PATCH with the entered reason. Fully mocked API — no backend needed.
 *
 * Run: E2E_BASE_URL=http://localhost:3100 pnpm exec playwright test tests/unblock-membership.e2e.spec.ts
 * (with `pnpm dev --port 3100` running; the spec intercepts every /api/v1 call)
 */

const BASE_URL = process.env.E2E_BASE_URL ?? "http://localhost:3000";

// Staging-alias runs: Vercel Deployment Protection challenges automated
// browsers with SSO. When VERCEL_PROTECTION_BYPASS is set (operator-held
// project token, never committed), attach it so document/chunk requests
// pass; local runs leave it unset and behave exactly as before.
const PROTECTION_BYPASS = process.env.VERCEL_PROTECTION_BYPASS;
if (PROTECTION_BYPASS) {
  test.use({ extraHTTPHeaders: { "x-vercel-protection-bypass": PROTECTION_BYPASS } });
}
const AGENCY_ID = "467";

const FAKE_JWT = `eyJhbGciOiJub25lIn0.${Buffer.from(
  JSON.stringify({ user_role: "agency_owner" }),
).toString("base64url")}.`;

test.setTimeout(120_000);

test("unblock: reason dialog, echo review, PATCH fires with the reason", async ({
  page,
}) => {
  let patchCount = 0;
  let patchBody: unknown = null;

  await page.addInitScript((token) => {
    window.localStorage.setItem("rn_token", token);
    window.localStorage.setItem("rn_refresh_token", "probe-refresh-token");
  }, FAKE_JWT);

  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    const method = request.method();

    if (method === "GET" && path === "/api/v1/auth/me") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          user_id: 2,
          email: "owner@example.com",
          first_name: "Own",
          last_name: "Er",
          user_role: "agency_owner",
          agency_id: 467,
        }),
      });
      return;
    }
    if (method === "GET" && path === `/api/v1/agencies/${AGENCY_ID}/agents/`) {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify([
          {
            membership_id: 33,
            user_id: 7,
            agency_id: 467,
            membership_status: "blocked",
            display_name: "Zed",
            company_name: null,
            user_role: "agent",
            email: "zed@example.com",
            profile_image_url: null,
            last_login: null,
            created_at: "2026-01-15T00:00:00Z",
            profile_id: null,
            status_decided_at: "2026-11-20T00:00:00Z",
            status_reason: "Test block",
            listing_count: 0,
            years_experience: null,
            license_number: null,
            is_agency_owner: false,
          },
        ]),
      });
      return;
    }
    if (
      method === "GET" &&
      (path === `/api/v1/agencies/${AGENCY_ID}/join-requests/` ||
        path === `/api/v1/agencies/${AGENCY_ID}/review-requests/` ||
        path === `/api/v1/agencies/${AGENCY_ID}/invitations/`)
    ) {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify([]),
      });
      return;
    }
    if (method === "GET" && path === `/api/v1/agencies/${AGENCY_ID}/membership-history/`) {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ items: [], next_cursor: null }),
      });
      return;
    }
    if (
      method === "PATCH" &&
      path === `/api/v1/agencies/${AGENCY_ID}/agents/33/unblock`
    ) {
      patchCount += 1;
      patchBody = request.postDataJSON() as Record<string, unknown>;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          membership_id: 33,
          status: "active",
          status_reason: "Second chance",
          status_decided_at: "2026-12-04T00:00:00Z",
          status_decided_by: 2,
        }),
      });
      return;
    }
    await route.abort();
  });

  await page.goto(`${BASE_URL}/account/agency/members`);
  await expect(
    page.getByRole("heading", { name: "Agency members" }),
  ).toBeVisible();

  await page.getByRole("button", { name: /^Blocked \(\d+\)$/ }).click();
  const unblockTrigger = page
    .getByRole("button", { name: "Unblock", exact: true })
    .first();
  await expect(unblockTrigger).toBeVisible();
  await unblockTrigger.click();

  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText("Step 1 of 2")).toBeVisible();

  // Gate-2: blank reason blocks with the canonical copy.
  await dialog.getByRole("button", { name: "Proceed" }).click();
  await expect(dialog.getByRole("alert")).toContainText(
    "Enter a reason before continuing.",
  );
  expect(patchCount).toBe(0);

  await dialog.getByLabel("Reason").fill("Second chance");
  await dialog.getByRole("button", { name: "Proceed" }).click();
  await expect(dialog.getByText("Step 2 of 2")).toBeVisible();
  await expect(dialog.getByText("Second chance")).toBeVisible();

  const [fired] = await Promise.all([
    page.waitForRequest(
      `**/api/v1/agencies/${AGENCY_ID}/agents/33/unblock`,
    ),
    dialog.getByRole("button", { name: "Unblock", exact: true }).click(),
  ]);

  expect(fired.method()).toBe("PATCH");
  expect(patchCount).toBe(1);
  expect((patchBody as Record<string, unknown>)?.reason).toBe("Second chance");
  await expect(
    page.getByText(
      "Zed's membership has been unblocked. They can now submit a new join request.",
    ),
  ).toBeVisible({ timeout: 15000 });
});
