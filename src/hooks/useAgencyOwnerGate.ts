"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { normalizeAppRole } from "@/features/auth/navigation";
import { useAuth } from "@/features/auth/AuthContext";

/* Owner-route gate (item 4/7): `/account/agency` and `/account/agency/members`
   belong to the agency owner for THAT agency. A generic role gate admitted
   agents and admins (and any agency_owner without a linked agency), exposing
   owner controls to non-owners. The server already refuses non-owner writes
   (`_is_agency_owner_for`); this mirrors the same predicate reactively so the
   UI never renders owner actions or owner contact details to anyone else.
   Logged-out callers go to /login; authenticated non-owners are sent to the
   member view (/account/join-requests). */
const MEMBER_VIEW_PATH = "/account/join-requests";

export function useAgencyOwnerGate() {
  const router = useRouter();
  /* Reactive auth context only: never one-shot localStorage reads (FE-002). */
  const { user, token, loading: authLoading } = useAuth();
  const isChecking = typeof window === "undefined" || authLoading;
  const role = normalizeAppRole(user?.user_role);
  const isAgencyOwner = role === "agency_owner";
  const agencyId = typeof user?.agency_id === "number" ? user.agency_id : null;
  const isAllowed =
    !isChecking && Boolean(token) && isAgencyOwner && agencyId != null;

  useEffect(() => {
    if (typeof window === "undefined") return;
    // Never redirect while auth is still resolving.
    if (authLoading) return;
    if (!token) {
      router.replace("/login");
      return;
    }
    if (!isAgencyOwner || agencyId == null) {
      router.replace(MEMBER_VIEW_PATH);
    }
  }, [agencyId, authLoading, isAgencyOwner, router, token]);

  return {
    isChecking,
    isAllowed,
    isAgencyOwner,
    agencyId,
    role,
  };
}
