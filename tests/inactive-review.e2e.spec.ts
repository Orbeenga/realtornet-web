import { expect, test } from "@playwright/test";

/**
 * Unblocked membership review tab spec: inactive memberships list on their
 * own sub-tab with a registry review action each (the return path the
 * apply Gate-1 points at). Fully mocked API — no backend needed.
 *
 * Run: E2E_BASE_URL=http://localhost:3100 pnpm exec playwright test tests/inactive-review.e2e.spec.ts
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

test("unblocked tab: card renders with review action; submit fires the request", async ({
  page,
}) => {
  let postCount = 0;
  let postBody: unknown = null;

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
        body: JSON.stringify([]),
      });
      return;
    }
    if (method === "GET" && path === "/api/v1/agency-memberships/mine/") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify([
          {
            membership_id: 55,
            agency_id: 467,
            agency_name: "Probe Agency",
            status: "inactive",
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
    if (
      method === "POST" &&
      path === "/api/v1/agencies/467/agents/55/review-request/"
    ) {
      postCount += 1;
      postBody = request.postDataJSON() as Record<string, unknown>;
      await route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({ review_request_id: 900, status: "pending" }),
      });
      return;
    }
    await route.abort();
  });

  await page.goto(`${BASE_URL}/account/join-requests`);
  await expect(
    page.getByRole("heading", { name: "My Agencies" }),
  ).toBeVisible();

  await page.getByRole("button", { name: /^Unblocked \(\d+\)$/ }).click();

  // Card: agency identity, standing sentence (no contradictory
  // suggestion), and the review action.
  await expect(page.getByText("Probe Agency").first()).toBeVisible();
  await expect(
    page.getByText("Your membership with Probe Agency is currently inactive."),
  ).toBeVisible();
  await expect(page.getByText("apply to join them any time")).toHaveCount(0);
  const reviewButton = page.getByRole("button", {
    name: "Request review",
    exact: true,
  });
  await expect(reviewButton).toBeVisible();
  await reviewButton.click();

  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText("Step 1 of 2")).toBeVisible();
  await dialog.getByLabel("Message").fill("Please take another look.");
  await dialog.getByRole("button", { name: "Proceed" }).click();
  await expect(dialog.getByText("Step 2 of 2")).toBeVisible();

  const [fired] = await Promise.all([
    page.waitForRequest("**/api/v1/agencies/467/agents/55/review-request/"),
    dialog.getByRole("button", { name: "Send request" }).click(),
  ]);

  expect(fired.method()).toBe("POST");
  expect(postCount).toBe(1);
  expect((postBody as Record<string, unknown>)?.reason).toBe(
    "Please take another look.",
  );
  await expect(
    page.getByText("Your request has been submitted."),
  ).toBeVisible({ timeout: 15000 });
});
