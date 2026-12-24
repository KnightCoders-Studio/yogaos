'use client';
import { leaveOwnerView, readOwnerView, signInStorage } from '../lib/owner-view';
import {useEffect,useState} from 'react';
import {usePathname,useRouter} from 'next/navigation';
import {useAuth} from '../context/auth-context';
import {workspaceRedirect} from '../lib/workspace-policy';
import type {Journey} from '../lib/journey';
export function useAcademyAccess(){const {user,isLoading}=useAuth();const [mobile,setMobile]=useState(false),[pinJourney,setPinJourney]=useState<Journey>('student'),[ready,setReady]=useState(false);useEffect(()=>{const sync=()=>{setMobile(!!signInStorage.getItem('yogaos_student_token'));setPinJourney(signInStorage.getItem('yogaos_academy_journey')==='training'?'training':'student');setReady(true)};sync();window.addEventListener('storage',sync);window.addEventListener('yogaos-student-auth-changed',sync);window.addEventListener('yogaos-journey-changed',sync);return()=>{window.removeEventListener('storage',sync);window.removeEventListener('yogaos-student-auth-changed',sync);window.removeEventListener('yogaos-journey-changed',sync)}},[]);return {ready:ready&&!isLoading,role:(user?.academyJourney||(mobile?pinJourney:null)) as Journey|null,mobile:mobile&&user?.academyJourney!=='careers',user};}
export function AcademyAccess({ children }: { children: React.ReactNode }) {
  const { role, ready, mobile, user } = useAcademyAccess();
  const path = usePathname();
  const router = useRouter();
  const next = typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('next');
  const target = workspaceRedirect(role, path, !!user, mobile, next);
  useEffect(() => {
    if (ready && target && (role || !readOwnerView())) router.replace(target);
  }, [ready, target, role, router]);

  // An owner's view that ran out must not turn into a login page inside that tab.
  if (ready && !role && path !== '/owner-view' && readOwnerView()) {
    return <div className="mx-auto max-w-md space-y-4 py-12 text-center"><p className="text-sm text-stone-600 dark:text-stone-300">This owner view has ended. Open the dashboard again from the Students page.</p><button type="button" onClick={leaveOwnerView} className="cursor-pointer rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800">Back to the student</button></div>;
  }

  // Keep the public login mounted while its session and redirect are being resolved.
  if (path !== '/login' && (!ready || target)) {
    return <p role="status" className="w-full py-8 text-sm text-stone-500">Loading your workspace…</p>;
  }
  return <>{children}</>;
}
