import { expect, test, type Page } from "@playwright/test";

/**
 * Join-form regression specs (Tasks A + apply Gate-1 item 1): the success
 * screen must be gated on the real mutation with the confirm dialog staying
 * mounted until Proceed fires the request; and an existing membership row
 * must refuse pre-dialog with standing guidance. Fully mocked API.
 *
 * Run: E2E_BASE_URL=http://localhost:3100 pnpm exec playwright test tests/join-request-proceed.e2e.spec.ts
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
const AGENCY_ID = "9";

// Unsigned fake JWT — the client only base64-decodes the payload for the
// role; the signature is never checked client-side and every API call is
// intercepted below, so this token never leaves the browser.
const FAKE_JWT = `eyJhbGciOiJub25lIn0.${Buffer.from(
  JSON.stringify({ user_role: "seeker" }),
).toString("base64url")}.`;

test.setTimeout(120_000);

interface MockState {
  postCount: number;
  postBody: unknown;
  reviewCount: number;
  reviewBody: unknown;
}

async function setupJoinFormMocks(
  page: Page,
  opts: {
    memberships?: Array<Record<string, unknown>>;
    requests?: Array<Record<string, unknown>>;
    history?: Array<Record<string, unknown>>;
    postStatus?: 201 | 400;
  },
): Promise<MockState> {
  const state: MockState = { postCount: 0, postBody: null, reviewCount: 0, reviewBody: null };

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
        body: JSON.stringify(opts.requests ?? []),
      });
      return;
    }
    if (method === "GET" && path === "/api/v1/users/me/membership-history/") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ items: opts.history ?? [], next_cursor: null }),
      });
      return;
    }
    if (method === "GET" && path === "/api/v1/agency-memberships/mine/") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(opts.memberships ?? []),
      });
      return;
    }
    if (method === "POST" && path === `/api/v1/agencies/${AGENCY_ID}/join-request`) {
      state.postCount += 1;
      state.postBody = request.postDataJSON() as Record<string, unknown>;
      if (opts.postStatus === 400) {
        // Stale-view race: created elsewhere after load (production
        // capital-Detail envelope shape).
        await route.fulfill({
          status: 400,
          contentType: "application/json",
          body: JSON.stringify({
            Detail: {
              code: "pending_exists",
              kind: "join_request",
              message: "Pending join request already exists for this agency",
            },
          }),
        });
        return;
      }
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
    if (method === "POST" && path === `/api/v1/agencies/${AGENCY_ID}/review-requests`) {
      state.reviewCount += 1;
      state.reviewBody = request.postDataJSON() as Record<string, unknown>;
      await route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({ review_request_id: 8001, status: "pending" }),
      });
      return;
    }
    // Hermetic: nothing else may reach a real backend.
    await route.abort();
  });

  return state;
}

async function fillJoinForm(page: Page) {
  await page.getByLabel("Full name").fill("Probe Seeker");
  await page.getByLabel("Email").fill("probe@example.com");
  await page.getByLabel("Phone number").fill("+2348000000000");
  await page
    .getByLabel("Cover note")
    .fill("I cover Lagos mainland and island with five years experience.");
}

test("join form: dialog stays up on submit, Proceed fires the request, then success", async ({
  page,
}) => {
  const state = await setupJoinFormMocks(page, { memberships: [] });

  await page.goto(`${BASE_URL}/agencies/${AGENCY_ID}/join`);
  await expect(
    page.getByRole("heading", { name: "Request to Join as Agent" }),
  ).toBeVisible();

  await fillJoinForm(page);
  await page.getByRole("button", { name: "Submit request" }).click();

  // The dialog must stay mounted: success before Proceed is the false
  // success (pre-fix, the success screen replaced the dialog here and the
  // request never fired).
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Request submitted" }),
  ).toHaveCount(0);
  expect(state.postCount).toBe(0);

  const [fired] = await Promise.all([
    page.waitForRequest(`**/api/v1/agencies/${AGENCY_ID}/join-request`),
    page.getByRole("button", { name: "Proceed" }).click(),
  ]);

  expect(fired.method()).toBe("POST");
  expect(state.postCount).toBe(1);
  const body = state.postBody as unknown as Record<string, unknown>;
  expect(String(body?.cover_note ?? "")).toContain("Lagos mainland");

  await expect(
    page.getByRole("heading", { name: "Request submitted" }),
  ).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("join form: active membership refuses pre-dialog with standing guidance", async ({
  page,
}) => {
  const state = await setupJoinFormMocks(page, {
    memberships: [
      { membership_id: 5, agency_id: 9, user_id: 9001, status: "active" },
    ],
  });

  await page.goto(`${BASE_URL}/agencies/${AGENCY_ID}/join`);
  await expect(
    page.getByRole("heading", { name: "Request to Join as Agent" }),
  ).toBeVisible();

  await fillJoinForm(page);
  await page.getByRole("button", { name: "Submit request" }).click();

  // Gate-1 refuses before the dialog: standing toast, no dialog, no POST.
  await expect(
    page.getByText("You are already an active member of Probe Agency."),
  ).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(state.postCount).toBe(0);
  await expect(
    page.getByRole("heading", { name: "Request to Join as Agent" }),
  ).toBeVisible();
});

test("join form: stale duplicate maps to the Gate-1 toast, not a generic error", async ({
  page,
}) => {
  const state = await setupJoinFormMocks(page, {
    memberships: [],
    postStatus: 400,
  });

  await page.goto(`${BASE_URL}/agencies/${AGENCY_ID}/join`);
  await expect(
    page.getByRole("heading", { name: "Request to Join as Agent" }),
  ).toBeVisible();

  await fillJoinForm(page);
  await page.getByRole("button", { name: "Submit request" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();

  await page.getByRole("button", { name: "Proceed" }).click();

  expect(state.postCount).toBe(1);
  await expect(
    page.getByText("You already have a pending application with Probe Agency."),
  ).toBeVisible({ timeout: 15000 });
  await expect(
    page.getByRole("heading", { name: "Request submitted" }),
  ).toHaveCount(0);
});

test("join form: cooler-active pair refuses pre-dialog with the shared copy", async ({
  page,
}) => {
  const UNLOCK = "2027-06-15T12:00:00Z";
  const expectedDate = new Intl.DateTimeFormat("en-NG", {
    dateStyle: "medium",
  }).format(new Date(UNLOCK));
  const state = await setupJoinFormMocks(page, {
    memberships: [],
    requests: [
      {
        join_request_id: 300,
        agency_id: 9,
        user_id: 9001,
        status: "cancelled",
        cooldown_unlock_at: UNLOCK,
      },
    ],
  });

  await page.goto(`${BASE_URL}/agencies/${AGENCY_ID}/join`);
  await expect(
    page.getByRole("heading", { name: "Request to Join as Agent" }),
  ).toBeVisible();

  await fillJoinForm(page);
  await page.getByRole("button", { name: "Submit request" }).click();

  // Gate-1 cooler refusal: same sentence as the reapply path, no dialog.
  await expect(
    page.getByText(`Limit exceeded. Apply again after ${expectedDate}.`),
  ).toBeVisible({ timeout: 15000 });
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(state.postCount).toBe(0);
});

test("join form: returning applicant rejoins through the registry dialog", async ({
  page,
}) => {
  const state = await setupJoinFormMocks(page, {
    memberships: [],
    history: [
      {
        agency_id: 9,
        agency_name: "Probe Agency",
        action: "left",
        timestamp: "2026-01-01T00:00:00Z",
        reason: null,
      },
    ],
  });

  await page.goto(`${BASE_URL}/agencies/${AGENCY_ID}/join`);
  await expect(page.getByText("Returning applicant")).toBeVisible();

  // Item 5 migration: no inline note — the message lives in the dialog.
  await expect(page.getByPlaceholder("Add any context you want this agency to review.")).toHaveCount(0);
  const rejoinButton = page.getByRole("button", { name: "Request to Rejoin" });
  await expect(rejoinButton).toBeVisible();
  await rejoinButton.click();

  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText("Step 1 of 2")).toBeVisible();
  await dialog.getByLabel("Message").fill("I would like to rejoin Probe Agency.");
  await dialog.getByRole("button", { name: "Proceed" }).click();
  await expect(dialog.getByText("Step 2 of 2")).toBeVisible();

  const [fired] = await Promise.all([
    page.waitForRequest(`**/api/v1/agencies/${AGENCY_ID}/review-requests`),
    dialog.getByRole("button", { name: "Send request" }).click(),
  ]);

  expect(fired.method()).toBe("POST");
  expect(state.reviewCount).toBe(1);
  expect((state.reviewBody as Record<string, unknown>)?.message).toBe(
    "I would like to rejoin Probe Agency.",
  );
  await expect(
    page.getByRole("heading", { name: "Review request submitted" }),
  ).toBeVisible();
});
