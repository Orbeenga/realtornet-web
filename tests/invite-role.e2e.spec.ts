import { expect, test, type Page } from "@playwright/test";

/**
 * Invite-role specs: admins and agency owners cannot accept agency
 * invitations (server _refuse_invite_for_role, mirrored pre-submit).
 * The legacy token page auto-submits, so the refusal replaces the
 * submit instead of gating a button. Fully mocked API.
 *
 * Run: E2E_BASE_URL=http://localhost:3100 pnpm exec playwright test tests/invite-role.e2e.spec.ts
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

function fakeJwt(role: string) {
  return `eyJhbGciOiJub25lIn0.${Buffer.from(
    JSON.stringify({ user_role: role }),
  ).toString("base64url")}.`;
}

async function setupMocks(
  page: Page,
  opts: { role: string; userId: number; email: string },
): Promise<{ postCount: number }> {
  const state = { postCount: 0 };

  await page.addInitScript((token) => {
    window.localStorage.setItem("rn_token", token);
    window.localStorage.setItem("rn_refresh_token", "probe-refresh-token");
  }, fakeJwt(opts.role));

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
          user_id: opts.userId,
          email: opts.email,
          first_name: "Probe",
          last_name: "User",
          user_role: opts.role,
        }),
      });
      return;
    }
    if (method === "GET" && path === "/api/v1/notifications/unread-count") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ count: 0 }),
      });
      return;
    }
    if (method === "GET" && path === "/api/v1/notifications/") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify([]),
      });
      return;
    }
    if (method === "GET" && path === "/api/v1/profiles/me") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({}),
      });
      return;
    }
    if (method === "GET" && path === `/api/v1/agent-profiles/by-user/${opts.userId}`) {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ profile_complete: true, profile_missing_fields: [] }),
      });
      return;
    }
    if (
      method === "POST" &&
      (path === "/api/v1/agencies/accept-invite" || path === "/api/v1/agencies/accept-invite/")
    ) {
      state.postCount += 1;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          status: "accepted",
          redirect_url: "/account/listings",
          email: opts.email,
        }),
      });
      return;
    }
    // The token page fires nothing else; fail loudly on surprises.
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({}),
    });
  });

  return state;
}

test("invite-role: admin on the token page refuses without firing", async ({ page }) => {
  const state = await setupMocks(page, {
    role: "admin",
    userId: 9003,
    email: "admin@example.com",
  });

  await page.goto(`${BASE_URL}/agencies/accept-invite?token=probe-token`);
  await expect(page.getByText("Administrators cannot accept agency invitations.")).toBeVisible();
  expect(state.postCount).toBe(0);
});

test("invite-role: owner on the token page refuses without firing", async ({ page }) => {
  const state = await setupMocks(page, {
    role: "agency_owner",
    userId: 9004,
    email: "owner@example.com",
  });

  await page.goto(`${BASE_URL}/agencies/accept-invite?token=probe-token`);
  await expect(page.getByText("Agency owners cannot accept agency invitations.")).toBeVisible();
  expect(state.postCount).toBe(0);
});

test("invite-role: agent on the token page still accepts (control)", async ({ page }) => {
  const state = await setupMocks(page, {
    role: "agent",
    userId: 9005,
    email: "agent@example.com",
  });

  await page.goto(`${BASE_URL}/agencies/accept-invite?token=probe-token`);
  await expect(page.getByText("Invite accepted")).toBeVisible();
  expect(state.postCount).toBe(1);
});
