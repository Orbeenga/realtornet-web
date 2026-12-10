export class ApiError extends Error {
  constructor(
    public status: number,
    public detail: unknown,
    public fieldErrors?: Record<string, string[]>,
  ) {
    super(`API error ${status}`);
    this.name = "ApiError";
  }
}

export class AuthError extends Error {
  constructor(message = "Session expired") {
    super(message);
    this.name = "AuthError";
  }
}

/* Verified-mutation gate (backend EMAIL_VERIFICATION_ENFORCED): single
   source for the 403 detail and its predicate. Reads stay open; every
   other authenticated mutation 403s for unverified accounts. */
export const EMAIL_VERIFICATION_REQUIRED_MESSAGE = "Verify your email address to continue.";

export function isEmailVerificationRequiredError(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    error.status === 403 &&
    error.detail === EMAIL_VERIFICATION_REQUIRED_MESSAGE
  );
}

const ACCESS_TOKEN_STORAGE_KEY = "rn_token";
const REFRESH_TOKEN_STORAGE_KEY = "rn_refresh_token";

let unauthorizedHandler: (() => void | Promise<void>) | null = null;
let staleRoleVersionHandler: (() => Promise<string | null>) | null = null;
let refreshPromise: Promise<string> | null = null;

// Generation counter for token persistence. Bumped on every login and every
// logout; a refresh that resolves from a previous generation discards its
// result instead of persisting, so a late refresh cannot resurrect a cleared
// session (logout-refresh race) or overwrite a newer login's tokens.
let tokenPersistGeneration = 0;

export function invalidatePendingTokenPersists() {
  tokenPersistGeneration += 1;
}

interface ApiClientOptions extends RequestInit {
  authMode?: "include" | "omit";
}

function getApiBasePath() {
  const apiUrl = (process.env.NEXT_PUBLIC_API_URL ?? "").replace(
    /^http:\/\//,
    "https://",
  );

  if (!apiUrl) {
    return "";
  }

  try {
    const normalizedUrl = new URL(apiUrl);
    const pathname = normalizedUrl.pathname.replace(/\/$/, "");
    return pathname === "/" ? "" : pathname;
  } catch {
    return apiUrl.replace(/\/$/, "");
  }
}

function normalizeApiPath(path: string) {
  const match = path.match(/^([^?#]*)(.*)$/);

  if (!match) {
    return path;
  }

  const [, pathname, suffix] = match;

  return `${pathname}${suffix}`;
}

export function buildApiUrl(path: string) {
  return `${getApiBasePath()}${normalizeApiPath(path)}`;
}

export function setUnauthorizedHandler(
  handler: (() => void | Promise<void>) | null,
) {
  unauthorizedHandler = handler;
}

export function setStaleRoleVersionHandler(
  handler: (() => Promise<string | null>) | null,
) {
  staleRoleVersionHandler = handler;
}

export function getStoredAccessToken() {
  if (typeof window === "undefined") {
    return null;
  }

  return window.localStorage.getItem(ACCESS_TOKEN_STORAGE_KEY);
}

export function getStoredRefreshToken() {
  if (typeof window === "undefined") {
    return null;
  }

  return window.localStorage.getItem(REFRESH_TOKEN_STORAGE_KEY);
}

export function persistAuthTokens(accessToken: string, refreshToken?: string | null) {
  if (typeof window === "undefined") {
    return;
  }

  window.localStorage.setItem(ACCESS_TOKEN_STORAGE_KEY, accessToken);

  if (refreshToken) {
    window.localStorage.setItem(REFRESH_TOKEN_STORAGE_KEY, refreshToken);
  }
}

export function clearStoredAuthTokens() {
  if (typeof window === "undefined") {
    return;
  }

  window.localStorage.removeItem(ACCESS_TOKEN_STORAGE_KEY);
  window.localStorage.removeItem(REFRESH_TOKEN_STORAGE_KEY);
}

export async function refreshAccessToken(): Promise<string> {
  const refreshToken = getStoredRefreshToken();

  if (!refreshToken) {
    throw new AuthError("Missing refresh token");
  }

  const generation = tokenPersistGeneration;
  const res = await fetch(buildApiUrl("/api/v1/auth/refresh"), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ refresh_token: refreshToken }),
  });

  const payload = await res.json().catch(() => null);

  if (!res.ok || !payload?.access_token) {
    if (generation === tokenPersistGeneration) {
      clearStoredAuthTokens();
    }

    throw new AuthError("Refresh failed");
  }

  if (generation !== tokenPersistGeneration) {
    throw new AuthError("Session changed during refresh");
  }

  persistAuthTokens(payload.access_token, payload.refresh_token ?? refreshToken);
  return payload.access_token as string;
}

async function handleUnauthorized() {
  clearStoredAuthTokens();

  if (unauthorizedHandler) {
    await unauthorizedHandler();
  }
}

function getErrorDetail(body: unknown) {
  return typeof body === "object" && body !== null && "detail" in body
    ? (body as { detail: unknown }).detail
    : body;
}

function isStaleRoleVersionDetail(detail: unknown) {
  return (
    typeof detail === "string" &&
    detail.toLowerCase().includes("token role version is stale")
  );
}

function extractFieldErrors(
  detail: unknown,
): Record<string, string[]> | undefined {
  if (!Array.isArray(detail)) {
    return undefined;
  }

  const fields: Record<string, string[]> = {};

  for (const item of detail) {
    if (
      typeof item === "object" &&
      item !== null &&
      "loc" in item &&
      "msg" in item &&
      Array.isArray(item.loc) &&
      typeof item.msg === "string"
    ) {
      const field = item.loc[item.loc.length - 1];

      if (typeof field === "string") {
        if (!fields[field]) {
          fields[field] = [];
        }

        fields[field].push(item.msg);
      }
    }
  }

  return Object.keys(fields).length > 0 ? fields : undefined;
}

export async function apiClient<T>(
  path: string,
  options?: ApiClientOptions,
  isRetry = false,
): Promise<T> {
  const normalizedPath = normalizeApiPath(path);
  const token = getStoredAccessToken();
  const isFormData = options?.body instanceof FormData;
  const { authMode = "include", ...requestOptions } = options ?? {};
  const shouldManageAuth = authMode !== "omit";

  const res = await fetch(buildApiUrl(normalizedPath), {
    ...requestOptions,
    headers: {
      ...(!isFormData ? { "Content-Type": "application/json" } : {}),
      "Accept-Encoding": "identity",
      ...(token && authMode !== "omit" ? { Authorization: `Bearer ${token}` } : {}),
      ...requestOptions.headers,
    },
  });

  if (!res.ok) {
    const textBody = await res.text().catch(() => null);
    const body = textBody ? (() => { try { return JSON.parse(textBody); } catch { return { detail: textBody }; } })() : { detail: "An unexpected error occurred" };
    const detail = getErrorDetail(body);

    if (
      shouldManageAuth &&
      res.status === 401 &&
      !isRetry &&
      isStaleRoleVersionDetail(detail) &&
      staleRoleVersionHandler
    ) {
      const refreshedToken = await staleRoleVersionHandler();

      if (refreshedToken) {
        return apiClient<T>(normalizedPath, options, true);
      }
    }

    if (
      shouldManageAuth &&
      res.status === 401 &&
      !isRetry &&
      normalizedPath !== "/api/v1/auth/refresh" &&
      normalizedPath !== "/api/v1/auth/login" &&
      getStoredRefreshToken()
    ) {
      try {
        if (!refreshPromise) {
          refreshPromise = refreshAccessToken().finally(() => {
            refreshPromise = null;
          });
        }

        await refreshPromise;
        return apiClient<T>(normalizedPath, options, true);
      } catch {
        await handleUnauthorized();
        throw new AuthError();
      }
    }

    if (shouldManageAuth && res.status === 401) {
      await handleUnauthorized();
    }

    throw new ApiError(
      res.status,
      detail,
      extractFieldErrors(
        typeof body === "object" && body !== null && "detail" in body
          ? body.detail
          : undefined,
      ),
    );
  }

  if (res.status === 204) {
    return undefined as T;
  }

  return res.json();
}
