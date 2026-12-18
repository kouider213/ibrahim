// 🚗 Rendu du widget CarPlay (Scriptable), téléchargé à chaque rafraîchissement par le petit script collé une fois sur l'iPhone.
// Modifier ici = le widget de Kouider change tout seul (pas de nouveau copier-coller). Pas de ` ni de ${ dans le code.
export const CAR_WIDGET_RENDER = String.raw`// DZARYX · rendu du widget CarPlay v7 « un seul grand message, lisible en conduisant » (servi par le backend : le script collé dans Scriptable le télécharge à chaque fois)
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
const rainTwice = data.alert && /Pluie/.test(data.alert) && /pluie/i.test(data.weather || "");
const alertOn = data.alert && !rainTwice;
const weather = ((data.weatherE || "") + "  " + (data.weather || "")).trim();
const jarvis = data.jarvis ? "« " + data.jarvis + " »" : "";

// 18/12 : au volant on lit UNE chose. Le plus important en très grand, une précision dessous, la suite en bas.
const cut = s => String(s || "").split(" · ");
function headline() {
  const road = data.road || "", go = cut(data.go), hot = "#ff4b57";
  if (data.late) return { big: "Retard probable", sub: "Dites-le-moi, je préviens", col: hot, src: "late" };
  if (/^Partez/.test(data.go || "")) return { big: "Partez maintenant", sub: road || (go[1] ? "Vers " + go[1] : ""), col: hot, src: "go" };
  if (alertOn) return { big: data.alert.replace(/^[^A-Za-zÀ-ÿ]+/, ""), sub: /verglas/i.test(data.alert) ? "Douceur sur les freins" : "Gardez vos distances", col: hot, src: "alert" };
  if (/^Départ|^Séance|^Cap/.test(data.go || "")) return { big: go[0], sub: road || (go[1] ? "Vers " + go[1] : ""), col: "#f7c548", src: "go" };
  if (/charg/.test(road)) return { big: "Trafic chargé", sub: cut(road)[0].replace(/^Trafic chargé\s*/, "").replace(/^v/, "V"), col: "#f7a531", src: "road" };
  if (data.waiting) return { big: data.waiting.replace(" votre réponse", ""), sub: "Touchez, et répondez à la voix", col: "#f7c548", src: "waiting" };
  if (data.prayer) return { big: data.prayer, sub: road || weather, col: "#21c47b", src: "prayer" };
  if (data.fennecs) return { big: data.fennecs, sub: road || "", col: "#21c47b", src: "fennecs" };
  return { big: (data.greeting || "Bonjour, Monsieur.").replace(/,? ?Monsieur\.?$/, ""), sub: road || data.jarvis || "", col: ACC, src: "greeting" };
}
const HL = headline();
// Ce qui reste, sans répéter le grand message
const rest = [HL.src !== "waiting" && data.waiting ? "💬 " + data.waiting : "", HL.sub !== data.road && HL.src !== "road" && data.road ? "🛣️ " + data.road : "", HL.src !== "prayer" && data.prayer ? "🕌 " + data.prayer : "", HL.src !== "fennecs" && data.fennecs ? "🇩🇿 " + data.fennecs : "", data.tomorrow ? "🌅 " + data.tomorrow : ""].filter(Boolean);
const nextTag = ("Ensuite" + (data.nextWhen ? " · " + data.nextWhen : "")).toUpperCase();
// Nombre de lignes du grand message : la précision se pose juste dessous
const linesOf = (s, n, w) => Math.min(2, Math.max(1, Math.ceil(String(s).length * n * 0.52 / w)));
function shade(x0, x1, a) { const n = 36; for (let i = 0; i < n; i++) { c.setFillColor(new Color("#000000", a * (1 - i / n))); c.fillRect(R(x0 + i * (x1 - x0) / n, 0, (x1 - x0) / n + 1, H)); } }
function fade(y0, a) { const n = 36; for (let i = 0; i < n; i++) { c.setFillColor(new Color("#000000", a * i / n)); c.fillRect(R(0, y0 + i * (H - y0) / n, W, (H - y0) / n + 1)); } }
function round(x, y, w, h, col) { const p = new Path(); p.addRoundedRect(R(x, y, w, h), h * K / 2, h * K / 2); c.addPath(p); c.setFillColor(col); c.fillPath(); }
// Ruban de la journée : sport vert, travail bleu, rendez-vous or, point blanc = maintenant. Des formes, jamais d'heure ni de nom.
const DAYC = { sport: "#34d27b", work: "#7f9bd1", rdv: "#f7c548" };
function ribbon(x, y, w, h) {
  const B = data.day && data.day.blocks; if (!B) { scan(H - 10); return; }
  const X = m => x + Math.max(0, Math.min(1, (m - 300) / 1140)) * w, M = s => { const p = String(s).split(":"); return Number(p[0]) * 60 + Number(p[1] || 0); };
  const nm = now.getHours() * 60 + now.getMinutes();
  round(x, y, w, h, new Color("#ffffff", 0.18));
  B.forEach(b => { const s = X(M(b.s)), e = X(M(b.e)); round(s, y, Math.max(h, e - s), h, new Color(DAYC[b.kind] || "#f7c548", M(b.e) <= nm ? 0.35 : 0.95)); });
  if (nm >= 300) { const cx = X(nm), cy = y + h / 2; for (let i = 4; i >= 1; i--) dot(cx, cy, h * 0.6 + i * 5, new Color("#ffffff", 0.07)); dot(cx, cy, h * 0.85, new Color("#ffffff")); dot(cx, cy, h * 0.45, new Color(HL.col)); }
}
const HC = new Color(HL.col), SC = HL.src === "greeting" ? SOFT : HC;   // au calme : précision en blanc, le rouge se lisait mal sur la voiture

if (small) {
  c.setFillColor(new Color("#000000", 0.42)); c.fillRect(R(0, 0, W, H)); fade(H * 0.1, 0.85);
  sky(W - 140, 170, 96);
  hud(34, 34, 60);
  t(weather, 34, 124, 400, 40, FF("semibold", 30), SOFT);
  const n = linesOf(HL.big, 68, W - 68), y = 178;
  c.setFillColor(HC); c.fillRect(R(0, y + 8, 10, n * 80 - 8));
  t(HL.big, 34, y, W - 60, n * 82, FF("heavy", 68), WHITE);
  t(HL.sub, 34, y + n * 82 + 4, W - 60, n > 1 ? 46 : 88, FF("semibold", 36), SC);
  t(nextTag, 34, 428, W - 60, 34, FF("heavy", 25), GOLD);
  t(data.nextTitle, 34, 462, W - 60, 56, FF("bold", 42), WHITE);
  ribbon(34, 546, W - 68, 18);
} else if (large) {
  fade(H * 0.22, 1.0); c.setFillColor(new Color("#000000", 0.35)); c.fillRect(R(0, 0, W, 150));
  sky(W - 230, 320, 180);
  hud(44, 40, 84);
  t(cut(data.modeLabel)[0] || "JARVIS", 160, 46, 800, 44, FF("heavy", 36), WHITE);
  t(weather, 160, 92, 800, 42, FF("semibold", 32), GOLD);
  const n = linesOf(HL.big, 108, W - 100), y = 470;
  c.setFillColor(HC); c.fillRect(R(0, y + 12, 16, n * 128 - 16));
  t(HL.big, 52, y, W - 90, n * 130, FF("heavy", 108), WHITE);
  t(HL.sub, 52, y + n * 130 + 6, W - 90, 66, FF("semibold", 52), SC);
  rest.slice(0, n > 1 ? 1 : 2).forEach((e, i) => t(e, 52, y + n * 130 + 84 + i * 52, W - 90, 48, FF("medium", 38), SOFT));
  t(nextTag, 52, 908, W - 100, 42, FF("heavy", 32), GOLD);
  t(data.nextTitle, 52, 950, W - 100, 76, FF("bold", 60), WHITE);
  if (HL.sub !== data.jarvis) t(jarvis, 52, 1046, W - 100, 92, FF("italic", 36), SOFT);
  ribbon(52, 1184, W - 104, 26);
} else {
  shade(0, W * 0.85, 0.88); fade(H * 0.62, 0.6);
  sky(W - 230, 260, 170);
  hud(48, 36, 72);
  t(cut(data.modeLabel)[0] || "JARVIS", 152, 40, 620, 38, FF("heavy", 30), WHITE);
  t(weather, 152, 78, 620, 36, FF("semibold", 28), GOLD);
  const n = linesOf(HL.big, 88, 860), y = n > 1 ? 136 : 160;
  c.setFillColor(HC); c.fillRect(R(0, y + 10, 14, n * 104 - 12));
  t(HL.big, 48, y, 880, n * 106, FF("heavy", 88), WHITE);
  t(HL.sub, 48, y + n * 106 + 2, 880, n > 1 ? 54 : 56, FF("semibold", 42), SC);
  if (n === 1 && rest[0]) t(rest[0], 48, 336, 880, 44, FF("medium", 34), SOFT);
  t(nextTag, 48, 414, 1100, 38, FF("heavy", 28), GOLD);
  t(data.nextTitle, 48, 452, 1150, 64, FF("bold", 50), WHITE);
  ribbon(48, 544, W - 96, 20);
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
