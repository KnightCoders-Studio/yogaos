'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { getApiClient } from '@yogaos/api-client';
import { useAuth } from '../context/auth-context';
import { Card, CardContent, CardDescription, CardHeader, CardTitle, Button, Badge } from '@yogaos/ui';
import { Building2, MapPin, DoorOpen, Sparkles, CheckCircle2, ArrowRight } from 'lucide-react';

interface OnboardingWizardProps {
  onComplete: () => void;
  onCancel?: () => void;
}

export function StudioOnboardingWizard({ onComplete, onCancel }: OnboardingWizardProps) {
  const { user, switchTenant, refreshProfile } = useAuth();
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Step 1: Organization
  const [orgName, setOrgName] = useState('');
  const [orgSlug, setOrgSlug] = useState('');
  const [legalEntityName, setLegalEntityName] = useState('');
  const [createdTenantId, setCreatedTenantId] = useState<string | null>(null);

  // Step 2: Branch
  const [branchName, setBranchName] = useState('Main Shala');
  const [branchSlug, setBranchSlug] = useState('main-shala');
  const [streetAddress, setStreetAddress] = useState('');
  const [city, setCity] = useState('');
  const [state, setState] = useState('Karnataka');
  const [stateCode, setStateCode] = useState('29');
  const [postalCode, setPostalCode] = useState('');
  const [phone, setPhone] = useState(user?.phone || '+91 9876543210');
  const [email, setEmail] = useState(user?.email || '');
  const [createdBranchId, setCreatedBranchId] = useState<string | null>(null);

  // Step 3: Room
  const [roomName, setRoomName] = useState('Satsang Hall');
  const [roomDescription, setRoomDescription] = useState('Main yoga practice shala');
  const [roomCapacity, setRoomCapacity] = useState('25');

  // Step 4: Seed Asanas
  const [seedMessage, setSeedMessage] = useState<string | null>(null);

  const handleCreateOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const client = getApiClient();
      const org = await client.createOrganization({
        name: orgName.trim(),
        slug: orgSlug.trim().toLowerCase(),
        legalEntityName: legalEntityName.trim() || undefined,
        currency: 'INR',
        timezone: 'Asia/Kolkata',
      });
      setCreatedTenantId(org.id);
      client.setTenantId(org.id);
      await switchTenant(org.id);
      setStep(2);
    } catch (err: any) {
      setError(err?.message || 'Failed to create studio organization');
    } finally {
      setLoading(false);
    }
  };

  const handleCreateBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const client = getApiClient();
      if (createdTenantId) client.setTenantId(createdTenantId);
      const branch = await client.createBranch({
        name: branchName.trim(),
        slug: branchSlug.trim().toLowerCase(),
        streetAddress: streetAddress.trim(),
        city: city.trim(),
        state: state.trim(),
        stateCode: stateCode.trim(),
        postalCode: postalCode.trim(),
        phone: phone.trim(),
        email: email.trim(),
      });
      setCreatedBranchId(branch.id);
      setStep(3);
    } catch (err: any) {
      setError(err?.message || 'Failed to create studio branch');
    } finally {
      setLoading(false);
    }
  };

  const handleCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!createdBranchId) return;
    setError(null);
    setLoading(true);
    try {
      const cap = parseInt(roomCapacity, 10);
      if (isNaN(cap) || cap < 1) {
        setError('Mat capacity must be at least 1.');
        setLoading(false);
        return;
      }
      const client = getApiClient();
      if (createdTenantId) client.setTenantId(createdTenantId);
      await client.createRoom({
        branchId: createdBranchId,
        name: roomName.trim(),
        description: roomDescription.trim() || null,
        maxMatCapacity: cap,
      });
      setStep(4);
    } catch (err: any) {
      setError(err?.message || 'Failed to add practice room');
    } finally {
      setLoading(false);
    }
  };

  const handleSeedAndFinish = async () => {
    setError(null);
    setLoading(true);
    try {
      const client = getApiClient();
      if (createdTenantId) client.setTenantId(createdTenantId);
      const res = await client.seedClassicalAsanas();
      setSeedMessage(
        `Seeded ${res?.seeded ?? 'foundational'} classical yoga postures to your library.`
      );
      await refreshProfile();
      onComplete();
    } catch (err: any) {
      setError(err?.message || 'Failed to seed classical asanas');
    } finally {
      setLoading(false);
    }
  };

  const stepsMeta = [
    { num: 1, title: 'Studio', icon: Building2 },
    { num: 2, title: 'Branch', icon: MapPin },
    { num: 3, title: 'Shala / Room', icon: DoorOpen },
    { num: 4, title: 'Asana Library', icon: Sparkles },
  ];

  return (
    <Card className="border-emerald-200 bg-white shadow-md">
      <CardHeader className="border-b border-stone-100 pb-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <Badge variant="success" className="mb-1.5">
              Guided Studio Setup • Step {step} of 4
            </Badge>
            <CardTitle className="text-xl">Set Up Your Yoga Studio</CardTitle>
            <CardDescription className="text-xs mt-1">
              Complete these 4 quick steps to launch your branches, practice rooms, and classical asana library.
            </CardDescription>
          </div>
          {onCancel && step === 1 && (
            <Button variant="outline" size="sm" onClick={onCancel}>
              Cancel
            </Button>
          )}
        </div>

        {/* Stepper Bar */}
        <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-2">
          {stepsMeta.map((s) => {
            const Icon = s.icon;
            const isDone = step > s.num;
            const isCurrent = step === s.num;
            return (
              <div
                key={s.num}
                className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium ${
                  isCurrent
                    ? 'border-emerald-500 bg-emerald-50 text-emerald-900'
                    : isDone
                    ? 'border-emerald-200 bg-emerald-50/40 text-emerald-700'
                    : 'border-stone-200 bg-stone-50 text-stone-400'
                }`}
              >
                {isDone ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                ) : (
                  <Icon className="h-4 w-4 shrink-0" />
                )}
                <span className="truncate">
                  {s.num}. {s.title}
                </span>
              </div>
            );
          })}
        </div>
      </CardHeader>

      <CardContent className="pt-6">
        {error && (
          <div className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-xs font-medium text-red-800">
            {error}
          </div>
        )}

        {step === 1 && (
          <form onSubmit={handleCreateOrg} className="space-y-4 max-w-lg">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-stone-700">Studio Brand Name</label>
              <input
                type="text"
                required
                value={orgName}
                onChange={(e) => {
                  const val = e.target.value;
                  setOrgName(val);
                  setOrgSlug(
                    val
                      .toLowerCase()
                      .replace(/[^a-z0-9]+/g, '-')
                      .replace(/(^-|-$)/g, '')
                  );
                }}
                placeholder="Prana Yoga Shala"
                className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-stone-700">Studio Slug (URL Key)</label>
              <input
                type="text"
                required
                value={orgSlug}
                onChange={(e) => setOrgSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))}
                placeholder="prana-yoga-shala"
                className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm font-mono focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-stone-700">Legal Entity Name (Optional)</label>
              <input
                type="text"
                value={legalEntityName}
                onChange={(e) => setLegalEntityName(e.target.value)}
                placeholder="Prana Yoga Wellness Pvt Ltd"
                className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <Button variant="primary" type="submit" disabled={loading}>
                {loading ? 'Creating Studio...' : 'Create Studio & Continue'}
                <ArrowRight className="h-4 w-4 ml-1.5" />
              </Button>
              <Link href="/accept-invite" className="text-xs text-emerald-700 hover:underline">
                Have a staff invitation token? Join an existing studio →
              </Link>
            </div>
          </form>
        )}

        {step === 2 && (
          <form onSubmit={handleCreateBranch} className="space-y-4 max-w-xl">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-stone-700">Branch Name</label>
                <input
                  type="text"
                  required
                  value={branchName}
                  onChange={(e) => {
                    const val = e.target.value;
                    setBranchName(val);
                    setBranchSlug(
                      val
                        .toLowerCase()
                        .replace(/[^a-z0-9]+/g, '-')
                        .replace(/(^-|-$)/g, '')
                    );
                  }}
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-stone-700">Branch Slug</label>
                <input
                  type="text"
                  required
                  value={branchSlug}
                  onChange={(e) => setBranchSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))}
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm font-mono"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-stone-700">Street Address</label>
              <input
                type="text"
                required
                value={streetAddress}
                onChange={(e) => setStreetAddress(e.target.value)}
                placeholder="100 Feet Road, Indiranagar"
                className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
              />
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-stone-700">City</label>
                <input
                  type="text"
                  required
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="Bengaluru"
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-stone-700">State</label>
                <input
                  type="text"
                  required
                  value={state}
                  onChange={(e) => setState(e.target.value)}
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-stone-700">State Code</label>
                <input
                  type="text"
                  required
                  maxLength={2}
                  minLength={2}
                  value={stateCode}
                  onChange={(e) => setStateCode(e.target.value)}
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm font-mono"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-stone-700">PIN / Postal</label>
                <input
                  type="text"
                  required
                  value={postalCode}
                  onChange={(e) => setPostalCode(e.target.value)}
                  placeholder="560038"
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-stone-700">Branch Phone</label>
                <input inputMode="tel" maxLength={32} pattern="\+?[0-9 \(\)\.\-]{8,32}" title="Enter a valid phone number: 8–15 digits, optional + country code"
                  type="text"
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-stone-700">Branch Email</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
                />
              </div>
            </div>

            <Button variant="primary" type="submit" disabled={loading}>
              {loading ? 'Saving Branch...' : 'Save Branch & Continue'}
              <ArrowRight className="h-4 w-4 ml-1.5" />
            </Button>
          </form>
        )}

        {step === 3 && (
          <form onSubmit={handleCreateRoom} className="space-y-4 max-w-lg">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-stone-700">Shala / Practice Room Name</label>
              <input
                type="text"
                required
                value={roomName}
                onChange={(e) => setRoomName(e.target.value)}
                placeholder="Satsang Hall"
                className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-stone-700">Max Mat Capacity</label>
              <input
                type="number"
                required
                min={1}
                value={roomCapacity}
                onChange={(e) => setRoomCapacity(e.target.value)}
                className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-stone-700">Description (Optional)</label>
              <input
                type="text"
                value={roomDescription}
                onChange={(e) => setRoomDescription(e.target.value)}
                className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
              />
            </div>

            <Button variant="primary" type="submit" disabled={loading}>
              {loading ? 'Adding Room...' : 'Add Room & Continue'}
              <ArrowRight className="h-4 w-4 ml-1.5" />
            </Button>
          </form>
        )}

        {step === 4 && (
          <div className="space-y-4 max-w-lg">
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-4 text-sm text-emerald-950 space-y-2">
              <p className="font-semibold">Almost ready! Seed Foundational Yoga Asanas</p>
              <p className="text-xs text-emerald-800">
                Load classical Sanskrit &amp; English postures (Adho Mukha Svanasana, Trikonasana, Virabhadrasana,
                Bhujangasana, Savasana, and more) so your instructors can immediately build class sequences.
              </p>
            </div>
            {seedMessage && (
              <p className="text-xs font-semibold text-emerald-700">{seedMessage}</p>
            )}
            <div className="flex flex-wrap items-center gap-3">
              <Button variant="primary" onClick={handleSeedAndFinish} disabled={loading}>
                {loading ? 'Seeding Library...' : 'Seed Asanas & Enter Dashboard'}
              </Button>
              <Button
                variant="outline"
                onClick={async () => {
                  await refreshProfile();
                  onComplete();
                }}
                disabled={loading}
              >
                Skip Seeding
              </Button>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
