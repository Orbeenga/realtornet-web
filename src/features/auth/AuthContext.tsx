"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import {
  buildApiUrl,
  clearStoredAuthTokens,
  getStoredAccessToken,
  getStoredRefreshToken,
  invalidatePendingTokenPersists,
  persistAuthTokens,
  refreshAccessToken,
  setStaleRoleVersionHandler,
  setUnauthorizedHandler,
} from "@/lib/api/client";
import type { UserProfile } from "@/types";

type RegisterRole = "buyer" | "agent" | "admin";

interface SignOutOptions {
  redirectToLogin?: boolean;
}

class AuthBootstrapError extends Error {
  constructor(public status?: number) {
    super("Unable to load current user");
    this.name = "AuthBootstrapError";
  }
}

interface AuthContextValue {
  user: UserProfile | null;
  token: string | null;
  loading: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (input: {
    email: string;
    password: string;
    firstName: string;
    lastName: string;
    role: RegisterRole;
    privacyAccepted: boolean;
    privacyVersion?: string;
  }) => Promise<void>;
  signOut: (options?: SignOutOptions) => Promise<void>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function getStoredToken() {
  return getStoredAccessToken();
}

// Client-side deadline for the auth bootstrap request. Deliberately longer than
// the proxy's 20s upstream deadline so that a stalled backend surfaces as the
// proxy's clean 504 rather than racing an independent client abort. Still far
// short of the ~300s undici default this replaces: a six-minute spinner is not
// acceptable UX even when the request eventually succeeds.
const AUTH_ME_TIMEOUT_MS = 45_000;

// De-duplicates concurrent /auth/me requests. This function has three call
// sites (bootstrap, signIn, stale-role-version recovery) and previously had no
// in-flight guard, so overlapping triggers each opened their own request and
// each held a socket open for the full upstream timeout. Sharing one promise
// collapses that to a single request.
let inFlightCurrentUser: Promise<UserProfile> | null = null;

async function fetchCurrentUser(token: string) {
  if (inFlightCurrentUser) {
    return inFlightCurrentUser;
  }

  const request = (async () => {
    let res: Response;

    try {
      res = await fetch(buildApiUrl("/api/v1/auth/me"), {
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${token}`,
        },
        signal: AbortSignal.timeout(AUTH_ME_TIMEOUT_MS),
      });
    } catch {
      throw new AuthBootstrapError();
    }

    if (!res.ok) {
      throw new AuthBootstrapError(res.status);
    }

    return (await res.json()) as UserProfile;
  })();

  inFlightCurrentUser = request;

  try {
    return await request;
  } finally {
    inFlightCurrentUser = null;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [user, setUser] = useState<UserProfile | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;

    const bootstrap = async () => {
      const storedToken = getStoredToken();

      if (!storedToken) {
        setLoading(false);
        return;
      }

      try {
        const me = await fetchCurrentUser(storedToken);

        if (cancelled) {
          return;
        }

        setToken(storedToken);
        setUser(me);
      } catch (error) {
        if (cancelled) {
          return;
        }

        if (error instanceof AuthBootstrapError && error.status === 401) {
          const storedRefreshToken = getStoredRefreshToken();

          if (storedRefreshToken) {
            try {
              const refreshedToken = await refreshAccessToken();
              const me = await fetchCurrentUser(refreshedToken);
              setToken(refreshedToken);
              setUser(me);
            } catch {
              clearStoredAuthTokens();
              setToken(null);
              setUser(null);
            }
          } else {
            clearStoredAuthTokens();
            setToken(null);
            setUser(null);
          }
        } else {
          setToken(storedToken);
          setUser(null);
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    void bootstrap();

    return () => {
      cancelled = true;
    };
  }, []);

  const signIn = async (email: string, password: string) => {
    const body = new URLSearchParams({
      username: email,
      password,
      scope: "",
    });

    const res = await fetch(buildApiUrl("/api/v1/auth/login"), {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: body.toString(),
    });

    const payload = await res.json().catch(() => null);

    if (!res.ok || !payload?.access_token) {
      throw new Error(
        payload?.detail ?? payload?.message ?? "Login failed. Please try again.",
      );
    }

    invalidatePendingTokenPersists();
    persistAuthTokens(payload.access_token, payload.refresh_token);
    setToken(payload.access_token);

    const me = await fetchCurrentUser(payload.access_token);
    setUser(me);
  };

  const signUp = async ({
    email,
    password,
    firstName,
    lastName,
    role,
    privacyAccepted,
    privacyVersion,
  }: {
    email: string;
    password: string;
    firstName: string;
    lastName: string;
    role: RegisterRole;
    privacyAccepted: boolean;
    privacyVersion?: string;
  }) => {
    const backendRole = role === "buyer" ? "seeker" : role;

    const res = await fetch(buildApiUrl("/api/v1/auth/register"), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        email,
        password,
        first_name: firstName,
        last_name: lastName,
        user_role: backendRole,
        privacy_accepted: privacyAccepted,
        privacy_version: privacyVersion ?? "0.1",
      }),
    });

    const payload = await res.json().catch(() => null);

    if (!res.ok) {
      const detail = payload?.detail;
      const message =
        typeof detail === "string"
          ? detail
          : typeof payload?.message === "string"
            ? payload.message
            : "Registration failed. Please try again.";
      throw new Error(message);
    }

    await signIn(email, password);
  };

  const refreshUser = useCallback(async () => {
    const storedToken = getStoredToken();
    if (!storedToken) {
      return;
    }
    const me = await fetchCurrentUser(storedToken);
    setUser(me);
  }, []);

  const signOut = useCallback(async (options: SignOutOptions = {}) => {
    const { redirectToLogin = true } = options;

    invalidatePendingTokenPersists();
    clearStoredAuthTokens();
    queryClient.clear();
    setToken(null);
    setUser(null);

    if (redirectToLogin && typeof window !== "undefined") {
      window.location.assign("/login");
    }
  }, [queryClient]);

  useEffect(() => {
    setUnauthorizedHandler(() =>
      signOut({
        redirectToLogin:
          typeof window !== "undefined" &&
          window.location.pathname.startsWith("/account"),
      }),
    );

    return () => {
      setUnauthorizedHandler(null);
    };
  }, [signOut]);

  useEffect(() => {
    setStaleRoleVersionHandler(async () => {
      try {
        const refreshedToken = await refreshAccessToken();
        const me = await fetchCurrentUser(refreshedToken);

        queryClient.clear();
        setToken(refreshedToken);
        setUser(me);

        if (me.user_role === "seeker") {
          router.replace("/account/profile?membership=revoked");
        }

        return refreshedToken;
      } catch {
        await signOut({
          redirectToLogin:
            typeof window !== "undefined" &&
            window.location.pathname.startsWith("/account"),
        });
        return null;
      }
    });

    return () => {
      setStaleRoleVersionHandler(null);
    };
  }, [queryClient, router, signOut]);

  return (
    <AuthContext.Provider value={{ user, token, loading, signIn, signUp, signOut, refreshUser }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);

  if (!ctx) {
    throw new Error("useAuth must be used within AuthProvider");
  }

  return ctx;
}
