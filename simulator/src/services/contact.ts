import { useEffect, useState } from 'react';
import { apiFetch } from './api.ts';

/** Coordonnées de FIK réglées dans MA SOCIÉTÉ : une seule source pour tout ce que l'app imprime. Valeurs de secours = celles du site. */
export interface FikContact { whatsapp: string; phone: string; email: string; address: string }
const BASE: FikContact = { whatsapp: '32466311469', phone: '', email: 'contact@fikconciergerie.com', address: 'Rue Derbouz Draoua Houari, Hay Badr, Oran 31300, Algérie' };
const read = (): FikContact => { try { return { ...BASE, ...JSON.parse(localStorage.getItem('dz:contact') ?? '{}') as Partial<FikContact> }; } catch { return BASE; } };
export const contactNow = read;   // page de démo publique : pas d'appel au serveur
export const saveContact = (c: Partial<FikContact>): void => { try { localStorage.setItem('dz:contact', JSON.stringify({ whatsapp: c.whatsapp || BASE.whatsapp, phone: c.phone ?? '', email: c.email || BASE.email, address: c.address || BASE.address })); } catch { /* stockage plein */ } };
export function useContact(): FikContact {
  const [c, setC] = useState(read);
  useEffect(() => { apiFetch<FikContact>('/api/company/contact').then(x => { saveContact(x); setC(read()); }).catch(() => {}); }, []);
  return c;
}
/** +32 466 31 14 69 */
export const showPhone = (n: string): string => {
  const d = n.replace(/\D/g, '');
  const m = d.match(/^(32)(\d{3})(\d{2})(\d{2})(\d{2})$/) ?? d.match(/^(213)(\d{3})(\d{2})(\d{2})(\d{2})$/) ?? d.match(/^(33)(\d)(\d{2})(\d{2})(\d{2})(\d{2})$/) ?? d.match(/^(34)(\d{3})(\d{3})(\d{3})$/);
  return d ? `+${m ? m.slice(1).join(' ') : d}` : '';
};
