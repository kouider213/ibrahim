import { existsSync } from 'fs';
import { join } from 'path';

// 06/12 : sur Railway il n'y a AUCUNE police système → « bold 46px sans-serif » ne dessinait rien (photo entourée sans
// « AVANT / MAINTENANT », pastilles rouges vides). On enregistre les polices Noto du dépôt une fois, et on dessine avec « DzSans ».
let done = false;
export async function canvasFont(): Promise<string> {
  if (!done) {
    done = true;
    try {
      const { GlobalFonts } = await import('@napi-rs/canvas');
      const dir = [join(process.cwd(), 'assets/fonts'), join(process.cwd(), 'backend/assets/fonts')].find(d => existsSync(d));
      if (dir) for (const f of ['NotoSans-Bold.ttf', 'NotoSans-Regular.ttf']) {
        const file = join(dir, f);
        if (existsSync(file)) GlobalFonts.registerFromPath(file, 'DzSans');
      }
    } catch { /* pas de canvas : rien */ }
  }
  return 'DzSans, sans-serif';
}
