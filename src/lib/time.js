// Everything on screen is Cebu time. The database stores timestamptz (absolute
// instants), so conversion only happens at the edges. Asia/Manila has no
// daylight saving, which makes the fixed +08:00 offset safe for input.
const TZ = 'Asia/Manila';
const fmt = (options) => new Intl.DateTimeFormat('en-US', { timeZone: TZ, ...options });

const dayFmt = fmt({ weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
const timeFmt = fmt({ hour: 'numeric', minute: '2-digit', hour12: true });
const monthFmt = fmt({ month: 'short' });
const dayNumberFmt = fmt({ day: 'numeric' });
const weekdayFmt = fmt({ weekday: 'short' });
// en-CA formats as YYYY-MM-DD
const isoDateFmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
const isoTimeFmt = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

export const formatDay = (d) => dayFmt.format(d);
// Newer ICU versions put a narrow no-break space before AM/PM.
export const formatTime = (d) => timeFmt.format(d).replace(/ /g, ' ');
export const formatDateTime = (d) => `${formatDay(d)}, ${formatTime(d)}`;
export const dateParts = (d) => ({
  month: monthFmt.format(d),
  day: dayNumberFmt.format(d),
  weekday: weekdayFmt.format(d),
});
export const manilaDate = (d) => isoDateFmt.format(d);
export const manilaTime = (d) => isoTimeFmt.format(d);
export const fromManila = (date, time) => new Date(`${date}T${time}:00+08:00`);

export function formatRange(start, end) {
  return manilaDate(start) === manilaDate(end)
    ? `${formatTime(start)} to ${formatTime(end)}`
    : `${formatTime(start)} to ${formatDay(end)}, ${formatTime(end)}`;
}

export const addDays = (date, days) => manilaDate(new Date(fromManila(date, '12:00').getTime() + days * 86_400_000));

export function isEventDay(event, now = new Date()) {
  const today = manilaDate(now);
  return today >= manilaDate(event.starts_at) && today <= manilaDate(event.ends_at);
}
