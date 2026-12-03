import { expect, test } from "@playwright/test";

/**
 * Join-form false-success regression (Task A): the success screen must be
 * gated on the real mutation, and the confirm dialog must stay mounted
 * until Proceed fires the request. Fully mocked API — no backend needed.
 *
 * Run: E2E_BASE_URL=http://localhost:3100 pnpm exec playwright test tests/join-request-proceed.e2e.spec.ts
 * (with `pnpm dev --port 3100` running; the spec intercepts every /api/v1 call)
 */

const BASE_URL = process.env.E2E_BASE_URL ?? "http://localhost:3000";
const AGENCY_ID = "9";

// Unsigned fake JWT — the client only base64-decodes the payload for the
// role; the signature is never checked client-side and every API call is
// intercepted below, so this token never leaves the browser.
const FAKE_JWT = `eyJhbGciOiJub25lIn0.${Buffer.from(
  JSON.stringify({ user_role: "seeker" }),
).toString("base64url")}.`;

test.setTimeout(120_000);

test("join form: dialog stays up on submit, Proceed fires the request, then success", async ({
  page,
}) => {
  let postCount = 0;
  let postBody: Record<string, unknown> | null = null;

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
          user_id: 9001,
          email: "probe@example.com",
          first_name: "Probe",
          last_name: "Seeker",
          phone_number: "+2348000000000",
          user_role: "seeker",
        }),
      });
      return;
    }
    if (method === "GET" && path === `/api/v1/agencies/${AGENCY_ID}`) {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ agency_id: 9, name: "Probe Agency" }),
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
    if (method === "GET" && path === "/api/v1/users/me/membership-history/") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ items: [], next_cursor: null }),
      });
      return;
    }
    if (method === "POST" && path === `/api/v1/agencies/${AGENCY_ID}/join-request`) {
      postCount += 1;
      postBody = request.postDataJSON() as Record<string, unknown>;
      await route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({
          join_request_id: 7001,
          agency_id: 9,
          user_id: 9001,
          status: "pending",
        }),
      });
      return;
    }
    // Hermetic: nothing else may reach a real backend.
    await route.abort();
  });

  await page.goto(`${BASE_URL}/agencies/${AGENCY_ID}/join`);
  await expect(
    page.getByRole("heading", { name: "Request to Join as Agent" }),
  ).toBeVisible();

  await page.getByLabel("Full name").fill("Probe Seeker");
  await page.getByLabel("Email").fill("probe@example.com");
  await page.getByLabel("Phone number").fill("+2348000000000");
  await page
    .getByLabel("Cover note")
    .fill("I cover Lagos mainland and island with five years experience.");

  await page.getByRole("button", { name: "Submit request" }).click();

  // The dialog must stay mounted: success before Proceed is the false
  // success (pre-fix, the success screen replaced the dialog here and the
  // request never fired).
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Request submitted" }),
  ).toHaveCount(0);
  expect(postCount).toBe(0);

  const [fired] = await Promise.all([
    page.waitForRequest(`**/api/v1/agencies/${AGENCY_ID}/join-request`),
    page.getByRole("button", { name: "Proceed" }).click(),
  ]);

  expect(fired.method()).toBe("POST");
  expect(postCount).toBe(1);
  const body = postBody as unknown as Record<string, unknown>;
  expect(String(body?.cover_note ?? "")).toContain("Lagos mainland");

  await expect(
    page.getByRole("heading", { name: "Request submitted" }),
  ).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});
