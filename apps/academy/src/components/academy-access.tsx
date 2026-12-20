'use client';
import {useEffect,useState} from 'react';
import {usePathname,useRouter} from 'next/navigation';
import {useAuth} from '../context/auth-context';
import {workspaceRedirect} from '../lib/workspace-policy';
import type {Journey} from '../lib/journey';
export function useAcademyAccess(){const {user,isLoading}=useAuth();const [mobile,setMobile]=useState(false),[ready,setReady]=useState(false);useEffect(()=>{const sync=()=>{setMobile(!!localStorage.getItem('yogaos_student_token'));setReady(true)};sync();window.addEventListener('storage',sync);window.addEventListener('yogaos-student-auth-changed',sync);return()=>{window.removeEventListener('storage',sync);window.removeEventListener('yogaos-student-auth-changed',sync)}},[]);return {ready:ready&&!isLoading,role:(user?.academyJourney||(mobile&&!user?'student':null)) as Journey|null,mobile:mobile&&user?.academyJourney!=='careers',user};}
export function AcademyAccess({children}:{children:React.ReactNode}){const {role,ready,mobile,user}=useAcademyAccess();const path=usePathname(),router=useRouter();const next=typeof window==='undefined'?null:new URLSearchParams(window.location.search).get('next');const target=workspaceRedirect(role,path,!!user,mobile,next);useEffect(()=>{if(ready&&target)router.replace(target)},[ready,target,router]);if(!ready||target)return <p role="status" className="mx-auto max-w-7xl py-8 text-sm text-stone-500">Loading your workspace…</p>;return <>{children}</>}
