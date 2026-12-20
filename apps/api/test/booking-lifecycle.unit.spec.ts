import { describe, it, expect } from 'vitest';
import { BookingStatusEnum } from '@yogaos/contracts';

/**
 * Pure domain state machine validator for booking lifecycle transitions.
 */
function isValidBookingTransition(from: string, to: string): boolean {
  const allowedTransitions: Record<string, string[]> = {
    BOOKED: ['ATTENDED', 'NO_SHOW', 'LATE_CANCEL', 'CANCELLED'],
    ATTENDED: ['BOOKED', 'NO_SHOW', 'LATE_CANCEL'], // Correction paths
    NO_SHOW: ['ATTENDED', 'BOOKED'], // Late arrival correction
    LATE_CANCEL: ['ATTENDED', 'BOOKED'],
    CANCELLED: ['BOOKED'], // Re-activation only
  };

  return allowedTransitions[from]?.includes(to) ?? false;
}

describe('Booking Lifecycle Unit Tests', () => {
  describe('Booking Lifecycle State Transitions', () => {
    it('should validate all supported booking status enum values', () => {
      const statuses = ['BOOKED', 'ATTENDED', 'LATE_CANCEL', 'NO_SHOW', 'CANCELLED'];
      statuses.forEach((s) => {
        expect(BookingStatusEnum.safeParse(s).success).toBe(true);
      });
      expect(BookingStatusEnum.safeParse('UNKNOWN_STATUS').success).toBe(false);
    });

    it('should permit standard booking transitions (BOOKED -> ATTENDED/NO_SHOW/LATE_CANCEL/CANCELLED)', () => {
      expect(isValidBookingTransition('BOOKED', 'ATTENDED')).toBe(true);
      expect(isValidBookingTransition('BOOKED', 'NO_SHOW')).toBe(true);
      expect(isValidBookingTransition('BOOKED', 'LATE_CANCEL')).toBe(true);
      expect(isValidBookingTransition('BOOKED', 'CANCELLED')).toBe(true);
    });

    it('should permit staff corrections (ATTENDED -> BOOKED, NO_SHOW -> ATTENDED)', () => {
      expect(isValidBookingTransition('ATTENDED', 'BOOKED')).toBe(true);
      expect(isValidBookingTransition('NO_SHOW', 'ATTENDED')).toBe(true);
      expect(isValidBookingTransition('LATE_CANCEL', 'BOOKED')).toBe(true);
    });

    it('should reject invalid or nonsensical state transitions', () => {
      expect(isValidBookingTransition('CANCELLED', 'ATTENDED')).toBe(false);
      expect(isValidBookingTransition('CANCELLED', 'NO_SHOW')).toBe(false);
      expect(isValidBookingTransition('UNKNOWN', 'ATTENDED')).toBe(false);
    });
  });
});
