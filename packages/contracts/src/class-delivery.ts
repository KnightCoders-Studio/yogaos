import type { DeliveryModeType } from './class.js';

export type ClassAttendanceMode = 'OFFLINE' | 'ONLINE';

export function classAttendanceModes(deliveryMode: DeliveryModeType, membershipMode?: ClassAttendanceMode | null): ClassAttendanceMode[] {
  const modes: ClassAttendanceMode[] = deliveryMode === 'HYBRID' ? ['OFFLINE', 'ONLINE'] : [deliveryMode];
  return membershipMode ? modes.filter(mode => mode === membershipMode) : modes;
}

export const ONLINE_CLASS_ACCESS = {
  maxTokenSeconds: 45,
  presenceIntervalMs: 15000,
};
