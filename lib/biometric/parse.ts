import { zonedWallClockToUtc } from "@/lib/attendance/zoned-time";

export interface DevicePunch {
  pin: string;
  punchedAt: Date;
  status: string | null;
  verify: string | null;
}

const PIN = /^[A-Za-z0-9._-]{1,32}$/;
const EARLIEST = Date.UTC(2020, 0, 1);
const MAX_AHEAD_MS = 24 * 60 * 60 * 1000;

/**
 * An ADMS "ATTLOG" body: one punch per line — PIN, date, time, status, verify…
 * separated by tabs or spaces. The time is the machine's wall clock, read in
 * `tz`. A line that can't be read is counted, never guessed.
 */
export function parseAttlog(body: string, tz: string, now = new Date()) {
  const punches: DevicePunch[] = [];
  let unreadable = 0;
  for (const line of body.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const [pin = "", day = "", time = "", status, verify] = line.trim().split(/\s+/);
    const punchedAt = readTime(day, time, tz);
    if (!PIN.test(pin) || !punchedAt || punchedAt.getTime() < EARLIEST || punchedAt.getTime() > now.getTime() + MAX_AHEAD_MS) {
      unreadable++;
      continue;
    }
    punches.push({ pin, punchedAt, status: status ?? null, verify: verify ?? null });
  }
  punches.sort((a, b) => a.punchedAt.getTime() - b.punchedAt.getTime());
  return { punches, unreadable };
}

function readTime(day: string, time: string, tz: string): Date | null {
  const m = /^(\d{2}):(\d{2}):(\d{2})$/.exec(time);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !m) return null;
  const [hh, mm, ss] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(`${day}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== day) return null;
  if (hh > 23 || mm > 59 || ss > 59) return null;
  return new Date(zonedWallClockToUtc(day, `${m[1]}:${m[2]}`, tz).getTime() + ss * 1000);
}
