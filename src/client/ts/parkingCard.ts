/** Join only populated vehicle fields; tolerate older journal responses. */
export function vehicleDescription(brand: unknown, model: unknown): string {
  return [brand, model].filter((value): value is string => typeof value === 'string')
    .map(value => value.trim()).filter(Boolean).join(' ');
}

/** Pure presentation helpers. Durations are elapsed time, never calendar dates. */
export function roomCategory(room: string): '' | 'room-low' | 'room-high' {
  if (!room.trim()) return '';
  const number = Number(room);
  if (!Number.isFinite(number) || number === 600) return '';
  return number < 600 ? 'room-low' : 'room-high';
}

const ukraineTime = new Intl.DateTimeFormat('uk-UA', {
  timeZone: 'Europe/Kyiv', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false
});
export function formatUkraineTime(iso: string): string {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return '';
  const parts = ukraineTime.formatToParts(date);
  const part = (type: string): string => parts.find(item => item.type === type)?.value ?? '';
  return part('day') + '.' + part('month') + ' ' + part('hour') + ':' + part('minute');
}

export function plannedDeparture(checkIn: string, duration: string): string {
  const match = /^(\d+):([0-5]\d)$/.exec(duration.trim());
  if (!match) return '';
  const minutes = Number(match[1]) * 60 + Number(match[2]);
  const timestamp = Date.parse(checkIn) + minutes * 60000;
  return Number.isSafeInteger(minutes) && Number.isFinite(new Date(timestamp).getTime()) ? new Date(timestamp).toISOString() : '';
}

export function elapsedStay(checkIn: string, checkOut: string, now = Date.now()): { text: string; days: boolean } {
  const elapsed = (checkOut ? Date.parse(checkOut) : now) - Date.parse(checkIn);
  if (!Number.isFinite(elapsed)) return { text: '', days: false };
  const minutes = Math.floor(Math.max(0, elapsed) / 60000);
  if (elapsed <= 24 * 60 * 60000) {
    return { text: String(Math.floor(minutes / 60)).padStart(2, '0') + ':' + String(minutes % 60).padStart(2, '0'), days: false };
  }
  const days = Math.floor(minutes / (24 * 60));
  const last = days % 10;
  const word = days % 100 >= 11 && days % 100 <= 14 ? 'діб' : last === 1 ? 'доба' : last >= 2 && last <= 4 ? 'доби' : 'діб';
  return { text: days + ' ' + word, days: true };
}

/** Completed records freeze overdue time at CheckOut; open records use the current time. */
export function plannedDepartureDisplay(checkIn: string, duration: string, checkOut: string,
  now = Date.now()): { text: string; overdue: boolean; dateTime: string } {
  const plan = plannedDeparture(checkIn, duration);
  if (!plan) return { text: '', overdue: false, dateTime: '' };
  const end = checkOut ? Date.parse(checkOut) : now;
  if (end > Date.parse(plan)) {
    return { text: elapsedStay(plan, checkOut, now).text, overdue: true, dateTime: '' };
  }
  return { text: 'План: ' + formatUkraineTime(plan), overdue: false, dateTime: plan };
}
