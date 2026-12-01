const FOLD = { ə: 'e', ı: 'i', ö: 'o', ü: 'u', ğ: 'g', ş: 's', ç: 'c' };

export function fold(value) {
  return String(value ?? '')
    .replaceAll('İ', 'i')
    .toLowerCase()
    .replace(/[əıöüğşç]/g, (c) => FOLD[c]);
}

export const digits = (value) => String(value ?? '').replace(/\D/g, '');

export const mask = (number) => `***${digits(number).slice(-4)}`;

export function internationalNumber(value) {
  const number = digits(value);
  return /^0\d{9}$/.test(number) ? `994${number.slice(1)}` : number;
}

export function normalizePhone(value) {
  const compact = String(value ?? '').replace(/[\s()-]/g, '');
  const match = compact.match(/^(?:\+?994|0)(\d{9})$/);
  return match ? `+994${match[1]}` : null;
}

const YES = new Set(['beli', 'he', 'tesdiq', 'tesdiq edirem', 'ok', 'okay', 'yes', 'да', 'подтверждаю']);
const NO = new Set(['xeyr', 'yox', 'imtina', 'legv', 'legv et', 'no', 'нет', 'отмена']);

export function confirmationIntent(text) {
  const normalized = fold(text).replace(/[^\p{L}\s]/gu, '').replace(/\s+/g, ' ').trim();
  if (YES.has(normalized)) return 'yes';
  if (NO.has(normalized)) return 'no';
  return null;
}

export function isUrgent(profile, text) {
  const folded = fold(text);
  return (profile.urgent_patterns ?? []).some((parts) => parts.every((part) => folded.includes(fold(part))));
}
