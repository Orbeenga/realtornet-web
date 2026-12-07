import { expect, test, type Page } from "@playwright/test";

/**
 * Reapply role-gate specs (item 4): agency owners meet a human Gate-1
 * refusal pre-dialog on Apply Again (no dialog, no POST); admins never
 * reach the surface (whole-page not-available state). Fully mocked API.
 *
 * Run: E2E_BASE_URL=http://localhost:3100 pnpm exec playwright test tests/reapply-role.e2e.spec.ts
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

test.setTimeout(120_000);

function fakeJwt(role: string): string {
  return `eyJhbGciOiJub25lIn0.${Buffer.from(JSON.stringify({ user_role: role })).toString("base64url")}.`;
}

async function setupMocks(page: Page, role: string): Promise<{ postCount: number }> {
  const state = { postCount: 0 };

  await page.addInitScript((token) => {
    window.localStorage.setItem("rn_token", token);
    window.localStorage.setItem("rn_refresh_token", "probe-refresh-token");
  }, fakeJwt(role));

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
          user_id: 9002,
          email: "owner@example.com",
          first_name: "Probe",
          last_name: "Owner",
          user_role: role,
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
            join_request_id: 7010,
            agency_id: 9,
            agency_name: "Probe Agency",
            user_id: 9002,
            status: "cancelled",
            submitted_at: "2026-11-20T10:00:00Z",
            decided_at: "2026-11-21T10:00:00Z",
            cooldown_unlock_at: null,
            reapplied_from_request_id: null,
          },
        ]),
      });
      return;
    }
    if (method === "GET" && path === "/api/v1/agency-memberships/mine/") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify([]),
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
    if (method === "POST" && path === "/api/v1/agencies/9/join-requests/reapply/") {
      state.postCount += 1;
      await route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({ join_request_id: 7011, status: "pending" }),
      });
      return;
    }
    // Hermetic: nothing else may reach a real backend.
    await route.abort();
  });

  return state;
}

test("reapply: agency owner refuses pre-dialog with gate-naming copy", async ({ page }) => {
  const state = await setupMocks(page, "agency_owner");

  await page.goto(`${BASE_URL}/account/join-requests`);
  await expect(page.getByRole("heading", { name: "My Agencies" })).toBeVisible();
  await page.getByRole("button", { name: /^Sent requests/ }).click();
  await page.getByRole("button", { name: /^Cancelled \(\d+\)$/ }).click();
  await page.getByRole("button", { name: "Apply Again" }).click();

  // Gate-1 role refusal: human toast naming the gate, no dialog, no POST.
  await expect(page.getByText("Agency owners cannot reapply to agencies.")).toBeVisible({
    timeout: 15000,
  });
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(state.postCount).toBe(0);
});

test("reapply: admin sees the not-available state (never reaches Apply Again)", async ({
  page,
}) => {
  await setupMocks(page, "admin");

  await page.goto(`${BASE_URL}/account/join-requests`);
  await expect(page.getByText("Agency requests are not available")).toBeVisible({
    timeout: 15000,
  });
  await expect(page.getByRole("button", { name: "Apply Again" })).toHaveCount(0);
});
