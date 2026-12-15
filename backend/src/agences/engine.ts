// @ts-nocheck
// MOTEUR d'une agence de location (15/12) : dates, langues, réponses aux clients, demandes du patron, règles.
// Ce fichier vient de la démo sitemotion (JavaScript) : il ne lit et n'écrit QUE l'agence et l'état qu'on lui donne,
// il ne connaît ni la base ni les autres agences. Tout ce qui engage (prix, dates prises, accord) est décidé ici, jamais par l'IA.
const D = 864e5;
const isoOf = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const dOf = s => new Date(`${s}T12:00`);
export const okDay = s => typeof s === 'string' && /^20\d\d-\d\d-\d\d$/.test(s) && !isNaN(+dOf(s)) && isoOf(dOf(s)) === s;
export const clean = (s, n = 40) => String(s ?? '').replace(/[<>&"\u0000-\u0009\u000b-\u001f]/g, '').trim().slice(0, n);
export const emptyState = () => ({ ev: [], conv: [], price: {}, ia: true, log: [], boss: [], n: 1, pend: null });

/** C = fiche de l'agence, DB = son état (modifié sur place), now = maintenant. */
export function engine(C, DB, now = new Date()) {
  const todayIso = new Intl.DateTimeFormat('en-CA', { timeZone: C.tz || 'Africa/Algiers' }).format(now), day0 = dOf(todayIso);
  const hour = new Intl.DateTimeFormat('fr-FR', { timeZone: C.tz || 'Africa/Algiers', hour: '2-digit', minute: '2-digit' }).format(now);
  const CARS = C.cars.filter(c => !c.off);
  let EV = DB.ev.map(e => ({ ...e, a: dOf(e.a), b: dOf(e.b) })), CUR = null;
  const add = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, 12), same = (a, b) => a && b && isoOf(a) === isoOf(b);
  const fd = (d, l = 'fr') => d.toLocaleDateString(l === 'ar' ? 'ar-DZ' : 'fr-FR', { day: 'numeric', month: 'long' });
  const car = id => C.cars.find(c => c.id === id), money = n => `${Math.round(n).toLocaleString('fr-FR')} ${C.currency || 'DA'}`, nights = e => Math.max(1, Math.round((e.b - e.a) / D));
  const clean2 = s => clean(s), PR = id => id && DB.price[id], uid = () => `x${DB.n++}`;
  const nrm=s=>String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[’']/g,' ');
  const KEYS = c => [...(c.k || []), c.name, ...c.name.split(/[\s-]+/).filter(w => w.length > 2)];
  const KW = new RegExp(`\\b(?:${CARS.flatMap(c => KEYS(c)).map(k => nrm(k).replace(/[^\w\s]/g, '.')).filter(k => /\d/.test(k)).concat('zzzz').join('|')})\\b`, 'g');
  const WED = [...new Set(CARS.filter(c => /mariage/i.test(c.tag || '')).concat(CARS).map(c => c.name))].slice(0, 3).join(', ') || 'nos voitures';
  const hit = (id, a, b, skip) => EV.filter(e => e.car === id && e.id !== skip && a < e.b && b > e.a), busy = (id, a, b, skip) => hit(id, a, b, skip).length > 0;
  const free = (a, b) => CARS.filter(c => !busy(c.id, a, b)), conv = id => DB.conv.find(c => c.id === id);
  const log = t => { DB.log.unshift({ h: `${fd(day0)} ${hour}`, t }); DB.log.length = Math.min(DB.log.length, 60); };
  const put = o => { const e = { id: uid(), st: 'ok', src: 'vous', tel: '', ...o, who: clean2(o.who) }; EV.push(e); return e; };
  const say = (c, w, t) => { c.m.push({ w, t, h: hour }); c.m = c.m.slice(-120); };
  const book = (id, a, b, who) => { const e = put({ car: id, a, b, who, st: 'wait', src: 'WhatsApp', conv: CUR?.id, tel: CUR?.tel }); if (CUR) CUR.name = e.who; log(`Demande WhatsApp : ${car(id).name}, ${e.who}`); return e; };
  /* ---------- assistant ---------- */
  const MO=['janv','fev','mars','avr','mai','juin','juil','aou','sept','oct','nov','dec'],WD=['dimanche','lundi','mardi','mercredi','jeudi','vendredi','samedi'];
  let G={car:null,a:null,b:null,name:null,ask:null,l:'fr'};
  function lang(s){if(/[؀-ۿ]/.test(s))return'ar';if(/\b(salam|slm|wach|wesh|chhal|ch7al|chhal|bghit|nheb|n7eb|t7eb|kayn|kayna|kifach|win|wa9tach|wakt|3ndkom|3andkom|lyoum|ghodwa|ghedwa|3ers|3ars|sa7a|saha|labas|rani|nkri|nekri|loto|tomobil|men|hta|7ta|ih)\b/.test(nrm(s)))return'dz';if(/\b(bonjour|je|vous|est|pour|une?|combien|oui|merci|du|le|la)\b/.test(nrm(s)))return'fr';return G.l}
  const mk=(d,m,y)=>{const t=new Date(y||day0.getFullYear(),m,d,12);return!y&&t<day0?new Date(t.getFullYear()+1,m,d,12):t};
  function dates(s){const n=nrm(s),o=[];let m;const iso=/(\d{1,2})\s*[\/.-]\s*(\d{1,2})(?:\s*[\/.-]\s*(\d{2,4}))?/g;while(m=iso.exec(n))if(+m[1]<32&&+m[2]<13&&+m[2])o.push(mk(+m[1],m[2]-1,m[3]?(+m[3]<100?2000+ +m[3]:+m[3]):0));if(o.length)return o;
    const mo=MO.findIndex(x=>new RegExp('\\b'+x).test(n)),num=[...n.replace(KW,' ').matchAll(/(?:\b(?:du|le|au|men|hta|7ta|l|min|from|to|et|jusqu au|jusqu a)\s+)(\d{1,2})\b(?!\s*(?:h|j|per|a?yam|nuit|semaine|simana))/g)].map(x=>+x[1]).filter(x=>x>0&&x<32);const lead=n.match(/\b(\d{1,2})\s+(?:janv|fev|mars|avr|mai|juin|juil|aou|sept|oct|nov|dec)/);if(!num.length&&lead)num.push(+lead[1]);
    const ar=s.match(/من\s*(\d{1,2}).*?(?:الى|إلى|حتى|ل)\s*(\d{1,2})/);if(ar)num.splice(0,9,+ar[1],+ar[2]);
    if(num.length){const a=mk(num[0],mo>=0?mo:(num[0]<day0.getDate()?day0.getMonth()+1:day0.getMonth()));o.push(a);if(num[1])o.push(num[1]>num[0]?new Date(a.getFullYear(),a.getMonth(),num[1],12):new Date(a.getFullYear(),a.getMonth()+1,num[1],12));}
    else{if(/apres[- ]demain/.test(n))o.push(add(day0,2));else if(/\b(demain|ghodwa|ghedwa|ghoudwa)\b|غدوة|غدا/.test(n))o.push(add(day0,1));else if(/\b(aujourd hui|lyoum|ce soir)\b|اليوم/.test(n))o.push(day0);
      if(/week-?\s?end/.test(n)){const a=add(day0,((5-day0.getDay()+7)%7)||7);o.splice(0,9,a,add(a,2))}else WD.map((w,i)=>[w,i,n.search(new RegExp('\\b'+w))]).filter(x=>x[2]>=0).sort((x,y)=>x[2]-y[2]).forEach(([w,i])=>{if(!o.length||/\b(au|a)\s+/.test(n))if(new RegExp('\\b'+w).test(n)){const b=o[0]||day0;o.push(add(b,((i-b.getDay()+7)%7)||7))}})}
    const du=n.match(/(\d{1,2})\s*(?:jours?|j\b|ayam|yam|nuits?)/)||s.match(/(\d{1,2})\s*(?:أيام|ايام|يوم)/);if(du){if(o.length===1)o.push(add(o[0],+du[1]));else if(!o.length&&(G.a))return[G.a,add(G.a,+du[1])]}return o.sort((a,b)=>a-b)}
  function which(s){const n=nrm(s);let best=null,l=0;CARS.forEach(c=>KEYS(c).forEach(k=>{if(n.includes(nrm(k))&&k.length>l){best=c.id;l=k.length}}));return best}
  const T={
   hi:{fr:'Bonjour et bienvenue chez '+C.name+'. Quelle voiture vous fait envie, et pour quelles dates ?',dz:'Salam, marhba bik 3and '+C.name+'. Wach men loto t7eb, w men wa9tach l wa9tach ?',ar:'السلام عليكم، مرحبا بك عند '+C.name+'. أي سيارة تريد، وما هي التواريخ؟'},
   price:{fr:'Le tarif dépend de la voiture et des dates, c’est l’agence qui vous le confirme : je ne donne pas un prix au hasard.',dz:'Soma 3la 7sab loto w les dates, l’agence hiya li t’confirmi : ma n3tikch prix ghalet.',ar:'السعر حسب السيارة والتواريخ، والوكالة هي التي تؤكده.'},
   same:{fr:(c,a,b,n)=>`${c} est libre du ${a} au ${b}. Je note la demande au nom de ${n} ?`,dz:(c,a,b,n)=>`${c} libre men ${a} l ${b}. N9ayedha 3la ism ${n} ?`,ar:(c,a,b,n)=>`${c} متوفرة من ${a} إلى ${b}. هل أسجل الطلب باسم ${n}؟`},
   cond:{fr:'Les conditions (caution, papiers, âge) sont confirmées par l’agence avec le tarif. Je note votre question avec la demande. Pour quelles dates ?',dz:'Les conditions (caution, papiers, l3mer) l’agence t’confirmihom m3a soma. N9ayed so2alek m3a la demande. Wa9tach t7ebha ?',ar:'الشروط (الضمان، الوثائق، السن) تؤكدها الوكالة مع السعر. أسجل سؤالك مع الطلب. ما هي التواريخ؟'},
   where:{fr:[C.address,C.hours&&'Ouvert '+C.hours].filter(Boolean).join('. ')+'.',dz:[C.address,C.hours&&'M7loul '+C.hours].filter(Boolean).join('. ')+'.',ar:[C.address&&'نحن في '+C.address,C.hours&&'أوقات العمل: '+C.hours].filter(Boolean).join('، ')+'.'},
   wed:{fr:'Félicitations ! Pour un mariage, regardez : '+WED+'. Fleurs, chauffeur et cortège se voient avec l’agence. Quelle voiture, et quelle date ?',dz:'Mabrouk 3likom ! L l3ers, chouf : '+WED+'. Lward, chauffeur w cortège m3a l’agence. Wach men loto, w wa9tach ?',ar:'ألف مبروك! للأعراس: '+WED+'. أي سيارة وما هو التاريخ؟'},
   fleet:{fr:'Voici la flotte :\n'+CARS.map(c=>'• '+c.name).join('\n')+'\nLaquelle vous intéresse ?',dz:'Hadi la flotte :\n'+CARS.map(c=>'• '+c.name).join('\n')+'\nWach men we7da t7eb ?',ar:'هذه سياراتنا:\n'+CARS.map(c=>'• '+c.name).join('\n')+'\nأي واحدة تريد؟'},
   askCar:{fr:'Très bien. Pour quelle voiture ?',dz:'Sa7a. Wach men loto t7eb ?',ar:'حسنا. أي سيارة تريد؟'},
   askDate:{fr:c=>c+', très bon choix. Du combien au combien ?',dz:c=>c+', khiyar mli7. Men wa9tach l wa9tach ?',ar:c=>c+'، اختيار ممتاز. من أي يوم إلى أي يوم؟'},
   askEnd:{fr:d=>'Départ le '+d+', c’est noté. Et le retour ?',dz:d=>'Départ '+d+', mli7. W le retour wa9tach ?',ar:d=>'الانطلاق يوم '+d+'. ومتى العودة؟'},
   free:{fr:(c,a,b)=>`J’ai regardé l’agenda : ${c} est libre du ${a} au ${b}. À quel nom je prépare la demande ?`,dz:(c,a,b)=>`Cheft l’agenda : ${c} libre men ${a} l ${b}. 3la wach men ism n9ayed la demande ?`,ar:(c,a,b)=>`راجعت الأجندة: ${c} متوفرة من ${a} إلى ${b}. بأي اسم أسجل الطلب؟`},
   full:{fr:(c,a,b,x)=>`${c} est déjà prise du ${a} au ${b}. À ces dates, il reste : ${x}. Je vous en prépare une, ou vous changez de dates ?`,dz:(c,a,b,x)=>`${c} rahi m7jouza men ${a} l ${b}. F had les dates kayn : ${x}. Nwejedlek we7da, wella tbedel les dates ?`,ar:(c,a,b,x)=>`${c} محجوزة من ${a} إلى ${b}. المتوفر في هذه التواريخ: ${x}. هل تختار واحدة أو تغير التواريخ؟`},
   ok:{fr:(n,c,a,b)=>`C’est fait, ${n}. ${c}, du ${a} au ${b} : la demande est dans l’agenda de l’agence, qui vous confirme le tarif.`,dz:(n,c,a,b)=>`Saha ${n}, rahi m9ayda. ${c}, men ${a} l ${b} : la demande rahi f l’agenda ta3 l’agence, w houma y’confirmiwlek soma.`,ar:(n,c,a,b)=>`تم يا ${n}. ${c} من ${a} إلى ${b}: الطلب في أجندة الوكالة، وهي تؤكد لك السعر.`},
   ty:{fr:'Avec plaisir. Autre chose ?',dz:'Bla mziya. 7aja khra ?',ar:'على الرحب والسعة. هل من شيء آخر؟'},
   idk:{fr:'Je préfère ne pas vous répondre au hasard : je transmets la question à l’agence. Je peux aussi regarder l’agenda. Quelle voiture, et quelles dates ?',dz:'Ma n7ebch njawbek b lghalet : nb3at so2alek l l’agence. N9der nchouf l’agenda. Wach men loto, w wa9tach ?',ar:'أفضل ألا أجيبك عشوائيا، سأنقل سؤالك إلى الوكالة. يمكنني أيضا مراجعة الأجندة. أي سيارة وما هي التواريخ؟'}};
  let lastEv=null,unk=0;
  function next(yes){const l=G.l;if(!G.car){G.ask='car';return T.askCar[l]}const c=car(G.car).name;if(!G.a){G.ask='date';return T.askDate[l](c)}if(!G.b){G.ask='end';return T.askEnd[l](fd(G.a,l))}
    if(busy(G.car,G.a,G.b)){const x=CARS.filter(y=>!busy(y.id,G.a,G.b)).slice(0,3).map(y=>y.name).join(', ')||'—',r=T.full[l](c,fd(G.a,l),fd(G.b,l),x);G.car=null;G.ask='car';return r}
    if(!G.name){G.ask='name';return T.free[l](c,fd(G.a,l),fd(G.b,l))}
    if(!yes){G.ask='yes';return T.same[l](c,fd(G.a,l),fd(G.b,l),clean2(G.name))}
    lastEv=book(G.car,G.a,G.b,G.name);const r=T.ok[l](clean2(G.name),c,fd(G.a,l),fd(G.b,l));Object.assign(G,{car:null,a:null,b:null,ask:null});return r}
  function reply(s){const n=nrm(s);G.l=lang(s);const c=which(s),d=dates(s);
    if(G.ask==='name'&&!c&&!d.length&&!/\?/.test(s)&&!/\b(prix|combien|caution|chhal|ch7al|adresse|non)\b/.test(n)){const nm=s.replace(/^\s*(je m['’]appelle|c['’]est|moi c['’]est|au nom de|ismi|esmi|ana|اسمي|أنا)\s+/i,'').trim();if(nm.length>1&&nm.length<40){G.name=nm;return next(1)}}
    if(G.ask==='yes'&&!c&&!d.length){if(/^\s*(oui|ok|d accord|ih|wah|yes|sa7a|vas y|نعم|واه|ايه)/.test(n)||/نعم|واه|ايه/.test(s))return next(1);if(/^\s*(non|no|la)\b/.test(n)||/^لا/.test(s)){Object.assign(G,{car:null,a:null,b:null,ask:null});return T.ty[G.l]}if(s.trim().length<40&&!/\?/.test(s)){G.name=s.trim();return next()}}
    if(c)G.car=c;if(d.length>1){G.a=d[0];G.b=d[1]}else if(d.length===1){if(G.ask==='end'&&G.a&&d[0]>G.a)G.b=d[0];else{G.a=d[0];G.b=null}}
    const price=/\b(prix|tarif|combien|chhal|ch7al|soma|coute|cher)\b/.test(n)||/شحال|السعر|بكم|كم/.test(s);
    if(price)return (PR(G.car)?{fr:`${car(G.car).name} : ${money(PR(G.car))} par jour.`,dz:`${car(G.car).name} : ${money(PR(G.car))} l nhar.`,ar:`${car(G.car).name}: ${money(PR(G.car))} في اليوم.`}[G.l]:T.price[G.l])+'\n'+next();if(/\b(caution|garantie|papiers?|permis|age|passeport|condition|assurance)\b/.test(n)||/ضمان|وثائق|شروط/.test(s)){unk=1;return T.cond[G.l]}
    if(/\b(ou etes|adresse|situe|win|winkom|localisation|horaires?|ouverte?s?|ouvrez|fermez|fermee?s?)\b/.test(n)||/وين|أين|العنوان/.test(s))return C.address||C.hours?T.where[G.l]:(unk=1,T.idk[G.l]);
    if(c||d.length)return next();
    if(/\b(mariage|marie|3ers|3ars|cortege)\b/.test(n)||/عرس|زواج/.test(s))return T.wed[G.l];
    if(/\b(voitures|flotte|modeles?|quoi comme|wach kayn|kayn)\b/.test(n)||/سيارات/.test(s))return T.fleet[G.l];
    if(/\b(merci|sa7a|saha|choukran)\b/.test(n)||/شكرا|صحة/.test(s))return T.ty[G.l];
    if(/\b(bonjour|bonsoir|salut|salam|slm|salem|hello|coucou)\b/.test(n)||/سلام|مرحبا/.test(s)){if(s.trim().split(/\s+/).length<5&&!/[?؟]/.test(s))return T.hi[G.l]}unk=1;return T.idk[G.l]}
  /* décisions du patron */
  function accept(e){if(hit(e.car,e.a,e.b,e.id).some(x=>x.st!=='wait'))return`${car(e.car).name} est déjà prise à ces dates.`;e.st='ok';const c=conv(e.conv),p=PR(e.car),n=car(e.car).name,l=c?c.g.l:'fr',A=fd(e.a,l),B=fd(e.b,l),tot=p&&money(p*nights(e));
    if(c){say(c,'ia',{fr:`Bonne nouvelle, ${e.who} : ${n} est réservée pour vous du ${A} au ${B}.${tot?` Total : ${tot}.`:' L’agence vous envoie le tarif.'}`,dz:`Khbar mli7 ${e.who} : ${n} m7jouza lik men ${A} l ${B}.${tot?` Total : ${tot}.`:' L’agence tab3atlek soma.'}`,ar:`خبر سار ${e.who}: تم حجز ${n} من ${A} إلى ${B}.${tot?` المجموع: ${tot}.`:' الوكالة سترسل لك السعر.'}`}[l]);if(!p)c.need='Envoyer le tarif'}
    log(`Acceptée : ${n}, ${e.who}`);return`C’est accepté. ${n} est bloquée du ${fd(e.a)} au ${fd(e.b)} pour ${e.who}.${c?' La réponse est dans sa conversation.':''}${p?'':' Pensez au tarif, il n’est pas renseigné.'}`}
  function refuse(e){EV=EV.filter(x=>x!==e);const c=conv(e.conv);if(c&&e.st==='wait')say(c,'ia',{fr:'Désolé, l’agence ne peut pas prendre cette demande. Voulez-vous d’autres dates ou une autre voiture ?',dz:'Sam7ilna, l’agence ma t9derch had la demande. T7eb dates khrin wella loto khra ?',ar:'عذرا، لا يمكن للوكالة قبول هذا الطلب. هل تريد تواريخ أو سيارة أخرى؟'}[c.g.l]);log(`${e.st==='wait'?'Refusée':'Supprimée'} : ${car(e.car).name}, ${e.who}`);return`${e.st==='wait'?'Demande refusée':'Réservation supprimée'}. ${car(e.car).name} est de nouveau libre du ${fd(e.a)} au ${fd(e.b)}.`}
  /* ---------- assistant du patron ---------- */
  const WAIT=()=>EV.filter(e=>e.st==='wait').sort((a,b)=>a.a-b.a),moves=d=>({go:EV.filter(e=>e.st==='ok'&&same(e.a,d)),back:EV.filter(e=>e.st==='ok'&&same(e.b,d))}),line=e=>`• ${car(e.car).name}, ${e.who}`;
  function boss(s){const n=nrm(s);G=g0();const id=which(s),d=dates(s),c=id&&car(id).name,who=(s.match(/(?:pour|au nom de|de)\s+((?:[A-ZÉÈ][\wéèêïô’'-]+\s?){1,3})/)||[])[1],req=()=>{const w=WAIT();return w.find(e=>who&&nrm(e.who).includes(nrm(who.trim())))||w.find(e=>id&&e.car===id)||(w.length===1&&!who&&!id?w[0]:null)};
    if(DB.pend){const p=DB.pend;DB.pend=null;if(/^\s*(oui|ok|vas y|go|d accord|ih|wah)\b/.test(n))return write(p);if(/^\s*(non|no|la)\b/.test(n))return'D’accord, je n’ai rien changé.'}
    if(/\b(accepte|valide|confirme)\b/.test(n)){const e=req();return e?accept(e):WAIT().length?'Laquelle ?\n'+WAIT().map(line).join('\n'):'Aucune demande en attente.'}
    if(/\brefuse\b/.test(n)){const e=req();return e?refuse(e):WAIT().length?'Laquelle ?\n'+WAIT().map(line).join('\n'):'Aucune demande en attente.'}
    if(/\b(coupe|arrete|stop|pause|reprends|relance|active|remets)\b/.test(n)&&/\b(ia|assistant|reponses?|whatsapp)\b/.test(n)){DB.ia=/\b(reprends|relance|active|remets)\b/.test(n);log('Réponses automatiques '+(DB.ia?'activées':'coupées'));return DB.ia?'Je réponds de nouveau aux clients.':'C’est coupé. Je ne réponds plus aux clients, vous voyez leurs messages arriver.'}
    const pr=n.match(/(\d[\d ]*)\s*(?:da|dinars?|eur|euros?|€)/);if(pr&&id){DB.price[id]=+pr[1].replace(/ /g,'');log(`Tarif : ${c}, ${money(PR(id))}`);return`${c} : ${money(PR(id))} par jour. Je donnerai ce prix aux clients.`}
    if(/\b(entretien|garage|panne|immobilise|reparation)\b/.test(n)&&id){const a=d[0]||day0,b=d[1]||add(a,1),h=hit(id,a,b);if(h.length)return`Attention, ${c} est prise à ces dates :\n${h.map(line).join('\n')}\nJe n’ai rien changé.`;put({car:id,a,b,who:'Entretien',st:'maint'});log(`Entretien : ${c}`);return`${c} est en entretien du ${fd(a)} au ${fd(b)}. Je ne la propose plus à ces dates.`}
    if(/\b(ajoute|reserve|note|bloque|mets)\b/.test(n)&&id){if(d.length<2)return`Pour ${c}, il me faut le départ et le retour.`;if(!who)return`À quel nom ? Par exemple : ajoute ${c} du ${d[0].getDate()} au ${d[1].getDate()} pour le nom du client.`;const h=hit(id,d[0],d[1]);if(h.length)return`Impossible, ${c} est déjà prise :\n${h.map(line).join('\n')}\nLibres à ces dates : ${free(d[0],d[1]).map(x=>x.name).join(', ')||'aucune'}.`;const e=put({car:id,a:d[0],b:d[1],who:who.trim()});log(`Ajoutée : ${c}, ${e.who}`);return`C’est noté : ${c}, du ${fd(e.a)} au ${fd(e.b)}, ${e.who}.`}
    if(/\b(chiffre|gagne|gagner|revenus?|ca du mois|combien j ai fait)\b/.test(n))return revenue();
    if(/\b(demandes?|attente|traiter|quoi de neuf)\b/.test(n)){const w=WAIT(),q=DB.conv.filter(x=>x.need);return(w.length?`${w.length} demande${w.length>1?'s':''} à valider :\n${w.map(e=>line(e)+`, du ${fd(e.a)} au ${fd(e.b)}`).join('\n')}`:'Aucune demande à valider.')+(q.length?`\n\nÀ reprendre dans Messages :\n${q.map(x=>`• ${x.name} : ${x.need.toLowerCase()}`).join('\n')}`:'')}
    if(/\b(depart|departs|part|partent|sort|retour|retours|revient|rentre|rentrent|rend|planning|programme|aujourd hui|demain)\b/.test(n)&&!id&&!/\blibres?\b/.test(n)){const x=d[0]||day0,m=moves(x);return`${same(x,day0)?'Aujourd’hui':'Le '+fd(x)} :\nDéparts : ${m.go.map(e=>car(e.car).name+' ('+e.who+')').join(', ')||'aucun'}\nRetours : ${m.back.map(e=>car(e.car).name+' ('+e.who+')').join(', ')||'aucun'}`}
    if(id){const a=d[0]||day0,b=d[1]||add(a,1);if(!d.length){const l=EV.filter(e=>e.car===id&&e.b>=day0).sort((x,y)=>x.a-y.a);return`${c} :\n${l.map(e=>`• du ${fd(e.a)} au ${fd(e.b)}, ${e.who}${e.st==='wait'?' (à valider)':''}`).join('\n')||'• rien de prévu'}\nTarif : ${PR(id)?money(PR(id))+' par jour':'non renseigné'}`}
      const h=hit(id,a,b);if(h.length)return`Non, ${c} est prise :\n${h.map(e=>line(e)+`, du ${fd(e.a)} au ${fd(e.b)}`).join('\n')}`;return`Oui, ${c} est libre du ${fd(a)} au ${fd(b)}.`}
    if(/\b(libres?|dispo|disponibles?|reste)\b/.test(n)){const a=d[0]||day0,b=d[1]||add(a,1),l=free(a,b);return`Libres du ${fd(a)} au ${fd(b)} :\n${l.map(x=>'• '+x.name).join('\n')||'• aucune'}`}
    if(/\b(dehors|louees?|sorties?|route)\b/.test(n)){const l=EV.filter(e=>e.st==='ok'&&day0>=e.a&&day0<e.b);return`${l.length} voitures louées aujourd’hui :\n${l.map(e=>line(e)+`, retour le ${fd(e.b)}`).join('\n')}`}
    if(/\b(bonjour|salut|salam|bonsoir)\b/.test(n))return'Bonjour. Je vous fais le point ?\n\n'+boss('demandes');
    return null}
   const HELP='Je n’ai pas compris. Je sais : dire qui part et qui revient, vérifier une voiture, ajouter une réservation, accepter ou refuser une demande, mettre en entretien, changer un tarif, donner le chiffre du mois, couper les réponses automatiques.';

  function revenue() {
    const l = EV.filter(e => e.st === 'ok' && e.a.getMonth() === day0.getMonth() && e.a.getFullYear() === day0.getFullYear()), p = l.filter(e => PR(e.car)), miss = [...new Set(l.filter(e => !PR(e.car)).map(e => car(e.car).name))];
    return `Locations qui partent en ${day0.toLocaleDateString('fr-FR', { month: 'long' })} : ${l.length}.\n${p.length ? `Total d’après vos tarifs : ${money(p.reduce((s, e) => s + PR(e.car) * nights(e), 0))}.` : 'Aucun tarif renseigné, je ne peux pas calculer.'}${p.length && miss.length ? `\nSans tarif, donc pas compté : ${miss.join(', ')}.` : ''}`;
  }
  const range = (a, b) => (!okDay(a) || !okDay(b) ? 'Il faut une date de départ et une date de retour.' : b <= a ? 'Le retour doit être après le départ.' : '');
  const taken = h => `Déjà prise : ${h.map(x => `${x.who}, du ${fd(x.a)} au ${fd(x.b)}`).join(' ; ')}.`;
  /** Une seule porte pour tout ce qui change l'agenda : écran, phrase du patron, proposition de l'IA. */
  function write(o) {
    const e = EV.find(x => x.id === o.id), c = car(o.car);
    if (['accept', 'refuse', 'dates'].includes(o.op) && !e) return 'Cette réservation n’existe plus.';
    if (['add', 'maint', 'price'].includes(o.op) && (!c || c.off)) return 'Je ne trouve pas cette voiture.';
    if (o.op === 'accept') return e.st === 'wait' ? accept(e) : 'Cette demande est déjà traitée.';
    if (o.op === 'refuse') return refuse(e);
    if (o.op === 'price') { const p = Math.round(Number(o.p)); if (p > 0 && p < 1e8) DB.price[c.id] = p; else delete DB.price[c.id]; log(`Tarif : ${c.name}, ${PR(c.id) ? money(PR(c.id)) : 'retiré'}`); return PR(c.id) ? `${c.name} : ${money(PR(c.id))} par jour. Je donnerai ce prix aux clients.` : `${c.name} n’a plus de tarif.`; }
    const bad = range(o.a, o.b); if (bad) return bad;
    const a = dOf(o.a), b = dOf(o.b);
    if (o.op === 'dates') { const h = hit(e.car, a, b, e.id); if (h.length) return taken(h); e.a = a; e.b = b; log(`Dates modifiées : ${car(e.car).name}, ${e.who}`); return `C’est changé : ${car(e.car).name}, du ${fd(a)} au ${fd(b)}.`; }
    const h = hit(c.id, a, b); if (h.length) return taken(h);
    if (o.op === 'maint') { put({ car: c.id, a, b, who: 'Entretien', st: 'maint' }); log(`Entretien : ${c.name}`); return `${c.name} est en entretien du ${fd(a)} au ${fd(b)}. Je ne la propose plus à ces dates.`; }
    if (clean2(o.who).length < 2) return 'Il manque le nom du client.';
    const n = put({ car: c.id, a, b, who: o.who, tel: clean2(o.tel) }); log(`Ajoutée : ${c.name}, ${n.who}`); return `C’est noté : ${c.name}, du ${fd(a)} au ${fd(b)}, ${n.who}.`;
  }
  const newConv = (name, tel) => { const c = { id: uid(), name: clean2(name), tel: clean2(tel), g: g0(), m: [], ia: true, need: '', un: 0 }; DB.conv.unshift(c); DB.conv = DB.conv.slice(0, 300); return c; };
  const g0 = () => ({ car: null, a: null, b: null, name: null, ask: null, l: 'fr' });
  /** Message d'un client. Renvoie true si la réponse doit venir de l'IA (question hors des règles). */
  function incoming(c, t) {
    say(c, 'c', t); c.un = 1; DB.conv = [c, ...DB.conv.filter(x => x !== c)];
    if (!DB.ia || !c.ia) { c.need = 'Attend votre réponse'; return false; }
    G = { ...c.g, a: c.g.a ? dOf(c.g.a) : null, b: c.g.b ? dOf(c.g.b) : null }; CUR = c; unk = 0;
    const r = reply(t); c.g = { ...G, a: G.a ? isoOf(G.a) : null, b: G.b ? isoOf(G.b) : null }; CUR = null;
    if (unk) { c.need = 'Question à reprendre'; return true; }
    say(c, 'ia', r); return false;
  }
  const handoff = c => say(c, 'ia', T.idk[c.g.l]);
  /** Demande envoyée par le site public. */
  function fromSite(v) {
    const bad = range(v.a, v.b), c = car(v.car); if (!c || c.off) return 'Choisissez une voiture.'; if (bad) return bad; if (v.a < todayIso) return 'La date de départ est passée.';
    if (clean2(v.who).length < 2) return 'Il manque votre nom.'; if (String(v.tel ?? '').replace(/\D/g, '').length < 8) return 'Il manque votre numéro WhatsApp.';
    const a = dOf(v.a), b = dOf(v.b), k = newConv(v.who, v.tel); k.un = 1; k.g.name = k.name; say(k, 's', `Demande du site : ${c.name}, du ${fd(a)} au ${fd(b)}`);
    if (busy(c.id, a, b)) { k.need = 'Voiture déjà prise'; say(k, 's', `${c.name} est déjà prise à ces dates. Libres : ${free(a, b).map(y => y.name).join(', ') || 'aucune'}`); }
    else put({ car: c.id, a, b, who: v.who, tel: k.tel, st: 'wait', src: 'site', conv: k.id });
    log(`Demande du site : ${c.name}, ${k.name}`); return '';
  }
  /** Proposition de l'IA pour une phrase du patron : lecture = réponse directe, écriture = on demande « oui » d'abord. */
  function fromAi(p) {
    const c = car(p.car), a = okDay(p.from) ? p.from : null, b = okDay(p.to) ? p.to : null, w = WAIT().find(e => (p.who && nrm(e.who).includes(nrm(p.who))) || (c && e.car === c.id));
    const ask = (o, t) => { DB.pend = o; return `${t} C’est bien ça ?`; }, du = a && b ? ` du ${fd(dOf(a))} au ${fd(dOf(b))}` : '';
    switch (p.action) {
      case 'accepter': return w ? ask({ op: 'accept', id: w.id }, `J’accepte la demande de ${w.who} pour ${car(w.car).name}.`) : 'Je ne trouve pas cette demande.';
      case 'refuser': return w ? ask({ op: 'refuse', id: w.id }, `Je refuse la demande de ${w.who} pour ${car(w.car).name}.`) : 'Je ne trouve pas cette demande.';
      case 'ajouter': return c && du && p.who ? ask({ op: 'add', car: c.id, a, b, who: p.who }, `J’ajoute ${c.name}${du} pour ${clean2(p.who)}.`) : 'Pour ajouter une réservation, il me faut la voiture, les deux dates et le nom.';
      case 'entretien': return c && du ? ask({ op: 'maint', car: c.id, a, b }, `Je mets ${c.name} en entretien${du}.`) : 'Pour l’entretien, il me faut la voiture et les deux dates.';
      case 'tarif': return c && p.price > 0 ? ask({ op: 'price', car: c.id, p: p.price }, `Je mets ${c.name} à ${money(p.price)} par jour.`) : 'Quelle voiture, et quel prix par jour ?';
      case 'demandes': return boss('demandes'); case 'chiffre': return revenue(); case 'planning': return boss(`planning ${a ? a.split('-').reverse().slice(0, 2).join('/') : ''}`);
      case 'voiture': return c ? boss(c.name + (du ? ` ${a.split('-').reverse().slice(0, 2).join('/')} ${b.split('-').reverse().slice(0, 2).join('/')}` : '')) : HELP;
      case 'libres': { const x = a ? dOf(a) : day0, y = b ? dOf(b) : add(x, 1); return `Libres du ${fd(x)} au ${fd(y)} :\n${free(x, y).map(z => '• ' + z.name).join('\n') || '• aucune'}`; }
      default: return HELP;
    }
  }
  const summary = () => EV.filter(e => e.b >= day0).sort((x, y) => x.a - y.a).slice(0, 60).map(e => `${car(e.car)?.name} | ${isoOf(e.a)} > ${isoOf(e.b)} | ${e.who} | ${{ ok: 'réservée', wait: 'à valider', maint: 'entretien' }[e.st]}`).join('\n');
  const flush = () => { DB.ev = EV.filter(e => e.b > add(day0, -400)).map(e => ({ ...e, a: isoOf(e.a), b: isoOf(e.b) })); };
  return { todayIso, day: n => isoOf(add(day0, n)), CARS, car, conv, put: o => put({ ...o, a: dOf(o.a), b: dOf(o.b) }), say, log, newConv, incoming, handoff, fromSite, fromAi, boss, write, summary, flush, HELP, PR, money };
}
