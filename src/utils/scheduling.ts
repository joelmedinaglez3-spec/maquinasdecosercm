export const NORMAL_TIME_SLOTS = [
  '09:00',
  '10:00',
  '11:00',
  '12:00',
  '13:00',
  '14:00',
  '15:00',
  '16:00',
  '17:00',
  '18:00',
];

export const URGENT_TIME_SLOTS = [
  '10:00',
  '11:00',
  '12:00',
  '13:00',
  '14:00',
  '15:00',
  '16:00',
  '17:00',
];

export function formatLocalDateISO(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getTomorrowDateISO(): string {
  const now = new Date();
  now.setDate(now.getDate() + 1);
  return formatLocalDateISO(now);
}

export function getTodayDateISO(): string {
  return formatLocalDateISO(new Date());
}

export function makeSlotLockId(date: string, timeSlot: string): string {
  return `${date}_${timeSlot.replace(':', '')}`;
}

export function getAvailableSlotsForDate(params: {
  date: string;
  isUrgent: boolean;
  blockedSlots: Array<{ date: string; timeSlot: string }>;
  occupiedSlotIds: Set<string>;
  now?: Date;
}): string[] {
  const { date, isUrgent, blockedSlots, occupiedSlotIds, now = new Date() } = params;
  if (!date) return [];

  const isWholeDayBlocked = blockedSlots.some((b) => b.date === date && b.timeSlot === 'all');
  if (isWholeDayBlocked) return [];

  const todayISO = formatLocalDateISO(now);
  const candidateSlots = isUrgent ? URGENT_TIME_SLOTS : NORMAL_TIME_SLOTS;

  if (isUrgent && date !== todayISO) {
    // Urgent service is specifically for same-day 10:00 a.m. - 5:00 p.m.
    return [];
  }

  return candidateSlots.filter((slot) => {
    const isSlotBlocked = blockedSlots.some((b) => b.date === date && b.timeSlot === slot);
    if (isSlotBlocked) return false;

    const lockId = makeSlotLockId(date, slot);
    if (occupiedSlotIds.has(lockId)) return false;

    const [hourStr, minStr] = slot.split(':');
    const slotDateTime = new Date(`${date}T${hourStr}:${minStr}:00`);

    if (isUrgent) {
      // Must be in the future (at least 30 min buffer) and between 10:00 and 17:00
      return slotDateTime.getTime() > now.getTime() + 15 * 60 * 1000;
    }

    // Normal appointments require at least 24 hours in advance
    return slotDateTime.getTime() >= now.getTime() + 24 * 60 * 60 * 1000;
  });
}

export function generateSecureToken(length = 24): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => chars[b % chars.length]).join('');
}
