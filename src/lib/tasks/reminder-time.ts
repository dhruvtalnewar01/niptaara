/** Resolve a local wall time in an IANA zone without using the machine's zone. */
export function reminderInstant(date: string, hm: string, zone: string): string {
  if (!/^\d{4}-\d\d-\d\d$/.test(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(hm)) {
    throw new RangeError("Choose a valid date and time.");
  }
  const target = date + "T" + hm + ":00.000Z";
  const wall = Date.parse(target);
  if (!Number.isFinite(wall) || new Date(wall).toISOString() !== target) {
    throw new RangeError("Choose a valid calendar day.");
  }
  const fmt = new Intl.DateTimeFormat("en-GB", {
    timeZone: zone, year:"numeric", month:"2-digit", day:"2-digit",
    hour:"2-digit", minute:"2-digit", hourCycle:"h23"
  });
  function localStamp(epoch: number) {
    const p = Object.fromEntries(fmt.formatToParts(epoch).map(x => [x.type, x.value]));
    return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute);
  }
  // Consider offsets on both sides of a clock change. Prefer the first instance.
  const candidates = [-86400000, 0, 86400000]
    .map(delta => wall - (localStamp(wall + delta) - (wall + delta)))
    .filter(time => localStamp(time) === wall);
  if (!candidates.length) throw new RangeError("That local time does not exist. Choose another time.");
  return new Date(Math.min(...candidates)).toISOString();
}

/** Only prefill. A user must still choose to add the check-in. */
export function reminderDefaults(text: string, today: string, due?: string | null) {
  const week = /\bevery\s+(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/i.exec(text);
  const clock = /\bat\s+([01]?\d|2[0-3])(?::([0-5]\d))?\s*(am|pm)?\b/i.exec(text);
  let time = "09:00";
  if (clock) {
    const h = Number(clock[1]);
    const suffix = clock[3]?.toLowerCase();
    if ((suffix && h <= 12 && h > 0) || (!suffix && clock[2])) {
      const hour = suffix ? h % 12 + (suffix === "pm" ? 12 : 0) : h;
      time = String(hour).padStart(2,"0") + ":" + (clock[2] || "00");
    }
  }
  const date = new Date(today + "T00:00:00Z");
  const target = week ? ["sunday","monday","tuesday","wednesday","thursday","friday","saturday"].indexOf(week[1].toLowerCase()) : -1;
  date.setUTCDate(date.getUTCDate() + (week ? ((target - date.getUTCDay() + 7) % 7 || 7) : 3));
  return { time, date: due || date.toISOString().slice(0,10), weekly: !!week || /\bweekly\b/i.test(text) };
}
