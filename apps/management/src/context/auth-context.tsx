'use client';

import React, { createContext, useContext, useEffect, useState } from 'react';
import { UserProfile, MembershipSummary } from '@yogaos/contracts';
import { getApiClient, retryTransient, isTransientFailure } from '@yogaos/api-client';
import { stopAlertsOnThisDevice } from '@yogaos/ui';

interface AuthContextType {
  user: UserProfile | null;
  memberships: MembershipSummary[];
  activeTenantId: string | null;
  activeRole: string | null;
  token: string | null;
  isLoading: boolean;
  login: (email: string, password: string) => Promise<{ activeRole: string | null; activeTenantId: string | null }>;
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

  const client = getApiClient(process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/v1');

  const refreshProfile = async () => {
    try {
      const storedToken = localStorage.getItem('yogaos_management_token');
      const storedTenant = localStorage.getItem('yogaos_management_tenant_id');

      if (!storedToken) {
        setIsLoading(false);
        return;
      }

      client.setAuthToken(storedToken);
      client.setTenantId(storedTenant || undefined);

      let profile;
      try { profile = await retryTransient(() => client.getMe()); }
      catch (err) {
        // Drop the saved institute only when the server refused it, not when it was unreachable.
        if (!storedTenant || isTransientFailure(err)) throw err;
        client.setTenantId(undefined);
        localStorage.removeItem('yogaos_management_tenant_id');
        profile = await retryTransient(() => client.getMe());
      }
      if (profile.portal !== 'MANAGEMENT') throw Object.assign(new Error('Wrong portal session'), { status: 401 });
      client.setTenantId(profile.activeTenantId || undefined);
      if (profile.activeTenantId) localStorage.setItem('yogaos_management_tenant_id', profile.activeTenantId);
      else localStorage.removeItem('yogaos_management_tenant_id');
      setUser(profile);
      setMemberships(profile.memberships || []);
      setActiveTenantId(profile.activeTenantId || null);
      setActiveRole(profile.activeRole || null);
      setToken(storedToken);
    } catch (err) {
      const status = (err as { status?: number })?.status;
      console.warn('Failed to restore session:', err);
      // Only clear stored session token on genuine 401 (expired/revoked).
      // Transient network errors, API restarts, 5xx or 403 must never prematurely log the user out.
      if (status === 401) {
        localStorage.removeItem('yogaos_management_token');
        localStorage.removeItem('yogaos_management_tenant_id');
        setUser(null);
        setToken(null);
        setMemberships([]);
        setActiveTenantId(null);
        setActiveRole(null);
        client.setTenantId(undefined);
        client.setAuthToken(undefined);
      }
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    refreshProfile();
  }, []);

  const login = async (email: string, password: string) => {
    const res = await client.login({ email, password, portal: 'MANAGEMENT' });
    setUser(res.user);
    setMemberships(res.memberships);
    setActiveTenantId(res.activeTenantId || null);
    setToken(res.token);

    let resolvedRole: string | null = null;
    if (res.activeTenantId) {
      const activeMem = res.memberships.find((m) => m.tenantId === res.activeTenantId);
      resolvedRole = activeMem?.role || null;
      setActiveRole(resolvedRole);
      localStorage.setItem('yogaos_management_tenant_id', res.activeTenantId);
    } else {
      setActiveRole(null);
      client.setTenantId(undefined);
      localStorage.removeItem('yogaos_management_tenant_id');
    }

    localStorage.setItem('yogaos_management_token', res.token);
    return { activeRole: resolvedRole, activeTenantId: res.activeTenantId || null };
  };

  const logout = async () => {
    await stopAlertsOnThisDevice();
    const revokePromise = client.logout().catch((err) => {
      console.warn('Error during logout:', err);
    });
    localStorage.removeItem('yogaos_management_token');
    localStorage.removeItem('yogaos_management_tenant_id');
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
    localStorage.setItem('yogaos_management_tenant_id', res.activeTenantId);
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
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
