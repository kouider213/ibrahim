// Kit « Pro » (02/12/2026) — Kouider : « l'app doit ressembler à une app à des milliards d'euros ».
// Langage visuel façon Revolut / Apple Wallet / Stripe : surfaces sobres (une seule couleur d'accent par page),
// listes groupées à filets fins, chiffres tabulaires, icônes au trait dans des tuiles, graphiques fins en SVG.
// Utilisé par MON ARGENT, STOCK, AGENDA, MONTAGE. S'appuie sur les jetons de Kit.tsx (thème sombre/clair).
import { Children, isValidElement, useState, type CSSProperties, type ReactNode } from 'react';
import { T, tone, CountUp, Sheet } from './Kit.tsx';
import { Icon, splitEmoji, type IconName } from './Icon.tsx';

/** Icône depuis un nom ou un emoji (repli : emoji tel quel). */
export function Ic({ i, size = 18, color, stroke = 1.9 }: { i: string; size?: number; color?: string; stroke?: number }) {
  const e = splitEmoji(i);
  if (e.icon) return <Icon name={e.icon} size={size} color={color} stroke={stroke} />;
  if (e.had) return <span style={{ fontSize: size * 0.9, lineHeight: 1 }}>{i}</span>;
  return <Icon name={i as IconName} size={size} color={color} stroke={stroke} />;
}

/** Tuile d'icône (carré arrondi teinté). */
export function IconTile({ i, color = T.accent, size = 38, solid }: { i: string; color?: string; size?: number; solid?: boolean }) {
  return (
    <span style={{ width: size, height: size, borderRadius: size * 0.32, flexShrink: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
      background: solid ? color : tone(color, 0.14), color: solid ? '#fff' : color }}>
      <Ic i={i} size={size * 0.48} stroke={2} />
    </span>
  );
}

/** Panneau : surface unique, titre discret, action à droite. */
export function Panel({ title, right, children, pad = 16, style, onClick }: { title?: ReactNode; right?: ReactNode; children: ReactNode; pad?: number; style?: CSSProperties; onClick?: () => void }) {
  return (
    <section onClick={onClick} className={onClick ? 'dz-press' : undefined} style={{ background: 'var(--dz-card)', border: '1px solid var(--dz-card-line)', borderRadius: 20, padding: pad, marginBottom: 12, cursor: onClick ? 'pointer' : undefined, position: 'relative', overflow: 'hidden', ...style }}>
      {(title != null || right != null) && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14, minHeight: 20 }}>
          <div style={{ flex: 1, minWidth: 0, fontSize: 14, fontWeight: 600, letterSpacing: '-0.012em', color: T.text }}>{title}</div>
          {right}
        </div>
      )}
      {children}
    </section>
  );
}

/** Lien d'action texte (« Tout voir », « + Ajouter »). */
export function LinkBtn({ children, onClick, color = T.text }: { children: ReactNode; onClick: () => void; color?: string }) {
  return <button onClick={e => { e.stopPropagation(); onClick(); }} style={{ background: 'none', border: 'none', minHeight: 36, padding: '4px 0', color, fontFamily: T.font, fontSize: 13, fontWeight: 600, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4, letterSpacing: '-0.01em' }}>{children}</button>;
}

/** Liste groupée (iOS) : lignes séparées par un filet, dans une seule surface. */
export function List({ children, title, right, style }: { children: ReactNode; title?: ReactNode; right?: ReactNode; style?: CSSProperties }) {
  const items = Children.toArray(children).filter(isValidElement);
  return (
    <div style={{ marginBottom: 12, ...style }}>
      {(title != null || right != null) && <div style={{ display: 'flex', alignItems: 'center', padding: '6px 4px 8px' }}>
        <div style={{ flex: 1, fontSize: 14, fontWeight: 600, letterSpacing: '-0.012em', color: T.text }}>{title}</div>{right}
      </div>}
      <div style={{ background: 'var(--dz-card)', border: '1px solid var(--dz-card-line)', borderRadius: 20, overflow: 'hidden' }}>
        {items.map((c, i) => <div key={c.key ?? i} style={{ borderTop: i ? '1px solid var(--dz-line)' : 'none' }}>{c}</div>)}
      </div>
    </div>
  );
}

/** Ligne de liste : tuile, titre, sous-titre, valeur à droite. */
export function Item({ icon, color, lead, title, sub, value, valueSub, valueColor, onClick, right, chevron }: {
  icon?: string; color?: string; lead?: ReactNode; title: ReactNode; sub?: ReactNode; value?: ReactNode; valueSub?: ReactNode; valueColor?: string;
  onClick?: () => void; right?: ReactNode; chevron?: boolean;
}) {
  return (
    <div onClick={onClick} role={onClick ? 'button' : undefined} className={onClick ? 'dz-press' : undefined}
      style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 14px', minHeight: 56, boxSizing: 'border-box', cursor: onClick ? 'pointer' : undefined }}>
      {lead ?? (icon ? <IconTile i={icon} color={color} size={36} /> : null)}
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 15, fontWeight: 560, color: T.text, letterSpacing: '-0.015em', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{title}</div>
        {sub != null && <div style={{ fontSize: 12.5, color: T.muted, marginTop: 2, lineHeight: 1.35 }}>{sub}</div>}
      </div>
      {value != null && <div style={{ textAlign: 'right', flexShrink: 0 }}>
        <div className="dz-num" style={{ fontSize: 15, fontWeight: 600, color: valueColor ?? T.text, letterSpacing: '-0.02em' }}>{value}</div>
        {valueSub != null && <div style={{ fontSize: 11.5, color: T.muted, marginTop: 2 }}>{valueSub}</div>}
      </div>}
      {right}
      {chevron && <Icon name="chevronRight" size={15} color="var(--dz-faint)" stroke={2.2} />}
    </div>
  );
}

/** Rangée d'actions rondes (façon Revolut). */
export function QuickActions({ items }: { items: Array<{ icon: string; label: string; onClick: () => void; primary?: boolean; color?: string }> }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: `repeat(${items.length}, minmax(0,1fr))`, gap: 4, margin: '2px 0 18px' }}>
      {items.map(a => (
        <button key={a.label} onClick={a.onClick} style={{ background: 'none', border: 'none', padding: '4px 0', cursor: 'pointer', fontFamily: T.font, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, color: T.text }}>
          <span style={{ width: 52, height: 52, borderRadius: 26, display: 'flex', alignItems: 'center', justifyContent: 'center',
            background: a.primary ? (a.color ?? T.ink) : 'var(--dz-card)', color: a.primary ? (a.color ? '#fff' : T.onInk) : T.text,
            border: a.primary ? 'none' : '1px solid var(--dz-card-line)', boxShadow: a.primary ? `0 10px 24px -12px ${a.color ?? 'rgba(255,255,255,0.4)'}` : 'none' }}>
            <Ic i={a.icon} size={21} stroke={2} />
          </span>
          <span style={{ fontSize: 11.5, fontWeight: 560, color: T.muted, letterSpacing: '-0.005em', textAlign: 'center', lineHeight: 1.2 }}>{a.label}</span>
        </button>
      ))}
    </div>
  );
}

/** Courbe fine avec aire dégradée. */
export function Sparkline({ values, color = T.ok, height = 56, fill = true, id = 'sp' }: { values: number[]; color?: string; height?: number; fill?: boolean; id?: string }) {
  if (values.length < 2) return <div style={{ height }} />;
  const W = 300, H = height, mx = Math.max(...values), mn = Math.min(...values), r = mx - mn || 1;
  const pts = values.map((v, i) => [i / (values.length - 1) * W, H - 4 - (v - mn) / r * (H - 10)] as const);
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');
  const last = pts[pts.length - 1]!;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" style={{ width: '100%', height, display: 'block', overflow: 'visible' }}>
      <defs><linearGradient id={`g-${id}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={color} stopOpacity={0.32} /><stop offset="100%" stopColor={color} stopOpacity={0} /></linearGradient></defs>
      {fill && <path d={`${d} L${W},${H} L0,${H} Z`} fill={`url(#g-${id})`} />}
      <path d={d} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      <circle cx={last[0]} cy={last[1]} r={3.5} fill={color} stroke="var(--dz-bg)" strokeWidth={2} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

/** Barres verticales sobres, empilées si `parts`, valeur au-dessus de la barre mise en avant. */
export function Bars({ cols, height = 120, colors = {}, color = T.accent, showValues, fmt = (n: number) => String(Math.round(n)) }: {
  cols: Array<{ key: string; label?: string; value: number; parts?: Array<{ id: string; amount: number }>; hi?: boolean }>;
  height?: number; colors?: Record<string, string>; color?: string; showValues?: boolean; fmt?: (n: number) => string;
}) {
  const mx = Math.max(1, ...cols.map(c => c.value));
  const lbl = cols.some(c => c.label);
  return (
    <div>
      <div style={{ position: 'relative', height }}>
        {[0.25, 0.5, 0.75].map(g => <div key={g} style={{ position: 'absolute', left: 0, right: 0, bottom: `${g * 100}%`, borderTop: '1px dashed var(--dz-line)' }} />)}
        <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'flex-end', gap: cols.length > 14 ? 3 : 8 }}>
          {cols.map(c => (
            <div key={c.key} style={{ flex: 1, height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', alignItems: 'center', minWidth: 0 }}>
              {showValues && <span className="dz-num" style={{ fontSize: 11, fontWeight: 600, color: c.hi ? T.text : T.muted, marginBottom: 4, whiteSpace: 'nowrap' }}>{c.value ? fmt(c.value) : ''}</span>}
              <div title={`${c.label ?? c.key} : ${fmt(c.value)}`} style={{ width: '100%', maxWidth: 34, height: `${Math.max(c.value ? 3 : 1.5, c.value / mx * (showValues ? 84 : 100))}%`, borderRadius: cols.length > 14 ? 3 : 7, overflow: 'hidden', display: 'flex', flexDirection: 'column-reverse',
                background: c.value ? (c.parts?.length ? 'transparent' : c.hi === false ? tone(color, 0.35) : color) : 'var(--dz-line)', opacity: c.hi === false && c.parts?.length ? 0.55 : 1 }}>
                {c.value > 0 && c.parts?.map(p => <div key={p.id} style={{ flex: p.amount, background: colors[p.id] ?? color }} />)}
              </div>
            </div>
          ))}
        </div>
      </div>
      {lbl && <div style={{ display: 'flex', gap: cols.length > 14 ? 3 : 8, marginTop: 8 }}>{cols.map(c => <span key={c.key} style={{ flex: 1, textAlign: 'center', fontSize: 11, color: c.hi ? T.text : T.faint, fontWeight: c.hi ? 600 : 500, minWidth: 0, overflow: 'hidden' }}>{c.label}</span>)}</div>}
    </div>
  );
}

/** Barre horizontale fine (progression / classement). */
export function Meter({ pct, color = T.accent, height = 6 }: { pct: number; color?: string; height?: number }) {
  return <div style={{ height, borderRadius: height, background: 'rgba(var(--dz-ink-rgb),0.07)', overflow: 'hidden' }}><div style={{ height: '100%', width: `${Math.max(0, Math.min(100, pct))}%`, background: color, borderRadius: height, transition: 'width .6s cubic-bezier(.16,.84,.3,1)' }} /></div>;
}

/** Anneau de progression. */
export function Ring({ pct, size = 64, stroke = 7, color = T.ok, children }: { pct: number; size?: number; stroke?: number; color?: string; children?: ReactNode }) {
  const r = (size - stroke) / 2, c = 2 * Math.PI * r, p = Math.max(0, Math.min(1, pct / 100));
  return (
    <div style={{ position: 'relative', width: size, height: size, flexShrink: 0 }}>
      <svg width={size} height={size} style={{ transform: 'rotate(-90deg)' }}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgba(var(--dz-ink-rgb),0.08)" strokeWidth={stroke} />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap={p > 0 ? 'round' : 'butt'} strokeDasharray={`${c * p} ${c}`} style={{ transition: 'stroke-dasharray .8s cubic-bezier(.16,.84,.3,1)' }} />
      </svg>
      <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', flexDirection: 'column' }}>{children}</div>
    </div>
  );
}

/** Bande de chiffres (2 à 4) dans une seule surface, séparés par des filets verticaux. */
export function StatStrip({ items }: { items: Array<{ label: string; value: ReactNode; sub?: ReactNode; color?: string; onClick?: () => void }> }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: `repeat(${items.length}, minmax(0,1fr))`, background: 'var(--dz-card)', border: '1px solid var(--dz-card-line)', borderRadius: 20, marginBottom: 12, overflow: 'hidden' }}>
      {items.map((s, i) => (
        <div key={s.label} onClick={s.onClick} className={s.onClick ? 'dz-press' : undefined} style={{ padding: '14px 12px', borderLeft: i ? '1px solid var(--dz-line)' : 'none', minWidth: 0, cursor: s.onClick ? 'pointer' : undefined }}>
          <div style={{ fontSize: 11.5, color: T.muted, fontWeight: 500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{s.label}</div>
          <div className="dz-num" style={{ fontFamily: T.display, fontSize: items.length > 2 ? 'clamp(15.5px, 5.1vw, 21px)' : 21, fontWeight: 600, letterSpacing: '-0.04em', color: s.color ?? T.text, marginTop: 6, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}><CountUp value={s.value} /></div>
          {s.sub != null && <div style={{ fontSize: 11.5, color: T.muted, marginTop: 3, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{s.sub}</div>}
        </div>
      ))}
    </div>
  );
}

/** Variation en pastille : ▲ +12 % (vert) / ▼ −8 % (rouge). */
export function Delta({ pct, suffix = '' }: { pct: number; suffix?: string }) {
  const up = pct >= 0, c = up ? T.ok : T.bad;
  return <span className="dz-num" style={{ display: 'inline-flex', alignItems: 'center', gap: 3, fontSize: 12, fontWeight: 600, color: c, background: tone(c, 0.12), padding: '3px 7px', borderRadius: 7 }}>
    <Icon name={up ? 'trend' : 'chevronDown'} size={12} stroke={2.4} />{up ? '+' : '−'}{Math.abs(pct)} %{suffix}
  </span>;
}

/** Onglets soulignés (style Stripe) — légers, pour 3 à 5 vues d'une même page. */
export function Tabs<K extends string>({ items, value, onChange }: { items: Array<{ id: K; label: string; count?: number }>; value: K; onChange: (k: K) => void }) {
  return (
    <div className="dz-scroll" style={{ display: 'flex', gap: 22, overflowX: 'auto', borderBottom: '1px solid var(--dz-line)', padding: '0 20px', margin: '0 0 2px' }}>
      {items.map(it => {
        const on = it.id === value;
        return (
          <button key={it.id} onClick={() => onChange(it.id)} style={{ background: 'none', border: 'none', cursor: 'pointer', fontFamily: T.font, padding: '10px 0 11px', flexShrink: 0, position: 'relative',
            color: on ? T.text : T.muted, fontSize: 14.5, fontWeight: on ? 600 : 500, letterSpacing: '-0.015em', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            {it.label}{it.count != null && <span className="dz-num" style={{ fontSize: 11, fontWeight: 600, color: on ? T.text : T.faint, background: 'rgba(var(--dz-ink-rgb),0.08)', borderRadius: 6, padding: '1px 6px' }}>{it.count}</span>}
            {on && <span style={{ position: 'absolute', left: 0, right: 0, bottom: -1, height: 2, borderRadius: 2, background: T.text }} />}
          </button>
        );
      })}
    </div>
  );
}

/** Choix d'option (carte cochable) pour formulaires et réglages. */
export function Choice({ on, onClick, title, sub, right, icon }: { on: boolean; onClick: () => void; title: ReactNode; sub?: ReactNode; right?: ReactNode; icon?: string }) {
  return (
    <button onClick={onClick} style={{ width: '100%', textAlign: 'left', display: 'flex', alignItems: 'center', gap: 12, padding: '12px 14px', marginBottom: 8, borderRadius: 16, cursor: 'pointer', fontFamily: T.font, color: T.text,
      background: on ? tone(T.accent, 0.1) : 'var(--dz-card)', border: `1px solid ${on ? tone(T.accent, 0.55) : 'var(--dz-card-line)'}` }}>
      {icon && <IconTile i={icon} color={on ? T.accent : T.muted} size={34} />}
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 14.5, fontWeight: 600, letterSpacing: '-0.015em' }}>{title}</div>
        {sub != null && <div style={{ fontSize: 12.5, color: T.muted, marginTop: 2, lineHeight: 1.35 }}>{sub}</div>}
      </div>
      {right}
      <span style={{ width: 20, height: 20, borderRadius: 10, flexShrink: 0, border: on ? `6px solid ${T.accent}` : '1.5px solid var(--dz-line-strong)', boxSizing: 'border-box' }} />
    </button>
  );
}

/** Petite pastille de sélection (puce) homogène. */
export function Pill({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return <button onClick={onClick} style={{ flexShrink: 0, minHeight: 36, padding: '0 14px', borderRadius: 11, cursor: 'pointer', fontFamily: T.font, fontSize: 13, fontWeight: 600, letterSpacing: '-0.01em', whiteSpace: 'nowrap',
    border: `1px solid ${on ? 'transparent' : 'var(--dz-card-line)'}`, background: on ? T.ink : 'var(--dz-card)', color: on ? T.onInk : T.text, display: 'inline-flex', alignItems: 'center', gap: 6 }}>{children}</button>;
}

/** Bouton « … » : les actions secondaires d'une fiche dans une feuille (26/12 : une carte = une ou deux actions visibles, pas sept). */
export interface MoreItem { icon: string; label: string; sub?: string; onClick: () => void; danger?: boolean; keep?: boolean }
export function More({ title = 'Actions', items, disabled, children, style }: { title?: string; items: Array<MoreItem | false | null | undefined>; disabled?: boolean; children?: ReactNode; style?: CSSProperties }) {
  const [open, setOpen] = useState(false), l = items.filter((x): x is MoreItem => !!x);
  return <>
    <button type="button" aria-label="Plus d'actions" aria-haspopup="dialog" disabled={disabled} onClick={e => { e.stopPropagation(); setOpen(true); }} style={{ width: 46, height: 46, flexShrink: 0, borderRadius: 14, border: '1px solid var(--dz-card-line)', background: 'var(--dz-card)', color: T.text, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', opacity: disabled ? 0.4 : 1, ...style }}><Icon name="more" size={20} stroke={2.4} /></button>
    {open && <Sheet title={title} onClose={() => setOpen(false)}>
      <List>{l.map(x => <Item key={x.label} lead={<span style={{ width: 24, display: 'inline-flex', justifyContent: 'center', color: x.danger ? T.bad : T.muted }}><Ic i={x.icon} size={20} /></span>} title={<span style={{ color: x.danger ? T.bad : T.text }}>{x.label}</span>} sub={x.sub} onClick={() => { if (!x.keep) setOpen(false); x.onClick(); }} />)}</List>
      {children}
    </Sheet>}
  </>;
}
