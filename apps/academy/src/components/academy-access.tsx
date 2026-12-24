'use client';
import {useEffect,useState} from 'react';
import {usePathname,useRouter} from 'next/navigation';
import {useAuth} from '../context/auth-context';
import {workspaceRedirect} from '../lib/workspace-policy';
import type {Journey} from '../lib/journey';
export function useAcademyAccess(){const {user,isLoading}=useAuth();const [mobile,setMobile]=useState(false),[pinJourney,setPinJourney]=useState<Journey>('student'),[ready,setReady]=useState(false);useEffect(()=>{const sync=()=>{setMobile(!!localStorage.getItem('yogaos_student_token'));setPinJourney(localStorage.getItem('yogaos_academy_journey')==='training'?'training':'student');setReady(true)};sync();window.addEventListener('storage',sync);window.addEventListener('yogaos-student-auth-changed',sync);window.addEventListener('yogaos-journey-changed',sync);return()=>{window.removeEventListener('storage',sync);window.removeEventListener('yogaos-student-auth-changed',sync);window.removeEventListener('yogaos-journey-changed',sync)}},[]);return {ready:ready&&!isLoading,role:(user?.academyJourney||(mobile?pinJourney:null)) as Journey|null,mobile:mobile&&user?.academyJourney!=='careers',user};}
export function AcademyAccess({ children }: { children: React.ReactNode }) {
  const { role, ready, mobile, user } = useAcademyAccess();
  const path = usePathname();
  const router = useRouter();
  const next = typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('next');
  const target = workspaceRedirect(role, path, !!user, mobile, next);
  useEffect(() => {
    if (ready && target) router.replace(target);
  }, [ready, target, router]);

  // Keep the public login mounted while its session and redirect are being resolved.
  if (path !== '/login' && (!ready || target)) {
    return <p role="status" className="w-full py-8 text-sm text-stone-500">Loading your workspace…</p>;
  }
  return <>{children}</>;
}
