// 🚗 Rendu du widget CarPlay (Scriptable), téléchargé à chaque rafraîchissement par le petit script collé une fois sur l'iPhone.
// Modifier ici = le widget de Kouider change tout seul (pas de nouveau copier-coller). Pas de ` ni de ${ dans le code.
export const CAR_WIDGET_RENDER = String.raw`// DZARYX · rendu du widget CarPlay v6 « Jarvis HUD + route + scan » (servi par le backend : le script collé dans Scriptable le télécharge à chaque fois)
// Aucun chiffre (Kouider 03/11) : le vrai ciel sur la photo, soleil/lune réels, mode du moment, tout en mots.
const PHOTO_V = 4;
let RED = new Color("#ff2b3a"); const GOLD = new Color("#f7c548"), WHITE = Color.white();
const SOFT = new Color("#ffffff", 0.82), DIM = new Color("#ffffff", 0.5);
const fm = FileManager.local();
const dir = fm.joinPath(fm.documentsDirectory(), "dzaryx");
if (!fm.fileExists(dir)) fm.createDirectory(dir);
const fam = config.widgetFamily || "medium";
const lock = fam === "accessoryRectangular" || fam === "accessoryInline" || fam === "accessoryCircular";
const large = fam === "large" || fam === "extraLarge";
const small = fam === "small";
const shape = small || large ? "square" : "wide";
const D = fm.joinPath(dir, "data.json"), P = fm.joinPath(dir, "car-" + shape + "-v" + PHOTO_V + ".jpg");

async function get(path, img) {
  const r = new Request(API + path);
  r.headers = { Authorization: "Bearer " + TOKEN };
  r.timeoutInterval = 15;
  return img ? await r.loadImage() : await r.loadJSON();
}
let data;
try { data = await get("/api/jarvis/car-widget"); if (data.error) throw new Error(data.error); fm.writeString(D, JSON.stringify(data)); }
catch (e) { data = fm.fileExists(D) ? JSON.parse(fm.readString(D)) : {}; }
data.fx = data.fx || {};
// Couleur selon le moment : rouge Jarvis (journée), or (retour, fête), bleu nuit (veille), vert (Ramadan, repos)
let ACC = "#ff2b3a";
if (data.eid) ACC = "#f7a531";
else if (data.ramadan || data.mode === "repos") ACC = "#21c47b";
else if (data.mode === "retour") ACC = "#f7a531";
else if (data.mode === "nuit") ACC = "#4d7cff";
RED = new Color(ACC);
// Écran verrouillé : texte seul (iOS l'affiche en monochrome)
if (lock) {
  const w = new ListWidget();
  if (fam === "accessoryInline") { const l = w.addText("◆ " + (data.late || data.go || data.prayer || data.fennecs || data.nextTitle || "Dzaryx en ligne")); l.font = Font.semiboldSystemFont(12); }
  else if (fam === "accessoryCircular") { const l = w.addText("D"); l.font = Font.heavySystemFont(26); l.centerAlignText(); }
  else {
    const a = w.addText("◆ DZARYX · " + ((data.modeLabel || "EN LIGNE").split(" · ")[0])); a.font = Font.heavySystemFont(11);
    const b = w.addText(data.late || data.go || data.waiting || data.prayer || data.fennecs || data.tomorrow || ((data.weatherE || "") + " " + (data.weather || ""))); b.font = Font.semiboldSystemFont(13); b.lineLimit = 1;
    const c2 = w.addText((data.nextTitle || "") + (data.nextWhen ? " · " + data.nextWhen : "")); c2.font = Font.systemFont(12); c2.lineLimit = 1;
  }
  w.refreshAfterDate = new Date(Date.now() + 15 * 60e3);
  if (config.runsInWidget) Script.setWidget(w); else await w.presentAccessoryRectangular();
  Script.complete();
  return;
}
let photo = null;
if (!fm.fileExists(P) || Date.now() - fm.modificationDate(P).getTime() > 7 * 864e5) {
  try { photo = await get("/api/jarvis/car-widget/photo?shape=" + shape, true); fm.writeImage(P, photo); } catch (e) {}
}
if (!photo && fm.fileExists(P)) photo = fm.readImage(P);

const FF = (k, n) => ({ k: k, n: n });
const W = small ? 600 : large ? 1200 : 1280, H = large ? 1260 : 600;
// 04/11 net : on dessine à la taille EXACTE en pixels du widget sur cet iPhone (sinon iOS réduit l'image → texte flou).
// Mise en page gardée en unités W×H, tout est multiplié par K au dessin.
const SCR = Device.screenSize(), SW = Math.round(Math.min(SCR.width, SCR.height)), SCALE = Device.screenScale();
const WPT = { 440: [364, 170], 430: [364, 170], 428: [364, 170], 414: [360, 169], 402: [346, 162], 393: [338, 158], 390: [338, 158], 375: [329, 155], 360: [329, 155] };
const wPt = WPT[SW] ? WPT[SW][small ? 1 : 0] : Math.round(SW * (small ? 0.4 : 0.847));
const K = Math.min(1.5, (wPt * SCALE) / W);
const R = (x, y, w, h) => new Rect(x * K, y * K, w * K, h * K);
const Pt = (x, y) => new Point(x * K, y * K);
const c = new DrawContext();
c.size = new Size(Math.round(W * K), Math.round(H * K)); c.respectScreenScale = false; c.opaque = true;
c.setFillColor(new Color("#050505")); c.fillRect(R(0, 0, W, H));
if (photo) c.drawImageInRect(photo, R(0, 0, W, H));

const now = new Date();
let seed = now.getFullYear() * 400 + now.getMonth() * 32 + now.getDate();
function rnd() { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; }
const TXT = [];
function td(s, x, y, w, h, font, color, align) {
  if (!s) return;
  c.setFont(Font[font.k + "SystemFont"](font.n * K)); c.setTextColor(color);
  if (align === "right") c.setTextAlignedRight(); else if (align === "center") c.setTextAlignedCenter(); else c.setTextAlignedLeft();
  c.drawTextInRect(String(s), R(x, y, w, h));
}
// 04/11 : le texte n'est plus dessiné dans l'image (iOS la compresse → flou) mais posé en vrai texte iPhone, toujours net
function t(s, x, y, w, h, font, color, align) { if (s) TXT.push({ s: String(s), x, y, w, h, font, color, align }); }
function dot(x, y, r, color) { c.setFillColor(color); c.fillEllipse(R(x - r, y - r, 2 * r, 2 * r)); }
function arc(cx, cy, r, a0, a1, color, width) {
  const p = new Path(), n = Math.max(6, Math.round(Math.abs(a1 - a0) / 4));
  for (let i = 0; i <= n; i++) {
    const a = (a0 + (a1 - a0) * i / n) * Math.PI / 180, pt = Pt(cx + r * Math.cos(a), cy + r * Math.sin(a));
    if (i) p.addLine(pt); else p.move(pt);
  }
  c.addPath(p); c.setStrokeColor(color); c.setLineWidth((width) * K); c.strokePath();
}
// Bandes de couleur (DrawContext n'a pas de dégradé) : du haut vers le bas, opacité décroissante
function veil(hex, maxA, from, to) {
  const n = 28, h = (to - from) / n;
  for (let i = 0; i < n; i++) { c.setFillColor(new Color(hex, maxA * (1 - i / n))); c.fillRect(R(0, from + i * h, W, h + 1)); }
}

// ── 1. Le vrai ciel sur la photo ──
const ph = data.phase || "jour";
if (ph === "nuit") { c.setFillColor(new Color("#030a26", 0.38)); c.fillRect(R(0, 0, W, H)); veil("#050f3a", 0.55, 0, H * 0.6); }
else if (ph === "aube") { veil("#ff8a5c", 0.42, 0, H * 0.55); veil("#7a4cff", 0.18, 0, H * 0.25); }
else if (ph === "couchant") { veil("#ff4d1f", 0.40, 0, H * 0.6); veil("#f7c548", 0.16, H * 0.2, H * 0.55); }
if (data.eid) { veil("#f7c548", 0.30, 0, H * 0.5); for (let i = 0; i < 40; i++) dot(rnd() * W, rnd() * H * 0.5, 1 + rnd() * 2.5, new Color("#ffe9a8", 0.5 + rnd() * 0.5)); }
if (data.fx.rain || data.fx.storm) { c.setFillColor(new Color("#0b1020", 0.22)); c.fillRect(R(0, 0, W, H)); }
if (ph === "nuit" && !data.fx.rain && !data.fx.fog) {
  for (let i = 0; i < (small ? 40 : 90); i++) { const x = rnd() * W, y = rnd() * H * 0.45, r = rnd() < 0.12 ? 2.6 : 1.3; dot(x, y, r, new Color("#ffffff", 0.35 + rnd() * 0.55)); }
}
if (data.fx.fog) { for (let i = 0; i < 5; i++) { c.setFillColor(new Color("#d8dde6", 0.10)); c.fillRect(R(0, H * (0.2 + i * 0.13), W, 70)); } }
if (data.fx.rain || data.fx.storm) {
  for (let i = 0; i < (small ? 70 : 150); i++) {
    const x = rnd() * (W + 120), y = rnd() * H, l = 22 + rnd() * 26, p = new Path();
    p.move(Pt(x, y)); p.addLine(Pt(x - l * 0.35, y + l));
    c.addPath(p); c.setStrokeColor(new Color("#cfe3ff", 0.18 + rnd() * 0.2)); c.setLineWidth((1.6) * K); c.strokePath();
  }
}
if (data.fx.snow) { for (let i = 0; i < (small ? 50 : 110); i++) dot(rnd() * W, rnd() * H, 1.5 + rnd() * 3, new Color("#ffffff", 0.5 + rnd() * 0.4)); }

// ── 2. Arc du soleil / de la lune (position réelle) ──
function sky(cx, cy, r) {
  for (let a = 180; a <= 360; a += 6) { const rad = a * Math.PI / 180; dot(cx + r * Math.cos(rad), cy + r * Math.sin(rad), 2.2, new Color("#ffffff", 0.5)); }
  const pos = data.sunPos != null ? data.sunPos : data.moonPos;
  if (pos == null) return;
  const rad = (180 + 180 * Math.min(1, Math.max(0, pos))) * Math.PI / 180, x = cx + r * Math.cos(rad), y = cy + r * Math.sin(rad);
  if (data.sunPos != null) {
    for (let k = 5; k >= 1; k--) dot(x, y, 10 + k * 9, new Color(ph === "couchant" || ph === "aube" ? "#ff7a2f" : "#f7c548", 0.07));
    dot(x, y, 15, GOLD); dot(x, y, 9, new Color("#fff4c8"));
  } else {
    for (let k = 4; k >= 1; k--) dot(x, y, 8 + k * 8, new Color("#cfd8ff", 0.06));
    dot(x, y, 15, new Color("#f2f4ff")); dot(x + 7, y - 4, 13, new Color("#0a1440", 0.92));
  }
}

// ── 3. HUD Jarvis autour du logo : les anneaux tournent à chaque rafraîchissement ──
function hud(x, y, s) {
  const cx = x + s / 2, cy = y + s / 2, rot = (now.getHours() * 60 + now.getMinutes()) * 6 % 360;
  const p = new Path();
  for (let i = 0; i < 6; i++) {
    const a = Math.PI / 3 * i - Math.PI / 2, px = cx + s * 0.45 * Math.cos(a), py = cy + s * 0.45 * Math.sin(a);
    if (i) p.addLine(Pt(px, py)); else p.move(Pt(px, py));
  }
  p.closeSubpath();
  c.addPath(p); c.setFillColor(new Color("#000000", 0.35)); c.fillPath();
  c.addPath(p); c.setStrokeColor(new Color(ACC, 0.3)); c.setLineWidth((s * 0.2) * K); c.strokePath();
  c.addPath(p); c.setStrokeColor(RED); c.setLineWidth((s * 0.075) * K); c.strokePath();
  td("D", x, y + s * 0.2, s, s * 0.62, FF("heavy", s * 0.48), GOLD, "center");
  arc(cx, cy, s * 0.66, rot, rot + 95, RED, 3);
  arc(cx, cy, s * 0.66, rot + 150, rot + 205, new Color(ACC, 0.5), 3);
  arc(cx, cy, s * 0.78, -rot * 1.5, -rot * 1.5 + 60, GOLD, 2);
  arc(cx, cy, s * 0.78, -rot * 1.5 + 180, -rot * 1.5 + 215, new Color("#f7c548", 0.5), 2);
  for (let k = 0; k < 12; k++) { const a = (k * 30 + rot / 4) * Math.PI / 180; dot(cx + s * 0.88 * Math.cos(a), cy + s * 0.88 * Math.sin(a), k % 3 ? 1.2 : 2.4, new Color("#ffffff", k % 3 ? 0.35 : 0.8)); }
}
function bar(x, y, w) {
  c.setFillColor(new Color(ACC, 0.25)); c.fillRect(R(x - 3, y - 3, w + 6, 12));
  c.setFillColor(RED); c.fillRect(R(x, y, w, 6));
}
// Ligne de scan en bas : le point avance avec la journée (aucun chiffre)
function scan(y) {
  c.setFillColor(new Color("#ffffff", 0.14)); c.fillRect(R(0, y, W, 2));
  const k = (now.getHours() * 60 + now.getMinutes()) / 1440, x = W * k;
  c.setFillColor(new Color(ACC, 0.7)); c.fillRect(R(0, y, x, 2));
  for (let i = 4; i >= 1; i--) dot(x, y + 1, 3 + i * 4, new Color("#f7c548", 0.08));
  dot(x, y + 1, 5, GOLD);
}

// ── 04/11 « encore plus futuriste » : cadre de visée HUD aux 4 coins, lignes de balayage, graduations ──
function scifi() {
  for (let y = 0; y < H; y += 6) { c.setFillColor(new Color("#000000", 0.05)); c.fillRect(R(0, y, W, 2)); }
  const m = 14, L = small ? 34 : 52, th = 3;
  c.setFillColor(new Color(ACC, 0.85));
  [[m, m, 1, 1], [W - m, m, -1, 1], [m, H - m - 12, 1, -1], [W - m, H - m - 12, -1, -1]].forEach(([x, y, dx, dy]) => {
    c.fillRect(R(dx > 0 ? x : x - L, dy > 0 ? y : y - th, L, th));
    c.fillRect(R(dx > 0 ? x : x - th, dy > 0 ? y : y - L, th, L));
  });
  if (!small) for (let k = 0; k < 24; k++) { const x = W * 0.42 + k * 16; c.setFillColor(new Color("#ffffff", k % 4 ? 0.18 : 0.45)); c.fillRect(R(x, 22, 2, k % 4 ? 8 : 16)); }
}
scifi();
// Ligne d'état « scan » en mots (✓ / ⚠), jamais de chiffre
const chargedRoad = /charg|Un peu/.test(data.road || "");
const scanLine = "◆ SCAN · MÉTÉO " + (data.alert ? "⚠" : "✓") + " · ROUTE " + (chargedRoad ? "⚠" : "✓") + " · AGENDA " + (data.late || /^Partez/.test(data.go || "") ? "⚠" : "✓") + " · CLIENTS " + (data.waiting ? "⚠" : "✓");

const rainTwice = data.alert && /Pluie/.test(data.alert) && /pluie/i.test(data.weather || "");
const alertOn = data.alert && !rainTwice;
const info = alertOn ? data.alert : data.late ? "⏰ " + data.late : data.go ? "🧭 " + data.go : data.fennecs ? "🇩🇿 " + data.fennecs : data.prayer ? (/Iftar|Shour/.test(data.prayer) ? "🌙 " : "🕌 ") + data.prayer : data.tomorrow ? "🌅 " + data.tomorrow : "";
const infoColor = alertOn || data.late || /^Partez/.test(data.go || "") ? new Color("#ff2b3a") : GOLD;
const busyRoad = !!(data.late || data.go);
const line2 = busyRoad ? (data.road ? "🛣️ " + data.road : data.waiting ? "💬 " + data.waiting : "") : data.waiting ? "💬 " + data.waiting : data.road ? "🛣️ " + data.road : "";
const extra = [line2, data.road && line2.indexOf(data.road) < 0 ? "🛣️ " + data.road : "", data.waiting && line2.indexOf(data.waiting) < 0 ? "💬 " + data.waiting : "", data.fennecs && info.indexOf(data.fennecs) < 0 ? "🇩🇿 " + data.fennecs : "", data.prayer && info.indexOf(data.prayer) < 0 ? "🕌 " + data.prayer : "", data.tomorrow && info.indexOf(data.tomorrow) < 0 ? "🌅 " + data.tomorrow : ""].filter(Boolean);
const weather = ((data.weatherE || "") + "  " + (data.weather || "")).trim();
const jarvis = data.jarvis ? "« " + data.jarvis + " »" : "";

if (small) {
  // Petit format : voile sombre sous le texte (la photo carrée est chargée partout)
  const n = 30;
  for (let i = 0; i < n; i++) { c.setFillColor(new Color("#000000", 0.8 * i / n)); c.fillRect(R(0, H * 0.25 + i * H * 0.75 / n, W, H * 0.75 / n + 1)); }
  c.setFillColor(new Color("#000000", 0.35)); c.fillRect(R(0, 0, W, 120));
  sky(W - 150, 190, 110);
  hud(30, 30, 64);
  t(data.modeLabel ? data.modeLabel.split(" · ")[0] : "DZARYX", 112, 50, 330, 30, FF("heavy", 22), GOLD);
  t(data.greeting || "Bonjour, Monsieur.", 34, 214, W - 68, 56, FF("heavy", 40), WHITE);
  t(weather, 34, 268, W - 68, 36, FF("medium", 26), SOFT);
  t(info, 34, 304, W - 68, 34, FF("bold", 24), infoColor);
  t(line2, 34, 334, W - 68, 28, FF("semibold", 20), SOFT);
  bar(34, 362, 74);
  t(data.nextTitle, 34, 382, W - 68, 46, FF("bold", 34), WHITE);
  t(data.nextWhen, 34, 428, W - 68, 36, FF("semibold", 27), GOLD);
  t(jarvis, 34, 476, W - 68, 92, FF("italic", 24), SOFT);
  scan(H - 10);
} else if (large) {
  // Grand format : photo en haut, tableau de bord Jarvis en bas
  const n = 34;
  for (let i = 0; i < n; i++) { c.setFillColor(new Color("#000000", 0.92 * i / n)); c.fillRect(R(0, H * 0.32 + i * H * 0.4 / n, W, H * 0.4 / n + 1)); }
  c.setFillColor(new Color("#000000", 0.92)); c.fillRect(R(0, H * 0.72, W, H * 0.28));
  c.setFillColor(new Color("#000000", 0.35)); c.fillRect(R(0, 0, W, 150));
  sky(W - 230, 330, 180);
  hud(44, 40, 84);
  t("DZARYX", 156, 44, 500, 50, FF("heavy", 44), WHITE);
  t(data.modeLabel || "JARVIS · EN LIGNE", 158, 96, 900, 30, FF("semibold", 23), GOLD);
  t(data.greeting || "Bonjour, Monsieur.", 50, 520, W - 100, 80, FF("heavy", 64), WHITE);
  t(weather, 52, 600, W - 100, 46, FF("medium", 36), SOFT);
  t(info, 52, 650, W - 100, 42, FF("bold", 30), infoColor);
  extra.slice(0, 3).forEach((e, i) => t(e, 52, 696 + i * 36, W - 100, 34, FF("semibold", 26), SOFT));
  bar(52, 806, 120);
  t(data.nextLabel || "PROCHAIN · FIK", 52, 828, 500, 32, FF("heavy", 24), GOLD);
  t(data.nextTitle, 52, 860, W - 100, 56, FF("bold", 46), WHITE);
  t(data.nextWhen, 52, 916, W - 100, 44, FF("semibold", 34), GOLD);
  c.setFillColor(new Color("#ffffff", 0.12)); c.fillRect(R(52, 990, W - 104, 2));
  t(jarvis, 52, 1012, W - 104, 150, FF("italic", 34), SOFT);
  t(scanLine, 52, 1180, W - 104, 34, FF("semibold", 22), new Color(ACC, 0.95));
  scan(H - 12);
} else {
  // 03/12 lisibilité : voile sombre de gauche à droite derrière le texte (la photo restait trop claire sous les lignes)
  const nv = 32;
  for (let i = 0; i < nv; i++) { c.setFillColor(new Color("#000000", 0.62 * (1 - i / nv))); c.fillRect(R(i * W * 0.7 / nv, 0, W * 0.7 / nv + 1, H)); }
  sky(W - 250, 270, 190);
  hud(46, 40, 76);
  t("DZARYX", 150, 46, 420, 46, FF("heavy", 40), WHITE);
  t(data.modeLabel || "JARVIS · EN LIGNE", 152, 94, 640, 28, FF("semibold", 20), GOLD);
  t(data.greeting || "Bonjour, Monsieur.", 46, 150, 760, 70, FF("heavy", 56), WHITE);
  t(weather, 48, 220, 700, 42, FF("medium", 32), SOFT);
  t(info, 48, 258, 760, 34, FF("bold", 26), infoColor);
  t(line2, 48, 291, 760, 32, FF("semibold", 23), SOFT);
  bar(48, 330, 110);
  t(data.nextLabel || "PROCHAIN · FIK", 48, 346, 400, 30, FF("heavy", 22), GOLD);
  t(data.nextTitle, 48, 374, 640, 52, FF("bold", 40), WHITE);
  t(data.nextWhen, 48, 424, 640, 40, FF("semibold", 30), GOLD);
  t(jarvis, 48, 474, 760, 72, FF("italic", 27), SOFT);
  t(scanLine, 48, 550, 900, 26, FF("semibold", 18), new Color(ACC, 0.95));
  scan(H - 10);
}

const w = new ListWidget();
w.setPadding(0, 0, 0, 0);
w.backgroundImage = c.getImage();
// Texte natif aux mêmes places que l'ancien dessin (unités W×H → points du widget)
const PS = wPt / W;
const RTL = data.rtl === true || /^(ar|he|fa|ur)/i.test(String(Device.language ? Device.language() : ""));
const col = w.addStack(); col.layoutVertically(); col.topAlignContent();
let cur = 0;
TXT.sort((a, b) => a.y - b.y).forEach(it => {
  const gap = it.y - cur;
  if (gap > 0) col.addSpacer(gap * PS);
  cur = Math.max(cur, it.y) + it.h;
  // Scriptable en arabe → iOS inverse les rangées (1er enfant à droite) : on ajoute les éléments dans l'ordre inverse
  const row = col.addStack(); row.layoutHorizontally();
  const lead = () => { if (it.x > 0) row.addSpacer(it.x * PS); };
  if (RTL) row.addSpacer(); else lead();
  const bx = row.addStack(); bx.size = new Size(it.w * PS, it.h * PS); bx.topAlignContent(); bx.layoutHorizontally();
  const flexIn = () => { if (it.align !== "right") bx.addSpacer(); };
  const flexOut = () => { if (it.align === "right" || it.align === "center") bx.addSpacer(); };
  if (RTL) flexIn(); else flexOut();
  const tx = bx.addText(it.s);
  tx.font = Font[it.font.k + "SystemFont"](it.font.n * PS); tx.textColor = it.color;
  tx.lineLimit = Math.max(1, Math.floor(it.h / (it.font.n * 1.18)));
  tx.minimumScaleFactor = 0.7;
  tx.shadowColor = new Color("#000000", 0.55); tx.shadowRadius = 2; tx.shadowOffset = new Point(0, 1);
  if (RTL) { if (it.align === "center") tx.centerAlignText(); else if (it.align === "right") tx.leftAlignText(); else tx.rightAlignText(); }
  if (RTL) flexOut(); else flexIn();
  if (RTL) lead(); else row.addSpacer();
});
w.addSpacer();
w.url = "shortcuts://run-shortcut?name=Jarvis";
w.refreshAfterDate = new Date(Date.now() + 15 * 60e3);
if (config.runsInWidget) Script.setWidget(w);
else if (small) await w.presentSmall(); else if (large) await w.presentLarge(); else await w.presentMedium();
Script.complete();
`;
