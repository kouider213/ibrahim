// 30/11 : nom + état de l'associé FIK (Réglages › Associé), mis à jour en direct quand Kouider le change.
import { useEffect, useState } from 'react';
import { getAssoc } from '../services/api.ts';

export function useAssoc() {
  const [a, setA] = useState(getAssoc());
  useEffect(() => {
    const on = () => setA(getAssoc());
    window.addEventListener('dz:assoc', on);
    return () => window.removeEventListener('dz:assoc', on);
  }, []);
  return { ...a, name: a.name || 'l’associé' };
}
