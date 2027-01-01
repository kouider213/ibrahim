import { Suspense, useState, useEffect, useRef, useCallback } from 'react';
import DzaryxIcon from './ui/DzaryxLogo.tsx';
import { Icon, type IconName } from './ui/Icon.tsx';
import VoiceScreen, { prepareCallAudio } from './screens/VoiceScreen.tsx';
import CallOverlay from './CallOverlay.tsx';
import TextScreen from './screens/TextScreen.tsx';
import { AppTour, KARIM_TOUR } from './AppTour.tsx';
import CommandCenterScreen from './screens/CommandCenterScreen.tsx';
import ClientSheet, { type ClientRef } from './ClientSheet.tsx';
import { setSimActor, resumeWebPush, business, callApi, loginDevice, NeedCode, logoutDevice, setDeviceToken, getDeviceToken, refreshAssoc, getAssoc } from '../services/api.ts';
import { useAssoc } from './useAssoc.ts';
import { page, preloadPages, PageGuard, PageSkeleton } from './ui/PageGuard.tsx';
import { apiFetch } from '../services/api.ts';

// 18/12 : une page = un fichier chargé à la demande (avant : 1,6 Mo d'un coup au démarrage)
const BookingsScreen = page(() => import('./screens/BookingsScreen.tsx'));
const FleetScreen = page(() => import('./screens/FleetScreen.tsx'));
const RevenueScreen = page(() => import('./screens/RevenueScreen.tsx'));
const ClientsScreen = page(() => import('./screens/ClientsScreen.tsx'));
const DocumentsScreen = page(() => import('./screens/DocumentsScreen.tsx'));
const SettingsScreen = page(() => import('./screens/SettingsScreen.tsx'));
const CalendarScreen = page(() => import('./screens/CalendarScreen.tsx'));
const ImmoProScreen = page(() => import('./screens/ImmoProScreen.tsx'));
const TiktokScreen = page(() => import('./screens/TiktokScreen.tsx'));
const VenteAutoScreen = page(() => import('./screens/VenteAutoScreen.tsx'));
const OpportunitiesScreen = page(() => import('./screens/OpportunitiesScreen.tsx'));
const ReservationVoucherScreen = page(() => import('./screens/ReservationVoucherScreen.tsx'));
const DemandesScreen = page(() => import('./screens/DemandesScreen.tsx'));
const NewsletterScreen = page(() => import('./screens/NewsletterScreen.tsx'));
const CaisseScreen = page(() => import('./screens/CaisseScreen.tsx'));
const ReviewsScreen = page(() => import('./screens/ReviewsScreen.tsx'));
const BlogScreen = page(() => import('./screens/BlogScreen.tsx'));
const DevisScreen = page(() => import('./screens/DevisScreen.tsx'));
const ReponseScreen = page(() => import('./screens/ReponseScreen.tsx'));
const ForecastScreen = page(() => import('./screens/ForecastScreen.tsx'));
const ReengageScreen = page(() => import('./screens/ReengageScreen.tsx'));
const SocialScreen = page(() => import('./screens/SocialScreen.tsx'));
const SearchScreen = page(() => import('./screens/SearchScreen.tsx'));
const ParrainageScreen = page(() => import('./screens/ParrainageScreen.tsx'));
const PricingScreen = page(() => import('./screens/PricingScreen.tsx'));
const DemarchageScreen = page(() => import('./screens/DemarchageScreen.tsx'));
const SitesScreen = page(() => import('./screens/SitesScreen.tsx'));
const PartnersScreen = page(() => import('./screens/PartnersScreen.tsx'));
const BiensScreen = page(() => import('./screens/BiensScreen.tsx'));
const SocieteScreen = page(() => import('./screens/SocieteScreen.tsx'));
const AgencesScreen = page(() => import('./screens/AgencesScreen.tsx'));
const VisibiliteScreen = page(() => import('./screens/VisibiliteScreen.tsx'));
const ImportationScreen = page(() => import('./screens/ImportationScreen.tsx'));
const GestionScreen = page(() => import('./screens/GestionScreen.tsx'));
const LanguesScreen = page(() => import('./screens/LanguesScreen.tsx'));
const MemoireScreen = page(() => import('./screens/MemoireScreen.tsx'));
const OptionsScreen = page(() => import('./screens/OptionsScreen.tsx'));
const FlipScreen = page(() => import('./screens/FlipScreen.tsx'));
const PaiementsScreen = page(() => import('./screens/PaiementsScreen.tsx'));
const StudioScreen = page(() => import('./screens/StudioScreen.tsx'));
const CarteScreen = page(() => import('./screens/CarteScreen.tsx'));
const NexusScreen = page(() => import('./screens/NexusScreen.tsx'));
const PhoneCamScreen = page(() => import('./screens/PhoneCamScreen.tsx'));
const RouteScreen = page(() => import('./screens/RouteScreen.tsx'));
const GlobeScreen = page(() => import('./screens/GlobeScreen.tsx'));
const MondeScreen = page(() => import('./screens/MondeScreen.tsx'));
const FormeScreen = page(() => import('./screens/FormeScreen.tsx'));
const FennouScreen = page(() => import('./screens/FennouScreen.tsx'));
const LiberteScreen = page(() => import('./screens/LiberteScreen.tsx'));
const MonArgentScreen = page(() => import('./screens/MonArgentScreen.tsx'));
const StockScreen = page(() => import('./screens/StockScreen.tsx'));
const PlanningScreen = page(() => import('./screens/PlanningScreen.tsx'));
const AnalyseScreen = page(() => import('./screens/AnalyseScreen.tsx'));
const AlgerieScreen = page(() => import('./screens/AlgerieScreen.tsx'));
const VoyagesScreen = page(() => import('./screens/VoyagesScreen.tsx'));
const JarvisScreen = page(() => import('./screens/JarvisScreen.tsx'));
const AssocNotifsScreen = page(() => import('./screens/AssocNotifsScreen.tsx'));
const CoachScreen = page(() => import('./screens/CoachScreen.tsx'));
const JeuxScreen = page(() => import('./screens/JeuxScreen.tsx'));

export type Page =
  | 'voice' | 'text' | 'bookings' | 'planning' | 'fleet' | 'revenue'
  | 'clients' | 'documents' | 'calendar'
  | 'notifs' | 'settings' | 'immo' | 'vente' | 'tiktok' | 'deals' | 'leads' | 'newsletter' | 'caisse' | 'reviews' | 'blog' | 'devis' | 'reponse'
  | 'aujourdhui' | 'forecast' | 'reengage' | 'social' | 'search' | 'parrainage' | 'pricing' | 'opportunities' | 'voucher' | 'demarchage' | 'sites' | 'partners' | 'biens' | 'societe' | 'agences' | 'importation' | 'visibilite' | 'gestion' | 'paiements' | 'studio' | 'carte' | 'nexus' | 'globe' | 'camera' | 'route' | 'sport' | 'monde' | 'coach' | 'fennou' | 'liberte' | 'argent' | 'stocksnus' | 'analyse' | 'voyages' | 'algerie' | 'jeux' | 'jarvis' | 'langues' | 'options' | 'outils' | 'flip' | 'memoire' | 'plus';

// Onglets du bas : pas de bouton retour
const ROOT_PAGES: Page[] = ['voice', 'aujourdhui', 'text', 'leads', 'plus'];

type SimState = 'locked' | 'home' | 'login' | 'app';
type Actor = 'kouider' | 'houari' | 'karim';

// 29/11 : Karim (associé FIK) ne voit QUE ces pages — tout le reste est fermé, côté app ET côté serveur
const KARIM_ALL: Page[] = ['notifs', 'studio', 'planning', 'gestion', 'aujourdhui', 'voice', 'text', 'leads', 'fleet', 'immo', 'vente', 'revenue', 'clients', 'bookings', 'partners', 'sites', 'tiktok', 'devis', 'voucher', 'reponse', 'demarchage', 'reviews', 'reengage', 'parrainage', 'social', 'pricing', 'blog', 'newsletter', 'calendar', 'options', 'flip', 'settings', 'plus'];
// 18/12 soir : page cachée tant que Kouider n'a pas ouvert la rubrique (le serveur est fermé aussi)
const PAGE_SECTION: Partial<Record<Page, string>> = { calendar: 'agenda', reviews: 'site', parrainage: 'site', newsletter: 'site', blog: 'site', reengage: 'locations', demarchage: 'demarchage', sites: 'sites', tiktok: 'tiktok', social: 'tiktok', gestion: 'gestion', pricing: 'parc' };
const karimSees = (p: Page): boolean => getAssoc().lite ? p === 'voice' || p === 'text' : KARIM_ALL.includes(p) && (!PAGE_SECTION[p] || !!getAssoc().open?.includes(PAGE_SECTION[p]!));


const TABS: Array<{ id: Page; icon: string; label: string; kouiderOnly?: boolean; houariOnly?: boolean; group?: 'tool' }> = [
  // ── Barre du bas (essentiels) ──
  { id: 'aujourdhui',    icon: '☀️', label: "AUJOURD'HUI", kouiderOnly: true },
  { id: 'voice',         icon: '🎙️', label: 'VOIX'    },
  { id: 'text',          icon: '💬', label: 'CHAT'    },
  { id: 'leads',         icon: '📥', label: 'DEMANDES' },
  { id: 'fleet',         icon: '🚗', label: 'PARC'    },
  { id: 'revenue',       icon: '💰', label: 'CA'      },
  { id: 'clients',       icon: '👥', label: 'CLIENTS' },
  { id: 'settings',      icon: '⚙️', label: 'CONFIG'  },
  // ── Menu "⋯ Plus" (outils) ── (16/11 : FENNOU et ROUTE retirés du menu à la demande de Kouider, code gardé) (31/10 : JEUX et CARTE LIVE retirés du menu à la demande de Kouider, jamais utilisés ; code gardé, démo ?demo=carte intacte)
  { id: 'coach',         icon: '🏆', label: 'COACH',   kouiderOnly: true, group: 'tool' },
  { id: 'memoire',       icon: '🧠', label: 'MA MÉMOIRE', kouiderOnly: true, group: 'tool' },   // 30/12 : souvenirs, suppositions, connexions
  { id: 'jarvis',        icon: '🦾', label: 'JARVIS',  kouiderOnly: true, group: 'tool' },
  { id: 'search',        icon: '🔍', label: 'CHERCHER', group: 'tool' },
  { id: 'monde',         icon: '🌍', label: 'MON MONDE', kouiderOnly: true, group: 'tool' },
  { id: 'sport',         icon: '💪', label: 'FORME',   kouiderOnly: true, group: 'tool' },
  { id: 'langues',       icon: '🗣️', label: 'LANGUES', kouiderOnly: true, group: 'tool' },   // 25/12 : espagnol + anglais
  { id: 'liberte',       icon: '🕊️', label: 'LIBERTÉ', kouiderOnly: true, group: 'tool' },
  { id: 'argent',        icon: '💶', label: 'MON ARGENT', kouiderOnly: true, group: 'tool' },
  { id: 'stocksnus',     icon: '📦', label: 'STOCK SNUS', kouiderOnly: true, group: 'tool' },
  { id: 'analyse',       icon: '🧭', label: 'MON ANALYSE', kouiderOnly: true, group: 'tool' },
  { id: 'algerie',       icon: '🧭', label: 'MODE ALGÉRIE', kouiderOnly: true, group: 'tool' },   // 20/12
  { id: 'voyages',       icon: '🧳', label: 'MES VOYAGES', kouiderOnly: true, group: 'tool' },
  { id: 'nexus',         icon: '🖥️', label: 'MON PC',  kouiderOnly: true, group: 'tool' },
  { id: 'globe',         icon: '🌍', label: 'GLOBE',   kouiderOnly: true, group: 'tool' },
  { id: 'camera',        icon: '👁️', label: 'CAMÉRA → PC', kouiderOnly: true, group: 'tool' },
  { id: 'demarchage',    icon: '📤', label: 'DÉMARCHAGE', kouiderOnly: true, group: 'tool' },
  { id: 'outils',        icon: '🧰', label: 'MES OUTILS', kouiderOnly: true, group: 'tool' },   // 01/01/2027 : 100 réponses sur sa vie
  { id: 'options',       icon: '✨', label: 'OPTIONS', kouiderOnly: true, group: 'tool' },   // 18/12 : calculs, contrôles, messages prêts
  { id: 'partners',      icon: '🤝', label: 'PARTENAIRES', kouiderOnly: true, group: 'tool' },
  { id: 'biens',         icon: '🔑', label: 'MES BIENS', kouiderOnly: true, group: 'tool' },
  { id: 'societe',       icon: '🏢', label: 'MA SOCIÉTÉ', kouiderOnly: true, group: 'tool' },
  { id: 'sites',         icon: '🌐', label: 'SITES CLIENTS', kouiderOnly: true, group: 'tool' },
  { id: 'studio',        icon: '🎬', label: 'MONTAGE', kouiderOnly: true, group: 'tool' },
  { id: 'notifs',        icon: '🔔', label: 'NOTIFICATIONS', kouiderOnly: true, group: 'tool' },   // 18/12 : associé seulement (Kouider a Telegram)
  { id: 'tiktok',        icon: '📈', label: 'ÉQUIPE TIKTOK', kouiderOnly: true, group: 'tool' },
  { id: 'paiements',     icon: '💳', label: 'À PAYER', kouiderOnly: true, group: 'tool' },
  { id: 'devis',         icon: '🧮', label: 'DEVIS',   kouiderOnly: true, group: 'tool' },
  { id: 'voucher',       icon: '🧾', label: 'BON RÉSA', kouiderOnly: true, group: 'tool' },
  { id: 'reponse',       icon: '🗨️', label: 'RÉPONSE', kouiderOnly: true, group: 'tool' },
  { id: 'bookings',      icon: '📋', label: 'LOCATIONS', group: 'tool' },
  { id: 'planning',      icon: '🗓️', label: 'PLANNING', kouiderOnly: true, group: 'tool' },
  // 29/11 : PARC = voitures en location ; IMMOBILIER et VENTE AUTO = pages à part (avant : onglets du PARC + ACHAT en doublon)
  { id: 'immo',          icon: '🏠', label: 'IMMOBILIER', group: 'tool' },
  { id: 'agences',       icon: '📍', label: 'AGENCES', kouiderOnly: true, group: 'tool' },   // 19/12 : les villes où on loue
  { id: 'visibilite',    icon: '🔎', label: 'VISIBILITÉ', kouiderOnly: true, group: 'tool' },   // 26/12 : place sur Google, vrais visiteurs, quoi pousser
  { id: 'importation',   icon: '🚢', label: 'IMPORTATION', kouiderOnly: true, group: 'tool' },   // 26/12 : voitures importées, coûts, bateau, papiers, marge
  { id: 'gestion',       icon: '🗝️', label: 'GESTION DE BIENS', kouiderOnly: true, group: 'tool' },   // 04/12 : propriétaires qui nous confient leur bien
  { id: 'vente',         icon: '🏷️', label: 'VENTE AUTO', group: 'tool' },
  { id: 'flip',          icon: '🚘', label: 'ACHAT-REVENTE', kouiderOnly: true, group: 'tool' },   // 18/12 : voitures pas chères à revendre (AutoScout24 + 2ememain)
  { id: 'opportunities', icon: '💡', label: 'OPPORTUNITÉS', kouiderOnly: true, group: 'tool' },
  { id: 'calendar',      icon: '📅', label: 'AGENDA',  group: 'tool' },
  { id: 'caisse',        icon: '🧾', label: 'CAISSE',  kouiderOnly: true, group: 'tool' },
  { id: 'reviews',       icon: '⭐', label: 'AVIS',    kouiderOnly: true, group: 'tool' },
  { id: 'reengage',      icon: '🔁', label: 'RELANCE', kouiderOnly: true, group: 'tool' },
  { id: 'parrainage',    icon: '🎁', label: 'PARRAINAGE', kouiderOnly: true, group: 'tool' },
  { id: 'social',        icon: '📱', label: 'SOCIAL',  kouiderOnly: true, group: 'tool' },
  { id: 'forecast',      icon: '📈', label: 'PRÉVISION', kouiderOnly: true, group: 'tool' },
  { id: 'pricing',       icon: '🏷️', label: 'PRIX',    kouiderOnly: true, group: 'tool' },
  { id: 'newsletter',    icon: '📣', label: 'NEWS',    kouiderOnly: true, group: 'tool' },
  { id: 'blog',          icon: '✍️', label: 'BLOG',    kouiderOnly: true, group: 'tool' },
  { id: 'documents',     icon: '📄', label: 'DOCS',    kouiderOnly: true, group: 'tool' },
];

function getSavedSession(): { actor: Actor; user: string } | null {
  try {
    // Session valable seulement avec un jeton d'appareil remis par le serveur (connexion du 14/10/2026)
    if (!getDeviceToken()) return null;
    const s = localStorage.getItem('dzaryx_session');
    return s ? (JSON.parse(s) as { actor: Actor; user: string }) : null;
  } catch { return null; }
}

interface Notif { text: string; deepLink?: Page }

// « nexus-cloud » (notifications du PC cloud) = écran MON PC, directement sur le PC cloud
function resolveDeepLink(dl: string): Page {
  if (dl === 'nexus-cloud') {
    try { localStorage.setItem('dz:pc_target', 'cloud'); } catch { /* ignore */ }
    return 'nexus';
  }
  return dl as Page;
}

export default function Phone() {
  // Lien PC : ?carte=1 → ouvre directement la Carte live en grand
  const carteLink = typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('carte');
  // Dev seulement : ?page=xxx ouvre la page directement (captures d'écran du design)
  const devPage = (import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV && typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('page') as Page | null : null;
  const [page, setPageRaw]    = useState<Page>(devPage ?? (carteLink ? 'carte' : 'voice'));
  // 15/11 : vraie navigation — chaque page ouverte s'empile ; bouton ‹ en haut + geste retour iPhone (history) = page précédente
  const pageRef = useRef<Page>(page); pageRef.current = page;
  const histRef = useRef<Page[]>([]);
  const setPage = useCallback((p: Page) => {
    const prev = pageRef.current;
    if (p === prev) return;
    if (ROOT_PAGES.includes(p)) histRef.current = [];        // onglet du bas = on repart de zéro
    else { histRef.current.push(prev); if (histRef.current.length > 30) histRef.current.shift(); }
    try { window.history.pushState({ dz: p }, ''); } catch { /* ignore */ }
    pageRef.current = p; setPageRaw(p);
  }, []);
  const goBack = useCallback(() => {
    const prev = histRef.current.pop();
    if (prev) { pageRef.current = prev; setPageRaw(prev); }
  }, []);
  useEffect(() => {
    const onPop = () => goBack();
    window.addEventListener('popstate', onPop);
    // Fiche client depuis n'importe quelle page
    const onClient = (e: Event) => setClientRef((e as CustomEvent<ClientRef>).detail);
    window.addEventListener('dz:client', onClient as EventListener);
    const onGo = (e: Event) => setPage((e as CustomEvent<Page>).detail);
    window.addEventListener('dz:go', onGo as EventListener);
    return () => { window.removeEventListener('popstate', onPop); window.removeEventListener('dz:client', onClient as EventListener); window.removeEventListener('dz:go', onGo as EventListener); };
  }, [goBack, setPage]);
  const [clientRef, setClientRef] = useState<ClientRef | null>(null);
  const [reloads, setReloads] = useState(0);   // « Réessayer » ou accès refusé : la page se recharge en entier
  useEffect(() => { const on = () => setReloads(n => n + 1); window.addEventListener('dz:denied', on); return () => window.removeEventListener('dz:denied', on); }, []);
  const [showOnboard, setShowOnboard] = useState<boolean>(() => { try { return !localStorage.getItem('dz:onboarded'); } catch { return false; } });
  // 29/11 visite guidée (1er lancement de Karim, ?tour=1, ou « Revoir la visite » dans Réglages)
  const [showTour, setShowTour] = useState<boolean>(() => { try { return new URLSearchParams(window.location.search).get('tour') === '1'; } catch { return false; } });
  useEffect(() => { const h = () => setShowTour(true); window.addEventListener('dz:tour', h); return () => window.removeEventListener('dz:tour', h); }, []);
  const [wsOk, setWsOk]       = useState(false);
  // Hors de la page vocale (pas de socket), une lecture réussie suffit pour afficher « EN LIGNE »
  useEffect(() => {
    const onNet = (e: Event) => setWsOk(!(e as CustomEvent).detail);
    window.addEventListener('dz:offline', onNet as EventListener);
    return () => window.removeEventListener('dz:offline', onNet as EventListener);
  }, []);
  const [notif, setNotif]     = useState<Notif | null>(null);
  // Appels Dzaryx : ringing = « Dzaryx t'appelle » à l'écran ; activeCall = conversation en cours (écran Voix)
  const [ringing, setRinging]       = useState<{ id: string; reason: string } | null>(null);
  const [activeCall, setActiveCall] = useState<{ id?: string; incoming: boolean; key: number } | null>(null);
  const notifTimerRef         = useRef<ReturnType<typeof setTimeout> | null>(null);

  const session = getSavedSession();
  const [simState, setSimState]         = useState<SimState>(session ? 'app' : 'login');
  const [powering, setPowering]         = useState(false);
  // Le bon compte avant le 1er affichage : une page ouverte depuis une notification lisait le chat de l'autre compte (refusé)
  const [loggedActor, setLoggedActor]   = useState<Actor | null>(() => { if (session?.actor) setSimActor(session.actor); return session?.actor ?? null; });
  // 29/11 : lien partagé à Karim = …/ibrahim/?u=karim → identifiant déjà rempli
  const [loginUser, setLoginUser]       = useState(() => { try { return (new URLSearchParams(window.location.search).get('u') ?? '').replace(/[^a-z0-9]/gi, '').slice(0, 20); } catch { return ''; } });
  const [loginPass, setLoginPass]       = useState('');
  const [loginErr, setLoginErr]         = useState('');
  const [loginLoading, setLoginLoading] = useState(false);
  const passRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (loggedActor) {
      setSimActor(loggedActor);
      void resumeWebPush(); // silencieux : re-souscrit si déjà autorisé (jamais de prompt hors gesture). L'associé reçoit SES notifications FIK (18/12), jamais celles de Kouider
      if (loggedActor === 'karim') return;   // 29/11 : sa position n'est pas partagée
      // Détection GPS AUTO au démarrage de l'app (silencieux) : rafraîchit la position
      // si la permission est déjà accordée → le fuseau/les trajets suivent où tu es.
      if (navigator.geolocation) {
        const auto = () => navigator.geolocation.getCurrentPosition(
          pos => { void business.shareLocation(pos.coords.latitude, pos.coords.longitude).catch(() => {}); },
          () => {}, { timeout: 10000, enableHighAccuracy: false },
        );
        const np = navigator.permissions;
        if (np?.query) np.query({ name: 'geolocation' as PermissionName }).then(p => { if (p.state === 'granted') auto(); }).catch(() => {});
        else auto();
      }
    }
  }, [loggedActor]);

  useEffect(() => {
    const handler = (e: Event) => {
      const { text, deepLink } = (e as CustomEvent<{ text: string; deepLink?: string }>).detail;
      if (notifTimerRef.current) clearTimeout(notifTimerRef.current);
      setNotif({ text, deepLink: deepLink ? resolveDeepLink(deepLink) : undefined });
      notifTimerRef.current = setTimeout(() => setNotif(null), 5000);
    };
    window.addEventListener('Dzaryx:notify', handler);

    // SW notificationclick → navigate to deepLink page
    const swHandler = (e: MessageEvent) => {
      if ((e.data as { type?: string } | null)?.type === 'NOTIF_CLICK') {
        const dl = (e.data as { deepLink?: string }).deepLink;
        if (dl && dl !== 'call') setPage(resolveDeepLink(dl));   // 'call' : géré par l'écran d'appel
        setSimState('app');
      }
    };
    navigator.serviceWorker?.addEventListener('message', swHandler);

    return () => {
      window.removeEventListener('Dzaryx:notify', handler);
      navigator.serviceWorker?.removeEventListener('message', swHandler);
      if (notifTimerRef.current) clearTimeout(notifTimerRef.current);
    };
  }, []);

  // ── Appels Dzaryx ─────────────────────────────────────────────────────────
  const activeCallRef = useRef(activeCall);
  activeCallRef.current = activeCall;
  const checkPendingCall = () => {
    if (!getSavedSession() || activeCallRef.current || getSavedSession()?.actor === 'karim') return;
    callApi.pending()
      .then(r => { if (r.call && !activeCallRef.current) setRinging({ id: r.call.id, reason: r.call.reason }); })
      .catch(() => {});
  };

  useEffect(() => {
    // App lancée depuis une notif (app fermée) : ?deeplink=<page> ou ?deeplink=call
    const dl = new URLSearchParams(window.location.search).get('deeplink');
    if (dl) {
      if (dl === 'call') checkPendingCall();
      else if (dl === 'nexus-cloud') setPage(resolveDeepLink(dl));
      else if (TABS.some(t => t.id === dl)) setPage(dl as Page);
      try { window.history.replaceState(null, '', window.location.pathname); } catch { /* ignore */ }
    } else {
      checkPendingCall();   // ouverte depuis l'écran d'accueil pendant que Dzaryx appelle
    }
    const onIncoming = (e: Event) => {
      const d = (e as CustomEvent<{ id: string; reason: string }>).detail;
      if (!activeCallRef.current) setRinging(d);
    };
    const onSw = (e: MessageEvent) => {
      const m = e.data as { type?: string; deepLink?: string } | null;
      if (m?.type === 'NOTIF_CLICK' && m.deepLink === 'call') checkPendingCall();
    };
    const onVisible = () => { if (document.visibilityState === 'visible') checkPendingCall(); };
    window.addEventListener('Dzaryx:incoming_call', onIncoming);
    navigator.serviceWorker?.addEventListener('message', onSw);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('Dzaryx:incoming_call', onIncoming);
      navigator.serviceWorker?.removeEventListener('message', onSw);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Sonnerie sans réponse → s'arrête après 3 min (comme côté serveur)
  useEffect(() => {
    if (!ringing) return;
    const t = setTimeout(() => setRinging(null), 180_000);
    return () => clearTimeout(t);
  }, [ringing]);

  // Quitter l'écran Voix pendant un appel = raccrocher
  useEffect(() => { if (page !== 'voice' && activeCall) setActiveCall(null); }, [page]); // eslint-disable-line react-hooks/exhaustive-deps

  const answerCall = () => {
    prepareCallAudio();                 // dans le tap : iOS débloque son + micro
    const id = ringing?.id;
    setRinging(null);
    setSimState('app');
    setPage('voice');
    setActiveCall({ id, incoming: true, key: Date.now() });
  };
  const declineCall = () => {
    const id = ringing?.id;
    setRinging(null);
    void callApi.decline(id).catch(() => {});
  };
  const startCall = () => {
    prepareCallAudio();
    setActiveCall({ incoming: false, key: Date.now() });
  };

  const unlock  = () => setSimState('home');
  const openApp = () => setSimState('login');

  const logout = () => {
    setPowering(true);
    void logoutDevice();
    setTimeout(() => {
      localStorage.removeItem('dzaryx_session');
      setLoggedActor(null);
      setLoginUser('');
      setLoginPass('');
      setSimState('login');
      setPowering(false);
    }, 900);
  };

  // Identifiant + mot de passe vérifiés par le serveur → jeton propre à ce téléphone
  const [loginCode, setLoginCode] = useState<string | null>(null), [codeInfo, setCodeInfo] = useState('');   // null = pas de code demandé
  const doLogin = async (resend = false) => {
    setLoginLoading(true); setLoginErr('');
    try {
      const { token, actor: who } = await loginDevice(loginUser.toLowerCase().trim(), loginPass, resend ? undefined : loginCode || undefined);
      setDeviceToken(token);
      setLoggedActor(who);
      setSimActor(who);
      localStorage.setItem('dzaryx_session', JSON.stringify({ actor: who, user: loginUser.toLowerCase().trim() }));
      setLoginPass(''); setLoginCode(null);
      setSimState('app');
      setPage(who === 'karim' ? 'aujourdhui' : 'voice');
      void resumeWebPush(); // silencieux ; le prompt se fait via le bouton Réglages (geste iOS)
    } catch (e) {
      if (e instanceof NeedCode && (resend || !loginCode)) { setLoginCode(''); setCodeInfo(e.message); return; }
      setLoginErr(e instanceof Error ? e.message : 'Connexion impossible');
      setTimeout(() => setLoginErr(''), /suspendu|Trop/.test(String((e as Error)?.message)) ? 9000 : 4000);
    } finally {
      setLoginLoading(false);
    }
  };

  // Jeton refusé par le serveur (appareil déconnecté à distance, mot de passe changé) → retour à la connexion
  useEffect(() => {
    const onExpired = () => {
      setDeviceToken(null);
      localStorage.removeItem('dzaryx_session');
      setLoggedActor(null);
      setSimState('login');
    };
    window.addEventListener('dz:auth-expired', onExpired);
    return () => window.removeEventListener('dz:auth-expired', onExpired);
  }, []);

  const newLeads = useNewLeads(simState === 'app', page);
  useAssoc();   // les pages de l'associé apparaissent dès que Kouider ouvre une rubrique
  useEffect(() => {
    if (simState !== 'app') return;
    void refreshAssoc();
    const on = () => { if (document.visibilityState === 'visible') void refreshAssoc(); };
    document.addEventListener('visibilitychange', on); return () => document.removeEventListener('visibilitychange', on);
  }, [simState]);
  useEffect(() => {   // 18/12 soir : ce qu'il avait gardé en mémoire avant la nouvelle règle est effacé de son téléphone
    if (loggedActor !== 'karim') return;
    try { if (localStorage.getItem('dz:scope') === '1') return; for (const k of Object.keys(localStorage)) if (k.startsWith('dz:cache:') || k === 'dz:tour:karim') localStorage.removeItem(k); localStorage.setItem('dz:scope', '1'); } catch { /* */ }
  }, [loggedActor]);   // 30/11 : nom + état de l'associé

  useEffect(() => {   // 1er lancement de Karim : visite guidée de toute l'app
    if (simState !== 'app' || loggedActor !== 'karim') return;
    try { if (!localStorage.getItem('dz:tour:karim')) setShowTour(true); } catch { /* ignore */ }
  }, [simState, loggedActor]);
  const actor = loggedActor ?? 'kouider';

  const houariOnlyPages: Page[] = [];
  const kouiderOnlyPages: Page[] = ['memoire', 'langues', 'agences', 'importation', 'visibilite', 'notifs', 'options', 'outils', 'flip', 'planning', 'argent', 'stocksnus', 'analyse', 'voyages', 'algerie', 'coach', 'jarvis', 'jeux', 'fennou', 'liberte', 'documents', 'demarchage', 'sites', 'partners', 'biens', 'societe', 'gestion', 'paiements', 'studio', 'tiktok', 'carte', 'camera', 'route'];

  const safePage: Page = (() => {
    if (actor === 'karim') return karimSees(page) ? page : 'voice';
    if (actor === 'houari' && kouiderOnlyPages.includes(page)) return 'voice';
    if (actor === 'kouider' && houariOnlyPages.includes(page)) return 'voice';
    return page;
  })();

  const exitFennou = useCallback(() => setPage('plus'), []);

  useEffect(() => (simState === 'app' ? preloadPages() : undefined), [simState]);

  const renderScreen = () => {
    switch (safePage) {
      case 'voice':         return <VoiceScreen onNavigateText={() => setPage('text')} onWsStatus={setWsOk} actor={actor}
                                call={activeCall ?? undefined} onHangup={() => setActiveCall(null)} onStartCall={startCall} />;
      case 'text':          return <TextScreen onNavigateVoice={() => setPage('voice')} actor={actor} />;
      case 'bookings':      return <BookingsScreen actor={actor} />;
      case 'planning':      return <PlanningScreen />;
      case 'fleet':         return <FleetScreen actor={actor} />;
      case 'revenue':       return <RevenueScreen actor={actor} />;
      case 'clients':       return <ClientsScreen />;
      case 'leads':         return <DemandesScreen />;
      case 'newsletter':    return <NewsletterScreen />;
      case 'caisse':        return <CaisseScreen />;
      case 'reviews':       return <ReviewsScreen />;
      case 'blog':          return <BlogScreen />;
      case 'devis':         return <DevisScreen />;
      case 'voucher':       return <ReservationVoucherScreen />;
      case 'reponse':       return <ReponseScreen />;
      case 'aujourdhui':    return <CommandCenterScreen actor={actor} />;
      case 'forecast':      return <ForecastScreen />;
      case 'reengage':      return <ReengageScreen />;
      case 'social':        return <SocialScreen />;
      case 'search':        return <SearchScreen onOpen={(p) => setPage(p as Page)} pages={TABS.filter(t => t.id !== 'search' && (actor === 'karim' ? karimSees(t.id) : t.id !== 'notifs') && (!t.kouiderOnly || actor === 'kouider' || actor === 'karim') && (!t.houariOnly || actor === 'houari')).map(t => ({ id: t.id, name: TOOL_INFO[t.id]?.name ?? t.label.charAt(0) + t.label.slice(1).toLowerCase(), hint: TOOL_INFO[t.id]?.hint ?? '' }))} />;
      case 'parrainage':    return <ParrainageScreen />;
      case 'pricing':       return <PricingScreen />;
      case 'nexus':         return <NexusScreen />;
      case 'demarchage':    return <DemarchageScreen onOpen={(p) => setPage(p as Page)} />;
      case 'sites':         return <SitesScreen />;
      case 'partners':      return <PartnersScreen actor={actor} />;
      case 'biens':         return <BiensScreen />;
      case 'societe':       return <SocieteScreen />;
      case 'agences':       return <AgencesScreen />;
      case 'visibilite':    return <VisibiliteScreen />;
      case 'importation':   return <ImportationScreen />;
      case 'gestion':       return <GestionScreen />;
      case 'memoire':       return <MemoireScreen />;
      case 'outils':        return <OptionsScreen key="outils" vie />;
      case 'options':       return <OptionsScreen key="options" />;
      case 'flip':          return <FlipScreen />;
      case 'paiements':     return <PaiementsScreen />;
      case 'studio':        return <StudioScreen />;
      case 'notifs':        return <AssocNotifsScreen onOpen={p => setPage(resolveDeepLink(p))} />;
      case 'tiktok':        return <TiktokScreen />;
      case 'camera':        return <PhoneCamScreen />;
      case 'route':         return <RouteScreen />;
      case 'globe':         return <GlobeScreen />;
      case 'monde':         return <MondeScreen onExit={exitFennou} />;
      case 'sport':         return <FormeScreen onExit={exitFennou} />;
      case 'fennou':        return <FennouScreen onExit={exitFennou} />;
      case 'liberte':       return <LiberteScreen />;
      case 'argent':        return <MonArgentScreen />;
      case 'stocksnus':     return <StockScreen />;
      case 'analyse':       return <AnalyseScreen />;
      case 'voyages':       return <VoyagesScreen />;
      case 'langues':       return <LanguesScreen />;
      case 'algerie':       return <AlgerieScreen />;
      case 'jeux':          return <JeuxScreen onExit={exitFennou} />;
      case 'coach':         return <CoachScreen onAsk={(prompt) => { try { localStorage.setItem('dz:ask_prompt', prompt); } catch { /* ignore */ } setPage('text'); }} />;
      case 'jarvis':        return <JarvisScreen onAsk={(prompt) => { try { localStorage.setItem('dz:ask_prompt', prompt); } catch { /* ignore */ } setPage('text'); }} />;
      case 'carte':         return <CarteScreen actor={actor} startFull={carteLink} onOpen={(p) => setPage(p as Page)} onAsk={(prompt) => { try { localStorage.setItem('dz:ask_prompt', prompt); } catch { /* ignore */ } setPage('text'); }} />;
      case 'plus':          return <ToolsGrid onOpen={setPage} actor={actor} />;
      case 'documents':     return <DocumentsScreen />;
      case 'calendar':      return <CalendarScreen />;
      case 'settings':      return <SettingsScreen />;
      case 'immo':          return <ImmoProScreen actor={actor} />;
      case 'vente':
      case 'deals':         return <VenteAutoScreen actor={actor} />;
      case 'opportunities': return <OpportunitiesScreen onAsk={(prompt) => { try { localStorage.setItem('dz:ask_prompt', prompt); } catch { /* ignore */ } setPage('text'); }} />;
    }
  };

  const actorCol  = actor === 'houari' ? '#7a3cff' : actor === 'karim' ? '#12b76a' : '#2f5bff';
  const actorInit = actor === 'houari' ? 'H' : actor === 'karim' ? 'Ka' : 'K';

  return (
    <div style={{
      width: '100%',
      height: '100%',
      display: 'flex',
      flexDirection: 'column',
      // 26/12 : la même lumière neutre sur toutes les pages (une couleur par page faisait patchwork)
      background: simState === 'app'
        ? 'radial-gradient(90% 34% at 50% -10%, rgba(var(--dz-ink-rgb),0.055), transparent 72%), var(--dz-bg)'
        : 'var(--dz-bg)',
      transition: 'background .5s',
      position: 'relative',
    }}>
      {simState === 'locked' && (
        <LockScreen onUnlock={unlock} />
      )}

      {simState === 'home' && (
        <HomeScreen onOpenApp={openApp} />
      )}

      {simState === 'login' && (
        <LoginScreen
          user={loginUser} pass={loginPass}
          onUser={setLoginUser} onPass={setLoginPass}
          onLogin={() => void doLogin()} loading={loginLoading} error={loginErr}
          code={loginCode} info={codeInfo} onCode={setLoginCode} onResend={() => void doLogin(true)} onBack={() => { setLoginCode(null); setLoginPass(''); }}
          passRef={passRef}
        />
      )}

      {simState === 'app' && (
        <>
          <StatusBar wsOk={wsOk} page={safePage} actorCol={actorCol} actorInit={actorInit} onLogout={logout}
            onBack={!ROOT_PAGES.includes(safePage) && histRef.current.length ? () => window.history.back() : undefined} />
          <OfflineBanner />
          <LoadFailBanner page={safePage} onRetry={() => setReloads(n => n + 1)} />
          <div data-tour="page" style={{ flex: 1, overflow: 'hidden', position: 'relative', paddingBottom: DOCK_PAD.includes(safePage) ? 'calc(84px + env(safe-area-inset-bottom, 0px))' : 0 }}>
            <PageGuard id={safePage} onHome={() => setPage(actor === 'houari' ? 'voice' : safePage === 'aujourdhui' ? 'plus' : 'aujourdhui')}><Suspense key={reloads} fallback={<PageSkeleton />}>{renderScreen()}</Suspense></PageGuard>
          </div>
          <NavBar leads={newLeads} page={safePage} onPage={setPage} actor={loggedActor ?? 'kouider'} />
          {clientRef && <ClientSheet client={clientRef} onClose={() => setClientRef(null)} actor={loggedActor ?? 'kouider'} />}
          {showTour && <AppTour steps={KARIM_TOUR.filter(s => !s.page || karimSees(s.page as Page))} onPage={p => setPage(p as Page)} onDone={() => { try { localStorage.setItem(`dz:tour:${loggedActor ?? 'kouider'}`, '1'); localStorage.setItem('dz:onboarded', '1'); } catch { /* ignore */ } setShowTour(false); setShowOnboard(false); setPage('aujourdhui'); }} />}
          {showOnboard && !showTour && loggedActor !== 'karim' && <Onboarding onDone={() => { try { localStorage.setItem('dz:onboarded', '1'); } catch { /* ignore */ } setShowOnboard(false); }} />}
        </>
      )}

      {powering && (
        <div style={{
          position: 'absolute', inset: 0, zIndex: 20,
          background: 'var(--dz-bg)',
          display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
          gap: 16,
          animation: 'fadeIn 0.3s ease',
        }}>
          <DzaryxIcon size={64} glow />
          <div style={{ fontFamily: '"Geist", Inter, sans-serif', fontSize: 14, fontWeight: 600, color: 'var(--dz-muted)' }}>
            Déconnexion…
          </div>
        </div>
      )}

      {/* Dzaryx t'appelle */}
      {ringing && simState === 'app' && (
        <CallOverlay reason={ringing.reason} onAnswer={answerCall} onDecline={declineCall} />
      )}

      {/* Notification banner : pastille blanche flottante */}
      {notif && simState === 'app' && (
        <div style={{
          position: 'absolute', top: 'calc(env(safe-area-inset-top, 0px) + 8px)', left: 10, right: 10, zIndex: 30,
          background: 'var(--dz-surface)', borderRadius: 22, padding: '12px 12px 12px 14px',
          display: 'flex', alignItems: 'center', gap: 12,
          boxShadow: '0 2px 4px rgba(var(--dz-shadow-rgb),0.06), 0 24px 50px -18px rgba(var(--dz-shadow-rgb),0.4)',
          animation: 'fadeIn 0.25s ease',
        }}>
          <div style={{ width: 42, height: 42, borderRadius: '50%', background: 'var(--dz-bg)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 19, flexShrink: 0 }}>
            {notif.text.startsWith('🚨') || notif.text.startsWith('🔴') ? '🚨'
              : notif.text.startsWith('💰') ? '💰'
              : notif.text.startsWith('☀️') ? '☀️'
              : '🔔'}
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontFamily: '"Geist", Inter, sans-serif', fontSize: 12, fontWeight: 620, color: '#2f5bff', marginBottom: 2 }}>
              Dzaryx
            </div>
            <div style={{ fontFamily: '"Geist", Inter, system-ui, sans-serif', fontSize: 14.5, fontWeight: 600, color: 'var(--dz-text)', overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' }}>
              {notif.text.replace(/^[^\s]+\s/, '').slice(0, 60)}
            </div>
          </div>
          {notif.deepLink && (
            <button
              onClick={() => { setPage(notif.deepLink!); setNotif(null); }}
              style={{ background: 'var(--dz-ink)', border: 'none', borderRadius: 99, padding: '0 16px', minHeight: 40, cursor: 'pointer', fontFamily: '"Geist", Inter, sans-serif', fontSize: 13.5, fontWeight: 620, color: 'var(--dz-on-ink)', flexShrink: 0 }}
            >
              Voir
            </button>
          )}
          <button
            onClick={() => setNotif(null)}
            aria-label="Fermer"
            style={{ width: 32, height: 32, borderRadius: '50%', background: 'rgba(var(--dz-ink-rgb),0.06)', border: 'none', cursor: 'pointer', color: 'var(--dz-muted)', fontSize: 15, flexShrink: 0 }}
          >
            ×
          </button>
        </div>
      )}
    </div>
  );
}

// ─── Lock Screen ──────────────────────────────────────────────────────────────

function LockScreen({ onUnlock }: { onUnlock: () => void }) {
  return (
    <div role="button" tabIndex={0}
      onClick={onUnlock}
      style={{
        flex: 1,
        background: 'radial-gradient(ellipse at 50% 30%, var(--dz-surface) 0%, var(--dz-bg) 50%, #000000 100%)',
        display: 'flex', flexDirection: 'column', alignItems: 'center',
        cursor: 'pointer', position: 'relative', overflow: 'hidden',
        userSelect: 'none',
        paddingTop: 'env(safe-area-inset-top, 0px)',
        paddingBottom: 'env(safe-area-inset-bottom, 0px)',
      }}
    >
      {/* Grid */}
      <div style={{
        position: 'absolute', inset: 0, zIndex: 0,
        backgroundImage: `
          linear-gradient(rgba(47,91,255,0.035) 1px, transparent 1px),
          linear-gradient(90deg, rgba(47,91,255,0.035) 1px, transparent 1px)
        `,
        backgroundSize: '44px 44px',
        maskImage: 'radial-gradient(ellipse 70% 70% at 50% 40%, black 20%, transparent 100%)',
      }} />
      {/* Ambient glow center */}
      <div style={{
        position: 'absolute', top: '28%', left: '50%',
        transform: 'translate(-50%, -50%)',
        width: 300, height: 300,
        background: 'radial-gradient(circle, rgba(47,91,255,0.07) 0%, transparent 70%)',
        zIndex: 0,
      }} />

      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 32, zIndex: 1 }}>
        {/* Time */}
        <div style={{ textAlign: 'center' }}>
          <div style={{
            fontFamily: 'Manrope, Inter, sans-serif', fontSize: 72, fontWeight: 620,
            color: 'var(--dz-text)', letterSpacing: '-0.03em', lineHeight: 1,
            textShadow: '0 0 40px rgba(47,91,255,0.113)',
          }}>
            {getTime()}
          </div>
          <div style={{
            fontFamily: 'Inter, -apple-system, sans-serif', fontSize: 13, fontWeight: 400,
            color: 'rgba(var(--dz-ink-rgb),0.35)', marginTop: 10, letterSpacing: '0.06em',
          }}>
            {new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })}
          </div>
        </div>

        {/* Icon with halo */}
        <div style={{ position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div style={{
            position: 'absolute', width: 140, height: 140, borderRadius: '50%',
            border: '1px solid rgba(47,91,255,0.12)',
            animation: 'halo-breathe 3s ease-in-out infinite',
            top: '50%', left: '50%',
            transform: 'translate(-50%, -50%)',
          }} />
          <div style={{
            position: 'absolute', width: 110, height: 110, borderRadius: '50%',
            background: 'radial-gradient(circle, rgba(47,91,255,0.08) 0%, transparent 70%)',
            top: '50%', left: '50%',
            transform: 'translate(-50%, -50%)',
            animation: 'halo-breathe 3s ease-in-out infinite',
          }} />
          <DzaryxIcon size={88} glow />
        </div>

        <div style={{
          fontFamily: 'Inter, -apple-system, sans-serif', fontSize: 11, fontWeight: 500,
          color: 'rgba(47,91,255,0.4)', letterSpacing: '0.3em',
          textTransform: 'uppercase',
        }}>
          Appuyer pour continuer
        </div>
      </div>

      <div style={{ paddingBottom: 28, zIndex: 1 }}>
        <div style={{ width: 40, height: 5, borderRadius: 3, background: 'rgba(var(--dz-ink-rgb),0.112)' }} />
      </div>
    </div>
  );
}

// ─── Home Screen ──────────────────────────────────────────────────────────────

function HomeScreen({ onOpenApp }: { onOpenApp: () => void }) {
  return (
    <div style={{
      flex: 1,
      background: 'radial-gradient(ellipse at 50% 25%, var(--dz-surface) 0%, var(--dz-bg) 55%, #000 100%)',
      display: 'flex', flexDirection: 'column',
      position: 'relative', overflow: 'hidden',
      paddingTop: 'env(safe-area-inset-top, 0px)',
      paddingBottom: 'env(safe-area-inset-bottom, 0px)',
    }}>
      <div style={{
        position: 'absolute', inset: 0, zIndex: 0,
        backgroundImage: `
          linear-gradient(rgba(47,91,255,0.03) 1px, transparent 1px),
          linear-gradient(90deg, rgba(47,91,255,0.03) 1px, transparent 1px)
        `,
        backgroundSize: '48px 48px',
        maskImage: 'radial-gradient(ellipse 80% 60% at 50% 30%, black 10%, transparent 100%)',
      }} />

      {/* Top time */}
      <div style={{ textAlign: 'center', paddingTop: 24, zIndex: 1 }}>
        <div style={{ fontFamily: 'Manrope, Inter, sans-serif', fontSize: 40, fontWeight: 620, color: 'var(--dz-text)', textShadow: '0 0 24px rgba(47,91,255,0.09)' }}>
          {getTime()}
        </div>
        <div style={{ fontFamily: 'Inter, -apple-system, sans-serif', fontSize: 12, fontWeight: 400, color: 'rgba(var(--dz-ink-rgb),0.34)', marginTop: 6, letterSpacing: '0.04em' }}>
          {new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })}
        </div>
      </div>

      {/* App icon */}
      <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1 }}>
        <button
          onClick={onOpenApp}
          style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14 }}>
            <div style={{ position: 'relative' }}>
              <div style={{
                position: 'absolute', inset: -16, borderRadius: '50%',
                background: 'radial-gradient(circle, rgba(47,91,255,0.12) 0%, transparent 70%)',
                animation: 'halo-breathe 3s ease-in-out infinite',
              }} />
              <div style={{
                borderRadius: 28, overflow: 'hidden',
                boxShadow: '0 0 30px rgba(47,91,255,0.135), 0 0 60px rgba(47,91,255,0.045), 0 8px 32px rgba(15,17,30,0.132)',
                border: '1px solid rgba(47,91,255,0.25)',
              }}>
                <DzaryxIcon size={108} />
              </div>
            </div>
            <div style={{ textAlign: 'center' }}>
              <div style={{ fontFamily: 'Manrope, Inter, sans-serif', fontSize: 14, fontWeight: 620, color: 'rgb(12,14,26)', letterSpacing: '0.3em' }}>
                DZARYX
              </div>
              <div style={{ fontFamily: 'Inter, -apple-system, sans-serif', fontSize: 11, color: 'rgba(47,91,255,0.5)', marginTop: 3, letterSpacing: '0.08em' }}>
                Assistant IA · Fik Conciergerie
              </div>
            </div>
          </div>
        </button>
      </div>

      <div style={{ paddingBottom: 28, display: 'flex', flexDirection: 'column', alignItems: 'center', zIndex: 1 }}>
        <div style={{ width: 40, height: 5, borderRadius: 3, background: 'rgba(var(--dz-ink-rgb),0.112)' }} />
      </div>
    </div>
  );
}

// ─── Login Screen ─────────────────────────────────────────────────────────────

function LoginScreen({
  user, pass, onUser, onPass, onLogin, loading, error, passRef, code, info, onCode, onResend, onBack
}: {
  code: string | null; info: string; onCode: (s: string) => void; onResend: () => void; onBack: () => void;
  user: string; pass: string;
  onUser: (s: string) => void; onPass: (s: string) => void;
  onLogin: () => void; loading: boolean; error: string;
  passRef: React.RefObject<HTMLInputElement | null>;
}) {
  const ready = !!user && !!pass && !loading && (code === null || code.length === 6);
  const label: React.CSSProperties = { fontFamily: 'Inter, -apple-system, sans-serif', fontSize: 13, fontWeight: 600, color: 'var(--dz-muted)' };
  return (
    <div style={{
      flex: 1, background: 'var(--dz-bg)', display: 'flex', flexDirection: 'column', justifyContent: 'center',
      padding: '0 24px', paddingTop: 'env(safe-area-inset-top, 0px)', paddingBottom: 'env(safe-area-inset-bottom, 0px)',
    }}>
      <div style={{ width: '100%', maxWidth: 400, margin: '0 auto', animation: 'fadeUp 0.5s ease both' }}>
        <DzaryxIcon size={64} glow />
        <div style={{ fontFamily: 'Manrope, Inter, sans-serif', fontSize: 34, fontWeight: 660, color: 'var(--dz-text)', letterSpacing: '-0.045em', lineHeight: 1.05, marginTop: 26 }}>
          Bon retour<br />sur Dzaryx
        </div>
        <div style={{ fontFamily: 'Inter, -apple-system, sans-serif', fontSize: 15, color: 'var(--dz-muted)', marginTop: 10 }}>
          FIK Conciergerie · Oran
        </div>

        <div style={{ marginTop: 30, background: 'var(--dz-surface)', borderRadius: 28, padding: '22px 18px 18px', display: 'flex', flexDirection: 'column', gap: 14, boxShadow: '0 1px 2px rgba(var(--dz-shadow-rgb),0.04), 0 20px 44px -24px rgba(var(--dz-shadow-rgb),0.25)' }}>
          {code !== null ? <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
            <label style={label} htmlFor="dz-code">Code reçu sur Telegram</label>
            <input id="dz-code" autoFocus value={code} inputMode="numeric" autoComplete="one-time-code" placeholder="6 chiffres"
              onChange={e => onCode(e.target.value.replace(/\D/g, '').slice(0, 6))} onKeyDown={e => { if (e.key === 'Enter' && ready) onLogin(); }}
              style={{ ...loginInputStyle, letterSpacing: code ? '0.3em' : undefined, textAlign: 'center' }} />
            <div style={{ ...label, fontWeight: 500, lineHeight: 1.45 }}>{info}</div>
          </div> : <>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
            <label style={label}>Identifiant</label>
            <input aria-label="ton identifiant"
              value={user}
              onChange={e => onUser(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') passRef.current?.focus(); }}
              placeholder="ton identifiant"
              autoComplete="username"
              autoCapitalize="none"
              style={loginInputStyle}
            />
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
            <label style={label}>Mot de passe</label>
            <input aria-label="••••••••"
              ref={passRef as React.RefObject<HTMLInputElement>}
              type="password"
              value={pass}
              onChange={e => onPass(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') onLogin(); }}
              placeholder="••••••••"
              autoComplete="current-password"
              style={loginInputStyle}
            />
          </div></>}

          {error && (
            <div style={{ fontFamily: 'Inter, -apple-system, sans-serif', fontSize: 13.5, fontWeight: 600, color: '#e0304f', background: 'rgba(224,48,79,0.08)', borderRadius: 14, padding: '11px 14px', animation: 'fadeIn 0.2s ease' }}>
              {error}
            </div>
          )}

          <button
            onClick={onLogin}
            disabled={!ready}
            style={{
              marginTop: 4, minHeight: 54, border: 'none', borderRadius: 99,
              background: 'var(--dz-ink)', opacity: ready ? 1 : 0.35,
              fontFamily: '"Geist", Inter, sans-serif', fontSize: 16, fontWeight: 620, color: 'var(--dz-on-ink)',
              cursor: ready ? 'pointer' : 'default',
              boxShadow: ready ? '0 14px 28px -14px rgba(var(--dz-ink-rgb),0.6)' : 'none',
            }}
          >
            {loading ? 'Connexion…' : code !== null ? 'Valider le code' : 'Se connecter'}
          </button>
          {code !== null && <div style={{ display: 'flex', gap: 8 }}>{([['Renvoyer le code', onResend], ['Retour', onBack]] as const).map(([t, f]) => <button key={t} onClick={f} disabled={loading} style={{ flex: 1, minHeight: 44, background: 'none', border: 'none', color: 'var(--dz-muted)', fontFamily: 'Inter, -apple-system, sans-serif', fontSize: 14, fontWeight: 600, cursor: 'pointer' }}>{t}</button>)}</div>}
        </div>
      </div>
    </div>
  );
}

const loginInputStyle: React.CSSProperties = {
  width: '100%', boxSizing: 'border-box', minHeight: 52,
  background: 'var(--dz-surface2)', border: '1px solid rgba(var(--dz-ink-rgb),0.08)',
  borderRadius: 16, padding: '0 16px',
  fontFamily: 'Inter, -apple-system, sans-serif', fontSize: 16, fontWeight: 500,
  color: 'var(--dz-text)', outline: 'none',
};

// ─── Offline Banner ───────────────────────────────────────────────────────────
/** Une info de la page n'a pas chargé : on prévient (les zéros et listes vides peuvent être faux) et on propose de réessayer. */
function LoadFailBanner({ page: id, onRetry }: { page: string; onRetry: () => void }) {
  const [bad, setBad] = useState(false);
  const at = useRef(Date.now());
  useEffect(() => { at.current = Date.now(); setBad(false); }, [id]);
  // Seulement au chargement de la page : un rafraîchissement raté en arrière-plan ne dérange pas
  useEffect(() => { const f = () => { if (id !== 'voice' && Date.now() - at.current < 45_000) setBad(true); }; window.addEventListener('dz:load-fail', f); return () => window.removeEventListener('dz:load-fail', f); }, [id]);
  if (!bad) return null;
  return (
    <div role="alert" style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0, padding: '4px 8px 4px 14px', background: 'rgba(184,110,0,0.16)', borderBottom: '1px solid rgba(184,110,0,0.3)', color: 'var(--dz-text, inherit)', fontFamily: '"Geist", Inter, sans-serif', fontSize: 13, lineHeight: 1.35 }}>
      <span style={{ flex: 1, minWidth: 0 }}>Une partie de la page n'a pas chargé.</span>
      <button onClick={() => { at.current = Date.now(); setBad(false); onRetry(); }} style={{ minHeight: 40, padding: '0 12px', border: 'none', background: 'none', color: '#b86e00', fontWeight: 620, fontSize: 13.5, fontFamily: 'inherit', cursor: 'pointer' }}>Réessayer</button>
      <button onClick={() => setBad(false)} aria-label="Fermer" style={{ width: 40, height: 40, border: 'none', background: 'none', color: 'inherit', opacity: 0.6, fontSize: 15, cursor: 'pointer' }}>✕</button>
    </div>
  );
}

function OfflineBanner() {
  const [offline, setOff] = useState(typeof navigator !== 'undefined' ? !navigator.onLine : false);
  useEffect(() => {
    const goOff = () => setOff(true);
    const goOn = () => setOff(false);
    const custom = (e: Event) => setOff(!!(e as CustomEvent).detail);
    window.addEventListener('offline', goOff);
    window.addEventListener('online', goOn);
    window.addEventListener('dz:offline', custom as EventListener);
    return () => {
      window.removeEventListener('offline', goOff);
      window.removeEventListener('online', goOn);
      window.removeEventListener('dz:offline', custom as EventListener);
    };
  }, []);
  if (!offline) return null;
  return (
    <div style={{ background: 'rgba(184,110,0,0.16)', borderBottom: '1px solid rgba(184,110,0,0.3)', color: '#b86e00', fontSize: 11, fontWeight: 620, fontFamily: '"Geist", Inter, sans-serif', textAlign: 'center', padding: '5px 8px', flexShrink: 0 }}>
      ⚠️ Hors ligne — données de la dernière synchro
    </div>
  );
}

// ─── Status Bar ───────────────────────────────────────────────────────────────

function StatusBar({ wsOk, page, actorCol: _actorCol, actorInit, onLogout, onBack }: {
  wsOk: boolean; page: Page;
  actorCol: string; actorInit: string; onLogout: () => void; onBack?: () => void;
}) {
  const tab = TABS.find(t => t.id === page);
  const [showMenu, setShowMenu] = useState(false);
  const sq: React.CSSProperties = { width: 40, height: 40, borderRadius: 14, cursor: 'pointer', padding: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, background: 'var(--dz-dock)', border: '1px solid var(--dz-card-line)', backdropFilter: 'blur(20px)', WebkitBackdropFilter: 'blur(20px)', color: 'var(--dz-text)' };
  const name = (() => { const n = TOOL_INFO[page]?.name; if (n) return n; const l = tab?.label ?? page; return l.charAt(0).toUpperCase() + l.slice(1).toLowerCase(); })();

  return (
    <div style={{ width: '100%', background: 'transparent', flexShrink: 0, position: 'relative', zIndex: 5 }}>
      <div style={{ height: 'env(safe-area-inset-top, 0px)' }} />
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '0 16px', height: 56 }}>
        {onBack ? (
          <>
            <button onClick={onBack} aria-label="Retour" title="Retour" style={sq}><Icon name="chevronLeft" size={20} stroke={2.3} /></button>
            <span style={{ flex: 1, minWidth: 0, textAlign: 'center', fontFamily: '"Geist", Inter, sans-serif', fontSize: 15, fontWeight: 600, color: 'var(--dz-text)', letterSpacing: '-0.02em', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{DOCK_PAD.includes(page) && page !== 'studio' ? name : ''}</span>
          </>
        ) : (
          <div style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 10 }}>
            <DzaryxIcon size={30} />
            <span style={{ fontFamily: '"Geist", Inter, sans-serif', fontSize: 16.5, fontWeight: 650, letterSpacing: '-0.035em', lineHeight: 1, color: 'var(--dz-text)' }}>Dzaryx</span>
            {/* Tout va bien = rien à lire ; on ne prévient que pendant la connexion */}
            {!wsOk && <span role="status" style={{ display: 'flex', alignItems: 'center', gap: 6, fontFamily: '"Geist", Inter, sans-serif', fontSize: 12.5, color: 'var(--dz-muted)' }}><span style={{ width: 6, height: 6, borderRadius: '50%', background: '#f59e0b', animation: 'dzBlink 1.2s infinite' }} />Connexion</span>}
          </div>
        )}
        <button onClick={() => setShowMenu(m => !m)} aria-label="Mon compte" style={{ ...sq, borderRadius: '50%', background: 'rgba(var(--dz-ink-rgb),0.08)', fontFamily: '"Geist", Inter, sans-serif', fontSize: 14, fontWeight: 650 }}>
          {actorInit}
        </button>
      </div>

      {showMenu && (
        <>
          <div onClick={() => setShowMenu(false)} style={{ position: 'fixed', inset: 0, zIndex: 98 }} />
          <div style={{ position: 'absolute', top: '100%', right: 14, zIndex: 99, background: 'var(--dz-surface2)', border: '1px solid var(--dz-card-line)', borderRadius: 18, overflow: 'hidden', boxShadow: '0 24px 50px -18px rgba(0,0,0,0.55)', minWidth: 220 }}>
            <div style={{ padding: '14px 16px 12px', fontFamily: '"Geist", Inter, sans-serif', fontSize: 12.5, color: 'var(--dz-muted)' }}>
              Connecté en tant que
              <div style={{ fontFamily: '"Geist", Inter, sans-serif', fontSize: 16, fontWeight: 650, letterSpacing: '-0.03em', color: 'var(--dz-text)', marginTop: 4 }}>{actorInit === 'K' ? 'Kouider' : actorInit === 'H' ? 'Houari' : getAssoc().name}</div>
            </div>
            <button onClick={() => { setShowMenu(false); onLogout(); }} style={{ width: '100%', padding: '13px 16px', background: 'none', border: 'none', borderTop: '1px solid var(--dz-line)', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 10, fontFamily: '"Geist", Inter, sans-serif', fontSize: 14, fontWeight: 600, color: '#f04438', textAlign: 'left' }}>
              <Icon name="power" size={17} /> Se déconnecter
            </button>
          </div>
        </>
      )}
    </div>
  );
}

// ─── Nav Bar ──────────────────────────────────────────────────────────────────

// Les 4 onglets du bas (+ PLUS) ; le reste passe dans la grille « Plus »
const PRIMARY: Record<string, Page[]> = {
  kouider: ['aujourdhui', 'text', 'voice', 'leads'],
  houari:  ['fleet', 'text', 'voice', 'leads'],
  karim:   ['aujourdhui', 'leads', 'text', 'voice'],
};

const NAV_ICON: Partial<Record<Page, IconName>> = { aujourdhui: 'sun', text: 'chat', leads: 'inbox', fleet: 'car', plus: 'grid' };

// Pages plein écran avec leurs propres contrôles en bas (chat, voix, jeux…) : on réserve la place de la barre flottante
const DOCK_PAD: Page[] = ['text', 'voice', 'sport', 'monde', 'fennou', 'jeux', 'carte', 'route', 'camera', 'nexus', 'globe', 'studio'];

/** 26/12 : demandes arrivées depuis sa dernière visite de la page → pastille sur l'onglet et chiffre sur l'icône de l'app. */
function useNewLeads(on: boolean, page: Page): number {
  const [n, setN] = useState(0);
  const at = useRef(0);
  useEffect(() => {
    const K = 'dz:leads:seen', badge = (x: number) => { const v = navigator as unknown as { setAppBadge?: (c: number) => Promise<void>; clearAppBadge?: () => Promise<void> }; void (x ? v.setAppBadge?.(x) : v.clearAppBadge?.())?.catch(() => {}); };
    if (!on) return;
    try { if (page === 'leads' || !localStorage.getItem(K)) { localStorage.setItem(K, new Date().toISOString()); setN(0); badge(0); at.current = Date.now(); return; } } catch { return; }
    const load = () => {
      if (document.visibilityState !== 'visible' || Date.now() - at.current < 5 * 60_000) return;
      at.current = Date.now();
      void apiFetch<{ demandes: Array<{ created_at?: string }> }>('/api/demandes').then(r => {
        const since = Date.parse(localStorage.getItem(K) ?? '') || Date.now(), x = (r.demandes ?? []).filter(d => Date.parse(d.created_at ?? '') > since).length;
        setN(x); badge(x);
      }).catch(() => {});
    };
    load(); document.addEventListener('visibilitychange', load);
    return () => document.removeEventListener('visibilitychange', load);
  }, [on, page]);
  return n;
}

/** Barre du bas v4 : îlot de verre flottant (iOS 26 / Arc), onglet actif en pastille, orbe Dzaryx animé au centre. */
function NavBar({ page, onPage, actor, leads = 0 }: { page: Page; onPage: (p: Page) => void; actor: string; leads?: number }) {
  const primary = (PRIMARY[actor] ?? PRIMARY.kouider)!;
  const tabs = primary.map(id => TABS.find(t => t.id === id)).filter((t): t is (typeof TABS)[number] => !!t);
  const onPlus = !primary.includes(page);
  const item = (id: Page, label: string, active: boolean) => (
    <button key={id} onClick={() => onPage(id)} aria-label={id === 'leads' && leads ? `${label}, ${leads} nouvelle${leads > 1 ? 's' : ''}` : label} style={{
      position: 'relative', flex: 1, height: 52, border: 'none', cursor: 'pointer', padding: 0, borderRadius: 18, margin: '0 2px',
      background: active ? 'rgba(var(--dz-ink-rgb),0.09)' : 'transparent',
      display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 3,
      color: active ? 'var(--dz-text)' : 'var(--dz-faint)',
    }}>
      <Icon name={NAV_ICON[id] ?? 'grid'} size={21} stroke={active ? 2.1 : 1.8} />
      {id === 'leads' && leads > 0 && <span aria-hidden style={{ position: 'absolute', top: 3, left: 'calc(50% + 5px)', minWidth: 18, height: 18, padding: '0 5px', boxSizing: 'border-box', borderRadius: 9, background: '#e5484d', color: '#fff', fontSize: 11, fontWeight: 700, lineHeight: '18px', textAlign: 'center', fontFamily: 'inherit' }}>{leads > 9 ? '9+' : leads}</span>}
      <span style={{ fontFamily: '"Geist", Inter, sans-serif', fontSize: 11, fontWeight: active ? 650 : 500, letterSpacing: '-0.005em' }}>{label}</span>
    </button>
  );
  const voiceActive = page === 'voice';
  const side = tabs.filter(t => t.id !== 'voice');
  const half = Math.ceil(side.length / 2);
  const label = (t: (typeof TABS)[number]) => t.label.charAt(0) + t.label.slice(1).toLowerCase();
  return (
    <div style={{ position: 'absolute', left: 12, right: 12, bottom: 'max(10px, env(safe-area-inset-bottom, 0px))', zIndex: 50, pointerEvents: 'none' }}>
      <style>{'@keyframes dzOrb{to{transform:rotate(360deg)}}@keyframes dzOrbPulse{0%,100%{transform:scale(1)}50%{transform:scale(1.06)}}'}</style>
      <div data-tour="dock" style={{
        pointerEvents: 'auto', display: 'flex', alignItems: 'center', height: 66, padding: '0 6px', borderRadius: 26,
        background: 'var(--dz-dock)', backdropFilter: 'blur(28px) saturate(180%)', WebkitBackdropFilter: 'blur(28px) saturate(180%)',
        border: '1px solid var(--dz-card-line)', boxShadow: '0 1px 0 rgba(255,255,255,0.08) inset, 0 20px 50px -14px rgba(0,0,0,0.55)',
      }}>
        {side.slice(0, half).map(t => item(t.id, label(t), page === t.id))}
        <div style={{ flex: 1, display: 'flex', justifyContent: 'center' }}>
          <button onClick={() => onPage('voice')} aria-label="Parler à Dzaryx" style={{
            width: 54, height: 54, borderRadius: '50%', position: 'relative', cursor: 'pointer', padding: 0, border: 'none', overflow: 'hidden',
            background: '#05050a', boxShadow: voiceActive ? '0 0 0 3px rgba(139,92,246,0.35), 0 10px 30px -6px rgba(61,107,255,0.8)' : '0 10px 26px -8px rgba(61,107,255,0.65)',
            display: 'flex', alignItems: 'center', justifyContent: 'center', animation: voiceActive ? 'dzOrbPulse 2.4s ease-in-out infinite' : undefined,
          }}>
            <span style={{ position: 'absolute', inset: -10, background: 'conic-gradient(from 0deg, #3d6bff, #8b5cf6, #22d3ee, #3d6bff)', animation: 'dzOrb 6s linear infinite', filter: 'blur(6px)', opacity: 0.95 }} />
            <span style={{ position: 'absolute', inset: 3, borderRadius: '50%', background: 'radial-gradient(circle at 35% 30%, rgba(255,255,255,0.35), rgba(5,5,10,0.15) 45%, rgba(5,5,10,0.55))' }} />
            <span style={{ position: 'relative', color: '#fff', display: 'flex' }}><Icon name="mic" size={22} stroke={2.1} /></span>
          </button>
        </div>
        {side.slice(half).map(t => item(t.id, label(t), page === t.id))}
        {item('plus', 'Plus', page === 'plus' || onPlus)}
      </div>
    </div>
  );
}

// ─── Tools Grid (menu "Plus") ─────────────────────────────────────────────────
// Menu « Plus » : outils rangés par thème, nom lisible + une ligne d'explication, recherche.
const TOOL_INFO: Partial<Record<Page, { name: string; hint: string; cat: string }>> = {
  bookings:      { name: 'Locations',      hint: 'Réservations voitures', cat: 'Activité' },
  planning:      { name: 'Planning',       hint: 'Voitures × jours, trous, doubles, attente', cat: 'Activité' },
  fleet:         { name: 'Parc location',  hint: 'Voitures à louer, prix, photos', cat: 'Activité' },
  revenue:       { name: 'CA & marge', hint: 'Mon bénéfice, à récupérer', cat: 'Activité' },
  clients:       { name: 'Clients',        hint: 'Fichier et historique', cat: 'Activité' },
  calendar:      { name: 'Agenda',         hint: 'Rendez-vous et locations', cat: 'Activité' },
  immo:          { name: 'Immobilier',     hint: 'Location et vente de biens', cat: 'Activité' },
  vente:         { name: 'Vente auto',     hint: 'Voitures à vendre sur le site', cat: 'Activité' },
  flip:          { name: 'Achat-revente',  hint: 'Voitures pas chères à revendre', cat: 'Activité' },
  caisse:        { name: 'Caisse',         hint: 'Entrées et sorties', cat: 'Activité' },
  paiements:     { name: 'À payer',        hint: 'Abonnements de Dzaryx', cat: 'Activité' },
  documents:     { name: 'Documents',      hint: 'Pièces, contrats PDF', cat: 'Activité' },
  devis:         { name: 'Devis',          hint: 'Devis WhatsApp + PDF', cat: 'Clients & ventes' },
  voucher:       { name: 'Bon de résa',    hint: 'Confirmation + acompte', cat: 'Clients & ventes' },
  reponse:       { name: 'Réponse client', hint: 'Dans sa langue', cat: 'Clients & ventes' },
  reengage:      { name: 'Relance',        hint: 'Anciens clients', cat: 'Clients & ventes' },
  parrainage:    { name: 'Parrainage',     hint: 'Codes parrain', cat: 'Clients & ventes' },
  reviews:       { name: 'Avis',           hint: 'Avis du site', cat: 'Clients & ventes' },
  demarchage:    { name: 'Démarchage',     hint: 'Prospection auto', cat: 'Clients & ventes' },
  sites:         { name: 'Sites clients',  hint: 'FIK Sites', cat: 'Clients & ventes' },
  notifs:        { name: 'Notifications',  hint: 'Tout ce qui est arrivé chez FIK', cat: 'Activité' },
  tiktok:        { name: 'Équipe TikTok',  hint: 'Vraies stats, tendances, idées de pubs', cat: 'Marketing' },
  social:        { name: 'Réseaux sociaux', hint: 'Posts prêts', cat: 'Marketing' },
  newsletter:    { name: 'Newsletter',     hint: 'Mail aux abonnés', cat: 'Marketing' },
  blog:          { name: 'Blog',           hint: 'Articles du site', cat: 'Marketing' },
  studio:        { name: 'Montage',        hint: 'Vidéos IA gratuites', cat: 'Marketing' },
  opportunities: { name: 'Opportunités',   hint: 'Veille business', cat: 'Pilotage' },
  forecast:      { name: 'Prévisions',     hint: 'Saisons et pics', cat: 'Pilotage' },
  pricing:       { name: 'Prix conseillés', hint: 'Selon la demande', cat: 'Pilotage' },
  options:       { name: 'Options',        hint: 'Remise max, contrôles, messages prêts, pubs', cat: 'Pilotage' },
  partners:      { name: 'Partenaires',    hint: 'Proprios, fournisseurs', cat: 'Pilotage' },
  agences:       { name: 'Agences', hint: 'Tes villes : préparer, ouvrir, voitures', cat: 'Clients & ventes' },
  visibilite:    { name: 'Visibilité', hint: 'Place sur Google, visiteurs', cat: 'Marketing' },
  importation:   { name: 'Importation', hint: 'Coûts, bateau, papiers, marge', cat: 'Clients & ventes' },
  gestion:       { name: 'Gestion de biens', hint: 'Propriétaires : grille, simulateur, offre', cat: 'Clients & ventes' },
  biens:         { name: 'Mes biens',      hint: 'Ce qui est à toi ou en association', cat: 'Pilotage' },
  societe:       { name: 'Ma société',     hint: 'NIF, RC, factures — partout tout seuls', cat: 'Pilotage' },
  argent:        { name: 'Mon argent',     hint: 'Snus, appart, ventes, soldes', cat: 'Perso & PC' },
  stocksnus:     { name: 'Stock snus',     hint: 'Mon stock par modèle, commandes, ruptures', cat: 'Perso & PC' },
  analyse:       { name: 'Mon analyse',    hint: 'Objectifs + 20 options « si tu fais ça »', cat: 'Perso & PC' },
  langues:       { name: 'Langues',        hint: 'Apprendre l\'espagnol, perfectionner l\'anglais, à voix haute', cat: 'Perso & PC' },
  algerie:       { name: 'Mode Algérie',   hint: 'Partenaires à voir à Oran, idées pour FIK, pause de la Belgique', cat: 'Activité' },
  voyages:       { name: 'Mes voyages',    hint: 'Vacances en famille : plan, lieux, budget, PDF', cat: 'Perso & PC' },
  search:        { name: 'Chercher',       hint: 'Partout dans Dzaryx', cat: 'Perso & PC' },
  coach:         { name: 'Coach de vie',   hint: 'Business, vie, discipline', cat: 'Perso & PC' },
  monde:         { name: 'Mon monde',      hint: 'Le jeu éducatif du petit', cat: 'Perso & PC' },
  sport:         { name: 'Forme',          hint: 'Salle, exercices, scanner', cat: 'Perso & PC' },
  carte:         { name: 'Carte live',     hint: 'Toute l\'activité en 3D', cat: 'Perso & PC' },
  nexus:         { name: 'Mon PC',         hint: 'Contrôle à distance', cat: 'Perso & PC' },
  camera:        { name: 'Caméra → PC',    hint: 'Montrer à Nexus', cat: 'Perso & PC' },
  globe:         { name: 'Globe',          hint: 'Vue du monde', cat: 'Perso & PC' },
  settings:      { name: 'Réglages',       hint: 'Notifications, sécurité', cat: 'Perso & PC' },
};
const TOOL_CATS = ['Activité', 'Clients & ventes', 'Marketing', 'Pilotage', 'Perso & PC'];
// 29/11 : ordre dans chaque thème (Kouider : location, immobilier, vente ensemble ; Équipe TikTok en haut du marketing)
const TOOL_ORDER: Page[] = ['bookings', 'planning', 'fleet', 'agences', 'immo', 'gestion', 'vente', 'importation', 'flip', 'revenue', 'clients', 'calendar', 'caisse', 'paiements', 'documents', 'outils', 'options',
  'visibilite', 'tiktok', 'studio', 'social', 'newsletter', 'blog'];
const toolRank = (p: Page) => { const i = TOOL_ORDER.indexOf(p); return i < 0 ? 999 : i; };

// Une teinte par thème : on repère les outils d'un coup d'œil
const CAT_COL: Record<string, string> = { 'Activité': '#3d6bff', 'Clients & ventes': '#12b76a', 'Marketing': '#ec4899', 'Pilotage': '#f59e0b', 'Perso & PC': '#8b5cf6' };
const TOOL_ICON: Partial<Record<Page, IconName>> = {
  bookings: 'calendar', planning: 'calendar', fleet: 'car', revenue: 'coins', clients: 'users', calendar: 'calendar', immo: 'home', deals: 'repeat', vente: 'tag', notifs: 'bell', tiktok: 'chart', caisse: 'receipt',
  paiements: 'card', documents: 'file', devis: 'calc', voucher: 'ticket', reponse: 'reply', reengage: 'refresh', parrainage: 'gift', reviews: 'star',
  demarchage: 'send', sites: 'globe', social: 'smartphone', newsletter: 'megaphone', blog: 'pen', studio: 'film', opportunities: 'bulb', forecast: 'trend',
  pricing: 'tag', options: 'sparkles', flip: 'repeat', partners: 'handshake', biens: 'key', societe: 'building', agences: 'pin', importation: 'ship', visibilite: 'search', gestion: 'building', search: 'search', coach: 'trophy', sport: 'dumbbell', carte: 'pin', nexus: 'monitor', camera: 'eye', globe: 'globe',
  settings: 'settings', jarvis: 'bot', memoire: 'brain', fennou: 'paw', liberte: 'feather', argent: 'wallet', stocksnus: 'layers', analyse: 'compass', voyages: 'plane', algerie: 'flag', langues: 'chat', route: 'route', jeux: 'gamepad',
};
/** Icône d'outil : tuile sobre, symbole dans la couleur de son thème (26/12 : 45 dégradés différents faisaient jouet). */
function AppIcon({ id, size = 54 }: { id: Page; size?: number }) {
  const col = CAT_COL[TOOL_INFO[id]?.cat ?? ''] ?? '#8b5cf6';
  return (
    <span style={{ width: size, height: size, borderRadius: size * 0.3, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', color: `color-mix(in srgb, ${col} 72%, var(--dz-text))`, background: `color-mix(in srgb, ${col} 15%, transparent)` }}>
      <Icon name={TOOL_ICON[id] ?? 'sparkles'} size={size * 0.43} stroke={1.9} />
    </span>
  );
}

function ToolsGrid({ onOpen, actor }: { onOpen: (p: Page) => void; actor: string }) {
  const [q, setQ] = useState('');
  const primary = (PRIMARY[actor] ?? PRIMARY.kouider)!;
  const visible = TABS.filter(t =>
    !primary.includes(t.id) &&
    (actor === 'karim' ? karimSees(t.id) : t.id !== 'notifs') &&
    (!t.kouiderOnly || actor === 'kouider' || actor === 'karim') &&
    (!t.houariOnly  || actor === 'houari')
  );
  const norm = (x: string) => x.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const info = (t: (typeof TABS)[number]) => TOOL_INFO[t.id] ?? { name: t.label.charAt(0) + t.label.slice(1).toLowerCase(), hint: '', cat: 'Perso & PC' };
  const shown = visible.filter(t => { const i = info(t); return !q || norm(`${i.name} ${i.hint} ${t.label}`).includes(norm(q)); });
  // Favoris : les 4 outils les plus ouverts (compteur local), sinon une sélection par défaut
  const [uses] = useState<Record<string, number>>(() => { try { return JSON.parse(localStorage.getItem('dz:tool_uses') ?? '{}') as Record<string, number>; } catch { return {}; } });
  const open = (p: Page) => { try { const u = { ...uses, [p]: (uses[p] ?? 0) + 1 }; localStorage.setItem('dz:tool_uses', JSON.stringify(u)); } catch { /* ignore */ } onOpen(p); };
  const favIds = (Object.keys(uses).length ? Object.entries(uses).sort((x, y) => y[1] - x[1]).map(([k]) => k as Page) : ((actor === 'kouider' ? ['sport', 'argent', 'stocksnus', 'coach', 'bookings', 'fleet', 'clients', 'calendar'] : ['bookings', 'fleet', 'revenue', 'clients']) as Page[]))
    .filter(id => visible.some(t => t.id === id)).slice(0, actor === 'kouider' ? 8 : 4);   // 31/12 : ses 8 outils d'abord, le reste rangé par thème
  const [openCat, setOpenCat] = useState<string | null>(null);
  const ink = 'var(--dz-text)';
  const tile = (t: (typeof TABS)[number], fav = false) => (
    <button key={t.id} data-tour={fav ? undefined : `tool-${t.id}`} onClick={() => open(t.id)} style={{ background: 'none', border: 'none', padding: '4px 0', cursor: 'pointer', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 7, minWidth: 0, fontFamily: '"Geist", Inter, sans-serif' }}>
      <AppIcon id={t.id} />
      <span style={{ fontSize: 11.5, fontWeight: 500, color: ink, letterSpacing: '-0.01em', lineHeight: 1.2, textAlign: 'center', maxWidth: '100%', overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', padding: '0 2px' }}>{info(t).name}</span>
    </button>
  );
  return (
    <div className="dz-scroll" style={{ height: '100%', overflowY: 'auto', color: ink, fontFamily: '"Geist", Inter, -apple-system, sans-serif', padding: '6px 16px 130px' }}>
      <div style={{ padding: '4px 4px 0' }}>
        <div style={{ fontSize: 28, fontWeight: 660, letterSpacing: '-0.035em', lineHeight: 1.1 }}>Tous les outils</div>
      </div>
      <div data-tour="tools-search" style={{ position: 'relative', margin: '14px 0 6px' }}>
        <span style={{ position: 'absolute', left: 15, top: '50%', transform: 'translateY(-50%)', color: 'var(--dz-faint)' }}><Icon name="search" size={18} /></span>
        <input aria-label="Chercher un outil…" value={q} onChange={e => setQ(e.target.value)} placeholder="Chercher un outil…" style={{ width: '100%', boxSizing: 'border-box', minHeight: 48, background: 'var(--dz-card)', border: '1px solid var(--dz-card-line)', borderRadius: 16, padding: '0 16px 0 44px', color: ink, fontFamily: 'inherit', fontSize: 16, outline: 'none' }} />
      </div>
      {!q && favIds.length > 0 && (
        <div style={{ marginTop: 20 }}>
          <div style={{ fontSize: 14, fontWeight: 600, letterSpacing: '-0.012em', margin: '0 4px 10px' }}>Les plus utilisés</div>
          <div style={{ padding: '14px 8px', borderRadius: 20, background: 'var(--dz-card)', border: '1px solid var(--dz-card-line)', display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0,1fr))', gap: 6 }}>{favIds.map(id => tile(TABS.find(t => t.id === id)!, true))}</div>
        </div>
      )}
      {TOOL_CATS.map(cat => {
        const items = shown.filter(t => info(t).cat === cat).sort((a, b) => toolRank(a.id) - toolRank(b.id));
        if (!items.length) return null;
        const folded = actor === 'kouider' && !q && openCat !== cat;   // l'associé garde tout ouvert (sa visite guidée montre chaque bouton)
        if (folded) return (
          <button key={cat} onClick={() => setOpenCat(cat)} aria-expanded={false} style={{ width: '100%', minHeight: 64, marginTop: 10, padding: '11px 16px', borderRadius: 18, background: 'var(--dz-card)', border: '1px solid var(--dz-card-line)', color: ink, fontFamily: 'inherit', textAlign: 'left', display: 'flex', alignItems: 'center', gap: 12, cursor: 'pointer' }}>
            <span style={{ flex: 1, minWidth: 0 }}><span style={{ display: 'block', fontSize: 15.5, fontWeight: 620 }}>{cat}</span><span style={{ display: 'block', fontSize: 13, color: 'var(--dz-muted)', marginTop: 2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{items.map(t => info(t).name).join(', ')}</span></span>
            <span style={{ fontSize: 13, color: 'var(--dz-muted)' }}>{items.length}</span><Icon name="chevronDown" size={18} />
          </button>);
        return (
          <div key={cat}>
            {actor === 'kouider' && !q
              ? <button onClick={() => setOpenCat(null)} aria-expanded style={{ width: '100%', minHeight: 44, marginTop: 14, padding: '0 4px', background: 'none', border: 'none', color: ink, fontFamily: 'inherit', fontSize: 15.5, fontWeight: 620, textAlign: 'left', display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer' }}>{cat}<span style={{ transform: 'rotate(180deg)', display: 'flex' }}><Icon name="chevronDown" size={18} /></span></button>
              : <div style={{ fontSize: 14, fontWeight: 600, letterSpacing: '-0.012em', margin: '22px 4px 10px' }}>{cat}</div>}
            <div style={{ padding: '14px 8px', borderRadius: 20, background: 'var(--dz-card)', border: '1px solid var(--dz-card-line)', display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0,1fr))', rowGap: 14, columnGap: 4 }}>{items.map(t => tile(t))}</div>
          </div>
        );
      })}
      {!shown.length && <div style={{ textAlign: 'center', color: 'var(--dz-muted)', fontSize: 14, marginTop: 30 }}>Aucun outil ne correspond.</div>}
    </div>
  );
}

// ─── Onboarding (1ère ouverture) ──────────────────────────────────────────────
function Onboarding({ onDone }: { onDone: () => void }) {
  const [step, setStep] = useState(0);
  const slides = [
    { icon: '👋', title: 'Bienvenue sur Dzaryx', text: "Ton assistant qui gère toute ta conciergerie : voitures, immo, demandes, finances — depuis ton téléphone." },
    { icon: '💬', title: 'Parle, écris, demande', text: 'Vocal ou chat : crée une résa, un devis, une réponse client dans sa langue. Dzaryx fait le reste.' },
    { icon: '⚡', title: 'Tout est synchronisé', text: 'Ton site et l\'app partagent les mêmes données. Réservations, agenda Google, avis, newsletter — automatique.' },
  ];
  const s = slides[step];
  const last = step === slides.length - 1;
  return (
    <div style={{ position: 'absolute', inset: 0, zIndex: 40, background: 'var(--dz-bg)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '32px 28px', textAlign: 'center', fontFamily: '"Geist", Inter, sans-serif' }}>
      <div style={{ marginBottom: 28 }}><DzaryxIcon size={84} glow /></div>
      <div style={{ width: 76, height: 76, borderRadius: '50%', background: 'var(--dz-surface)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 36, marginBottom: 18, boxShadow: '0 10px 28px -16px rgba(var(--dz-shadow-rgb),0.3)' }}>{s.icon}</div>
      <div style={{ fontFamily: 'Manrope, Inter, sans-serif', fontSize: 26, fontWeight: 660, color: 'var(--dz-text)', marginBottom: 12, letterSpacing: '-0.035em' }}>{s.title}</div>
      <div style={{ fontSize: 15, color: 'var(--dz-muted)', lineHeight: 1.6, maxWidth: 320, marginBottom: 30 }}>{s.text}</div>
      <div style={{ display: 'flex', gap: 8, marginBottom: 26 }}>
        {slides.map((_, i) => (
          <div key={i} style={{ width: i === step ? 22 : 7, height: 7, borderRadius: 4, background: i === step ? 'var(--dz-ink)' : 'rgba(var(--dz-ink-rgb),0.16)', transition: 'all .2s' }} />
        ))}
      </div>
      <button onClick={() => last ? onDone() : setStep(step + 1)} style={{ width: '100%', maxWidth: 320, minHeight: 54, borderRadius: 99, border: 'none', background: 'var(--dz-ink)', color: 'var(--dz-on-ink)', fontFamily: 'Inter, -apple-system, sans-serif', fontSize: 16, fontWeight: 620, cursor: 'pointer' }}>{last ? 'Commencer' : 'Suivant'}</button>
      {!last && <button onClick={onDone} style={{ marginTop: 12, minHeight: 40, background: 'none', border: 'none', color: 'var(--dz-faint)', fontFamily: 'Inter, -apple-system, sans-serif', fontSize: 14, fontWeight: 600, cursor: 'pointer' }}>Passer</button>}
    </div>
  );
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function getTime() {
  return new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', hour12: false });
}
