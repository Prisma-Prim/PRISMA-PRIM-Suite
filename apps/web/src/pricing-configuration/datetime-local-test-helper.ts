const zeroMilliseconds = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})\.000$/u;
const zeroSeconds = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}):00$/u;

export function canonicalDateTimeLocalValue(value: string): string {
  return value.replace(zeroMilliseconds, '$1').replace(zeroSeconds, '$1');
}

export function formatDateTimeLocalValue(
  instant: number,
  timezoneOffsetMinutes: number,
): string {
  const wallTime = new Date(instant - timezoneOffsetMinutes * 60_000);
  wallTime.setUTCMilliseconds(0);
  return canonicalDateTimeLocalValue(wallTime.toISOString().slice(0, -1));
}
