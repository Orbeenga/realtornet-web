import { expect, test, type Page } from "@playwright/test";

/**
 * Resolve-guard specs (backlog item 4): approving a join row for a
 * revoked/suspended/blocked pair refuses pre-dialog with standing
 * guidance; pairs without a refused standing still reach the dialog.
 * Fully mocked API — no backend needed.
 *
 * Run: E2E_BASE_URL=http://localhost:3100 pnpm exec playwright test tests/approve-standing.e2e.spec.ts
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

function pendingRequest(joinRequestId: number, userId: number) {
  return {
    join_request_id: joinRequestId,
    agency_id: 467,
    user_id: userId,
    status: "pending",
    seeker_name: "Zed",
    seeker_email: "zed@example.com",
    is_verified: false,
    created_at: "2026-12-01T00:00:00Z",
    cover_note: "Please let me join.",
    portfolio_details: null,
    prior_invitation: null,
    reactivation_accepted_at: null,
    reapplied_from_request_id: null,
  };
}

async function setupMocks(
  page: Page,
  opts: { roster: Array<Record<string, unknown>>; requests: Array<Record<string, unknown>> },
): Promise<{ patchCount: number }> {
  const state = { patchCount: 0 };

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
        body: JSON.stringify(opts.roster),
      });
      return;
    }
    if (method === "GET" && path === `/api/v1/agencies/${AGENCY_ID}/join-requests/`) {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(opts.requests),
      });
      return;
    }
    if (
      method === "GET" &&
      (path === `/api/v1/agencies/${AGENCY_ID}/review-requests/` ||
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
      path.startsWith(`/api/v1/agencies/${AGENCY_ID}/join-requests/`) &&
      path.endsWith("/approve")
    ) {
      state.patchCount += 1;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ join_request_id: 101, status: "approved" }),
      });
      return;
    }
    await route.abort();
  });

  return state;
}

function revokedMember() {
  return {
    membership_id: 44,
    user_id: 7,
    agency_id: 467,
    membership_status: "revoked",
    display_name: "Zed",
    company_name: null,
    user_role: "agent",
    email: "zed@example.com",
    profile_image_url: null,
    last_login: null,
    created_at: "2026-01-15T00:00:00Z",
    profile_id: null,
    status_decided_at: "2026-11-20T00:00:00Z",
    status_reason: "Test revocation",
    listing_count: 0,
    years_experience: null,
    license_number: null,
    is_agency_owner: false,
  };
}

test("approve: revoked pair refuses pre-dialog with standing guidance", async ({
  page,
}) => {
  const state = await setupMocks(page, {
    roster: [revokedMember()],
    requests: [pendingRequest(101, 7)],
  });

  await page.goto(`${BASE_URL}/account/agency/members`);
  await expect(
    page.getByRole("heading", { name: "Agency members" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Approve", exact: true }),
  ).toBeVisible();

  await page.getByRole("button", { name: "Approve", exact: true }).click();

  await expect(
    page.getByText("Zed is currently revoked. They can request a review."),
  ).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(state.patchCount).toBe(0);
});

test("approve: pair without a refused standing still reaches the dialog", async ({
  page,
}) => {
  const state = await setupMocks(page, {
    roster: [],
    requests: [pendingRequest(101, 7)],
  });

  await page.goto(`${BASE_URL}/account/agency/members`);
  await expect(
    page.getByRole("heading", { name: "Agency members" }),
  ).toBeVisible();

  await page.getByRole("button", { name: "Approve", exact: true }).click();

  await expect(page.getByRole("dialog")).toBeVisible();
  expect(state.patchCount).toBe(0);
});
