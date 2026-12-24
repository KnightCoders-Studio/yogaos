import type { DeliveryModeType } from './class.js';

export type ClassAttendanceMode = 'OFFLINE' | 'ONLINE';

export function classAttendanceModes(deliveryMode: DeliveryModeType, membershipMode?: ClassAttendanceMode | null): ClassAttendanceMode[] {
  const modes: ClassAttendanceMode[] = deliveryMode === 'HYBRID' ? ['OFFLINE', 'ONLINE'] : [deliveryMode];
  return membershipMode ? modes.filter(mode => mode === membershipMode) : modes;
}

/** Time someone was connected to the video room of a class, added up over every join. */
export type OnlineClassTime = { joinedAt: string; lastSeenAt: string; seconds: number; joins: number; /** How long the class ran. */ classSeconds: number };

export function classTimeText(seconds: number): string {
  if (seconds < 60) return `${Math.max(0, Math.round(seconds))} sec`;
  const minutes = Math.floor(seconds / 60), hours = Math.floor(minutes / 60);
  return hours ? `${hours} h${minutes % 60 ? ` ${minutes % 60} min` : ''}` : `${minutes} min`;
}

export const ONLINE_CLASS_ACCESS = {
  maxTokenSeconds: 45,
  presenceIntervalMs: 15000,
};
