import { randomBytes } from 'crypto';
import { supabase } from '../integrations/supabase.js';
import { kvGetStrict, kvSet, kvDel } from '../integrations/app-store.js';
import { askAi } from './ai.js';
import type { Deps } from './store.js';

const BUCKET = 'agences';
// kvGetStrict : une lecture ratée lève une erreur. Avec kvGet elle passerait pour « agenda vide » et l'écraserait.
export const agencesDeps: Deps = {
  kv: { get: kvGetStrict, set: kvSet, del: kvDel }, ask: askAi,
  async photo(id, data, type) {
    const path = `${id}/${randomBytes(10).toString('hex')}.${type.split('/')[1]}`;
    let { error } = await supabase.storage.from(BUCKET).upload(path, data, { contentType: type, cacheControl: '31536000' });
    if (error) {
      await supabase.storage.createBucket(BUCKET, { public: true }).catch(() => {});
      ({ error } = await supabase.storage.from(BUCKET).upload(path, data, { contentType: type, cacheControl: '31536000' }));
    }
    if (error) throw new Error(`photo agence : ${error.message}`);
    return supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
  },
};
