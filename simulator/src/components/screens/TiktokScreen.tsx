import { useState } from 'react';
import { Screen, PageHeader } from '../ui/Kit.tsx';
import TiktokTeam from './TiktokTeam.tsx';

// 29/11 : ÉQUIPE TIKTOK = page à part (avant : 4e onglet caché dans MONTAGE). Vraies stats TikTok Studio, tendances, réunion du dimanche.
export default function TiktokScreen() {
  const [toast, setToast] = useState('');
  const say = (t: string) => { setToast(t); setTimeout(() => setToast(''), 4000); };
  return (
    <Screen toast={toast} header={<PageHeader eyebrow="FIK · TikTok" title="Équipe TikTok" subtitle="Tes vraies stats, les tendances et les idées de pubs" />}>
      <TiktokTeam say={say} />
    </Screen>
  );
}
