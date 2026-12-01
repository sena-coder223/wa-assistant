import { localParts, toMinutes } from './time.js';

export async function buildReport(profile, store, timestamp) {
  const { date } = localParts(timestamp, profile.timezone);
  const onDate = (item) => localParts(item.timestamp, profile.timezone).date === date;
  const events = (await store.listEvents()).filter(onDate);
  const records = (await store.listRecords()).filter(onDate);
  const incoming = events.filter((e) => e.type === 'incoming');
  const handoffs = events.filter((e) => e.type === 'handoff');

  const outsideHours = new Set(
    incoming
      .filter((e) => {
        const local = localParts(e.timestamp, profile.timezone);
        const hours = profile.working_hours?.[local.weekday];
        return !hours || local.minutes < toMinutes(hours[0]) || local.minutes >= toMinutes(hours[1]);
      })
      .map((e) => e.customerId),
  );

  const lines = [
    `${profile.name}: ${date} hesabatı`,
    `Yazan müştəri: ${new Set(incoming.map((e) => e.customerId)).size}`,
    ...(profile.working_hours ? [`İş saatından kənar yazan: ${outsideHours.size}`] : []),
    `Administratora ötürülən: ${handoffs.length}`,
    `Şikayət: ${handoffs.filter((e) => e.reason === 'complaint').length}`,
    `Təcili: ${handoffs.filter((e) => e.reason === 'urgent').length}`,
    profile.type === 'consult'
      ? `Cavabınızı gözləyən sual: ${events.filter((e) => e.type === 'follow_up').length}`
      : `Yeni ${profile.type === 'booking' ? 'qeydiyyat' : 'sifariş'}: ${records.length}`,
  ];
  for (const r of records) {
    const detail =
      r.kind === 'booking'
        ? `${r.name}, ${r.date} ${r.time}`
        : `${r.lines.map((l) => `${l.name} × ${l.qty}`).join(', ')}, ${r.total} AZN`;
    lines.push(`№${r.id} ${detail}, ${r.customer.name}, ${r.customer.phone}`);
  }
  return lines.join('\n');
}
