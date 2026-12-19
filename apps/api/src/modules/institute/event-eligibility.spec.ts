import { describe, expect, it } from 'vitest';
import { isProgramInstructorParticipant } from './event-eligibility.js';

const instructor = { userId: 'teacher-account', displayName: 'Anuj Kumar', user: { email: 'teacher@example.com', phone: '+91 90000 00000' } };

describe('event instructor eligibility', () => {
  it('rejects a linked teacher account', () => {
    expect(isProgramInstructorParticipant({ academyUserId: 'teacher-account', fullName: 'A. Kumar' }, instructor)).toBe(true);
  });
  it('rejects the same instructor when student and teacher accounts are separate', () => {
    expect(isProgramInstructorParticipant({ academyUserId: null, fullName: '  ANUJ   KUMAR ', email: 'other@example.com', mobilePhone: '8888888888' }, instructor)).toBe(true);
  });
  it('allows a different participant', () => {
    expect(isProgramInstructorParticipant({ fullName: 'Sachin', email: 'sachin@example.com', mobilePhone: '8888888888' }, instructor)).toBe(false);
  });
});
