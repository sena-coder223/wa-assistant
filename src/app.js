import { profiles } from './profiles.js';
import { createMemoryStore } from './store.js';
import { createEngine } from './engine.js';
import { createLlm } from './llm.js';
import { createSender } from './whatsapp.js';
import { createNotifier } from './notify.js';
import { createWebhook } from './webhook.js';
import { digits } from './text.js';

const REQUIRED = [
  'WA_VERIFY_TOKEN',
  'WA_APP_SECRET',
  'WA_ACCESS_TOKEN',
  'WA_PHONE_NUMBER_ID',
  'WA_GRAPH_VERSION',
  'ALLOWED_NUMBERS',
  'LLM_API_KEY',
  'LLM_BASE_URL',
  'LLM_MODEL',
  'BUSINESS_PROFILE',
];

export function loadProfile(name) {
  if (!Object.hasOwn(profiles, name)) throw new Error(`Unknown BUSINESS_PROFILE: ${name}`);
  return profiles[name];
}

export function loadConfig(env) {
  const missing = REQUIRED.filter((key) => !env[key]?.trim());
  if (missing.length) throw new Error(`Missing environment variables: ${missing.join(', ')}`);
  return {
    verifyToken: env.WA_VERIFY_TOKEN,
    appSecret: env.WA_APP_SECRET,
    accessToken: env.WA_ACCESS_TOKEN,
    phoneNumberId: env.WA_PHONE_NUMBER_ID,
    graphVersion: env.WA_GRAPH_VERSION,
    allowed: env.ALLOWED_NUMBERS.split(',').map((n) => (n.trim() === '*' ? '*' : digits(n))).filter(Boolean),
    adminNumber: digits(env.ADMIN_NUMBER) || null,
    llm: { apiKey: env.LLM_API_KEY, baseUrl: env.LLM_BASE_URL, model: env.LLM_MODEL },
    telegram: { token: env.TELEGRAM_BOT_TOKEN, chatId: env.TELEGRAM_CHAT_ID, publicUrl: env.PUBLIC_URL },
    profileName: env.BUSINESS_PROFILE,
  };
}

export function createApp(env) {
  const config = loadConfig(env);
  const profile = loadProfile(config.profileName);
  const useTelegram = Boolean(config.telegram.token && config.telegram.chatId);
  if (!useTelegram && !config.adminNumber) {
    throw new Error('Set ADMIN_NUMBER or both TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID');
  }
  const store = createMemoryStore();
  const engine = createEngine({ profile, store, llm: createLlm(config.llm) });
  const send = createSender(config);
  const notify = useTelegram ? createNotifier(config.telegram) : (text) => send(config.adminNumber, text);
  return createWebhook({ config, profile, store, engine, send, notify });
}
