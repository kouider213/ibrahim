#!/usr/bin/env python3
"""Photo « style du site » (27/12/2026) : la VRAIE voiture détourée, posée sur le fond studio clair des voitures du site.
Aucune image inventée : forme, couleur et plaque restent les pixels de la photo (03/12 : l'IA générative les déformait).
Usage : python car_studio.py entree.jpg sortie.jpg studio|lumiere  → une ligne JSON {ok, warn?, error?}
Moteur : isnet-general-use (environnement /root/.car-studio-venv, modèle /root/.rembg)."""
import json, sys
import cv2, numpy as np
from PIL import Image, ImageOps

MODEL = '/root/.rembg/models/isnet-general-use/isnet-general-use.onnx'
CARS = '/root/.rembg/models/maskrcnn/maskrcnn12.onnx'   # Mask R-CNN (ONNX Model Zoo, Apache 2.0)
CW, CH = 1600, 1200


class NoCar(ValueError):
    """Aucune voiture sur la photo (intérieur, tableau de bord…) → même photo mieux éclairée."""


def load(p):
    im = ImageOps.exif_transpose(Image.open(p)).convert('RGB')
    im.thumbnail((2400, 2400), Image.LANCZOS)
    return np.array(im)


def fill(b):
    pad = cv2.copyMakeBorder(b, 1, 1, 1, 1, cv2.BORDER_CONSTANT); cv2.floodFill(pad, None, (0, 0), 1)
    return b | (1 - pad[1:-1, 1:-1])


def only_main(im, b):
    import onnxruntime as ort
    h, w = b.shape; r = min(800 / min(h, w), 1333 / max(h, w))
    z = cv2.resize(im, (int(w * r), int(h * r)))[..., ::-1].astype(np.float32) - np.array([102.9801, 115.9465, 122.7717], np.float32)
    x = np.zeros((3, -(-z.shape[0] // 32) * 32, -(-z.shape[1] // 32) * 32), np.float32); x[:, :z.shape[0], :z.shape[1]] = z.transpose(2, 0, 1)
    o = ort.SessionOptions(); o.intra_op_num_threads = 2; o.log_severity_level = 3
    s = ort.InferenceSession(CARS, o, providers=['CPUExecutionProvider']); box, lab, sc, mk = s.run(None, {s.get_inputs()[0].name: x})
    found = []
    for q, l, c, m in zip(box / r, lab, sc, mk):
        if c < 0.5 or l not in (3, 6, 8): continue        # voiture, bus, camion
        x0, y0, x1, y1 = [int(v) for v in (max(q[0], 0), max(q[1], 0), min(q[2], w), min(q[3], h))]
        if x1 - x0 < 8 or y1 - y0 < 8: continue
        full = np.zeros((h, w), np.float32); full[y0:y1, x0:x1] = cv2.resize(m[0], (x1 - x0, y1 - y0), interpolation=cv2.INTER_CUBIC)
        found.append(((full > 0.5) & (b == 1), full, (x0, y0, x1, y1)))
    if not found: raise NoCar()
    found.sort(key=lambda f: -int(f[0].sum())); own, main, (x0, y0, x1, y1) = found[0]
    if own.sum() < 0.4 * b.sum(): return b
    out = b.copy(); px, py = int((x1 - x0) * 0.05), int((y1 - y0) * 0.05); keep = np.zeros_like(b); keep[max(0, y0 - py):y1 + py, max(0, x0 - px):x1 + px] = 1
    for part, full, _ in found[1:]:
        if (part & own).sum() > 0.5 * max(part.sum(), 1): continue      # la même voiture vue deux fois
        out[(full > 0.45) & (main < 0.4)] = 0
    out &= keep; soft = cv2.morphologyEx(out, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    return soft if soft.sum() > 0.4 * b.sum() else b


def cutout(im):
    import onnxruntime as ort
    o = ort.SessionOptions(); o.intra_op_num_threads = 2; o.enable_cpu_mem_arena = False
    s = ort.InferenceSession(MODEL, o, providers=['CPUExecutionProvider'])
    x = np.array(Image.fromarray(im).resize((1024, 1024), Image.LANCZOS)).astype(np.float32)
    x = (x / max(x.max(), 1e-6) - 0.5).transpose(2, 0, 1)[None]
    m = s.run(None, {s.get_inputs()[0].name: x})[0][0, 0]
    m = (m - m.min()) / max(m.max() - m.min(), 1e-6)
    return cv2.resize(m, (im.shape[1], im.shape[0]), interpolation=cv2.INTER_CUBIC).clip(0, 1)


def polish(im, k=0.4):
    """Contraste et netteté légers, couleurs inchangées."""
    lab = cv2.cvtColor(im, cv2.COLOR_RGB2LAB)
    cl = cv2.createCLAHE(2.0, (8, 8)).apply(lab[..., 0]); lab[..., 0] = ((1 - k) * lab[..., 0] + k * cl).astype(np.uint8)
    c = cv2.cvtColor(lab, cv2.COLOR_LAB2RGB).astype(np.float32)
    return np.clip(c + 0.35 * (c - cv2.GaussianBlur(c, (0, 0), 3)), 0, 255)


def lumiere(im):
    """Même photo, mieux éclairée (intérieur, bien immobilier)."""
    lab = cv2.cvtColor(im, cv2.COLOR_RGB2LAB).astype(np.float32); L = lab[..., 0] / 255
    med = float(np.median(L)); g = np.clip(np.log(0.56) / np.log(np.clip(med, 0.05, 0.95)), 0.62, 1.12)
    lo, hi = np.percentile(L, [0.5, 99.5]); L = np.clip((L - lo * 0.6) / max(hi + (1 - hi) * 0.4 - lo * 0.6, 0.2), 0, 1) ** g
    lab[..., 0] = L * 255
    return polish(cv2.cvtColor(lab.clip(0, 255).astype(np.uint8), cv2.COLOR_LAB2RGB), 0.25), None


def studio(im):
    m = cutout(im); h, w = m.shape
    n, lab, st, _ = cv2.connectedComponentsWithStats((m > 0.5).astype(np.uint8))
    if n < 2: raise ValueError('Je ne vois pas de voiture sur cette photo.')
    i = 1 + int(np.argmax(st[1:, 4])); b = (lab == i).astype(np.uint8); part = st[i, 4] / (h * w)
    if part < 0.08: raise ValueError('La voiture est trop petite ou mal visible. Prends-la de plus près.')
    if part > 0.93: raise ValueError('Je n\'arrive pas à séparer la voiture du décor sur cette photo.')
    # Vitres remplies, puis chaque voiture repérée séparément : les voisines collées sont enlevées (27/12, garage)
    b = fill(b)
    try: b = only_main(im, b)
    except NoCar: raise
    except Exception as e: print('voisines :', repr(e)[:200], file=sys.stderr)
    n4, l4, s4, _ = cv2.connectedComponentsWithStats(b)
    if n4 < 2: raise ValueError('Je ne vois pas de voiture sur cette photo.')
    b = (l4 == 1 + int(np.argmax(s4[1:, 4]))).astype(np.uint8); lab = np.where(b == 1, i, 0); st[i, :5] = [*cv2.boundingRect(b), int(b.sum())]
    x, y, bw, bh = st[i, :4]; warn = None
    if x <= 3 or x + bw >= w - 3 or y <= 3 or y + bh >= h - 3: warn = 'La voiture est coupée au bord de ta photo : recule un peu pour un meilleur résultat.'
    elif st[1:, 4].sum() > st[i, 4] * 1.25: warn = 'Il y a autre chose à côté de la voiture : regarde bien les bords.'
    full = fill(b)                      # vitres : gardées telles quelles
    a = np.maximum(m * (lab == i), cv2.erode(full, np.ones((5, 5)), borderValue=1).astype(np.float32))
    a = cv2.GaussianBlur(a, (0, 0), 1.0); a[full == 0] *= cv2.GaussianBlur(full.astype(np.float32), (0, 0), 2)[full == 0]
    ys, xs = np.where(a > 0.5); x0, x1, y0, y1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
    car, a = polish(im)[y0:y1, x0:x1], a[y0:y1, x0:x1]
    s = min(CW * 0.84 / a.shape[1], CH * 0.80 / a.shape[0]); nw, nh = int(a.shape[1] * s), int(a.shape[0] * s)
    inter = cv2.INTER_AREA if s < 1 else cv2.INTER_CUBIC
    car, a = cv2.resize(car, (nw, nh), interpolation=inter).clip(0, 255), cv2.resize(a, (nw, nh), interpolation=inter).clip(0, 1)
    ox, oy = (CW - nw) // 2, int(CH * 0.90) - nh
    Y = np.arange(CH)[:, None].astype(np.float32); X = np.linspace(-1, 1, CW)[None, :]; hor = oy + nh * 0.55
    wall = (238 - 18 * Y / CH) * np.ones((1, CW)); floor = (208 + 30 * np.clip((Y - hor) / (CH - hor), 0, 1)) * np.ones((1, CW))
    t = np.clip((Y - hor + 90) / 180, 0, 1); t = t * t * (3 - 2 * t); bg = wall * (1 - t) + floor * t - 12 * X ** 2
    bg = np.dstack([bg, bg + 1, bg + 4]).clip(0, 255)
    sh, sh2 = np.zeros((CH, CW), np.float32), np.zeros((CH, CW), np.float32)
    for c in range(nw):
        col = np.flatnonzero(a[:, c] > 0.5)
        if len(col):
            yb = oy + col[-1]; sh[max(0, yb - 6):yb + 10, ox + c] = 1; sh2[max(0, yb - 10):yb + 28, ox + c] = 1
    out = bg * (1 - (cv2.GaussianBlur(sh, (0, 0), 7) * 0.65 + cv2.GaussianBlur(sh2, (0, 0), 30) * 0.35)[..., None])
    A = a[..., None]; out[oy:oy + nh, ox:ox + nw] = car * A + out[oy:oy + nh, ox:ox + nw] * (1 - A)
    return out, warn


if __name__ == '__main__':
    try:
        im, style = load(sys.argv[1]), sys.argv[3]
        try: out, warn = (lumiere if style == 'lumiere' else studio)(im)
        except NoCar: style = 'lumiere'; out, warn = lumiere(im)
        Image.fromarray(out.clip(0, 255).astype(np.uint8)).save(sys.argv[2], quality=90)
        print(json.dumps({'ok': True, 'style': style, 'warn': warn}))
    except Exception as e:
        print(json.dumps({'ok': False, 'error': str(e)[:200] if isinstance(e, ValueError) else 'Photo illisible ou trop lourde.', 'detail': repr(e)[:300]}))
