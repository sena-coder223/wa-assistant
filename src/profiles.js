import klinika from '../profiles/klinika.json' with { type: 'json' };
import butik from '../profiles/butik.json' with { type: 'json' };
import aksesuar from '../profiles/aksesuar.json' with { type: 'json' };
import azeAi from '../profiles/aze-ai.json' with { type: 'json' };

export const profiles = { klinika, butik, aksesuar, 'aze-ai': azeAi };
