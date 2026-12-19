type Participant = { academyUserId?: string | null; email?: string | null; mobilePhone?: string | null; fullName: string };
type Instructor = { userId: string; displayName: string; user: { email?: string | null; phone?: string | null } };

const normalizedName = (value: string) => value.trim().replace(/\s+/g, ' ').toLocaleLowerCase();
const normalizedEmail = (value?: string | null) => value?.trim().toLocaleLowerCase() || null;
const normalizedPhone = (value?: string | null) => {
  const digits = value?.replace(/\D/g, '') ?? '';
  return digits.length >= 10 ? digits.slice(-10) : null;
};

export function isProgramInstructorParticipant(participant: Participant, instructor: Instructor | null | undefined) {
  if (!instructor) return false;
  if (participant.academyUserId && participant.academyUserId === instructor.userId) return true;
  const email = normalizedEmail(participant.email);
  if (email && email === normalizedEmail(instructor.user.email)) return true;
  const phone = normalizedPhone(participant.mobilePhone);
  if (phone && phone === normalizedPhone(instructor.user.phone)) return true;
  return normalizedName(participant.fullName) === normalizedName(instructor.displayName);
}
