export function createNotifier({ token, chatId, publicUrl }, fetchImpl = fetch) {
  return async function notify(text) {
    const response = await fetchImpl(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text: [text, publicUrl].filter(Boolean).join('\n') }),
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) throw new Error(`Telegram notification failed: ${response.status}`);
  };
}
