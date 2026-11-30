import { addDays, isRealDate, localParts, toMinutes, weekdayOf } from './time.js';
import { normalizePhone } from './text.js';

const SLOT_STEP = 30;
const MAX_DAYS_AHEAD = 60;
const MAX_QTY = 20;

const findItem = (profile, id) => profile.catalog.find((item) => item.id === id);

export function checkCustomer(profile, customer = {}) {
  const problems = [];
  const clean = {};
  for (const field of profile.customer_fields) {
    const value = String(customer?.[field] ?? '').trim().slice(0, 200);
    if (!value) problems.push(`missing customer field "${field}"`);
    else if (field === 'phone') {
      clean.phone = normalizePhone(value);
      if (!clean.phone) problems.push('phone must be an Azerbaijani number with 9 digits after +994 or 0');
    } else clean[field] = value;
  }
  return { problems, customer: clean };
}

export function checkBooking(profile, booking, existing, now) {
  const service = findItem(profile, booking?.service_id);
  if (!service) return { problems: ['unknown service_id'] };

  const start = toMinutes(booking.time);
  if (!isRealDate(booking.date) || start === null) return { problems: ['date must be YYYY-MM-DD and time HH:MM'] };

  const today = localParts(now, profile.timezone);
  if (booking.date < today.date || (booking.date === today.date && start <= today.minutes)) {
    return { problems: ['requested time is in the past'] };
  }
  if (booking.date > addDays(today.date, MAX_DAYS_AHEAD)) {
    return { problems: [`bookings are accepted up to ${MAX_DAYS_AHEAD} days ahead`] };
  }

  const hours = profile.working_hours[weekdayOf(booking.date)];
  if (!hours) return { problems: ['closed on that day'] };

  const end = start + service.duration_min;
  if (start < toMinutes(hours[0]) || end > toMinutes(hours[1])) {
    return { problems: [`outside working hours ${hours[0]}-${hours[1]}`] };
  }
  if (start % SLOT_STEP !== 0) return { problems: [`start time must be in ${SLOT_STEP} minute steps`] };

  const overlapping = existing.filter((r) => r.date === booking.date && r.start < end && start < r.end);
  if (overlapping.length >= profile.capacity) return { problems: ['that slot is full'] };

  return {
    problems: [],
    record: { serviceId: service.id, name: service.name, date: booking.date, time: booking.time, start, end },
  };
}

export function checkOrder(profile, items, existing) {
  if (!Array.isArray(items) || items.length === 0) return { problems: ['order has no items'] };

  const problems = [];
  const requested = new Map();
  for (const line of items) {
    const item = findItem(profile, line?.id);
    if (!item) {
      problems.push('unknown product id');
      continue;
    }
    if (!Number.isInteger(line.qty) || line.qty < 1 || line.qty > MAX_QTY) {
      problems.push(`quantity for ${item.id} must be between 1 and ${MAX_QTY}`);
      continue;
    }
    const variant = item.variants?.find((v) => v.size === line.size && v.color === line.color);
    if (item.variants && !variant) {
      problems.push(`${item.id}: choose an existing size and color`);
      continue;
    }
    const size = variant?.size ?? null;
    const color = variant?.color ?? null;
    const key = [item.id, size, color].join('|');
    const previous = requested.get(key)?.qty ?? 0;
    requested.set(key, {
      id: item.id,
      name: item.name,
      size,
      color,
      qty: previous + line.qty,
      price: item.price,
      stock: (variant ?? item).stock,
    });
  }

  const lines = [...requested.entries()].map(([key, { stock, ...line }]) => {
    const reserved = existing
      .flatMap((record) => record.lines)
      .filter((r) => [r.id, r.size, r.color].join('|') === key)
      .reduce((sum, r) => sum + r.qty, 0);
    if (line.qty > stock - reserved) problems.push(`${line.id}: only ${Math.max(stock - reserved, 0)} left in stock`);
    return line;
  });
  if (problems.length) return { problems };

  const subtotal = lines.reduce((sum, line) => sum + line.price * line.qty, 0);
  const { delivery } = profile;
  const deliveryFee = !delivery || subtotal >= delivery.free_from ? 0 : delivery.fee;
  return { problems: [], record: { lines, subtotal, deliveryFee, total: subtotal + deliveryFee } };
}

export function unknownPrices(profile, reply) {
  const known = new Set();
  for (const item of profile.catalog) {
    for (const price of [item.price, item.price_from]) if (price !== undefined) known.add(price);
  }
  if (profile.delivery) {
    known.add(profile.delivery.fee);
    known.add(profile.delivery.free_from);
  }
  const amounts = String(reply).matchAll(/(\d+(?:[.,]\d+)?)\s*(?:₼|azn|manat|манат)/giu);
  return [...amounts].map((m) => Number(m[1].replace(',', '.'))).filter((amount) => !known.has(amount));
}
