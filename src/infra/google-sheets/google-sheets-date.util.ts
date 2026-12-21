const GOOGLE_SHEETS_EPOCH = Date.UTC(1899, 11, 30);

const MILLISECONDS_PER_DAY = 86_400_000;

export function toGoogleSheetsDateSerial(isoDate: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) {
    throw new Error('Invalid ISO date format');
  }

  const date = new Date(`${isoDate}T00:00:00.000Z`);

  if (
    Number.isNaN(date.getTime()) ||
    date.toISOString().slice(0, 10) !== isoDate
  ) {
    throw new Error('Invalid calendar date');
  }

  return (date.getTime() - GOOGLE_SHEETS_EPOCH) / MILLISECONDS_PER_DAY;
}

export function toGoogleSheetsDateTimeSerial(
  date: Date,
  utcOffsetMinutes = 420,
): number {
  if (Number.isNaN(date.getTime())) {
    throw new Error('Invalid date time');
  }

  const offsetMs = utcOffsetMinutes * 60 * 1000;

  return (
    (date.getTime() + offsetMs - GOOGLE_SHEETS_EPOCH) / MILLISECONDS_PER_DAY
  );
}
