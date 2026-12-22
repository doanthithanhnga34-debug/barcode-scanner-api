import { EXPIRATION_POLICY } from '../constants/expiration.constant.js';

export function getCurrentVietnamDate(now = new Date()): string {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: EXPIRATION_POLICY.TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });

  const parts = formatter.formatToParts(now);

  const year = parts.find((part) => part.type === 'year')?.value;

  const month = parts.find((part) => part.type === 'month')?.value;

  const day = parts.find((part) => part.type === 'day')?.value;

  if (!year || !month || !day) {
    throw new Error('Unable to determine Vietnam date');
  }

  return `${year}-${month}-${day}`;
}

export function parseISODate(value: string): number {
  const pattern = /^\d{4}-\d{2}-\d{2}$/;

  if (!pattern.test(value)) {
    throw new Error('Invalid date format. Expected YYYY-MM-DD');
  }

  const date = new Date(`${value}T00:00:00.000Z`);

  if (Number.isNaN(date.getTime())) {
    throw new Error('Invalid date');
  }

  if (date.toISOString().slice(0, 10) !== value) {
    throw new Error('Invalid calendar date');
  }

  return date.getTime();
}

export function calculateRemainingDays(
  expiryDate: string,
  referenceDate: string,
): number {
  const expiryTime = parseISODate(expiryDate);

  const referenceTime = parseISODate(referenceDate);

  return (expiryTime - referenceTime) / EXPIRATION_POLICY.MILLISECONDS_PER_DAY;
}
