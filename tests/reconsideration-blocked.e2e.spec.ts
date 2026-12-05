import { expect, test } from "@playwright/test";

/**
 * Blocked-terminal filing spec (Phase Q addendum): a blocked member's
 * reconsideration appeal refuses pre-dialog with the unblock pointer —
 * no dialog, no POST. Fully mocked API — no backend needed.
 *
 * Run: E2E_BASE_URL=http://localhost:3100 pnpm exec playwright test tests/reconsideration-blocked.e2e.spec.ts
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
  JSON.stringify({ user_role: "seeker" }),
).toString("base64url")}.`;

test.setTimeout(120_000);

test("reconsideration: blocked pair refuses pre-dialog with unblock pointer", async ({
  page,
}) => {
  let postCount = 0;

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
          user_id: 7,
          email: "probe@example.com",
          first_name: "Probe",
          last_name: "Seeker",
          user_role: "seeker",
        }),
      });
      return;
    }
    if (method === "GET" && path === "/api/v1/join-requests/mine/") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify([
          {
            join_request_id: 201,
            agency_id: 467,
            agency_name: "Probe Agency",
            user_id: 7,
            status: "rejected",
            decided_at: "2026-11-20T00:00:00Z",
            rejection_reason: "Not the right fit",
            pending_appeal: null,
            is_verified: false,
          },
        ]),
      });
      return;
    }
    if (method === "GET" && path === "/api/v1/agency-memberships/mine/") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify([
          {
            membership_id: 66,
            agency_id: 467,
            agency_name: "Probe Agency",
            status: "blocked",
            is_verified: false,
            pending_review_request_id: null,
          },
        ]),
      });
      return;
    }
    if (method === "GET" && path === "/api/v1/agency-invitations/mine/") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify([]),
      });
      return;
    }
    if (method === "GET" && path === "/api/v1/users/me/membership-history/") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ items: [], next_cursor: null }),
      });
      return;
    }
    if (method === "POST" && path === "/api/v1/agencies/467/review-requests/") {
      postCount += 1;
      await route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({ id: 301, status: "pending" }),
      });
      return;
    }
    await route.abort();
  });

  await page.goto(`${BASE_URL}/account/join-requests`);
  await expect(
    page.getByRole("heading", { name: "My Agencies" }),
  ).toBeVisible();

  await page.getByRole("button", { name: /^Sent requests \(\d+\)$/ }).click();
  await page.getByRole("button", { name: /^Rejected \(\d+\)$/ }).click();

  const appealButton = page.getByRole("button", {
    name: "Request reconsideration",
    exact: true,
  });
  await expect(appealButton).toBeVisible();
  await appealButton.click();

  await expect(
    page.getByText(
      "Your membership with Probe Agency is currently blocked. The agency must unblock it first.",
    ),
  ).toBeVisible({ timeout: 15000 });
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(postCount).toBe(0);
});
