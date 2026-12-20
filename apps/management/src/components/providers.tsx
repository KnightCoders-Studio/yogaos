"use client";
// Assistant Leo's view of the signed-in staff member (Technova's useMe), built from the YogaOS auth context.
import { useMemo } from "react";
import { useAuth } from "@/context/auth-context";

const STAFF_ROLES = new Set(["OWNER", "MANAGER", "RECEPTIONIST", "INSTRUCTOR", "THERAPIST", "ACCOUNTANT"]);

export type LeoMe = {
  user: { id: string; avatarUrl: string | null };
  member: { name: string; role: string | null };
  org: { id: string; currency: string } | null;
  /** "ai.use" = may use Leo (any staff role in the active studio); other keys = YogaOS permissions */
  can: (permission: string) => boolean;
};

export function useMe(): LeoMe {
  const { user, memberships, activeTenantId, activeRole } = useAuth();
  return useMemo(() => {
    const member = memberships.find((m) => m.tenantId === activeTenantId);
    const perms = new Set<string>(member?.effectivePermissions ?? []);
    const staff = !!user && !!activeTenantId && !!activeRole && STAFF_ROLES.has(activeRole);
    return {
      user: { id: user?.id ?? "anon", avatarUrl: user?.avatarUrl ?? null },
      member: { name: user?.fullName ?? "there", role: activeRole },
      org: activeTenantId ? { id: activeTenantId, currency: "INR" } : null,
      can: (p: string) => (p === "ai.use" ? staff : activeRole === "OWNER" || perms.has(p)),
    };
  }, [user, memberships, activeTenantId, activeRole]);
}
