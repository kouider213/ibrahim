// LANGUES (25/12/2026, Kouider : « je veux parler l'espagnol, et perfectionner mon anglais ») — le cours de base, écrit à la main.
// Une ligne = « phrase | français | astuce ». On n'apprend que des phrases entières, utiles à l'oral. L'ordre fait les identifiants
// des cartes (es-<unité>-<ligne>) : AJOUTER À LA FIN seulement, sinon sa progression se décale.
export type Lang = 'es' | 'en';
export interface Card { id: string; t: string; fr: string; tip?: string; ear?: boolean }
export interface Unit { id: string; title: string; cards: Card[]; fixes?: boolean }

const ES: Array<[string, string]> = [
['Se présenter', `Hola, ¿qué tal?|Salut, ça va ?|Le « h » ne se prononce jamais.
Muy bien, gracias. ¿Y tú?|Très bien, merci. Et toi ?|
¿Cómo te llamas?|Comment tu t'appelles ?|« ll » se dit comme « y ».
Me llamo Samir, mucho gusto.|Je m'appelle Samir, enchanté.|
¿De dónde eres?|D'où es-tu ?|SER pour l'origine : soy, eres, es.
Soy de Argelia, pero vivo en Bélgica.|Je suis d'Algérie, mais je vis en Belgique.|Pas besoin de dire « yo ».
Hablo francés, neerlandés e inglés.|Je parle français, néerlandais et anglais.|« y » devient « e » devant un son « i ».
Estoy aprendiendo español.|Je suis en train d'apprendre l'espagnol.|estar + -ando / -iendo = en train de.
Tengo treinta años.|J'ai trente ans.|ñ = « gn » de montagne.
Estoy casado y tengo un hijo.|Je suis marié et j'ai un fils.|« j » = le « kh » arabe (خ). Tu l'as déjà !`],
['Se débrouiller', `No entiendo, ¿puedes repetir?|Je ne comprends pas, tu peux répéter ?|
Más despacio, por favor.|Plus lentement, s'il te plaît.|
¿Cómo se dice esto en español?|Comment dit-on ça en espagnol ?|
¿Qué significa esa palabra?|Que veut dire ce mot ?|
Hablo un poco de español.|Je parle un peu espagnol.|
Perdona, no te he oído.|Pardon, je ne t'ai pas entendu.|
¿Me puedes ayudar?|Tu peux m'aider ?|
Claro que sí.|Bien sûr que oui.|
No pasa nada.|Ce n'est pas grave.|Très courant, à placer partout.
Vale, de acuerdo.|Ok, d'accord.|« Vale » s'entend cent fois par jour en Espagne.`],
['Dire ce que je veux', `Quiero aprender rápido.|Je veux apprendre vite.|querer : quiero, quieres, quiere.
¿Qué quieres hacer hoy?|Qu'est-ce que tu veux faire aujourd'hui ?|
Necesito cambiar dinero.|J'ai besoin de changer de l'argent.|necesitar + verbe, sans « de ».
Me gusta mucho esta ciudad.|J'aime beaucoup cette ville.|Mot à mot : « cette ville me plaît ».
Me gustan los coches.|J'aime les voitures.|Pluriel → me gustaN.
No me gusta esperar.|Je n'aime pas attendre.|
Prefiero ir por la mañana.|Je préfère y aller le matin.|
Me gustaría reservar una mesa.|J'aimerais réserver une table.|La façon polie de demander.
Tengo que irme.|Je dois m'en aller.|tener que + verbe = devoir.
Hay que tener paciencia.|Il faut avoir de la patience.|hay que = il faut.`],
['Au restaurant', `Una mesa para dos, por favor.|Une table pour deux, s'il vous plaît.|
¿Qué me recomienda?|Qu'est-ce que vous me conseillez ?|Le vouvoiement = usted + 3e personne.
Para mí, el pescado.|Pour moi, le poisson.|
¿Esto lleva cerdo?|Est-ce qu'il y a du porc dedans ?|llevar = porter, mais aussi contenir.
No como cerdo ni bebo alcohol.|Je ne mange pas de porc et je ne bois pas d'alcool.|
¿Tienen carne halal?|Vous avez de la viande halal ?|
Una botella de agua, por favor.|Une bouteille d'eau, s'il vous plaît.|
¿Me trae la cuenta, por favor?|Vous m'apportez l'addition, s'il vous plaît ?|
¿Puedo pagar con tarjeta?|Je peux payer par carte ?|
Estaba muy rico.|C'était très bon.|rico = riche, mais aussi délicieux.`],
['Se déplacer', `¿Dónde está la estación?|Où est la gare ?|ESTAR pour le lieu : estoy, estás, está.
¿Está lejos de aquí?|C'est loin d'ici ?|
Sigue todo recto.|Continue tout droit.|
Gira a la derecha en el semáforo.|Tourne à droite au feu.|derecha = droite, derecho = tout droit ou le droit.
Está a la izquierda, al lado del banco.|C'est à gauche, à côté de la banque.|
¿A qué hora sale el próximo tren?|À quelle heure part le prochain train ?|salir ne veut pas dire salir : c'est partir, sortir.
¿Cuánto se tarda en llegar?|Combien de temps faut-il pour arriver ?|
Un billete de ida y vuelta.|Un billet aller-retour.|
Estoy perdido.|Je suis perdu.|
¿Se puede aparcar aquí?|On peut se garer ici ?|se puede = on peut.`],
['Louer une voiture', `¿Para qué fechas necesita el coche?|Pour quelles dates avez-vous besoin de la voiture ?|
¿Cuántos días lo quiere?|Vous la voulez combien de jours ?|
El precio es de treinta euros al día.|Le prix est de trente euros par jour.|
Tiene que dejar una fianza.|Vous devez laisser une caution.|fianza = caution.
¿Me enseña su carné de conducir?|Vous me montrez votre permis de conduire ?|enseñar = montrer et enseigner.
El depósito está lleno.|Le réservoir est plein.|
Lo entregamos en el aeropuerto.|Nous la livrons à l'aéroport.|
Vamos a revisar el coche juntos.|On va vérifier la voiture ensemble.|ir a + verbe = futur proche, comme en français.
Hay un rasguño en la puerta.|Il y a une rayure sur la portière.|
Gracias por su confianza, buen viaje.|Merci de votre confiance, bon voyage.|`],
['Parler du passé', `Ayer trabajé hasta las ocho.|Hier j'ai travaillé jusqu'à huit heures.|Fini hier → passé simple, même à l'oral : trabajé.
Hoy he comido muy bien.|Aujourd'hui j'ai très bien mangé.|Aujourd'hui → he + -ado / -ido.
¿Qué hiciste el fin de semana?|Qu'as-tu fait le week-end ?|hacer : hice, hiciste, hizo.
Fui a la playa con mi familia.|Je suis allé à la plage avec ma famille.|fui = je suis allé ET je fus.
Nunca he estado en Madrid.|Je n'ai jamais été à Madrid.|nunca devant le verbe → pas de « no ».
Todavía no lo he visto.|Je ne l'ai pas encore vu.|
Ya he terminado.|J'ai déjà fini.|ya = déjà.
Cuando era pequeño, vivía en Orán.|Quand j'étais petit, je vivais à Oran.|Habitude du passé → imparfait : -aba, -ía.
Compré el coche hace dos años.|J'ai acheté la voiture il y a deux ans.|hace + durée = il y a.
Me lo dijo mi hermano.|C'est mon frère qui me l'a dit.|decir : dije, dijiste, dijo.`],
['Parler du futur', `Mañana voy a llamar a mi madre.|Demain je vais appeler ma mère.|Personne en complément → « a » devant.
¿Qué vas a hacer este verano?|Que vas-tu faire cet été ?|
Voy a abrir una agencia.|Je vais ouvrir une agence.|
Te llamaré la semana que viene.|Je t'appellerai la semaine prochaine.|Futur : verbe entier + é, ás, á, emos, án.
Llegaremos sobre las diez.|Nous arriverons vers dix heures.|
Si puedo, iré contigo.|Si je peux, j'irai avec toi.|contigo = avec toi, conmigo = avec moi.
Espero que todo vaya bien.|J'espère que tout ira bien.|espero que → subjonctif (vaya).
Nos vemos el lunes.|On se voit lundi.|
Dentro de una hora estoy ahí.|Je suis là dans une heure.|dentro de = dans (temps).
Quizás nos mudemos el año que viene.|Peut-être qu'on déménagera l'an prochain.|`],
['Négocier', `¿Cuánto cuesta?|Combien ça coûte ?|
Es demasiado caro para mí.|C'est trop cher pour moi.|
¿Me puede hacer un descuento?|Vous pouvez me faire une remise ?|
Le ofrezco dos mil euros.|Je vous propose deux mille euros.|
¿Cuál es su último precio?|Quel est votre dernier prix ?|
Si lo pago hoy, ¿me lo deja en mil?|Si je paie aujourd'hui, vous me le laissez à mille ?|
Me lo voy a pensar.|Je vais y réfléchir.|
Trato hecho.|Marché conclu.|
¿Tiene factura?|Vous avez une facture ?|
¿Funciona todo bien?|Est-ce que tout marche bien ?|`],
['Donner son avis', `Creo que tienes razón.|Je crois que tu as raison.|tener razón = avoir raison.
No estoy de acuerdo.|Je ne suis pas d'accord.|
Depende del precio.|Ça dépend du prix.|depender DE.
Me parece una buena idea.|Ça me semble une bonne idée.|
La verdad es que no lo sé.|En vérité, je ne sais pas.|saber = savoir, conocer = connaître.
Por un lado sí, por otro lado no.|D'un côté oui, de l'autre non.|
Vale la pena.|Ça vaut la peine.|
Lo importante es practicar cada día.|L'important, c'est de pratiquer chaque jour.|lo + adjectif = ce qui est…
Estoy harto de esperar.|J'en ai marre d'attendre.|
¡Qué suerte tienes!|Quelle chance tu as !|suerte = chance.`],
['Au téléphone', `¿Dígame?|Allô ?|En Espagne on décroche avec « ¿Sí? » ou « ¿Dígame? ».
Soy yo, ¿puedes hablar?|C'est moi, tu peux parler ?|
¿De parte de quién?|C'est de la part de qui ?|
Ahora no puedo, te llamo luego.|Je ne peux pas maintenant, je te rappelle plus tard.|
¿Me puede dejar su número?|Vous pouvez me laisser votre numéro ?|
Se ha cortado.|Ça a coupé.|
No te oigo bien.|Je ne t'entends pas bien.|
Te mando un mensaje.|Je t'envoie un message.|
Avísame cuando llegues.|Préviens-moi quand tu arrives.|cuando + futur → subjonctif (llegues).
Un abrazo, hasta luego.|Je t'embrasse, à plus tard.|`],
['Parler comme là-bas', `¿Qué haces por aquí?|Qu'est-ce que tu fais par ici ?|
¡Cuánto tiempo!|Ça fait longtemps !|
Venga, vamos.|Allez, on y va.|« Venga » sert à tout : allez, d'accord, salut.
¿En serio?|Sérieux ?|
Me da igual.|Ça m'est égal.|
Ni idea.|Aucune idée.|
Estoy hecho polvo.|Je suis crevé.|Mot à mot : « fait poussière ».
Me lo pasé genial.|Je me suis éclaté.|
Se me ha olvidado.|J'ai oublié.|Mot à mot : « ça s'est oublié à moi ».
Ojalá.|Si seulement, pourvu que.|Vient de l'arabe « in châ' Allah ».`],
];

const EN: Array<[string, string]> = [
['Fautes de francophones', `I've been living here for ten years.|J'habite ici depuis dix ans.|depuis → have been + -ing. Jamais « I live here since ».
I've known him since 2015.|Je le connais depuis 2015.|for = durée, since = point de départ.
I'm used to getting up early.|J'ai l'habitude de me lever tôt.|be used TO + -ing.
I used to live in Oran.|Avant, j'habitais à Oran.|used to + verbe = c'est fini.
It depends on the price.|Ça dépend du prix.|depend ON, jamais « of ».
I'm looking forward to seeing you.|J'ai hâte de te voir.|forward TO + -ing.
Could you give me some advice?|Tu pourrais me donner des conseils ?|advice est toujours au singulier.
I agree with you.|Je suis d'accord avec toi.|Jamais « I am agree ».
He explained the problem to me.|Il m'a expliqué le problème.|Jamais « explained me ».
I haven't finished yet.|Je n'ai pas encore fini.|`],
['Réunions et affaires', `Let's get straight to the point.|Allons droit au but.|
Could you walk me through it?|Tu peux me l'expliquer étape par étape ?|
I'll get back to you by Friday.|Je reviens vers vous d'ici vendredi.|by = au plus tard, until = jusqu'à.
We're on the same page.|On est sur la même longueur d'onde.|
That works for me.|Ça me va.|
Let me double-check and call you back.|Je revérifie et je vous rappelle.|
What's your bottom line?|Quel est ton dernier prix ?|
I can meet you halfway.|Je peux faire la moitié du chemin.|
Let's keep in touch.|Restons en contact.|
The ball is in your court.|La balle est dans ton camp.|`],
['Verbes à particule', `I'm going to set up a new business.|Je vais monter une nouvelle affaire.|
We ran out of time.|On a manqué de temps.|
Can you look into it?|Tu peux te renseigner là-dessus ?|
He turned down the offer.|Il a refusé l'offre.|
I can't figure it out.|Je n'arrive pas à comprendre.|
They called off the meeting.|Ils ont annulé la réunion.|
I came across a great deal.|Je suis tombé sur une super affaire.|
Don't give up.|N'abandonne pas.|
Let's sort it out today.|Réglons ça aujourd'hui.|
I'm putting it off until Monday.|Je le repousse à lundi.|`],
['Nuancer', `As far as I know, it's still for sale.|À ma connaissance, c'est toujours à vendre.|
It's not worth it.|Ça n'en vaut pas la peine.|
I'd rather wait.|Je préfère attendre.|would rather + verbe sans « to ».
You'd better hurry up.|Tu ferais mieux de te dépêcher.|
I might be wrong, but I doubt it.|Je me trompe peut-être, mais j'en doute.|
To be honest, I expected more.|Pour être honnête, j'attendais mieux.|
It turned out to be a good idea.|Finalement, c'était une bonne idée.|
Even though it was late, we stayed.|Même s'il était tard, on est restés.|
I wish I had known.|J'aurais aimé le savoir.|wish + had + participe = regret.
If I were you, I'd buy it.|À ta place, je l'achèterais.|`],
['Parler naturellement', `What have you been up to?|Tu deviens quoi ?|
I'm all ears.|Je suis tout ouïe.|
It slipped my mind.|Ça m'est sorti de la tête.|
I'll take your word for it.|Je te crois sur parole.|
Fair enough.|Ça se tient.|
No wonder you're tired.|Pas étonnant que tu sois fatigué.|
Give me a heads-up.|Préviens-moi à l'avance.|
It's up to you.|C'est toi qui vois.|
I couldn't agree more.|Je suis entièrement d'accord.|
Long story short, we made it.|Bref, on a réussi.|`],
];

const build = (lang: Lang, src: Array<[string, string]>): Unit[] => src.map(([title, body], u) => ({
  id: `${lang}-${u + 1}`, title,
  cards: body.split('\n').map((l, k) => { const [t, fr, tip] = l.split('|'); return { id: `${lang}-${u + 1}-${k + 1}`, t: t!.trim(), fr: fr!.trim(), ...(tip?.trim() ? { tip: tip.trim() } : {}) }; }),
}));
export const COURSE: Record<Lang, Unit[]> = { es: build('es', ES), en: build('en', EN) };

/** goals = ce que LUI doit réussir à dire ; en français, dans l'ordre naturel de la scène. */
export interface Scene { id: string; title: string; hint: string; role: string; goals: string[] }
export const SCENES: Scene[] = [
  { id: 'libre', title: 'Discussion libre', hint: 'Ta journée, tes projets', role: 'un ami curieux et chaleureux qui parle de la vie de tous les jours', goals: ['Dire comment tu vas', 'Raconter ta journée', 'Poser une question à ton tour'] },
  { id: 'resto', title: 'Au restaurant', hint: 'Commander, payer', role: 'le serveur d\'un restaurant ; tu accueilles le client, tu prends la commande, tu apportes l\'addition', goals: ['Demander une table', 'Commander un plat', 'Demander l\'addition'] },
  { id: 'hotel', title: 'À l\'hôtel', hint: 'Arriver, demander', role: 'le réceptionniste d\'un hôtel où la personne arrive avec une réservation', goals: ['Dire que tu as une réservation', 'Demander l\'heure du petit-déjeuner', 'Demander où se garer'] },
  { id: 'location', title: 'Louer une voiture', hint: 'Toi, tu es le loueur', role: 'un CLIENT qui veut louer une voiture ; la personne en face est le loueur, tu poses des questions sur le prix, les dates et la caution', goals: ['Demander les dates', 'Donner le prix par jour', 'Expliquer la caution'] },
  { id: 'nego', title: 'Négocier un achat', hint: 'Une voiture d\'occasion', role: 'le vendeur d\'une voiture d\'occasion, sympa mais dur sur le prix', goals: ['Demander l\'état de la voiture', 'Proposer un prix plus bas', 'Conclure ou refuser poliment'] },
  { id: 'medecin', title: 'Chez le médecin', hint: 'Expliquer un problème', role: 'l\'accueil puis le médecin d\'un cabinet ; tu poses des questions simples (jeu de rôle, aucun vrai conseil médical)', goals: ['Dire où tu as mal', 'Dire depuis quand', 'Demander quoi faire'] },
  { id: 'voisin', title: 'Rencontrer un voisin', hint: 'Faire connaissance', role: 'un nouveau voisin qui veut faire connaissance', goals: ['Te présenter', 'Parler de ta famille', 'Demander ce qu\'il fait dans la vie'] },
  // 26/12
  { id: 'telephone', title: 'Au téléphone', hint: 'Prendre un rendez-vous', role: 'la secrétaire d\'un garage qui répond au téléphone et cherche un créneau pour un rendez-vous', goals: ['Dire pourquoi tu appelles', 'Proposer un jour et une heure', 'Confirmer le rendez-vous'] },
  { id: 'aeroport', title: 'À l\'aéroport', hint: 'Bagages, porte, retard', role: 'l\'agent au comptoir d\'une compagnie aérienne à l\'aéroport', goals: ['Enregistrer ta valise', 'Demander la porte d\'embarquement', 'Demander si le vol est à l\'heure'] },
  { id: 'magasin', title: 'Dans un magasin', hint: 'Taille, prix, échange', role: 'le vendeur d\'un magasin de vêtements', goals: ['Dire ce que tu cherches', 'Demander une autre taille', 'Demander le prix'] },
  { id: 'ecole', title: 'À l\'école de ton fils', hint: 'Parler à la maîtresse', role: 'la maîtresse d\'école du fils de la personne, bienveillante', goals: ['Te présenter comme le papa', 'Demander si tout se passe bien', 'Demander comment l\'aider à la maison'] },
];
