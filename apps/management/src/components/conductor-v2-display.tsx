'use client';
import { useCallback } from 'react';
import { getApiClient } from '@yogaos/api-client';
import { SharedConductorDisplay } from '@yogaos/ui';
import { useAuth } from '../context/auth-context';
export function ConductorV2Display({sessionId, participant=false, embedded=false}:{sessionId:string;participant?:boolean;embedded?:boolean}) {
 const { token, activeTenantId }=useAuth();
 const client=useCallback(()=>{const c=getApiClient(); c.setAuthToken(token!); if(activeTenantId)c.setTenantId(activeTenantId); return c;},[token,activeTenantId]);
 const load=useCallback(()=>client().getConductorV2Session(sessionId,participant),[client,sessionId,participant]);
 if(!token)return null;
 return <SharedConductorDisplay sessionId={sessionId} participant={participant} embedded={embedded} load={load} control={(action,position,delta)=>client().actConductorV2Session(sessionId,action,position,delta)} />;
}
