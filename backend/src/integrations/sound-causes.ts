// 20/12/2026 — L'OREILLE MÉCANO : pour chaque famille de bruit, les causes possibles, leur prix (table REPAIRS) et le test d'une minute qui les départage.
// Rien n'est affirmé : un bruit ne prouve pas une panne. Le code choisit les prix et les phrases, jamais une IA.
export type Fam = 'claque' | 'rates' | 'siffle' | 'freins' | 'demarre_mal' | 'ronfle' | 'souffle';
export interface Cause { piece: string; quoi: string; test: string }
export const FAMS: Record<Fam, { label: string; grave: boolean; dire: string; causes: Cause[] }> = {
  claque: { label: 'Claquement métallique du moteur', grave: true, dire: 'J\'entends un claquement dans le moteur, et on ne sait pas d\'où il vient.', causes: [
    { piece: 'entretien', quoi: 'Manque d\'huile ou poussoirs', test: 'Moteur coupé depuis 5 minutes, regarde la jauge d\'huile. Niveau bas = premier suspect.' },
    { piece: 'distribution', quoi: 'Chaîne ou courroie de distribution', test: 'Fort à froid puis plus faible après 2 minutes, surtout sur le côté du moteur.' },
    { piece: 'moteur', quoi: 'Moteur usé à l\'intérieur (bielle)', test: 'Accélère doucement à l\'arrêt : le coup devient plus fort et plus rapide. Dans ce cas, pars.' }] },
  rates: { label: 'Moteur qui tourne mal (ratés)', grave: false, dire: 'Le moteur ne tourne pas rond au ralenti, il faudra au moins refaire l\'allumage.', causes: [
    { piece: 'allumage', quoi: 'Bougies ou bobine', test: 'Au ralenti, la voiture tremble et l\'aiguille du compte-tours bouge.' },
    { piece: 'injecteurs', quoi: 'Injecteurs', test: 'Trous à l\'accélération, odeur d\'essence ou de diesel.' },
    { piece: 'joint_culasse', quoi: 'Joint de culasse', test: 'Mousse blanche sous le bouchon d\'huile, fumée blanche qui continue moteur chaud. Dans ce cas, pars.' }] },
  siffle: { label: 'Sifflement ou gémissement sous le capot', grave: false, dire: 'Ça siffle sous le capot, il y a une courroie ou une pompe à changer.', causes: [
    { piece: 'accessoires', quoi: 'Courroie d\'accessoires ou galet', test: 'Allume phares, chauffage et dégivrage : le sifflement augmente.' },
    { piece: 'alternateur', quoi: 'Alternateur', test: 'Voyant batterie allumé, ou phares qui faiblissent au ralenti.' },
    { piece: 'direction', quoi: 'Pompe de direction assistée', test: 'À l\'arrêt, tourne le volant à fond des deux côtés : le bruit monte seulement à ce moment.' }] },
  freins: { label: 'Crissement ou frottement au freinage', grave: false, dire: 'Les freins font du bruit, il faut compter les disques et les plaquettes.', causes: [
    { piece: 'freins', quoi: 'Plaquettes et disques usés', test: 'Passe le doigt sur le bord du disque, voiture froide : un rebord net = disque usé.' },
    { piece: 'roulement', quoi: 'Roulement de roue', test: 'Le bruit continue sans freiner, et change quand tu tournes à gauche ou à droite.' }] },
  demarre_mal: { label: 'Démarrage difficile', grave: false, dire: 'Elle démarre mal, il y a au moins la batterie ou le démarreur à changer.', causes: [
    { piece: 'batterie', quoi: 'Batterie vide ou morte', test: 'Phares faibles et clac-clac-clac en tournant la clé.' },
    { piece: 'demarreur', quoi: 'Démarreur', test: 'Un seul clac, phares forts, et le moteur ne tourne pas.' },
    { piece: 'demarrage', quoi: 'Allumage ou arrivée d\'essence', test: 'Le démarreur tourne normalement mais le moteur ne part pas. Fais-la redémarrer 3 fois.' }] },
  ronfle: { label: 'Ronflement qui suit la vitesse', grave: false, dire: 'Ça ronfle en roulant, il y a un roulement à changer.', causes: [
    { piece: 'roulement', quoi: 'Roulement de roue', test: 'Vers 60 km/h, le bruit change quand tu tournes légèrement le volant.' },
    { piece: 'pneus', quoi: 'Pneus usés en escalier', test: 'Passe la main sur le pneu : des creux et des bosses.' }] },
  souffle: { label: 'Bruit d\'échappement', grave: false, dire: 'L\'échappement fuit, ça ne passe pas au contrôle technique.', causes: [
    { piece: 'echappement', quoi: 'Échappement percé', test: 'Bruit grave sous la voiture, plus fort à l\'accélération.' },
    { piece: 'catalyseur', quoi: 'Catalyseur ou filtre à particules', test: 'Bruit de ferraille sous la voiture, voyant moteur, manque de puissance.' }] },
};
export const isFam = (x: unknown): x is Fam => typeof x === 'string' && Object.hasOwn(FAMS, x);
