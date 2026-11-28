export const SAO_PAULO_TZ = 'America/Sao_Paulo';

/**
 * Compute timezone offset in minutes for an IANA timezone at a given UTC instant.
 * Avoids relying on process TZ so America/Sao_Paulo stays consistent everywhere.
 */
function getTimeZoneOffsetMinutes(date: Date, timeZone = SAO_PAULO_TZ): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(date);

  const map: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }

  const hour = map.hour === '24' ? '00' : map.hour;
  const asUtc = Date.UTC(
    Number(map.year),
    Number(map.month) - 1,
    Number(map.day),
    Number(hour),
    Number(map.minute),
    Number(map.second),
  );
  return Math.round((asUtc - date.getTime()) / 60000);
}

/**
 * Parse a wall-clock date ('YYYY-MM-DD') and time ('HH:mm') in America/Sao_Paulo
 * into a canonical UTC Date + ISO string, plus end time by adding durationMinutes.
 */
export function parseSaoPauloDateTime(
  dateStr: string,
  timeStr: string,
  durationMinutes: number,
): { startsAt: string; endsAt: string; startsAtSpIso: string; endsAtSpIso: string } {
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  const timeMatch = /^(\d{2}):(\d{2})$/.exec(timeStr.trim());
  if (!dateMatch || !timeMatch) {
    throw new Error('Formato de data/hora inválido. Use YYYY-MM-DD e HH:mm.');
  }

  const year = Number(dateMatch[1]);
  const month = Number(dateMatch[2]);
  const day = Number(dateMatch[3]);
  const hour = Number(timeMatch[1]);
  const minute = Number(timeMatch[2]);

  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59) {
    throw new Error('Data ou horário fora dos limites válidos.');
  }

  // Initial UTC guess, adjusted by exact Sao Paulo offset at that instant
  const approxUtc = new Date(Date.UTC(year, month - 1, day, hour, minute, 0, 0));
  const offsetMin = getTimeZoneOffsetMinutes(approxUtc, SAO_PAULO_TZ);
  const startUtc = new Date(approxUtc.getTime() - offsetMin * 60_000);

  // Verify local wall clock didn't drift across an offset transition
  const verifyOffset = getTimeZoneOffsetMinutes(startUtc, SAO_PAULO_TZ);
  const correctedStart =
    verifyOffset !== offsetMin
      ? new Date(approxUtc.getTime() - verifyOffset * 60_000)
      : startUtc;

  const endUtc = new Date(correctedStart.getTime() + durationMinutes * 60_000);

  return {
    startsAt: correctedStart.toISOString(),
    endsAt: endUtc.toISOString(),
    startsAtSpIso: formatIsoWithOffset(correctedStart, SAO_PAULO_TZ),
    endsAtSpIso: formatIsoWithOffset(endUtc, SAO_PAULO_TZ),
  };
}

export function formatIsoWithOffset(date: Date, timeZone = SAO_PAULO_TZ): string {
  const offsetMin = getTimeZoneOffsetMinutes(date, timeZone);
  const shifted = new Date(date.getTime() + offsetMin * 60_000);
  const sign = offsetMin >= 0 ? '+' : '-';
  const abs = Math.abs(offsetMin);
  const hh = String(Math.floor(abs / 60)).padStart(2, '0');
  const mm = String(abs % 60).padStart(2, '0');
  return shifted.toISOString().slice(0, 19) + `${sign}${hh}:${mm}`;
}

export function formatDateTimeBr(isoUtc: string): { date: string; time: string; full: string } {
  const d = new Date(isoUtc);
  const date = new Intl.DateTimeFormat('pt-BR', {
    timeZone: SAO_PAULO_TZ,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(d);
  const time = new Intl.DateTimeFormat('pt-BR', {
    timeZone: SAO_PAULO_TZ,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(d);
  return { date, time, full: `${date} às ${time}` };
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function addDaysIso(isoStart: string, days: number): string {
  const d = new Date(isoStart);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString();
}
