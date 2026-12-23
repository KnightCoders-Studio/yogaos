'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { useAuth } from '../../context/auth-context';
import { FormModal } from '../../components/form-modal';
import { getApiClient } from '@yogaos/api-client';
import { Card, CardHeader, CardTitle, CardDescription, CardContent, Button, Badge } from '@yogaos/ui';
import type {
  BranchDetails,
  OrganizationMemberDetails,
  TenantRoleDetails,
  UserRole,
  BaseCustomRole,
} from '@yogaos/contracts';

type PermissionCatalogItem = {
  key: string;
  group: string;
  label: string;
  description: string;
  sensitive?: boolean;
};

const FIELD = 'mt-1.5 block w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm font-normal text-stone-900 focus-visible:border-emerald-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/30 dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100';

export default function StudioSettingsPage() {
  const { user, activeTenantId, activeRole, token } = useAuth();
  const [studio, setStudio] = useState<any>(null);
  const [branches, setBranches] = useState<BranchDetails[]>([]);
  const [members, setMembers] = useState<OrganizationMemberDetails[]>([]);
  const [tenantRoles, setTenantRoles] = useState<TenantRoleDetails[]>([]);
  const [permissionCatalog, setPermissionCatalog] = useState<PermissionCatalogItem[]>([]);
  const [defaultRolePermissions, setDefaultRolePermissions] = useState<Record<string, string[]>>({});
  const [callerPermissions, setCallerPermissions] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingSettings, setSavingSettings] = useState(false);
  const [activeTab, setActiveTab] = useState<'all' | 'profile' | 'branches' | 'team' | 'roles'>('all');
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Direct Teacher/Staff Provisioning modal state
  const [showProvisionModal, setShowProvisionModal] = useState(false);
  const [provFullName, setProvFullName] = useState('');
  const [provEmail, setProvEmail] = useState('');
  const [provPhone, setProvPhone] = useState('');
  const [provPassword, setProvPassword] = useState('');
  const [provRole, setProvRole] = useState<UserRole>('INSTRUCTOR');
  const [provCustomRoleId, setProvCustomRoleId] = useState<string>('');
  const [provAllBranches, setProvAllBranches] = useState(true);
  const [provBranchIds, setProvBranchIds] = useState<string[]>([]);
  const [provSubmitting, setProvSubmitting] = useState(false);

  // Member Branch Access modal state
  const [branchModalMember, setBranchModalMember] = useState<OrganizationMemberDetails | null>(null);
  const [memberAllBranches, setMemberAllBranches] = useState(true);
  const [memberBranchIds, setMemberBranchIds] = useState<string[]>([]);
  const [memberBranchSaving, setMemberBranchSaving] = useState(false);

  // Custom Role modal state
  const [showRoleModal, setShowRoleModal] = useState(false);
  const [editingRole, setEditingRole] = useState<TenantRoleDetails | null>(null);
  const [roleName, setRoleName] = useState('');
  const [roleDescription, setRoleDescription] = useState('');
  const [roleBaseRole, setRoleBaseRole] = useState<BaseCustomRole>('RECEPTIONIST');
  const [rolePermissions, setRolePermissions] = useState<string[]>(['staff:view']);
  const [roleSubmitting, setRoleSubmitting] = useState(false);
  const [roleGroup, setRoleGroup] = useState('');
  const permissionGroups = [...new Set(permissionCatalog.map((item) => item.group))];
  const shownGroup = permissionGroups.includes(roleGroup) ? roleGroup : permissionGroups[0];

  // Work tags modal state
  const [tagsMember, setTagsMember] = useState<OrganizationMemberDetails | null>(null);
  const [tagsText, setTagsText] = useState('');

  // Studio Settings form state
  const [name, setName] = useState('');
  const [legalEntityName, setLegalEntityName] = useState('');
  const [gstin, setGstin] = useState('');
  const [panNumber, setPanNumber] = useState('');
  const [timezone, setTimezone] = useState('Asia/Kolkata');
  const [currency, setCurrency] = useState('INR');

  // New Branch modal state
  const [showBranchModal, setShowBranchModal] = useState(false);
  const [branchName, setBranchName] = useState('');
  const [branchSlug, setBranchSlug] = useState('');
  const [streetAddress, setStreetAddress] = useState('');
  const [city, setCity] = useState('');
  const [state, setState] = useState('');
  const [stateCode, setStateCode] = useState('29'); // Karnataka default
  const [postalCode, setPostalCode] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');

  const client = getApiClient();
  if (token) client.setAuthToken(token);
  if (activeTenantId) client.setTenantId(activeTenantId);

  const loadData = async (silent = false) => {
    if (!activeTenantId || !token) return;
    try {
      if (!silent) setLoading(true);
      const [studioData, branchList, memberList, roleList, permCatalog] = await Promise.all([
        client.getOrganizationSettings(),
        client.getBranches(),
        client.getMembers().catch(() => []),
        client.listTenantRoles().catch((err: any) => {
          setError((prev) => prev || err?.message || 'Failed to load custom roles');
          return [];
        }),
        client.getPermissionCatalog().catch((err: any) => {
          setError((prev) => prev || err?.message || 'Failed to load permission catalog');
          return null;
        }),
      ]);

      setStudio(studioData);
      setName(studioData.name || '');
      setLegalEntityName(studioData.legalEntityName || '');
      setGstin(studioData.gstin || '');
      setPanNumber(studioData.panNumber || '');
      setTimezone(studioData.timezone || 'Asia/Kolkata');
      setCurrency(studioData.currency || 'INR');

      setBranches(branchList);
      setMembers(memberList || []);
      setTenantRoles(roleList || []);
      if (permCatalog) {
        setPermissionCatalog(permCatalog.catalog || []);
        setDefaultRolePermissions(permCatalog.defaultRolePermissions || {});
        setCallerPermissions(permCatalog.callerPermissions || []);
      }
    } catch (err: any) {
      setError(err.message || 'Failed to load studio details');
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, [activeTenantId, token]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSavingSettings(true);
      setMessage(null);
      setError(null);
      await client.updateOrganizationSettings({
        name,
        legalEntityName,
        gstin,
        panNumber,
        timezone,
        currency,
      });
      setMessage('Studio profile and settings successfully updated');
      void loadData(true);
    } catch (err: any) {
      setError(err.message || 'Failed to update studio settings');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleCreateBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setError(null);
      await client.createBranch({
        name: branchName,
        slug: branchSlug.toLowerCase(),
        streetAddress,
        city,
        state,
        stateCode,
        postalCode,
        phone,
        email,
      });
      setShowBranchModal(false);
      // Reset form
      setBranchName('');
      setBranchSlug('');
      setStreetAddress('');
      setCity('');
      setState('');
      setPostalCode('');
      setPhone('');
      setEmail('');
      setMessage('New branch successfully created');
      loadData();
    } catch (err: any) {
      setError(err.message || 'Failed to create branch');
    }
  };

  const toggleBranchSelection = (branchId: string, selected: string[], setter: (ids: string[]) => void) => {
    setter(selected.includes(branchId) ? selected.filter((id) => id !== branchId) : [...selected, branchId]);
  };

  const handleProvisionStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setProvSubmitting(true);
      setError(null);
      const isOwner = provRole === 'OWNER';
      if (!isOwner && !provAllBranches && provBranchIds.length === 0) {
        setError('Select at least one branch or enable All Branches access.');
        setProvSubmitting(false);
        return;
      }
      await client.provisionMember({
        fullName: provFullName.trim(),
        email: provEmail.trim(),
        phone: provPhone.trim() || undefined,
        password: provPassword,
        role: provRole,
        customRoleId: isOwner ? null : provCustomRoleId || null,
        allBranches: isOwner ? true : provAllBranches,
        allowedBranchIds: isOwner || provAllBranches ? [] : provBranchIds,
      });
      setMessage(
        `${provRole} account created for ${provFullName.trim()} (${provEmail.trim()}). They can now log in immediately at /login.`
      );
      setShowProvisionModal(false);
      setProvFullName('');
      setProvEmail('');
      setProvPhone('');
      setProvPassword('');
      setProvRole('INSTRUCTOR');
      setProvCustomRoleId('');
      setProvAllBranches(true);
      setProvBranchIds([]);
      loadData();
    } catch (err: any) {
      setError(err.message || 'Failed to create teacher/staff account');
    } finally {
      setProvSubmitting(false);
    }
  };

  const openBranchModal = (member: OrganizationMemberDetails) => {
    setError(null);
    setBranchModalMember(member);
    setMemberAllBranches(member.role === 'OWNER' ? true : member.allBranches !== false);
    setMemberBranchIds(member.allowedBranchIds ? [...member.allowedBranchIds] : []);
  };

  const handleSaveMemberBranches = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!branchModalMember) return;
    const isOwner = branchModalMember.role === 'OWNER';
    if (!isOwner && !memberAllBranches && memberBranchIds.length === 0) {
      setError('Select at least one branch or enable All Branches access.');
      return;
    }
    try {
      setMemberBranchSaving(true);
      setError(null);
      await client.updateMemberStatus(branchModalMember.id, {
        status: branchModalMember.status,
        role: branchModalMember.role,
        allBranches: isOwner ? true : memberAllBranches,
        allowedBranchIds: isOwner || memberAllBranches ? [] : memberBranchIds,
      });
      setMessage(`Updated branch access for ${branchModalMember.user.fullName}`);
      setBranchModalMember(null);
      loadData(true);
    } catch (err: any) {
      setError(err.message || 'Failed to update branch access');
    } finally {
      setMemberBranchSaving(false);
    }
  };

  const handleToggleMemberStatus = async (member: OrganizationMemberDetails) => {
    try {
      setError(null);
      const nextStatus = member.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE';
      await client.updateMemberStatus(member.id, { status: nextStatus, role: member.role });
      setMessage(`Updated ${member.user.fullName} status to ${nextStatus}`);
      loadData();
    } catch (err: any) {
      setError(err.message || 'Failed to update member status');
    }
  };

  const handleChangeMemberRole = async (member: OrganizationMemberDetails, role: UserRole) => {
    try {
      setError(null);
      await client.updateMemberStatus(member.id, {
        status: member.status,
        role,
        customRoleId: role === 'OWNER' ? null : member.customRoleId ?? null,
      });
      setMessage(`Updated ${member.user.fullName} role to ${role}`);
      loadData(true);
    } catch (err: any) {
      setError(err.message || 'Failed to update member role');
    }
  };

  const handleChangeMemberCustomRole = async (
    member: OrganizationMemberDetails,
    customRoleId: string
  ) => {
    try {
      setError(null);
      const nextCustomId = customRoleId || null;
      const selectedCustom = tenantRoles.find((r) => r.id === nextCustomId);
      await client.updateMemberStatus(member.id, {
        status: member.status,
        role: (selectedCustom ? selectedCustom.baseRole : member.role) as UserRole,
        customRoleId: nextCustomId,
      });
      setMessage(
        nextCustomId && selectedCustom
          ? `Assigned custom role "${selectedCustom.name}" to ${member.user.fullName}`
          : `Reset ${member.user.fullName} to built-in ${member.role} permissions`
      );
      loadData(true);
    } catch (err: any) {
      setError(err.message || 'Failed to assign custom role');
    }
  };

  const openCreateRoleModal = () => {
    setEditingRole(null);
    setRoleName('');
    setRoleDescription('');
    const initialBase: BaseCustomRole = 'RECEPTIONIST';
    setRoleBaseRole(initialBase);
    setRolePermissions(defaultRolePermissions[initialBase] || ['staff:view']);
    setError(null);
    setRoleGroup('');
    setShowRoleModal(true);
  };

  const openEditRoleModal = (role: TenantRoleDetails) => {
    setEditingRole(role);
    setRoleName(role.name);
    setRoleDescription(role.description || '');
    setRoleBaseRole((role.baseRole === 'OWNER' ? 'MANAGER' : role.baseRole) as BaseCustomRole);
    setRolePermissions(role.permissions);
    setError(null);
    setRoleGroup('');
    setShowRoleModal(true);
  };

  const openDuplicateRoleModal = (role: TenantRoleDetails) => {
    setEditingRole(null);
    setRoleName(`${role.name} Copy`);
    setRoleDescription(role.description || '');
    setRoleBaseRole((role.baseRole === 'OWNER' ? 'MANAGER' : role.baseRole) as BaseCustomRole);
    setRolePermissions([...role.permissions]);
    setError(null);
    setRoleGroup('');
    setShowRoleModal(true);
  };

  const applyPermissionPreset = (preset: 'ALL' | 'MANAGER' | 'BASIC' | 'NONE') => {
    if (preset === 'NONE') {
      setRolePermissions([]);
      return;
    }
    if (preset === 'ALL') {
      setRolePermissions(
        permissionCatalog
          .map((item) => item.key)
          .filter((key) => callerPermissions.includes(key))
      );
      return;
    }
    if (preset === 'MANAGER') {
      const mgr = defaultRolePermissions.MANAGER || [];
      setRolePermissions(mgr.filter((key) => callerPermissions.includes(key)));
      return;
    }
    // BASIC
    const basic = defaultRolePermissions.RECEPTIONIST || ['staff:view'];
    setRolePermissions(basic.filter((key) => callerPermissions.includes(key)));
  };

  const handleEditProfessionTags = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tagsMember) return;
    const member = tagsMember;
    const tags = [...new Set(tagsText.split(',').map((t) => t.trim()).filter(Boolean))];
    try {
      setError(null);
      await client.updateMemberStatus(member.id, { professionTags: tags });
      setTagsMember(null);
      setMessage(`Updated work tags for ${member.user.fullName}`);
      loadData(true);
    } catch (err: any) {
      setError(err.message || 'Failed to update profession tags');
    }
  };

  const toggleRolePermission = (permKey: string) => {
    setRolePermissions((prev) =>
      prev.includes(permKey) ? prev.filter((p) => p !== permKey) : [...prev, permKey]
    );
  };

  const handleSaveCustomRole = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setRoleSubmitting(true);
      setError(null);
      if (editingRole) {
        await client.updateTenantRole(editingRole.id, {
          name: roleName.trim(),
          description: roleDescription.trim() || null,
          baseRole: roleBaseRole,
          permissions: rolePermissions,
        });
        setMessage(`Updated custom role "${roleName.trim()}"`);
      } else {
        await client.createTenantRole({
          name: roleName.trim(),
          description: roleDescription.trim() || undefined,
          baseRole: roleBaseRole,
          permissions: rolePermissions,
        });
        setMessage(`Created custom role "${roleName.trim()}"`);
      }
      setShowRoleModal(false);
      loadData(true);
    } catch (err: any) {
      setError(err.message || 'Failed to save custom role');
    } finally {
      setRoleSubmitting(false);
    }
  };

  const handleDeleteCustomRole = async (role: TenantRoleDetails) => {
    if (!confirm(`Delete custom role "${role.name}"?`)) return;
    try {
      setError(null);
      await client.deleteTenantRole(role.id);
      setMessage(`Deleted custom role "${role.name}"`);
      loadData(true);
    } catch (err: any) {
      setError(err.message || 'Failed to delete custom role');
    }
  };

  const handleRemoveMember = async (member: OrganizationMemberDetails) => {
    if (!confirm(`Remove ${member.user.fullName} from this studio?`)) return;
    try {
      setError(null);
      await client.removeMember(member.id);
      setMessage(`Removed ${member.user.fullName} from studio.`);
      loadData();
    } catch (err: any) {
      setError(err.message || 'Failed to remove member');
    }
  };

  if (activeRole !== 'OWNER' && activeRole !== 'MANAGER') {
    return (
      <div className="container mx-auto max-w-4xl px-4 py-12 text-center">
        <h1 className="text-xl font-bold text-stone-900">Access Restricted</h1>
        <p className="mt-2 text-stone-600">Only studio Owners and Managers can access Studio Settings.</p>
      </div>
    );
  }

  return (
    <div className="w-full py-2 sm:py-4 space-y-6">
      {/* Top Action Header */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-stone-900 dark:text-stone-100">
            Studio &amp; Infrastructure Settings
          </h1>
          <p className="text-sm text-stone-500 dark:text-stone-400">
            Manage studio profile, physical branches, and teachers/staff in one place.
          </p>
          {loading && (
            <p role="status" className="mt-1 text-xs font-medium text-stone-400 animate-pulse">
              Loading settings…
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="primary" size="sm" onClick={() => { setError(null); setShowBranchModal(true); }}>
            + New Branch
          </Button>
          <Button variant="primary" size="sm" onClick={() => { setError(null); setShowProvisionModal(true); }}>
            + Add Teacher / Staff
          </Button>
          <Link href="/teachers">
            <Button variant="outline" size="sm">
              Teachers Directory →
            </Button>
          </Link>
          <Link href="/classes">
            <Button variant="outline" size="sm">
              Classes &amp; Batches →
            </Button>
          </Link>
        </div>
      </div>

      {/* Simple Section Filter Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 rounded-2xl border border-stone-200/90 bg-white/95 p-1.5 shadow-xs dark:border-stone-800 dark:bg-stone-900/90">
        {[
          { id: 'all', label: 'All Overview' },
          { id: 'profile', label: 'Studio Profile' },
          { id: 'branches', label: `Branches (${branches.length})` },
          { id: 'team', label: `Team & Staff (${members.length})` },
          { id: 'roles', label: `Custom Roles (${tenantRoles.length})` },
        ].map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id as typeof activeTab)}
              className={`min-h-[34px] rounded-xl px-3.5 py-1.5 text-xs font-semibold transition-all duration-150 active:scale-[0.98] cursor-pointer ${
                active
                  ? 'bg-emerald-700 text-white shadow-xs dark:bg-emerald-600'
                  : 'text-stone-600 hover:bg-stone-100 hover:text-stone-900 dark:text-stone-400 dark:hover:bg-stone-800 dark:hover:text-stone-100'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {message && (
        <div className="animate-fade-in flex items-center justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50 p-3.5 text-sm text-emerald-800 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-200">
          <span>{message}</span>
          <button
            type="button"
            onClick={() => setMessage(null)}
            className="rounded px-2 py-0.5 font-bold hover:bg-emerald-100 dark:hover:bg-emerald-900/50 cursor-pointer"
          >
            ×
          </button>
        </div>
      )}

      {error && (
        <div className="animate-fade-in flex items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 p-3.5 text-sm text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            className="rounded px-2 py-0.5 font-bold hover:bg-rose-100 dark:hover:bg-rose-900/50 cursor-pointer"
          >
            ×
          </button>
        </div>
      )}

      <div
        key={activeTab}
        className={`animate-section-enter grid grid-cols-1 gap-6 ${
          activeTab === 'all' ? 'lg:grid-cols-2' : 'max-w-3xl'
        }`}
      >
        {/* Studio Profile */}
        {(activeTab === 'all' || activeTab === 'profile') && (
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Studio Profile</CardTitle>
              <CardDescription>Legal entity, taxation and locale configuration.</CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleSaveSettings} className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-stone-700 dark:text-stone-300">Studio Brand Name</label>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    required
                    className="mt-1 block w-full rounded-md border border-stone-300 px-3 py-2 text-sm dark:border-stone-700"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-700 dark:text-stone-300">Legal Entity Name</label>
                  <input
                    type="text"
                    value={legalEntityName}
                    onChange={(e) => setLegalEntityName(e.target.value)}
                    placeholder="e.g. Shanti Yoga Private Limited"
                    className="mt-1 block w-full rounded-md border border-stone-300 px-3 py-2 text-sm dark:border-stone-700"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-stone-700 dark:text-stone-300">GSTIN (Optional)</label>
                    <input pattern="[0-9]{2}[A-Za-z]{5}[0-9]{4}[A-Za-z][1-9A-Za-z][Zz][0-9A-Za-z]" title="Enter a valid 15-character GSTIN, e.g. 29ABCDE1234F1Z5"
                      type="text"
                      value={gstin}
                      onChange={(e) => setGstin(e.target.value.toUpperCase())}
                      placeholder="29AAAAA0000A1Z5"
                      maxLength={15}
                      className="mt-1 block w-full rounded-md border border-stone-300 px-3 py-2 text-sm dark:border-stone-700"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-stone-700 dark:text-stone-300">PAN Number</label>
                    <input
                      type="text"
                      value={panNumber}
                      onChange={(e) => setPanNumber(e.target.value.toUpperCase())}
                      placeholder="ABCDE1234F"
                      maxLength={10}
                      className="mt-1 block w-full rounded-md border border-stone-300 px-3 py-2 text-sm dark:border-stone-700"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-stone-700 dark:text-stone-300">Timezone</label>
                    <select
                      value={timezone}
                      onChange={(e) => setTimezone(e.target.value)}
                      className="mt-1 block w-full rounded-md border border-stone-300 px-3 py-2 text-sm dark:border-stone-700"
                    >
                      <option value="Asia/Kolkata">Asia/Kolkata (IST)</option>
                      <option value="UTC">UTC</option>
                      <option value="America/New_York">America/New_York (EST)</option>
                      <option value="Europe/London">Europe/London (GMT)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-stone-700 dark:text-stone-300">Currency</label>
                    <select
                      value={currency}
                      onChange={(e) => setCurrency(e.target.value)}
                      className="mt-1 block w-full rounded-md border border-stone-300 px-3 py-2 text-sm dark:border-stone-700"
                    >
                      <option value="INR">INR (₹)</option>
                      <option value="USD">USD ($)</option>
                      <option value="EUR">EUR (€)</option>
                      <option value="GBP">GBP (£)</option>
                    </select>
                  </div>
                </div>

                <Button type="submit" variant="primary" size="md" disabled={savingSettings} className="w-full">
                  {savingSettings ? 'Saving...' : 'Save Studio Settings'}
                </Button>
              </form>
            </CardContent>
          </Card>
        )}

        {/* Branch Management */}
        {(activeTab === 'all' || activeTab === 'branches') && (
          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-2">
              <div>
                <CardTitle className="text-lg">Physical Branches</CardTitle>
                <CardDescription>Studio locations and contact details.</CardDescription>
              </div>
              <Button variant="outline" size="sm" onClick={() => { setError(null); setShowBranchModal(true); }}>
                + New Branch
              </Button>
            </CardHeader>
            <CardContent>
              {branches.length === 0 ? (
                <div className="py-8 text-center text-sm text-stone-500 dark:text-stone-400">
                  No branches found. Click &ldquo;+ New Branch&rdquo; to add your studio location.
                </div>
              ) : (
                <div className="divide-y divide-stone-200 dark:divide-stone-800">
                  {branches.map((b) => (
                    <div key={b.id} className="py-3 flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-stone-900 dark:text-stone-100">{b.name}</span>
                          <span className="text-xs text-stone-500 font-mono dark:text-stone-400">/{b.slug}</span>
                          <Badge variant={b.isActive ? 'success' : 'default'}>
                            {b.isActive ? 'Active' : 'Inactive'}
                          </Badge>
                        </div>
                        <p className="text-xs text-stone-600 mt-1 dark:text-stone-300">
                          {b.streetAddress}, {b.city}, {b.state} - {b.postalCode} (State Code: {b.stateCode})
                        </p>
                        <p className="text-xs text-stone-500 mt-1 dark:text-stone-400">
                          📞 {b.phone} • ✉️ {b.email}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {/* Team & Staff Management */}
        {(activeTab === 'all' || activeTab === 'team') && (
          <Card>
            <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div>
                <CardTitle className="text-lg">Team &amp; Staff Members</CardTitle>
                <CardDescription>Add teachers and staff directly with login credentials.</CardDescription>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="primary" size="sm" onClick={() => { setError(null); setShowProvisionModal(true); }}>
                  + Add Teacher / Staff
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              {members.length === 0 ? (
                <div className="py-8 text-center text-sm text-stone-500 dark:text-stone-400">
                  No team members found yet. Add your instructors or reception staff directly.
                </div>
              ) : (
                <div className="divide-y divide-stone-200 dark:divide-stone-800">
                  {members.map((m) => (
                    <div key={m.id} className="py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-stone-900 text-sm dark:text-stone-100">{m.user.fullName}</span>
                          <Badge variant={m.status === 'ACTIVE' ? 'success' : 'warning'}>
                            {m.status}
                          </Badge>
                          {m.customRoleName && (
                            <Badge variant="outline">{m.customRoleName}</Badge>
                          )}
                          <Badge variant={m.role === 'OWNER' || m.allBranches !== false ? 'success' : 'outline'}>
                            {m.role === 'OWNER' || m.allBranches !== false
                              ? 'All Branches'
                              : (m.allowedBranchIds || [])
                                  .map((id) => branches.find((b) => b.id === id)?.name || 'Branch')
                                  .join(', ') || 'Scoped'}
                          </Badge>
                          {m.userId === user?.id && (
                            <Badge variant="outline">You</Badge>
                          )}
                        </div>
                        <p className="text-xs text-stone-500 mt-0.5 dark:text-stone-400">{m.user.email}</p>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          {(m.professionTags || []).map((tag) => (
                            <span
                              key={tag}
                              className="inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200"
                            >
                              {tag}
                            </span>
                          ))}
                          <button
                            type="button"
                            onClick={() => { setError(null); setTagsText((m.professionTags || []).join(', ')); setTagsMember(m); }}
                            className="text-[10px] font-semibold text-emerald-700 hover:underline dark:text-emerald-400"
                          >
                            {(m.professionTags || []).length > 0 ? 'Edit work tags' : '+ Add work tags'}
                          </button>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          value={m.role}
                          disabled={m.userId === user?.id && m.role === 'OWNER'}
                          onChange={(e) => handleChangeMemberRole(m, e.target.value as UserRole)}
                          className="rounded-md border border-stone-300 bg-white px-2.5 py-1 text-xs font-medium text-stone-800 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-100 cursor-pointer"
                        >
                          <option value="OWNER">OWNER</option>
                          <option value="MANAGER">MANAGER</option>
                          <option value="INSTRUCTOR">INSTRUCTOR</option>
                          <option value="THERAPIST">THERAPIST</option>
                          <option value="ACCOUNTANT">ACCOUNTANT</option>
                          <option value="RECEPTIONIST">RECEPTIONIST</option>
                        </select>
                        {m.role !== 'OWNER' && tenantRoles.length > 0 && (
                          <select
                            value={m.customRoleId || ''}
                            onChange={(e) => handleChangeMemberCustomRole(m, e.target.value)}
                            aria-label={`Custom role for ${m.user.fullName}`}
                            className="rounded-md border border-stone-300 bg-white px-2.5 py-1 text-xs text-stone-700 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-200 cursor-pointer"
                          >
                            <option value="">Default ({m.role})</option>
                            {tenantRoles.map((r) => (
                              <option key={r.id} value={r.id}>
                                Custom: {r.name}
                              </option>
                            ))}
                          </select>
                        )}
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={m.role === 'OWNER'}
                          onClick={() => openBranchModal(m)}
                          title={m.role === 'OWNER' ? 'Owners always have access to all branches' : 'Manage branch scope'}
                          className="h-7 px-2 text-xs"
                        >
                          Branches
                        </Button>
                        {m.userId !== user?.id && (
                          <>
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => handleToggleMemberStatus(m)}
                              className="h-7 px-2 text-xs"
                            >
                              {m.status === 'ACTIVE' ? 'Suspend' : 'Activate'}
                            </Button>
                            {activeRole === 'OWNER' && (
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => handleRemoveMember(m)}
                                className="h-7 px-2 text-xs text-red-700 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40"
                              >
                                Remove
                              </Button>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {/* Custom Roles & Granular Permissions */}
        {(activeTab === 'all' || activeTab === 'roles') && (
          <Card>
            <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div>
                <CardTitle className="text-lg">Custom Roles &amp; Permissions</CardTitle>
                <CardDescription>
                  Tailor staff roles with explicit permissions. Built-in OWNER privileges remain locked.
                </CardDescription>
              </div>
              {(activeRole === 'OWNER' || callerPermissions.includes('roles:manage')) && (
                <Button variant="primary" size="sm" onClick={openCreateRoleModal}>
                  + Create Custom Role
                </Button>
              )}
            </CardHeader>
            <CardContent>
              {tenantRoles.length === 0 ? (
                <div className="py-8 text-center text-sm text-stone-500 dark:text-stone-400">
                  No custom roles created yet. Built-in roles (OWNER, MANAGER, INSTRUCTOR, THERAPIST, ACCOUNTANT, RECEPTIONIST) are active.
                </div>
              ) : (
                <div className="divide-y divide-stone-200 dark:divide-stone-800">
                  {tenantRoles.map((r) => {
                    const assignedNames = members
                      .filter((m) => m.customRoleId === r.id)
                      .map((m) => m.user.fullName);
                    return (
                    <div
                      key={r.id}
                      className="py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2"
                    >
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-stone-900 text-sm dark:text-stone-100">
                            {r.name}
                          </span>
                          <Badge variant="outline">{r.permissions.length} perms</Badge>
                          <Badge variant="outline">{r.memberCount} staff</Badge>
                        </div>
                        {assignedNames.length > 0 && (
                          <p className="text-[11px] text-stone-500 mt-0.5 dark:text-stone-400">
                            Used by: {assignedNames.join(', ')}
                          </p>
                        )}
                        {r.description && (
                          <p className="text-xs text-stone-500 mt-0.5 dark:text-stone-400">
                            {r.description}
                          </p>
                        )}
                      </div>
                      {(activeRole === 'OWNER' || callerPermissions.includes('roles:manage')) && (
                        <div className="flex flex-wrap items-center gap-2">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => openEditRoleModal(r)}
                            className="h-7 px-2 text-xs"
                          >
                            Edit Permissions
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => openDuplicateRoleModal(r)}
                            className="h-7 px-2 text-xs"
                          >
                            Duplicate
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={r.memberCount > 0}
                            onClick={() => handleDeleteCustomRole(r)}
                            title={r.memberCount > 0 ? 'Reassign assigned members first' : 'Delete custom role'}
                            className="h-7 px-2 text-xs text-red-700 hover:bg-red-50 disabled:opacity-40 dark:text-red-400 dark:hover:bg-red-950/40"
                          >
                            Delete
                          </Button>
                        </div>
                      )}
                    </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        )}
      </div>

      {/* Direct Teacher / Staff Provisioning Modal */}
      {showProvisionModal && (
        <FormModal title="Add teacher or staff" subtitle="They can sign in right away with this email and password." error={error ?? undefined} onClose={() => { setShowProvisionModal(false); setError(null); }}>
            <form onSubmit={handleProvisionStaff} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300">Full Name *</label>
                <input
                  type="text"
                  required
                  value={provFullName}
                  onChange={(e) => setProvFullName(e.target.value)}
                  placeholder="e.g. Acharya Vikram"
                  className={FIELD}
                />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300">Login Email *</label>
                  <input
                    type="email"
                    required
                    value={provEmail}
                    onChange={(e) => setProvEmail(e.target.value)}
                    placeholder="teacher@studio.in"
                    className={FIELD}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300">Phone (Optional)</label>
                  <input inputMode="tel" maxLength={32} pattern="\+?[0-9 \(\)\.\-]{8,32}" title="Enter a valid phone number: 8–15 digits, optional + country code"
                    type="tel"
                    value={provPhone}
                    onChange={(e) => setProvPhone(e.target.value)}
                    placeholder="+91 98..."
                    className={FIELD}
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300">Role *</label>
                  <select
                    value={provRole}
                    onChange={(e) => {
                      const nextRole = e.target.value as UserRole;
                      setProvRole(nextRole);
                      if (nextRole === 'OWNER') setProvCustomRoleId('');
                    }}
                    className={FIELD}
                  >
                    <option value="INSTRUCTOR">Teacher</option>
                    <option value="THERAPIST">Therapist</option>
                    <option value="ACCOUNTANT">Accountant</option>
                    <option value="RECEPTIONIST">Receptionist</option>
                    <option value="MANAGER">Manager</option>
                    <option value="OWNER">Owner</option>
                  </select>
                </div>
                {provRole !== 'OWNER' && tenantRoles.length > 0 && (
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300">Custom Role (Optional)</label>
                    <select
                      value={provCustomRoleId}
                      onChange={(e) => setProvCustomRoleId(e.target.value)}
                      className={FIELD}
                    >
                      <option value="">None: use the normal role</option>
                      {tenantRoles.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                <div>
                  <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300">Password *</label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={provPassword}
                    onChange={(e) => setProvPassword(e.target.value)}
                    placeholder="Min 8 chars"
                    className={FIELD}
                  />
                </div>
                {provRole !== 'OWNER' && branches.length > 0 && (
                  <div className="sm:col-span-2 rounded-xl border border-stone-200 dark:border-stone-700 p-3 space-y-2">
                    <label className="flex items-center gap-2 text-xs font-medium text-stone-700 dark:text-stone-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={provAllBranches}
                        onChange={(e) => setProvAllBranches(e.target.checked)}
                      />
                      All Branches Access
                    </label>
                    {!provAllBranches && (
                      <div className="grid grid-cols-2 gap-1.5 pt-1">
                        {branches.map((b) => (
                          <label key={b.id} className="flex items-center gap-2 text-xs text-stone-700 dark:text-stone-300 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={provBranchIds.includes(b.id)}
                              onChange={() => toggleBranchSelection(b.id, provBranchIds, setProvBranchIds)}
                            />
                            {b.name}
                          </label>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
              <div className="flex justify-end gap-2 pt-3">
                <Button type="button" variant="outline" size="sm" onClick={() => { setShowProvisionModal(false); setError(null); }}>
                  Cancel
                </Button>
                <Button type="submit" variant="primary" size="sm" disabled={provSubmitting}>
                  {provSubmitting ? 'Creating...' : 'Add account'}
                </Button>
              </div>
            </form>
        </FormModal>
      )}

      {/* Member Branch Access Modal */}
      {branchModalMember && (
        <FormModal size="sm" title={`Branches of ${branchModalMember.user.fullName}`} subtitle="Choose which branches this person can see." error={error ?? undefined} onClose={() => { setBranchModalMember(null); setError(null); }}>
            <form onSubmit={handleSaveMemberBranches} className="space-y-3">
              <div className="space-y-2 rounded border border-stone-200 dark:border-stone-700 p-3">
                <label className="flex items-center gap-2 text-sm font-medium text-stone-800 dark:text-stone-200 cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={branchModalMember.role === 'OWNER'}
                    checked={branchModalMember.role === 'OWNER' || memberAllBranches}
                    onChange={(e) => setMemberAllBranches(e.target.checked)}
                  />
                  All Branches (Full studio access)
                </label>
                {branchModalMember.role !== 'OWNER' && !memberAllBranches && (
                  <div className="space-y-1.5 pt-2 border-t border-stone-200 dark:border-stone-700">
                    <p className="text-xs font-medium text-stone-600 dark:text-stone-400">
                      Allowed Branches *
                    </p>
                    {branches.length === 0 ? (
                      <p className="text-xs text-stone-500">No branches configured yet.</p>
                    ) : (
                      branches.map((b) => (
                        <label
                          key={b.id}
                          className="flex items-center gap-2 text-xs text-stone-700 dark:text-stone-300 cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            checked={memberBranchIds.includes(b.id)}
                            onChange={() =>
                              toggleBranchSelection(b.id, memberBranchIds, setMemberBranchIds)
                            }
                          />
                          {b.name}
                        </label>
                      ))
                    )}
                  </div>
                )}
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => { setBranchModalMember(null); setError(null); }}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  disabled={memberBranchSaving || branchModalMember.role === 'OWNER'}
                >
                  {memberBranchSaving ? 'Saving...' : 'Save Branch Access'}
                </Button>
              </div>
            </form>
        </FormModal>
      )}

      {/* New Branch Modal */}
      {showBranchModal && (
        <FormModal title="New branch" error={error ?? undefined} onClose={() => { setShowBranchModal(false); setError(null); }}>
            <form onSubmit={handleCreateBranch} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300">Branch Name</label>
                <input
                  type="text"
                  value={branchName}
                  onChange={(e) => {
                    setBranchName(e.target.value);
                    if (!branchSlug) {
                      setBranchSlug(e.target.value.toLowerCase().replace(/[^a-z0-9]/g, '-'));
                    }
                  }}
                  placeholder="e.g. Indiranagar Main"
                  required
                  className={FIELD}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300">URL Slug</label>
                <input
                  type="text"
                  value={branchSlug}
                  onChange={(e) => setBranchSlug(e.target.value)}
                  placeholder="indiranagar-main"
                  required
                  className={FIELD}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300">Street Address</label>
                <input
                  type="text"
                  value={streetAddress}
                  onChange={(e) => setStreetAddress(e.target.value)}
                  placeholder="100 Feet Rd, Defence Colony"
                  required
                  className={FIELD}
                />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300">City</label>
                  <input
                    type="text"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    placeholder="Bengaluru"
                    required
                    className={FIELD}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300">State</label>
                  <input
                    type="text"
                    value={state}
                    onChange={(e) => setState(e.target.value)}
                    placeholder="Karnataka"
                    required
                    className={FIELD}
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300">GST State Code (2-digit)</label>
                  <input
                    type="text"
                    value={stateCode}
                    onChange={(e) => setStateCode(e.target.value)}
                    maxLength={2}
                    required
                    className={FIELD}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300">Postal Code</label>
                  <input
                    type="text"
                    value={postalCode}
                    onChange={(e) => setPostalCode(e.target.value)}
                    placeholder="560038"
                    required
                    className={FIELD}
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300">Phone</label>
                  <input inputMode="tel" maxLength={32} pattern="\+?[0-9 \(\)\.\-]{8,32}" title="Enter a valid phone number: 8–15 digits, optional + country code"
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+91 98765 43210"
                    required
                    className={FIELD}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300">Email</label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="contact@studio.in"
                    required
                    className={FIELD}
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-4">
                <Button type="button" variant="outline" size="sm" onClick={() => { setShowBranchModal(false); setError(null); }}>
                  Cancel
                </Button>
                <Button type="submit" variant="primary" size="sm">
                  Create Branch
                </Button>
              </div>
            </form>
        </FormModal>
      )}

      {/* Custom Role Create/Edit Modal */}
      {showRoleModal && (
        <FormModal size="xl" title={editingRole ? `Change role: ${editingRole.name}` : 'New role'} subtitle="Name the role, then tick what this person may do." error={error ?? undefined} onClose={() => { setShowRoleModal(false); setError(null); }}>
            <form onSubmit={handleSaveCustomRole} className="space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300">Role name
                  <input type="text" required minLength={2} maxLength={60} value={roleName} onChange={(e) => setRoleName(e.target.value)} placeholder="Front desk" className={FIELD} />
                </label>
                <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300">Note (optional)
                  <input type="text" maxLength={300} value={roleDescription} onChange={(e) => setRoleDescription(e.target.value)} placeholder="What this role is for" className={FIELD} />
                </label>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="mr-1 text-xs font-semibold text-stone-700 dark:text-stone-300">Quick choice</span>
                {([['ALL', 'Select All'], ['MANAGER', 'Manager Level'], ['BASIC', 'Basic'], ['NONE', 'None']] as const).map(([preset, label]) => <Button key={preset} type="button" variant="outline" size="sm" onClick={() => applyPermissionPreset(preset)}>{label}</Button>)}
              </div>
              <div>
                <p className="text-xs font-semibold text-stone-700 dark:text-stone-300">Permissions ({rolePermissions.length} selected)</p>
                <div role="tablist" aria-label="Permission groups" className="mt-2 flex flex-wrap gap-1.5">
                  {permissionGroups.map((group) => {
                    const items = permissionCatalog.filter((item) => item.group === group), on = group === shownGroup;
                    return <button key={group} type="button" role="tab" aria-selected={on} onClick={() => setRoleGroup(group)}
                      className={`rounded-full border px-3 py-1.5 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${on ? 'border-emerald-700 bg-emerald-700 text-white' : 'border-stone-200 text-stone-700 hover:border-emerald-500 dark:border-stone-700 dark:text-stone-300'}`}>
                      {group} {items.filter((item) => rolePermissions.includes(item.key)).length}/{items.length}
                    </button>;
                  })}
                </div>
                {/* As tall as the largest group, so the popup does not jump between groups. */}
                <div role="tabpanel" className="mt-3 grid content-start gap-2 sm:min-h-[11.5rem] sm:grid-cols-2 lg:grid-cols-3">
                  {permissionCatalog.filter((item) => item.group === shownGroup).map((item) => {
                    const blockedByAccountant = roleBaseRole === 'ACCOUNTANT' && (item.key === 'student:health_view' || item.key.startsWith('therapy:'));
                    const disabled = !callerPermissions.includes(item.key) || blockedByAccountant;
                    return <label key={item.key} title={item.description} className={`flex min-h-[3rem] items-center gap-2.5 rounded-xl border px-3 py-2 text-sm font-medium ${disabled ? 'cursor-not-allowed border-stone-200 opacity-50 dark:border-stone-800' : 'cursor-pointer border-stone-200 hover:border-emerald-500 dark:border-stone-700'}`}>
                      <input type="checkbox" disabled={disabled} checked={rolePermissions.includes(item.key) && !blockedByAccountant} onChange={() => toggleRolePermission(item.key)} className="h-4 w-4 shrink-0 accent-emerald-700" />
                      <span>{item.label}</span>
                    </label>;
                  })}
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="outline" size="sm" onClick={() => { setShowRoleModal(false); setError(null); }}>
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  disabled={roleSubmitting || rolePermissions.length === 0}
                >
                  {roleSubmitting ? 'Saving...' : editingRole ? 'Save Changes' : 'Create Role'}
                </Button>
              </div>
            </form>
        </FormModal>
      )}
      {tagsMember && (
        <FormModal size="sm" title={`Work tags of ${tagsMember.user.fullName}`} subtitle="Tags describe work duties only. They do not give any access." error={error ?? undefined} onClose={() => { setTagsMember(null); setError(null); }}>
          <form onSubmit={handleEditProfessionTags}>
            <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300">Tags, separated by commas
              <input value={tagsText} onChange={(e) => setTagsText(e.target.value)} placeholder="Yoga Teacher, Therapist" className={FIELD} />
            </label>
            <div className="mt-4 flex justify-end gap-2"><Button type="button" variant="outline" size="sm" onClick={() => { setTagsMember(null); setError(null); }}>Cancel</Button><Button type="submit" variant="primary" size="sm">Save tags</Button></div>
          </form>
        </FormModal>
      )}
    </div>
  );
}
