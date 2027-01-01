import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { getAssoc } from '../services/api.ts';

// 29/11 (Kouider : « quand Karim va se connecter, Dzaryx doit lui montrer comment utiliser l'app, chaque bouton, chaque
// détail, comme une vraie app pro au premier lancement »). Visite guidée plein écran : l'élément expliqué est mis en
// lumière (le reste assombri), une bulle explique, Suivant / Retour / Passer. Relançable depuis Réglages (événement dz:tour).

export interface TourStep { page?: string; target?: string; title: string; text: string; optional?: boolean }

const tool = (id: string, title: string, text: string): TourStep => ({ page: 'plus', target: `[data-tour="tool-${id}"]`, title, text, optional: true });

export const KARIM_TOUR: TourStep[] = [
  { get title() { return `Salut ${getAssoc().name} 👋`; }, text: "Bienvenue dans Dzaryx, l'app de FIK Conciergerie. Je te montre chaque bouton. Tu peux revenir en arrière ou passer quand tu veux." },
  { page: 'aujourdhui', target: '[data-tour="dock"]', title: 'La barre du bas', text: 'Tes raccourcis principaux, toujours visibles en bas de l\'écran, quelle que soit la page. Le rond lumineux au milieu, c\'est Dzaryx en vocal.' },
  { page: 'aujourdhui', target: '[data-tour="dock"] [aria-label="Aujourd\'hui"]', title: "Aujourd'hui", text: 'Ta page d\'accueil : ce qui se passe aujourd\'hui chez FIK.' },
  { page: 'aujourdhui', target: '[data-tour="page"]', title: 'Ta journée FIK', text: 'Les départs et retours de voitures du jour, l\'argent qui reste à encaisser, les rendez-vous FIK de l\'agenda et les voitures dehors. Le bouton « Demandes clients » t\'emmène directement aux nouveaux messages. Regarde-la chaque matin.' },
  { page: 'notifs', target: '[data-tour="page"]', title: 'Tes notifications', text: 'Touche « Activer les notifications » une fois sur ton téléphone. Ensuite tu es prévenu tout de suite : message client, réservation, paiement, rendez-vous, pub publiée, message de Kouider. Touche une notification, elle ouvre la bonne page. Sur iPhone, ouvre Dzaryx depuis l\'écran d\'accueil.' },
  { page: 'leads', target: '[data-tour="dock"] [aria-label="Demandes"]', title: 'Demandes', text: 'Les messages des clients et les demandes, au même endroit.' },
  { page: 'leads', target: '[data-tour="page"]', title: 'Répondre à un client', text: 'Touche « Répondre » : Dzaryx prépare la réponse dans la langue du client. Tu relis, tu changes si besoin, puis tu envoies. « Nouveau » sert à noter une demande reçue autrement (téléphone…).' },
  { page: 'leads', title: '📌 Les 3 règles FIK', text: '1. On ne dit JAMAIS « c\'est dispo » : on vérifie et on revient vers le client.\n2. Conducteur : respecte l\'âge minimum de la voiture (assurance).\n3. Prix : de 25 € à 55 € par jour selon la voiture. Livraison gratuite à l\'aéroport d\'Oran.' },
  { page: 'text', target: '[data-tour="dock"] [aria-label="Chat"]', title: 'Chat avec Dzaryx', text: 'Écris-lui comme à un collègue : « crée une résa Clio 5 du 3 au 10 décembre pour Amine », « fais un devis pour 8 jours », « quelles voitures rentrent demain ? ». Il fait l\'action et te répond.' },
  { page: 'voice', target: '[aria-label="Parler à Dzaryx"]', title: 'Parler à Dzaryx', text: 'Touche le rond et parle, il te répond à voix haute. Pratique en voiture ou à l\'aéroport, sans taper.' },
  { page: 'plus', target: '[data-tour="dock"] [aria-label="Plus"]', title: 'Plus = tous les outils', text: 'Tous les outils FIK, rangés par thème : Activité, Clients & ventes, Marketing, Pilotage. Ceux que tu utilises le plus remontent en haut.' },
  { page: 'plus', target: '[data-tour="tools-search"]', title: 'Chercher un outil', text: 'Tape un mot (« devis », « parc », « avis »…) pour trouver un outil tout de suite.' },
  tool('bookings', 'Locations', 'Les réservations, avec l\'acompte et ce qui reste à payer.'),
  tool('fleet', 'Parc location', 'Les voitures à louer : photos, prix par jour, description. Touche une voiture pour la modifier, ou ajoute-en une.'),
  tool('immo', 'Immobilier', 'Les appartements et maisons, en location ou à vendre. Tu peux en ajouter un, avec ses photos.'),
  tool('vente', 'Vente auto', 'Les voitures à vendre sur le site FIK : prix d\'achat, prix de vente et bénéfice.'),
  tool('flip', 'Achat-revente', 'Les voitures pas chères trouvées sur AutoScout24 et 2ememain, notées sur 100, avec le vrai bénéfice une fois tout payé, les offres à faire au vendeur, l\'estimation de n\'importe quelle voiture, les contrôles sur place, le contrat et l\'annonce prêts, et celles achetées à deux.'),
  tool('revenue', 'CA & marge', 'Le chiffre d\'affaires et la marge et l\'argent encore à récupérer.'),
  tool('clients', 'Clients', 'Les clients : téléphone, locations, notes.'),
  tool('calendar', 'Agenda', 'Les rendez-vous FIK : remises de clés, retours de voitures, rendez-vous clients.'),
  tool('devis', 'Devis', 'Un devis propre (PDF + message WhatsApp) en quelques secondes.'),
  tool('voucher', 'Bon de résa', 'Le bon de confirmation à envoyer au client une fois l\'acompte reçu.'),
  tool('reponse', 'Réponse client', 'Colle le message d\'un client : Dzaryx te propose une réponse dans sa langue.'),
  tool('reengage', 'Relance', 'Les anciens clients à relancer pour qu\'ils reviennent louer.'),
  tool('parrainage', 'Parrainage', 'Les codes parrain : un client qui en amène un autre.'),
  tool('reviews', 'Avis', 'Les avis laissés par les clients sur le site.'),
  tool('demarchage', 'Démarchage', 'La prospection pour FIK Sites (sites internet pour les pros).'),
  tool('sites', 'Sites clients', 'Les sites internet faits pour nos clients pros.'),
  tool('planning', 'Planning', 'Toutes les voitures jour par jour : qui loue quoi, les trous, les départs et retours qui se suivent.'),
  tool('agences', 'Agences', 'Les villes où tu loues : prépare une nouvelle ville en privé, donne-lui ses voitures, puis ouvre-la aux clients.'),
  tool('visibilite', 'Visibilité', 'Notre place sur Google, recherche par recherche, et ce que font les visiteurs du site.'),
  tool('importation', 'Importation', 'Chaque voiture importée : étape vue par le client, coûts, bateau, papiers, marge et calcul de la douane.'),
  tool('gestion', 'Gestion de biens', 'Les propriétaires qui nous confient leur appartement : simulateur, offre prête à envoyer et suivi.'),
  tool('studio', 'Montage', 'Crée une pub : envoie tes vidéos, ou laisse Dzaryx proposer 3 idées et fabriquer la pub. Ensuite il la publie sur TikTok.'),
  tool('tiktok', 'Équipe TikTok', 'Les vraies stats du compte TikTok FIK, les tendances et des idées de pubs.'),
  tool('social', 'Réseaux sociaux', 'Des posts prêts à publier.'),
  tool('newsletter', 'Newsletter', 'Un mail envoyé aux abonnés du site.'),
  tool('blog', 'Blog', 'Les articles du site fikconciergerie.com.'),
  tool('pricing', 'Prix conseillés', 'Les prix conseillés selon la demande et la saison.'),
  tool('outils', 'Mes outils', '100 réponses sur toi : ton année, ton temps, ta forme, ton argent, ta famille. Touche un outil, il répond avec tes vrais chiffres.'),
  tool('options', 'Options', 'Plein de calculs, contrôles et messages prêts : remise maximum, voiture pour un client, message d\'arrivée… Touche une option, elle répond tout de suite.'),
  tool('partners', 'Partenaires', 'Les propriétaires des voitures et nos partenaires. Tu peux en ajouter un nouveau.'),
  tool('settings', 'Réglages', 'Les notifications et la sécurité de ton compte. C\'est aussi ici que tu peux revoir cette visite.'),
  { page: 'plus', target: '[aria-label="Mon compte"]', title: 'Ton compte', text: 'Le rond en haut à droite : touche-le pour te déconnecter. Sur une page, la flèche en haut à gauche te ramène en arrière.' },
  { page: 'aujourdhui', title: 'C\'est parti 🚀', text: 'Tu connais toute l\'app. Un doute ? Demande à Dzaryx dans le Chat : « comment je fais pour… ». Bon travail !' },
];

type Rect = { top: number; left: number; width: number; height: number };

export function AppTour({ steps, onPage, onDone }: { steps: TourStep[]; onPage: (p: string) => void; onDone: () => void }) {
  const [i, setI] = useState(0);
  const [rect, setRect] = useState<Rect | null>(null);
  const [ready, setReady] = useState(false);
  const dir = useRef<1 | -1>(1);
  const s = steps[i]!;
  const last = i === steps.length - 1;

  const go = (d: 1 | -1) => { dir.current = d; const n = i + d; if (n < 0) return; if (n >= steps.length) { onDone(); return; } setI(n); };

  useLayoutEffect(() => {
    setReady(false); setRect(null);
    if (s.page) onPage(s.page);
    let tries = 0, stop = false, found = false;
    const measure = () => {
      if (stop) return;
      const el = s.target ? document.querySelector<HTMLElement>(s.target) : null;
      if (el) {
        if (!found) { el.scrollIntoView({ block: 'center', behavior: 'auto' }); found = true; }
        const r = el.getBoundingClientRect();
        if (r.width > 0) { setRect({ top: r.top, left: r.left, width: r.width, height: r.height }); setReady(true); }
      } else if (s.target && tries > 8 && s.optional) {   // outil absent de cet écran : on passe
        stop = true; const n = i + dir.current; if (n >= 0 && n < steps.length) setI(n); else onDone(); return;
      } else if (!s.target || tries > 8) setReady(true);
      tries++;
    };
    const t = setInterval(measure, 120);
    const t0 = setTimeout(measure, 60);
    return () => { stop = true; clearInterval(t); clearTimeout(t0); };
  }, [i]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'ArrowRight' || e.key === 'Enter') go(1); if (e.key === 'ArrowLeft') go(-1); if (e.key === 'Escape') onDone(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  });

  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
  const pad = 8;
  const hole = rect ? { top: rect.top - pad, left: rect.left - pad, width: rect.width + pad * 2, height: rect.height + pad * 2 } : null;
  const bigHole = !!hole && hole.height > vh * 0.45;
  // Bulle : sous l'élément s'il est en haut, au-dessus s'il est en bas ; grand élément (page entière) → bulle en bas
  const below = hole && !bigHole ? hole.top + hole.height / 2 < vh / 2 : false;
  const bubblePos: React.CSSProperties = !hole ? { top: '50%', transform: 'translateY(-50%)' }
    : bigHole ? { bottom: 'calc(110px + env(safe-area-inset-bottom, 0px))' }
    : below ? { top: Math.min(hole.top + hole.height + 14, vh - 260) } : { bottom: Math.max(vh - hole.top + 14, 20) };
  const pct = Math.round(((i + 1) / steps.length) * 100);

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 2000, fontFamily: '"Geist", Inter, -apple-system, sans-serif' }} onClick={e => e.stopPropagation()}>
      <style>{'@keyframes dzTourRing{0%{box-shadow:0 0 0 0 rgba(61,107,255,.55)}100%{box-shadow:0 0 0 14px rgba(61,107,255,0)}}@keyframes dzTourIn{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}'}</style>
      {/* voile : plein si rien à montrer, sinon découpé autour de l'élément */}
      {hole && !bigHole ? (
        <div style={{ position: 'fixed', top: hole.top, left: hole.left, width: hole.width, height: hole.height, borderRadius: 18, boxShadow: '0 0 0 9999px rgba(3,4,10,0.78)', transition: 'all .3s ease', pointerEvents: 'none' }}>
          <div style={{ position: 'absolute', inset: 0, borderRadius: 18, border: '2px solid #3d6bff', animation: 'dzTourRing 1.4s ease-out infinite' }} />
        </div>
      ) : hole && bigHole ? (
        <div style={{ position: 'fixed', top: hole.top, left: hole.left, width: hole.width, height: hole.height, borderRadius: 22, boxShadow: '0 0 0 9999px rgba(3,4,10,0.55)', border: '2px solid rgba(61,107,255,0.7)', pointerEvents: 'none' }} />
      ) : (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(3,4,10,0.82)', backdropFilter: 'blur(6px)', WebkitBackdropFilter: 'blur(6px)' }} />
      )}
      {ready && (
        <div key={i} style={{ position: 'fixed', left: 14, right: 14, maxWidth: 480, margin: '0 auto', ...bubblePos, background: 'var(--dz-surface, #14151c)', color: 'var(--dz-text, #fff)', borderRadius: 24,
          padding: '18px 18px 14px', border: '1px solid var(--dz-card-line, rgba(255,255,255,0.1))', boxShadow: '0 30px 60px -20px rgba(0,0,0,0.7)', animation: 'dzTourIn .25s ease' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div style={{ flex: 1, height: 4, borderRadius: 2, background: 'rgba(255,255,255,0.1)', overflow: 'hidden' }}>
              <div style={{ width: `${pct}%`, height: '100%', background: 'linear-gradient(90deg, #3d6bff, #8b5cf6)', transition: 'width .3s' }} />
            </div>
            <span style={{ fontFamily: '"Geist Mono", monospace', fontSize: 11, color: 'var(--dz-muted, #999)' }}>{i + 1}/{steps.length}</span>
          </div>
          <div style={{ fontSize: 21, fontWeight: 620, letterSpacing: '-0.03em', marginTop: 12, lineHeight: 1.2 }}>{s.title}</div>
          <div style={{ fontSize: 15.5, lineHeight: 1.55, color: 'var(--dz-text, #fff)', opacity: 0.86, marginTop: 8, whiteSpace: 'pre-line' }}>{s.text}</div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 16 }}>
            {!last && <button onClick={onDone} style={{ background: 'none', border: 'none', color: 'var(--dz-faint, #888)', fontFamily: 'inherit', fontSize: 14, fontWeight: 600, cursor: 'pointer', padding: '10px 4px' }}>Passer</button>}
            <span style={{ flex: 1 }} />
            {i > 0 && <button onClick={() => go(-1)} style={{ minHeight: 46, padding: '0 18px', borderRadius: 99, border: '1px solid var(--dz-card-line, rgba(255,255,255,0.15))', background: 'transparent', color: 'var(--dz-text, #fff)', fontFamily: 'inherit', fontSize: 15, fontWeight: 600, cursor: 'pointer' }}>Retour</button>}
            <button onClick={() => go(1)} style={{ minHeight: 46, padding: '0 24px', borderRadius: 99, border: 'none', background: 'linear-gradient(135deg, #3d6bff, #8b5cf6)', color: '#fff', fontFamily: 'inherit', fontSize: 15.5, fontWeight: 620, cursor: 'pointer' }}>{i === 0 ? 'On y va' : last ? 'Terminer' : 'Suivant'}</button>
          </div>
        </div>
      )}
    </div>
  );
}
