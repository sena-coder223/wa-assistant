const TEXT = {
  az: {
    confirm: 'Təsdiq edirsiniz? "bəli" və ya "xeyr" yazın.',
    cancelled: 'Ləğv edildi. Başqa nə ilə kömək edə bilərəm?',
    unavailable: 'Təəssüf ki, seçdiyiniz variant artıq mövcud deyil. Başqa variant yazın.',
    booked: (id) => `Qeydiyyat sorğunuz №${id} qəbul edildi. Administrator təsdiq edəcək.`,
    ordered: (id) => `Sifariş sorğunuz №${id} qəbul edildi. Administrator təsdiq edəcək.`,
    summaryTitle: 'Məlumatları yoxlayın:',
    delivery: 'Çatdırılma',
    total: 'Cəmi',
    price: 'Qiymət',
    from: 'başlayaraq',
    fields: { name: 'Ad', phone: 'Telefon', address: 'Ünvan' },
  },
  ru: {
    confirm: 'Подтверждаете? Напишите "да" или "нет".',
    cancelled: 'Отменено. Чем ещё могу помочь?',
    unavailable: 'К сожалению, выбранный вариант уже недоступен. Напишите другой.',
    booked: (id) => `Ваша заявка на запись №${id} принята. Администратор подтвердит её.`,
    ordered: (id) => `Ваша заявка на заказ №${id} принята. Администратор подтвердит её.`,
    summaryTitle: 'Проверьте данные:',
    delivery: 'Доставка',
    total: 'Итого',
    price: 'Цена',
    from: 'от',
    fields: { name: 'Имя', phone: 'Телефон', address: 'Адрес' },
  },
};

export const textFor = (lang) => TEXT[lang] ?? TEXT.az;

export const NON_TEXT_REPLY =
  'Hələlik yalnız yazılı mesajlara cavab verə bilirəm. / Пока я отвечаю только на текстовые сообщения.';

export function summarize(profile, proposal, lang) {
  const t = textFor(lang);
  const { record, customer } = proposal;
  const lines = [t.summaryTitle];

  if (proposal.kind === 'booking') {
    const service = profile.catalog.find((item) => item.id === record.serviceId);
    const price =
      service.price !== undefined
        ? `${service.price} AZN`
        : lang === 'ru' ? `${t.from} ${service.price_from} AZN` : `${service.price_from} AZN-dən ${t.from}`;
    lines.push(`${record.name}`, `${record.date}, ${record.time}`, `${t.price}: ${price}`);
  } else {
    for (const line of record.lines) {
      const variant = [line.size, line.color].filter(Boolean).join(', ');
      lines.push(`${line.name}${variant ? ` (${variant})` : ''} × ${line.qty} = ${line.price * line.qty} AZN`);
    }
    lines.push(`${t.delivery}: ${record.deliveryFee} AZN`, `${t.total}: ${record.total} AZN`);
  }

  for (const [field, value] of Object.entries(customer)) lines.push(`${t.fields[field] ?? field}: ${value}`);
  lines.push('', t.confirm);
  return lines.join('\n');
}
