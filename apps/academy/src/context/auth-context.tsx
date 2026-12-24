"use client";

import { signInStorage } from '../lib/owner-view';
import React, { createContext, useContext, useEffect, useState } from "react";
import { UserProfile, MembershipSummary } from "@yogaos/contracts";
import { getApiClient, retryTransient, isTransientFailure } from "@yogaos/api-client";
import { type Journey, saveJourney } from "../lib/journey";

interface AuthContextType {
  user: UserProfile | null;
  memberships: MembershipSummary[];
  activeTenantId: string | null;
  activeRole: string | null;
  token: string | null;
  isLoading: boolean;
  login: (
    email: string,
    password: string,
    journey: Journey,
  ) => Promise<{ activeRole: string | null; activeTenantId: string | null }>;
  logout: () => Promise<void>;
  switchTenant: (tenantId: string) => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [memberships, setMemberships] = useState<MembershipSummary[]>([]);
  const [activeTenantId, setActiveTenantId] = useState<string | null>(null);
  const [activeRole, setActiveRole] = useState<string | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const client = getApiClient(
    process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/v1",
  );

  const refreshProfile = async () => {
    let restoredJourney: Journey | null = null;
    try {
      const storedToken = signInStorage.getItem("yogaos_academy_token");
      const storedTenant = signInStorage.getItem("yogaos_academy_tenant_id");

      if (!storedToken) {
        setIsLoading(false);
        return;
      }

      client.setAuthToken(storedToken);
      client.setTenantId(storedTenant || undefined);

      let profile;
      try {
        profile = await retryTransient(() => client.getMe());
      } catch (err) {
        // Drop the saved institute only when the server refused it, not when it was unreachable.
        if (!storedTenant || isTransientFailure(err)) throw err;
        client.setTenantId(undefined);
        signInStorage.removeItem("yogaos_academy_tenant_id");
        profile = await retryTransient(() => client.getMe());
      }
      if (profile.portal !== "ACADEMY") throw Object.assign(new Error("Wrong portal session"), { status: 401 });
      client.setTenantId(profile.activeTenantId || undefined);
      if (profile.activeTenantId)
        signInStorage.setItem(
          "yogaos_academy_tenant_id",
          profile.activeTenantId,
        );
      else signInStorage.removeItem("yogaos_academy_tenant_id");
      if (!profile.academyJourney) throw Object.assign(new Error("Account type missing"), { status: 401 });
      restoredJourney = profile.academyJourney;
      saveJourney(profile.academyJourney);
      setUser(profile);
      setMemberships(profile.memberships || []);
      setActiveTenantId(profile.activeTenantId || null);
      setActiveRole(profile.activeRole || null);
      setToken(storedToken);
    } catch (err) {
      const status = (err as { status?: number })?.status;
      console.warn("Failed to restore session:", err);
      // Only clear stored token on genuine 401 (expired/revoked).
      // Transient network/restart/5xx/403 failures must never clear a valid session.
      if (status === 401) {
        signInStorage.removeItem("yogaos_academy_token");
        signInStorage.removeItem("yogaos_academy_tenant_id");
        setUser(null);
        setToken(null);
        setMemberships([]);
        setActiveTenantId(null);
        setActiveRole(null);
        client.setTenantId(undefined);
        client.setAuthToken(undefined);
      }
    }  finally {
  const st = signInStorage.getItem('yogaos_student_token');

  const clearStudentSession = () => {
    signInStorage.removeItem('yogaos_student_token');
    signInStorage.removeItem('yogaos_student_profile');

    window.dispatchEvent(
      new Event('yogaos-student-auth-changed')
    );
  };

  if (st) {
    try {
      const d = await client.getStudentPortalDashboard(st);

      if (
        restoredJourney !== null &&
        (restoredJourney === 'careers' ||
          (d.academyJourney || 'student') !== restoredJourney)
      ) {
        clearStudentSession();
      }
    } catch (e) {
      const status = (e as { status?: number })?.status || 0;

      // Only clear student token on genuine 401 expiry/revocation (never 403 or transient errors).
      if (status === 401) {
        clearStudentSession();
      }
    }
  }

  setIsLoading(false);
}
  };

  useEffect(() => {
    refreshProfile();
  }, []);

  const login = async (email: string, password: string, journey: Journey) => {
    const res = await client.login({
      email,
      password,
      portal: "ACADEMY",
      academyJourney: journey,
    });
    if (res.user.academyJourney !== journey)
      throw new Error("Wrong account type");
    const previousStudent = signInStorage.getItem("yogaos_student_token");
    if (previousStudent) await client.logoutStudentPortal(previousStudent).catch(() => {});
    signInStorage.removeItem("yogaos_student_token");
    signInStorage.removeItem("yogaos_student_profile");
    window.dispatchEvent(new Event("yogaos-student-auth-changed"));
    saveJourney(journey);
    setUser(res.user);
    setMemberships(res.memberships);
    setActiveTenantId(res.activeTenantId || null);
    setToken(res.token);

    let resolvedRole: string | null = null;
    if (res.activeTenantId) {
      const activeMem = res.memberships.find(
        (m) => m.tenantId === res.activeTenantId,
      );
      resolvedRole = activeMem?.role || null;
      setActiveRole(resolvedRole);
      signInStorage.setItem("yogaos_academy_tenant_id", res.activeTenantId);
    } else {
      setActiveRole(null);
      client.setTenantId(undefined);
      signInStorage.removeItem("yogaos_academy_tenant_id");
    }

    signInStorage.setItem("yogaos_academy_token", res.token);
    return {
      activeRole: resolvedRole,
      activeTenantId: res.activeTenantId || null,
    };
  };

  const logout = async () => {
    const revokePromise = client.logout().catch((err) => {
      console.warn("Error during logout:", err);
    });
    signInStorage.removeItem("yogaos_academy_token");
    signInStorage.removeItem("yogaos_academy_tenant_id");
    signInStorage.removeItem("yogaos_student_token");
    signInStorage.removeItem("yogaos_student_profile");
    window.dispatchEvent(new Event("yogaos-student-auth-changed"));
    setUser(null);
    setMemberships([]);
    setActiveTenantId(null);
    setActiveRole(null);
    setToken(null);
    void revokePromise;
    client.setTenantId(undefined);
    client.setAuthToken(undefined);
  };

  const switchTenant = async (tenantId: string) => {
    const res = await client.switchTenant(tenantId);
    setActiveTenantId(res.activeTenantId);
    setActiveRole(res.role);
    signInStorage.setItem("yogaos_academy_tenant_id", res.activeTenantId);
    await refreshProfile();
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        memberships,
        activeTenantId,
        activeRole,
        token,
        isLoading,
        login,
        logout,
        switchTenant,
        refreshProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}
