import { expect, test, type Page } from "@playwright/test";

/**
 * Dormant-member nudge specs: the roster Nudge button renders on dormant
 * rows holding budget, confirms through the registry dialog, and POSTs;
 * spent budget hides the button; the terminal 200 no-op toasts honestly.
 * Fully mocked API — no backend needed.
 *
 * Run: E2E_BASE_URL=http://localhost:3100 pnpm exec playwright test tests/nudge.e2e.spec.ts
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

const FAKE_JWT = `eyJhbGciOiJub25lIn0.${Buffer.from(
  JSON.stringify({ user_role: "agency_owner" }),
).toString("base64url")}.`;

test.setTimeout(120_000);

interface NudgeMockOpts {
  remaining: number;
  total: number;
  nudged: boolean;
}

function dormantRow(remaining: number, total: number): Record<string, unknown> {
  const old = new Date(Date.now() - 200 * 86_400_000).toISOString();
  return {
    membership_id: 501,
    user_id: 7001,
    agency_id: 9,
    display_name: "Dormant Dan",
    company_name: null,
    email: "dan@example.com",
    user_role: "agent",
    membership_status: "active",
    is_agency_owner: false,
    profile_id: null,
    profile_image_url: null,
    last_login: old,
    user_created_at: old,
    listing_count: 0,
    specialization: null,
    years_experience: null,
    license_number: null,
    nudges_remaining: remaining,
    nudges_total: total,
  };
}

async function setupNudgeMocks(
  page: Page,
  opts: NudgeMockOpts,
): Promise<{ postCount: number }> {
  const state = { postCount: 0 };

  await page.addInitScript((token) => {
    window.localStorage.setItem("rn_token", token);
    window.localStorage.setItem("rn_refresh_token", "probe-refresh-token");
  }, FAKE_JWT);

  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const rawPath = url.pathname;
    const path = rawPath.length > 1 && rawPath.endsWith("/") ? rawPath.slice(0, -1) : rawPath;
    const method = request.method();

    if (method === "GET" && path === "/api/v1/auth/me") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          user_id: 9002,
          agency_id: 9,
          email: "owner@example.com",
          first_name: "Probe",
          last_name: "Owner",
          user_role: "agency_owner",
        }),
      });
      return;
    }
    if (method === "GET" && path === "/api/v1/agencies/9/agents") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify([dormantRow(opts.remaining, opts.total)]),
      });
      return;
    }
    if (method === "GET" && path === "/api/v1/agencies/9/membership-history") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ items: [], next_cursor: null }),
      });
      return;
    }
    if (
      method === "POST" &&
      path === "/api/v1/agencies/9/agents/501/nudge"
    ) {
      state.postCount += 1;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          membership_id: 501,
          nudged: opts.nudged,
          nudges_remaining: opts.nudged ? opts.remaining - 1 : 0,
          notification_id: opts.nudged ? 3001 : null,
        }),
      });
      return;
    }
    if (method === "GET") {
      // Other agency feeds (invitations, requests, reviews): empty.
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify([]),
      });
      return;
    }
    // Hermetic: nothing else may reach a real backend.
    await route.abort();
  });

  return state;
}

test("nudge: dormant row shows Nudge; confirm fires the POST", async ({ page }) => {
  const state = await setupNudgeMocks(page, { remaining: 1, total: 1, nudged: true });

  await page.goto(`${BASE_URL}/account/agency/members`);
  await page.getByRole("button", { name: /^Agent roster/ }).click();
  await expect(page.getByText("Dormant Dan")).toBeVisible();

  const nudgeButton = page.getByRole("button", { name: "Nudge", exact: true });
  await expect(nudgeButton).toBeVisible();
  await nudgeButton.click();

  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(
    dialog.getByText("Dormant Dan will receive a reminder to log back in."),
  ).toBeVisible();

  const [fired] = await Promise.all([
    page.waitForRequest("**/api/v1/agencies/9/agents/501/nudge/"),
    dialog.getByRole("button", { name: "Send nudge" }).click(),
  ]);

  expect(fired.method()).toBe("POST");
  expect(state.postCount).toBe(1);
  await expect(page.getByText("Nudge sent.")).toBeVisible({ timeout: 15000 });
});

test("nudge: spent budget hides the button but keeps the Dormant label", async ({
  page,
}) => {
  await setupNudgeMocks(page, { remaining: 0, total: 2, nudged: false });

  await page.goto(`${BASE_URL}/account/agency/members`);
  await page.getByRole("button", { name: /^Agent roster/ }).click();
  await expect(page.getByText("Dormant Dan")).toBeVisible();

  await expect(page.getByRole("button", { name: "Nudge", exact: true })).toHaveCount(0);
  await expect(page.getByText("Dormant", { exact: true }).first()).toBeVisible();
});

test("nudge: terminal no-op toasts honestly instead of a false sent", async ({
  page,
}) => {
  const state = await setupNudgeMocks(page, { remaining: 1, total: 1, nudged: false });

  await page.goto(`${BASE_URL}/account/agency/members`);
  await page.getByRole("button", { name: /^Agent roster/ }).click();
  await page.getByRole("button", { name: "Nudge", exact: true }).click();

  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Send nudge" }).click();

  expect(state.postCount).toBe(1);
  await expect(
    page.getByText("Nudge budget already spent for this episode."),
  ).toBeVisible({ timeout: 15000 });
});
