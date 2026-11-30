import { createInterface } from 'node:readline';
import { loadProfile } from '../src/app.js';
import { createEngine } from '../src/engine.js';
import { createLlm } from '../src/llm.js';
import { createMemoryStore } from '../src/store.js';
import { buildReport } from '../src/report.js';

const { LLM_API_KEY: apiKey, LLM_BASE_URL: baseUrl, LLM_MODEL: model, BUSINESS_PROFILE = 'klinika' } = process.env;
if (!apiKey || !baseUrl || !model) throw new Error('Set LLM_API_KEY, LLM_BASE_URL and LLM_MODEL in .env');

const profile = loadProfile(BUSINESS_PROFILE);
const store = createMemoryStore();
const engine = createEngine({ profile, store, llm: createLlm({ apiKey, baseUrl, model }) });

console.log(`${profile.name}. Əmrlər: /hesabat, /davam, /cix`);
const lines = createInterface({ input: process.stdin, output: process.stdout, prompt: '> ' });
lines.prompt();
for await (const line of lines) {
  const text = line.trim();
  if (text === '/cix') break;
  if (text === '/hesabat') console.log(await buildReport(profile, store, Date.now()));
  else if (text === '/davam') await engine.resume('terminal');
  else if (text) {
    const { reply, handoff } = await engine.handle('terminal', text);
    console.log(reply ?? '(bot susur: söhbət administratora ötürülüb)');
    if (handoff) console.log(`[ötürülmə: ${handoff}]`);
  }
  lines.prompt();
}
lines.close();
