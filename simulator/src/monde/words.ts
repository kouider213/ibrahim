// MON MONDE — tous les mots et toutes les phrases du jeu, en français et en arabe algérien (Oran).
// Ce fichier sert au jeu ET au script qui fabrique les voix (scripts/monde-voix.mjs) : une ligne ici = un fichier son.
// Dépôt public : jamais le prénom de l'enfant ici, il vient du serveur ou de l'appareil.

export type Cat = 'animal' | 'food' | 'move' | 'color' | 'shape' | 'thing' | 'body' | 'num' | 'family';
export interface Word { id: string; cat: Cat; fr: string; dz: string; f?: boolean; pl?: boolean; frp?: string; dzp?: string; hex?: number; cry?: string }

const w = (id: string, cat: Cat, fr: string, dz: string, x: Partial<Word> = {}): Word => ({ id, cat, fr, dz, ...x });

// L'ordre compte : les premiers de chaque famille sont ceux qu'un tout-petit apprend d'abord.
export const WORDS: Word[] = [
  w('chat', 'animal', 'le chat', 'القطة', { f: true, cry: 'chat' }), w('chien', 'animal', 'le chien', 'الكلب', { cry: 'chien' }),
  w('vache', 'animal', 'la vache', 'البقرة', { f: true, cry: 'vache' }), w('canard', 'animal', 'le canard', 'البطة', { f: true, cry: 'canard' }),
  w('mouton', 'animal', 'le mouton', 'الكبش', { cry: 'mouton' }), w('poule', 'animal', 'la poule', 'الدجاجة', { f: true, cry: 'poule' }),
  w('lapin', 'animal', 'le lapin', 'القنينة', { f: true }), w('poisson', 'animal', 'le poisson', 'الحوتة', { f: true, cry: 'plouf' }),
  w('cheval', 'animal', 'le cheval', 'العود', { cry: 'cheval' }), w('lion', 'animal', 'le lion', 'السبع', { cry: 'lion' }),
  w('elephant', 'animal', "l'éléphant", 'الفيل', { cry: 'elephant' }), w('oiseau', 'animal', "l'oiseau", 'الزاوش', { cry: 'oiseau' }),
  w('grenouille', 'animal', 'la grenouille', 'الجرانة', { f: true, cry: 'grenouille' }), w('singe', 'animal', 'le singe', 'الشادي', { cry: 'singe' }),
  w('ours', 'animal', "l'ours", 'الدب'), w('tortue', 'animal', 'la tortue', 'الفكرون'),
  w('chameau', 'animal', 'le chameau', 'الجمل'), w('girafe', 'animal', 'la girafe', 'الزرافة', { f: true }),
  w('papillon', 'animal', 'le papillon', 'الفراشة', { f: true }), w('abeille', 'animal', "l'abeille", 'النحلة', { f: true }),

  w('pomme', 'food', 'la pomme', 'التفاحة', { f: true, frp: 'pommes', dzp: 'تفاحات' }), w('banane', 'food', 'la banane', 'البنانة', { f: true, frp: 'bananes', dzp: 'بنانات' }),
  w('orange', 'food', "l'orange", 'التشينة', { f: true, frp: 'oranges', dzp: 'تشينات' }), w('fraise', 'food', 'la fraise', 'الفريزة', { f: true, frp: 'fraises', dzp: 'فريزات' }),
  w('carotte', 'food', 'la carotte', 'الزرودية', { f: true, frp: 'carottes', dzp: 'زروديات' }), w('pasteque', 'food', 'la pastèque', 'الدلاعة', { f: true, frp: 'pastèques', dzp: 'دلاعات' }),
  w('raisin', 'food', 'le raisin', 'العنب'), w('pain', 'food', 'le pain', 'الخبز'),
  w('lait', 'food', 'le lait', 'الحليب'), w('gateau', 'food', 'le gâteau', 'القاطو'),

  w('voiture', 'move', 'la voiture', 'اللوطو', { f: true, cry: 'voiture' }), w('train', 'move', 'le train', 'التران', { cry: 'train' }),
  w('avion', 'move', "l'avion", 'الطيارة', { f: true }), w('bateau', 'move', 'le bateau', 'البابور', { cry: 'bateau' }),
  w('bus', 'move', 'le bus', 'البيس'), w('fusee', 'move', 'la fusée', 'الصاروخ', { cry: 'fusee' }),

  w('ballon', 'thing', 'le ballon', 'البالون'), w('soleil', 'thing', 'le soleil', 'الشمس', { f: true }), w('lune', 'thing', 'la lune', 'القمرة', { f: true }),
  w('fleur', 'thing', 'la fleur', 'النوارة', { f: true }), w('maison', 'thing', 'la maison', 'الدار', { f: true }), w('arbre', 'thing', "l'arbre", 'الشجرة', { f: true }),
  w('cadeau', 'thing', 'le cadeau', 'الكادو'),

  w('rouge', 'color', 'le rouge', 'الحمر', { hex: 0xff4a4a }), w('bleu', 'color', 'le bleu', 'الزرق', { hex: 0x3d8bff }),
  w('jaune', 'color', 'le jaune', 'الصفر', { hex: 0xffcf2e }), w('vert', 'color', 'le vert', 'الخضر', { hex: 0x46c26a }),
  w('rose', 'color', 'le rose', 'الروز', { hex: 0xff86b8 }), w('violet', 'color', 'le violet', 'الموف', { hex: 0x9a64f0 }),
  w('blanc', 'color', 'le blanc', 'البيض', { hex: 0xffffff }), w('noir', 'color', 'le noir', 'الكحل', { hex: 0x2b2b35 }),

  w('rond', 'shape', 'le rond', 'الدايرة', { f: true }), w('carre', 'shape', 'le carré', 'المربع'), w('triangle', 'shape', 'le triangle', 'المثلث'),
  w('etoile', 'shape', "l'étoile", 'النجمة', { f: true }), w('coeur', 'shape', 'le cœur', 'القلب'), w('losange', 'shape', 'le losange', 'المعين'),

  w('nez', 'body', 'le nez', 'النيف'), w('oreilles', 'body', 'les oreilles', 'الوذنين', { pl: true }), w('yeux', 'body', 'les yeux', 'العينين', { pl: true }),
  w('bouche', 'body', 'la bouche', 'الفم'), w('ventre', 'body', 'le ventre', 'الكرش', { f: true }), w('mains', 'body', 'les mains', 'اليدين', { pl: true }),
  w('pieds', 'body', 'les pieds', 'الرجلين', { pl: true }), w('queue', 'body', 'la queue', 'الذيل'),

  w('papa', 'family', 'papa', 'بابا'), w('maman', 'family', 'maman', 'ماما', { f: true }), w('mamie', 'family', 'mamie', 'جدّة', { f: true }), w('papi', 'family', 'papi', 'جدّي'),
];
export const NUM_FR = ['zéro', 'un', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf', 'dix', 'onze', 'douze', 'treize', 'quatorze', 'quinze', 'seize', 'dix-sept', 'dix-huit', 'dix-neuf', 'vingt'];
export const NUM_DZ = ['زيرو', 'واحد', 'زوج', 'ثلاثة', 'ربعة', 'خمسة', 'ستة', 'سبعة', 'ثمنية', 'تسعة', 'عشرة', 'حداعش', 'طناعش', 'تلطاعش', 'ربعطاعش', 'خمسطاعش', 'سطاعش', 'سبعطاعش', 'ثمنطاعش', 'تسعطاعش', 'عشرين'];
const byId = new Map(WORDS.map(x => [x.id, x]));
export const word = (id: string): Word => byId.get(id)!;
export const ofCat = (c: Cat): Word[] => WORDS.filter(x => x.cat === c);
export const LATIN = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
export const ARABIC: Array<[string, string]> = [['ا', 'ألف'], ['ب', 'باء'], ['ت', 'تاء'], ['د', 'دال'], ['ر', 'راء'], ['ل', 'لام'], ['ن', 'نون'], ['و', 'واو']];

// Phrases : [français, darija]
export const LINES: Record<string, [string, string]> = {
  hello: ['Coucou ! On joue ?', 'أهلا ! نلعبو ؟'],
  bravo1: ['Bravo !', 'برافو !'], bravo2: ['Ouiii, super !', 'صحيت !'], bravo3: ['Tu as trouvé !', 'لقيتها !'], bravo4: ['Génial !', 'مليح بزاف !'], bravo5: ['Tu es un champion !', 'راك بطل !'],
  party: ['Youpi ! Tu as gagné un cadeau pour ta planète !', 'يا سلام ! ربحت كادو !'], grew: ['Regarde, ta planète grandit !', 'شوف، الكوكب تاعك راه يكبر !'],
  tryagain: ['Essaie encore.', 'عاود جرب.'],
  hungry: ["J'ai faim ! Donne-moi à manger.", 'راني جيعان ! أعطيني ناكل.'], yum: ['Miam miam !', 'بنين !'], full: ['Merci ! Mon ventre est plein.', 'صحة ! كرشي معمرة.'],
  hidden: ['Où je me suis caché ?', 'وين راني مخبي ؟'], peek: ['Coucou, me voilà !', 'هاني هنا !'], watch: ['Regarde bien !', 'شوف مليح !'], pairs: ['Trouve les deux pareils.', 'لقا الزوج كيف كيف.'],
  puzzle: ['Mets chaque forme à sa place.', 'دير كل واحدة في بلاصتها.'],
  eggs: ['Touche les œufs !', 'مس البيضات !'], howmany: ['Il y en a combien ?', 'شحال كاين ؟'], plus: ['plus', 'زايد'], makes: ['ça fait', 'يديرو'],
  music: ['Fais de la musique !', 'دير الموسيقى !'], follow: ['Suis la lumière !', 'تبع الضو !'], listen: ["Écoute, et fais pareil.", 'اسمع، ودير كيفي.'],
  bubbles: ['Éclate les bulles !', 'طرطق الفقاعات !'], order: ["Dans l'ordre !", 'بالترتيب !'],
  body: ['Touche-moi, ça chatouille !', 'مسني، راك تضحكني !'], simon: ['Écoute bien, dans le bon ordre.', 'اسمع مليح، بالترتيب.'],
  draw: ['Dessine avec ton doigt !', 'ارسم بصبعك !'], trace: ['Suis le chemin avec ton doigt.', 'تبع الطريق بصبعك.'], beautiful: ["C'est magnifique !", 'يا سلام، شباب بزاف !'],
  train: ['En voiture ! Tout le monde monte dans le train !', 'يا الله، اطلعو كامل في التران !'], next: ["Qu'est-ce qui vient après ?", 'واش يجي من بعد ؟'], small: ['Du plus petit au plus grand !', 'من الصغير للكبير !'], go: ["C'est parti !", 'يا الله نروحو !'],
  sleepy: ["C'est l'heure du dodo. Couche les animaux.", 'وقت الرقاد. رقد الحيوانات.'], lights: ['Éteins les étoiles, tout doucement.', 'طفي النجوم، بالشوية.'], night: ['Bonne nuit. À demain !', 'تصبح على خير. غدوة نزيدو نلعبو !'], shh: ['Chut ! Tout le monde dort.', 'سكات ! راهم راقدين.'],
  who: ['Écoute ! Qui fait ce bruit ?', 'اسمع ! شكون دار هاد الصوت ؟'], startwith: ['Trouve celui qui commence par la lettre', 'لقا اللي يبدا بالحرف'], pop: ['Pop !', 'بوم !'],
};
export const PLACES: Array<{ id: string; fr: string; dz: string; c: string }> = [
  { id: 'ferme', fr: 'Où est-il ?', dz: 'وين راه ؟', c: '#3f9d2f' }, { id: 'miam', fr: 'Le goûter', dz: 'اللمجة', c: '#e8553f' }, { id: 'bulles', fr: 'Les bulles', dz: 'الفقاعات', c: '#0f93b5' },
  { id: 'miroir', fr: 'Le corps', dz: 'الجسم', c: '#d9488f' }, { id: 'cachette', fr: 'Cache-cache', dz: 'الغميضة', c: '#1f8a5b' }, { id: 'train', fr: 'Le petit train', dz: 'التران الصغير', c: '#c9691c' },
  { id: 'musique', fr: 'La musique', dz: 'الموسيقى', c: '#6a45d8' }, { id: 'formes', fr: 'Les formes', dz: 'الأشكال', c: '#d98200' }, { id: 'oeufs', fr: 'Je compte', dz: 'نحسب', c: '#4c9a1e' },
  { id: 'dessin', fr: 'Je dessine', dz: 'نرسم', c: '#e0457b' }, { id: 'dodo', fr: 'Le dodo', dz: 'الرقاد', c: '#4550b8' },
];
const cap = (s: string) => s[0]!.toUpperCase() + s.slice(1);
/** Toutes les répliques : clé → [français, darija]. */
export function allLines(): Record<string, [string, string]> {
  const o: Record<string, [string, string]> = { ...LINES };
  for (const x of WORDS) {
    const est = x.pl ? 'sont' : 'est', rah = x.pl ? 'راهم' : x.f ? 'راهي' : 'راه';
    o[`n-${x.id}`] = [`${cap(x.fr)} !`, `${x.dz} !`];
    o[`q-${x.id}`] = [`Où ${est} ${x.fr} ?`, `وين ${rah} ${x.dz} ؟`];
    if (x.cat === 'food') o[`g-${x.id}`] = [`Je voudrais ${x.fr}, s'il te plaît !`, `أعطيني ${x.dz} !`];
    if (x.frp) for (let n = 2; n <= 6; n++) o[`g-${x.id}-${n}`] = [`Donne-moi ${NUM_FR[n]} ${x.frp} !`, `أعطيني ${NUM_DZ[n]} ${x.dzp} !`];
  }
  NUM_FR.forEach((n, i) => { o[`c-${i}`] = [`${cap(n)} !`, `${NUM_DZ[i]} !`]; });
  for (let i = 1; i <= 10; i++) o[`qc-${i}`] = [`Touche le chiffre ${NUM_FR[i]} !`, `مس الرقم ${NUM_DZ[i]} !`];
  for (const l of LATIN) o[`l-${l}`] = [`${l} !`, ''];
  ARABIC.forEach(([, n], i) => { o[`a-${i}`] = ['', `${n} !`]; });
  for (const p of PLACES) o[`p-${p.id}`] = [`${p.fr.replace(/ \?$/, '')}${p.fr.endsWith('?') ? ' ?' : ' !'}`, `${p.dz}`];
  return o;
}
