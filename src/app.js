import { profiles } from './profiles.js';
import { createMemoryStore } from './store.js';
import { createEngine } from './engine.js';
import { createLlm } from './llm.js';
import { createSender } from './whatsapp.js';
import { createNotifier } from './notify.js';
import { createWebhook } from './webhook.js';
import { createRedisStore } from './redisStore.js';
import { createYCloudSender } from './ycloud.js';
import { createYCloudWebhook } from './ycloudWebhook.js';
import { digits, internationalNumber } from './text.js';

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

const YCLOUD_REQUIRED = [
  'YCLOUD_API_KEY',
  'YCLOUD_WEBHOOK_SECRET',
  'YCLOUD_PHONE_NUMBER',
  'ALLOWED_NUMBERS',
  'LLM_API_KEY',
  'LLM_BASE_URL',
  'LLM_MODEL',
  'BUSINESS_PROFILE',
];
const DEFAULT_OWNER_MUTE_HOURS = 12;

const numberList = (value = '') =>
  value.split(',').map((n) => (n.trim() === '*' ? '*' : internationalNumber(n))).filter(Boolean);

export function loadYCloudConfig(env) {
  const missing = YCLOUD_REQUIRED.filter((key) => !env[key]?.trim());
  if (missing.length) throw new Error(`Missing environment variables: ${missing.join(', ')}`);
  const muteHours = Number(env.OWNER_MUTE_HOURS || DEFAULT_OWNER_MUTE_HOURS);
  if (!(muteHours > 0)) throw new Error('OWNER_MUTE_HOURS must be a positive number');
  const number = internationalNumber(env.YCLOUD_PHONE_NUMBER);
  const adminNumber = internationalNumber(env.ADMIN_NUMBER) || null;
  return {
    apiKey: env.YCLOUD_API_KEY.trim(),
    webhookSecret: env.YCLOUD_WEBHOOK_SECRET.trim(),
    number,
    allowed: numberList(env.ALLOWED_NUMBERS),
    excluded: [...numberList(env.EXCLUDED_NUMBERS), number],
    adminNumber: adminNumber === number ? null : adminNumber,
    ownerMuteMs: muteHours * 3_600_000,
    llm: { apiKey: env.LLM_API_KEY, baseUrl: env.LLM_BASE_URL, model: env.LLM_MODEL },
    telegram: { token: env.TELEGRAM_BOT_TOKEN, chatId: env.TELEGRAM_CHAT_ID, publicUrl: env.PUBLIC_URL },
    redis: {
      url: env.UPSTASH_REDIS_REST_URL || env.KV_REST_API_URL,
      token: env.UPSTASH_REDIS_REST_TOKEN || env.KV_REST_API_TOKEN,
    },
    profileName: env.BUSINESS_PROFILE,
  };
}

export function createYCloudApp(env, { defer, store } = {}) {
  const config = loadYCloudConfig(env);
  const profile = loadProfile(config.profileName);
  if (!store && !(config.redis.url && config.redis.token)) {
    throw new Error('Set UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN');
  }
  const storage = store ?? createRedisStore(config.redis);
  const engine = createEngine({ profile, store: storage, llm: createLlm(config.llm) });
  const send = createYCloudSender({ apiKey: config.apiKey, number: config.number, store: storage });

  let notify = async () => {};
  if (config.telegram.token && config.telegram.chatId) notify = createNotifier(config.telegram);
  else if (config.adminNumber) notify = (text) => send(config.adminNumber, text);

  return createYCloudWebhook({ config, profile, store: storage, engine, send, notify, defer });
}
