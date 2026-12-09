import type { Agent } from './dzaryx-loueur.js';
import { API_BASE } from './dzaryx-loueur.js';

// Interfaces de Dzaryx Loueur : la bulle posée sur le site de l'agence (une balise <script>), la page démo, l'appli du loueur.

const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const js = (v: unknown) => JSON.stringify(v).replace(/</g, '\\u003c');

/** Bulle de chat : Shadow DOM (n'abîme jamais le site du loueur), mémoire de la conversation dans l'onglet. */
export function widgetScript(a: Agent): string {
  const cfg = { id: a.id, api: API_BASE(), name: a.name, color: a.color, wa: a.whatsapp,
    hello: a.welcome || `Bonjour 👋 Je suis l'assistant de ${a.name}. Une voiture, des dates, une question ? Je vous réponds tout de suite (français, darija, العربية).` };
  return `(function(){if(window.__dzl)return;window.__dzl=1;var C=${js(cfg)};
var sid=localStorage.getItem('dzl_sid_'+C.id);if(!sid){sid=Math.random().toString(36).slice(2)+Date.now().toString(36);localStorage.setItem('dzl_sid_'+C.id,sid);}
var H=[];try{H=JSON.parse(sessionStorage.getItem('dzl_h_'+C.id)||'[]')}catch(e){}
var host=document.createElement('div');host.style.cssText='position:fixed;z-index:2147483000;bottom:0;right:0';document.body.appendChild(host);
var R=host.attachShadow({mode:'open'});
R.innerHTML='<style>'+
':host{all:initial}*{box-sizing:border-box;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Arial,sans-serif}'+
'.b{position:fixed;right:20px;bottom:20px;width:62px;height:62px;border-radius:50%;border:0;cursor:pointer;background:'+C.color+';box-shadow:0 10px 30px rgba(0,0,0,.25);display:flex;align-items:center;justify-content:center;transition:transform .2s}'+
'.b:hover{transform:scale(1.06)}.b svg{width:28px;height:28px;fill:#fff}'+
'.dot{position:absolute;top:4px;right:4px;width:14px;height:14px;border-radius:50%;background:#22c55e;border:2px solid #fff}'+
'.tip{position:fixed;right:92px;bottom:34px;background:#fff;color:#111;padding:10px 14px;border-radius:14px;box-shadow:0 8px 24px rgba(0,0,0,.15);font-size:14px;max-width:240px;cursor:pointer}'+
'.w{position:fixed;right:20px;bottom:96px;width:370px;max-width:calc(100vw - 24px);height:560px;max-height:calc(100vh - 120px);background:#fff;border-radius:20px;box-shadow:0 20px 60px rgba(0,0,0,.28);display:none;flex-direction:column;overflow:hidden}'+
'.w.o{display:flex}.h{background:'+C.color+';color:#fff;padding:16px 18px;display:flex;align-items:center;gap:12px}'+
'.av{width:40px;height:40px;border-radius:50%;background:rgba(255,255,255,.2);display:flex;align-items:center;justify-content:center;font-weight:700}'+
'.h b{display:block;font-size:15px}.h small{opacity:.85;font-size:12px}.x{margin-left:auto;background:none;border:0;color:#fff;font-size:24px;cursor:pointer;line-height:1}'+
'.m{flex:1;overflow-y:auto;padding:16px;background:#f6f7f9;display:flex;flex-direction:column;gap:8px}'+
'.q{max-width:85%;padding:10px 13px;border-radius:16px;font-size:14px;line-height:1.45;white-space:pre-wrap;word-wrap:break-word}'+
'.q.a{background:#fff;color:#111;align-self:flex-start;border-bottom-left-radius:4px;box-shadow:0 1px 2px rgba(0,0,0,.06)}'+
'.q.u{background:'+C.color+';color:#fff;align-self:flex-end;border-bottom-right-radius:4px}.q.t{color:#888}'+
'.wa{display:flex;align-items:center;justify-content:center;gap:8px;margin:0 12px 8px;padding:9px;border-radius:12px;background:#e9fbe9;color:#128c4a;font-size:13px;font-weight:600;text-decoration:none}'+
'form{display:flex;gap:8px;padding:10px 12px 12px;border-top:1px solid #eee;background:#fff}'+
'input{flex:1;border:1px solid #ddd;border-radius:12px;padding:11px 12px;font-size:15px;outline:none}input:focus{border-color:'+C.color+'}'+
'button.s{border:0;border-radius:12px;background:'+C.color+';color:#fff;padding:0 16px;font-size:15px;cursor:pointer}'+
'.ft{text-align:center;font-size:10px;color:#aaa;padding:0 0 6px;background:#fff}'+
'@media(max-width:520px){.w{right:0;bottom:0;width:100vw;max-width:100vw;height:100%;max-height:100%;border-radius:0}}'+
'</style><button class="b" aria-label="Discuter"><svg viewBox="0 0 24 24"><path d="M12 3C6.5 3 2 6.9 2 11.7c0 2.4 1.1 4.6 3 6.2L4 22l4.4-2.2c1.1.3 2.3.5 3.6.5 5.5 0 10-3.9 10-8.6S17.5 3 12 3z"/></svg><span class="dot"></span></button>'+
'<div class="tip" hidden></div><div class="w"><div class="h"><div class="av"></div><div><b></b><small>En ligne · répond tout de suite</small></div><button class="x" aria-label="Fermer">×</button></div>'+
'<div class="m"></div><a class="wa" target="_blank" rel="noopener">💬 Continuer sur WhatsApp</a><form><input placeholder="Votre message…" maxlength="500"><button class="s">➤</button></form><div class="ft">Assistant Dzaryx</div></div>';
var $=function(s){return R.querySelector(s)},W=$('.w'),M=$('.m'),I=$('input'),tip=$('.tip');
$('.h b').textContent=C.name;$('.av').textContent=C.name.trim().charAt(0).toUpperCase();$('.wa').href='https://wa.me/'+C.wa;
function add(t,who){var d=document.createElement('div');d.className='q '+who;d.textContent=t;M.appendChild(d);M.scrollTop=M.scrollHeight;return d}
function draw(){M.innerHTML='';add(C.hello,'a');H.forEach(function(h){add(h.content,h.role==='user'?'u':'a')})}
function open(){W.classList.add('o');tip.hidden=true;sessionStorage.setItem('dzl_seen_'+C.id,'1');if(!M.childNodes.length)draw();setTimeout(function(){I.focus()},50)}
$('.b').onclick=function(){W.classList.contains('o')?W.classList.remove('o'):open()};$('.x').onclick=function(){W.classList.remove('o')};tip.onclick=open;
if(!sessionStorage.getItem('dzl_seen_'+C.id))setTimeout(function(){if(!W.classList.contains('o')){tip.textContent='Besoin d\\'une voiture ? Demandez-moi 🙂';tip.hidden=false}},6000);
var busy=false;$('form').onsubmit=function(e){e.preventDefault();var t=I.value.trim();if(!t||busy)return;busy=true;I.value='';add(t,'u');var w=add('…','a t');
fetch(C.api+'/api/dzaryx-loueur/public/'+C.id+'/chat',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({sid:sid,message:t,history:H.slice(-10)})})
.then(function(r){return r.json()}).then(function(j){w.remove();var rep=j.reply||'Écrivez-nous sur WhatsApp, on vous répond vite.';add(rep,'a');H.push({role:'user',content:t},{role:'assistant',content:rep});H=H.slice(-20);sessionStorage.setItem('dzl_h_'+C.id,JSON.stringify(H))})
.catch(function(){w.remove();add('Connexion perdue. Écrivez-nous sur WhatsApp 🙂','a')}).then(function(){busy=false})};
if(location.hash==='#dzaryx')open();
})();`;
}

/** Page démo : le site de l'agence en fond (si elle accepte d'être affichée), sinon une page sobre à son nom, et la bulle ouverte. */
export function demoPage(a: Agent): string {
  const cars = a.cars.filter(c => c.active).slice(0, 6);
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(a.name)} × Dzaryx — démo</title><meta name="robots" content="noindex">
<style>*{box-sizing:border-box}body{margin:0;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Arial,sans-serif;background:#0b0f14;color:#e8edf3}
.bar{display:flex;align-items:center;gap:10px;padding:12px 18px;background:#111821;border-bottom:1px solid #1e2a36;font-size:14px}
.bar b{color:#fff}.pill{margin-left:auto;background:${a.color};color:#fff;border-radius:99px;padding:6px 12px;font-size:12px;font-weight:600}
main{max-width:980px;margin:0 auto;padding:28px 18px 140px}h1{font-size:28px;margin:6px 0 4px;color:#fff}p.l{color:#9fb0c2;margin:0 0 22px;line-height:1.5}
.frame{border-radius:16px;overflow:hidden;border:1px solid #1e2a36;background:#fff;height:58vh}.frame iframe{width:100%;height:100%;border:0}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:12px}.car{background:#111821;border:1px solid #1e2a36;border-radius:14px;padding:14px}
.car b{display:block;color:#fff}.car span{color:${a.color};font-weight:700}
.try{margin-top:22px;background:#111821;border:1px dashed #2c3e50;border-radius:14px;padding:16px;color:#c9d5e1;line-height:1.6;font-size:14px}
@media(min-width:960px){main{margin:0 420px 0 6vw}}.try code{background:#1b2531;padding:2px 6px;border-radius:6px;color:#fff}</style></head><body>
<div class="bar">🤖 <b>Dzaryx</b> pour <b>${esc(a.name)}</b><span class="pill">Démo</span></div>
<main><h1>Le Dzaryx de ${esc(a.name)}</h1>
<p class="l">Voici ce que vos clients verront sur votre site : la bulle en bas à droite. Elle connaît vos voitures, vos prix et vos conditions, répond en darija, en français, en arabe et en anglais, ne promet jamais une disponibilité, et vous envoie la demande sur Telegram avec la réponse WhatsApp déjà écrite.</p>
${a.site ? `<div class="frame" style="margin-bottom:14px"><iframe src="${esc(a.site)}" loading="lazy" referrerpolicy="no-referrer" sandbox="allow-scripts allow-same-origin"></iframe></div>` : ''}
${cars.length ? `<div class="grid">${cars.map(c => `<div class="car"><b>${esc(c.name)}</b><span>${c.price.toLocaleString('fr-FR')} ${esc(a.currency)}</span> / jour</div>`).join('')}</div>` : ''}
<div class="try">Essayez comme un client : <code>salam, ch7al la Clio men 12 l 18 ?</code> · <code>Vous livrez à l'aéroport ?</code> · <code>Il faut une caution ?</code><br>Puis laissez un numéro : la demande arrive chez l'agence.</div>
</main>
<script>if(innerWidth>700)location.hash='dzaryx'</script><script src="${API_BASE()}/api/dzaryx-loueur/w/${a.id}.js" async></script></body></html>`;
}

/** L'appli du loueur (PWA) : Demandes, Planning, Voitures, Infos, Installer. Tout passe par /api/dzaryx-loueur/me. */
export function appPage(a: Agent): string {
  const base = `${API_BASE()}/api/dzaryx-loueur`;
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>Dzaryx — ${esc(a.name)}</title><meta name="theme-color" content="#0b0f14"><meta name="robots" content="noindex">
<link rel="manifest" href="${base}/app/${a.id}/manifest.json"><meta name="apple-mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<link rel="apple-touch-icon" href="${base}/icon.svg">
<style>
:root{--bg:#0b0f14;--card:#121a23;--line:#1f2b38;--tx:#e8edf3;--mut:#8fa1b3;--ac:${a.color}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--tx);font:15px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Arial,sans-serif;padding-bottom:calc(80px + env(safe-area-inset-bottom))}
header{position:sticky;top:0;z-index:5;background:rgba(11,15,20,.92);backdrop-filter:blur(10px);padding:calc(12px + env(safe-area-inset-top)) 16px 12px;border-bottom:1px solid var(--line);display:flex;align-items:center;gap:10px}
header b{font-size:17px}header small{color:var(--mut);display:block;font-size:12px}.lg{width:34px;height:34px;border-radius:10px;background:var(--ac);display:flex;align-items:center;justify-content:center;font-weight:800}
main{max-width:760px;margin:0 auto;padding:14px}
.card{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:14px;margin-bottom:10px}
.row{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.mut{color:var(--mut);font-size:13px}.big{font-size:26px;font-weight:800}
.tag{font-size:11px;font-weight:700;padding:3px 8px;border-radius:99px;background:#1f2b38;color:var(--mut)}
.tag.nouvelle{background:#3b2a07;color:#fbbf24}.tag.repondue{background:#0c2f4a;color:#60a5fa}.tag.reservee{background:#0b3b2a;color:#34d399}.tag.perdue{background:#3a1414;color:#f87171}
.tag.prevue{background:#0c2f4a;color:#60a5fa}.tag.en_cours{background:#0b3b2a;color:#34d399}.tag.rendue{background:#1f2b38}.tag.annulee{background:#3a1414;color:#f87171}
button,.btn{border:0;border-radius:12px;padding:10px 14px;font-size:14px;font-weight:600;cursor:pointer;background:#1f2b38;color:var(--tx);text-decoration:none;display:inline-flex;align-items:center;gap:6px}
.pri{background:var(--ac);color:#fff}.wa{background:#128c4a;color:#fff}.sm{padding:7px 10px;font-size:13px}
input,textarea,select{width:100%;background:#0e151d;border:1px solid var(--line);color:var(--tx);border-radius:12px;padding:11px 12px;font:inherit;margin:4px 0 10px}
textarea{min-height:110px;resize:vertical}label{font-size:13px;color:var(--mut)}
nav{position:fixed;bottom:0;left:0;right:0;z-index:6;display:flex;background:rgba(14,21,29,.96);backdrop-filter:blur(10px);border-top:1px solid var(--line);padding-bottom:env(safe-area-inset-bottom)}
nav button{flex:1;background:none;border-radius:0;flex-direction:column;gap:2px;padding:10px 0 8px;font-size:11px;color:var(--mut)}nav button.on{color:#fff}nav i{font-style:normal;font-size:20px}
.cal{display:grid;grid-template-columns:120px repeat(14,1fr);gap:2px;font-size:11px;overflow-x:auto}.cal div{padding:5px 2px;text-align:center;border-radius:4px}
.cal .c{text-align:left;color:var(--tx);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.cal .d{color:var(--mut)}.cal .f{background:#0e151d}.cal .b{background:var(--ac);color:#fff}
pre{white-space:pre-wrap;background:#0e151d;border:1px solid var(--line);border-radius:12px;padding:10px;font:13px/1.45 inherit;user-select:all}pre.code{font:12px/1.4 ui-monospace,Menlo,monospace}
.toast{position:fixed;left:50%;bottom:96px;transform:translateX(-50%);background:#fff;color:#111;padding:10px 16px;border-radius:12px;font-weight:600;display:none;z-index:9}
#login{max-width:380px;margin:12vh auto;padding:20px}
</style></head><body>
<div id="login" hidden><div class="lg" style="width:54px;height:54px;font-size:24px;margin-bottom:14px">${esc(a.name.charAt(0).toUpperCase())}</div>
<h2 style="margin:0 0 4px">Dzaryx · ${esc(a.name)}</h2><p class="mut">Connectez-vous à votre assistant.</p>
<label>E-mail</label><input id="em" type="email" autocomplete="username"><label>Mot de passe</label><input id="pw" type="password" autocomplete="current-password">
<button class="pri" style="width:100%" onclick="doLogin()">Se connecter</button><p id="le" style="color:#f87171"></p></div>
<div id="app" hidden><header><div class="lg">${esc(a.name.charAt(0).toUpperCase())}</div><div><b>${esc(a.name)}</b><small id="sub">Ton Dzaryx</small></div></header><main id="v"></main>
<nav><button data-t="dem" class="on"><i>🔔</i>Demandes</button><button data-t="plan"><i>📅</i>Planning</button><button data-t="cars"><i>🚗</i>Voitures</button><button data-t="info"><i>📝</i>Infos</button><button data-t="inst"><i>⚙️</i>Installer</button></nav></div>
<div class="toast" id="toast"></div>
<script>
var API=${js(base)},ID=${js(a.id)},T=localStorage.getItem('dzl_t_'+ID)||'',P=null,D=[],RS=[],tab='dem';
var h=location.hash.match(/k=([0-9a-f]{64})/);if(h){T=h[1];history.replaceState(null,'',location.pathname)}
function e(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})}
function toast(t){var x=document.getElementById('toast');x.textContent=t;x.style.display='block';setTimeout(function(){x.style.display='none'},2200)}
function api(p,o){o=o||{};o.headers={'content-type':'application/json',authorization:'Bearer '+T};return fetch(API+p,o).then(function(r){if(r.status===401){logout();throw new Error('401')}return r.json().then(function(j){if(!r.ok)throw new Error(j.error||'Erreur');return j})})}
function logout(){localStorage.removeItem('dzl_t_'+ID);T='';document.getElementById('app').hidden=true;document.getElementById('login').hidden=false}
function doLogin(){fetch(API+'/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({id:ID,email:em.value,password:pw.value})}).then(function(r){return r.json()}).then(function(j){if(!j.token){le.textContent=j.error||'E-mail ou mot de passe incorrect';return}T=j.token;localStorage.setItem('dzl_t_'+ID,T);boot()})}
function boot(){if(!T){logout();return}api('/me').then(function(j){P=j.profile;D=j.demandes;RS=j.resas;document.getElementById('login').hidden=true;document.getElementById('app').hidden=false;
document.getElementById('sub').textContent=P.status==='demo'?'Démo jusqu\\'au '+(P.demoUntil||'').split('-').reverse().join('/'):P.status==='paused'?'En pause':'Ton Dzaryx est actif';show(tab)}).catch(function(){})}
document.querySelectorAll('nav button').forEach(function(b){b.onclick=function(){show(b.dataset.t)}});
function show(t){tab=t;document.querySelectorAll('nav button').forEach(function(b){b.classList.toggle('on',b.dataset.t===t)});var v=document.getElementById('v');v.innerHTML=({dem:vDem,plan:vPlan,cars:vCars,info:vInfo,inst:vInst})[t]();window.scrollTo(0,0)}
function fd(d){return d?d.slice(8,10)+'/'+d.slice(5,7):'?'}
function days(a,b){return Math.max(1,Math.round((Date.parse(b)-Date.parse(a))/864e5))}
var LB={nouvelle:'À répondre',repondue:'Répondue',reservee:'Réservée',perdue:'Perdue',prevue:'Prévue',en_cours:'En cours',rendue:'Rendue',annulee:'Annulée'};
function waUrl(p,t){p=String(p||'').replace(/\\D/g,'');if(/^0[5-7]\\d{8}$/.test(p))p='213'+p.slice(1);return p.length>=8?'https://wa.me/'+p+'?text='+encodeURIComponent(t||''):''}
function vDem(){var n=D.filter(function(d){return d.status==='nouvelle'}).length,m=D.filter(function(d){return d.at.slice(0,7)===new Date().toISOString().slice(0,7)}).length;
var s='<div class="row" style="margin-bottom:10px"><div class="card" style="flex:1;margin:0"><div class="big">'+n+'</div><div class="mut">à répondre</div></div><div class="card" style="flex:1;margin:0"><div class="big">'+m+'</div><div class="mut">demandes ce mois</div></div></div>';
if(!D.length)return s+'<div class="card mut">Aucune demande pour l\\'instant. Elles arrivent ici (et sur Telegram) dès qu\\'un client parle à ton assistant sur ton site.</div>';
return s+D.slice(0,80).map(function(d){var w=waUrl(d.phone,d.draft);return '<div class="card"><div class="row"><b>D'+d.n+' · '+e(d.name||'Client')+'</b><span class="tag '+d.status+'">'+LB[d.status]+'</span><span class="mut" style="margin-left:auto">'+new Date(d.at).toLocaleString('fr-FR',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'})+'</span></div>'+
'<div class="mut" style="margin:6px 0">'+[d.phone&&'📞 '+e(d.phone),d.car&&'🚗 '+e(d.car),(d.from||d.to)&&'📅 '+fd(d.from)+' → '+fd(d.to),d.place&&'📍 '+e(d.place)].filter(Boolean).join(' · ')+'</div>'+
(d.summary?'<div>'+e(d.summary)+'</div>':'')+(d.draft?'<pre style="margin-top:8px">'+e(d.draft)+'</pre>':'')+
'<div class="row" style="margin-top:8px">'+(w?'<a class="btn wa sm" target="_blank" href="'+w+'" onclick="setD('+d.n+',\\'repondue\\',1)">💬 Répondre</a>':'')+
'<button class="sm" onclick="setD('+d.n+',\\'reservee\\')">📅 Réservé</button><button class="sm" onclick="setD('+d.n+',\\'perdue\\')">❌ Perdu</button>'+(d.car&&d.from&&d.to?'<button class="sm" onclick="toResa('+d.n+')">➕ Au planning</button>':'')+'</div></div>'}).join('')}
function setD(n,s,quiet){api('/me/demande',{method:'POST',body:JSON.stringify({n:n,status:s})}).then(function(j){D=j.demandes;if(!quiet){toast('C\\'est noté');show('dem')}})}
function toResa(n){var d=D.find(function(x){return x.n===n});tab='plan';show('plan');setTimeout(function(){fillResa({car:d.car,client:d.name,phone:d.phone,from:d.from,to:d.to,place:d.place,note:'D'+d.n})},30)}
function vPlan(){var t=new Date(Date.now()+36e5).toISOString().slice(0,10),ds=[];for(var i=0;i<14;i++)ds.push(new Date(Date.parse(t)+i*864e5).toISOString().slice(0,10));
var live=RS.filter(function(r){return r.status!=='annulee'&&r.status!=='rendue'});var cars=P.cars.map(function(c){return c.name});live.forEach(function(r){if(cars.indexOf(r.car)<0)cars.push(r.car)});
var g='<div class="card" style="overflow-x:auto"><div class="cal" style="min-width:640px"><div></div>'+ds.map(function(d){return '<div class="d">'+fd(d)+'</div>'}).join('');
cars.forEach(function(c){g+='<div class="c">'+e(c)+'</div>'+ds.map(function(d){var r=live.find(function(r){return r.car===c&&r.from<=d&&d<r.to});return r?'<div class="b" title="'+e(r.client)+'">'+e(r.client.slice(0,4))+'</div>':'<div class="f"></div>'}).join('')});g+='</div></div>';
var f='<button class="pri" style="width:100%;margin-bottom:10px" onclick="document.getElementById(\\'rf\\').hidden=false;this.hidden=true">➕ Nouvelle réservation</button><div class="card" id="rf" hidden><b>➕ Nouvelle réservation</b><p class="mut" style="margin:4px 0 8px">Ou par Telegram : « résa Clio du 12 au 18 Ahmed 0550… »</p><label>Voiture</label><select id="r_car">'+P.cars.map(function(c){return '<option>'+e(c.name)+'</option>'}).join('')+'</select>'+
'<div class="row"><div style="flex:1"><label>Départ</label><input type="date" id="r_from"></div><div style="flex:1"><label>Retour</label><input type="date" id="r_to"></div></div>'+
'<label>Client</label><input id="r_client"><label>Téléphone</label><input id="r_phone" inputmode="tel"><label>Lieu</label><input id="r_place"><div class="row"><div style="flex:1"><label>Prix / jour</label><input id="r_price" inputmode="numeric"></div><div style="flex:1"><label>Déjà payé</label><input id="r_paid" inputmode="numeric"></div></div><input type="hidden" id="r_note"><button class="pri" onclick="addR()">Ajouter</button></div>';
var list=RS.filter(function(r){return r.to>=t||r.status==='en_cours'}).sort(function(a,b){return a.from<b.from?-1:1}).map(function(r){var tot=r.price?r.price*days(r.from,r.to):0;return '<div class="card"><div class="row"><b>R'+r.n+' · '+e(r.car)+'</b><span class="tag '+r.status+'">'+LB[r.status]+'</span></div><div class="mut" style="margin:6px 0">'+e(r.client)+(r.phone?' · '+e(r.phone):'')+' · '+fd(r.from)+' → '+fd(r.to)+' ('+days(r.from,r.to)+' j)'+(r.place?' · '+e(r.place):'')+(tot?' · '+tot.toLocaleString('fr-FR')+' '+e(P.currency)+(r.paid?' (payé '+r.paid.toLocaleString('fr-FR')+')':''):'')+'</div>'+
'<div class="row">'+(r.status==='prevue'?'<button class="sm" onclick="setR('+r.n+',\\'en_cours\\')">🚗 Partie</button>':'')+(r.status!=='rendue'?'<button class="sm" onclick="setR('+r.n+',\\'rendue\\')">🔁 Rendue</button>':'')+'<button class="sm" onclick="if(confirm(\\'Annuler R'+r.n+' ?\\'))setR('+r.n+',\\'annulee\\')">Annuler</button></div></div>'}).join('');
return g+(list||'<div class="card mut">Aucune réservation à venir. Ajoute-en ici ou par Telegram.</div>')+f}
function fillResa(o){var rf=document.getElementById('rf');rf.hidden=false;for(var k in o){var x=document.getElementById('r_'+k);if(x&&o[k])x.value=o[k]}document.getElementById('rf').scrollIntoView({behavior:'smooth'})}
function addR(force){var g=function(k){return document.getElementById('r_'+k).value.trim()};api('/me/resa',{method:'POST',body:JSON.stringify({car:g('car'),from:g('from'),to:g('to'),client:g('client'),phone:g('phone'),place:g('place'),price:Number(g('price'))||undefined,paid:Number(g('paid'))||undefined,note:g('note'),force:!!force})})
.then(function(j){if(j.conflict){if(confirm(j.msg+'\\n\\nAjouter quand même ?'))addR(true);return}RS=j.resas;toast('Réservation ajoutée');show('plan')}).catch(function(x){alert(x.message)})}
function setR(n,s){api('/me/resa/status',{method:'POST',body:JSON.stringify({n:n,status:s})}).then(function(j){RS=j.resas;show('plan')})}
function vCars(){return '<div class="card"><b>Tes voitures et prix par jour</b><p class="mut">L\\'assistant de ton site ne parle QUE de ce qui est écrit ici. Décoche une voiture pour ne plus la proposer.</p><div id="cl">'+P.cars.map(carRow).join('')+'</div><button onclick="addCar()">➕ Ajouter une voiture</button> <button class="pri" onclick="saveCars()">Enregistrer</button></div>'}
function carRow(c){return '<div class="row cr" style="border-top:1px solid var(--line);padding-top:8px" data-id="'+e(c.id||'')+'"><input style="flex:2;min-width:140px" class="cn" placeholder="Ex. Clio 5 essence" value="'+e(c.name)+'"><input style="flex:1;min-width:90px" class="cp" inputmode="numeric" placeholder="Prix/jour" value="'+e(c.price||'')+'"><input style="flex:1;min-width:90px" class="cc" placeholder="Catégorie" value="'+e(c.category||'')+'"><label style="display:flex;gap:4px;align-items:center"><input type="checkbox" class="ca" style="width:auto;margin:0" '+(c.active!==false?'checked':'')+'>Proposée</label></div>'}
function addCar(){document.getElementById('cl').insertAdjacentHTML('beforeend',carRow({name:'',price:'',active:true}))}
function saveCars(){var cars=[].map.call(document.querySelectorAll('.cr'),function(r){return{id:r.dataset.id,name:r.querySelector('.cn').value,price:Number(r.querySelector('.cp').value),category:r.querySelector('.cc').value,active:r.querySelector('.ca').checked}}).filter(function(c){return c.name.trim()});save({cars:cars})}
function save(o){api('/me',{method:'PUT',body:JSON.stringify(o)}).then(function(j){P=j.profile;toast('Enregistré ✓')}).catch(function(x){alert(x.message)})}
function vInfo(){var f=function(k,l,ta,ph){return '<label>'+l+'</label>'+(ta?'<textarea id="i_'+k+'" placeholder="'+e(ph||'')+'">'+e(P[k])+'</textarea>':'<input id="i_'+k+'" value="'+e(P[k])+'" placeholder="'+e(ph||'')+'">')};
return '<div class="card"><b>Ce que ton assistant sait de ton agence</b><p class="mut">Écris comme tu parles. Ce qui n\\'est pas écrit, il ne l\\'invente pas : il dit au client que tu lui réponds sur WhatsApp.</p>'+
f('name','Nom de l\\'agence')+f('whatsapp','Numéro WhatsApp','','0550 12 34 56')+f('city','Ville')+f('address','Adresse')+f('hours','Horaires','','7j/7, 8h-22h')+
f('places','Lieux de remise et livraison',1,'Agence. Aéroport d\\'Oran gratuit. Livraison en ville 1 000 DA.')+f('conditions','Conditions de location',1,'Âge minimum 25 ans, permis de plus de 2 ans. Caution 50 000 DA (chèque). Acompte 1 jour. Kilométrage illimité. Passeport ou CNI + permis.')+
f('faq','Autres infos (questions fréquentes)',1,'Siège bébé gratuit. Paiement espèces ou virement. Pas de location sans permis.')+f('welcome','Premier message de la bulle (facultatif)')+
'<label>Couleur</label><input id="i_color" type="color" value="'+e(P.color)+'" style="height:46px">'+
'<button class="pri" onclick="saveInfo()">Enregistrer</button></div><div class="card"><button onclick="chgPw()">🔑 Changer mon mot de passe</button> <button onclick="logout()">Se déconnecter</button></div>'}
function saveInfo(){var o={};['name','whatsapp','city','address','hours','places','conditions','faq','welcome','color'].forEach(function(k){o[k]=document.getElementById('i_'+k).value});save(o)}
function chgPw(){var o=prompt('Mot de passe actuel');if(!o)return;var n=prompt('Nouveau mot de passe (8 caractères minimum)');if(!n)return;api('/me/password',{method:'POST',body:JSON.stringify({old:o,new:n})}).then(function(){toast('Mot de passe changé')}).catch(function(x){alert(x.message)})}
function vInst(){return '<div class="card"><b>1 · Telegram : ton Dzaryx dans ta poche</b><p class="mut">Les demandes arrivent avec la réponse prête, tu gères ton planning par message ou vocal, point du matin à 8 h.</p>'+
(P.tgLinked?'<p>✅ Telegram relié.</p>':'')+(P.tgLink?'<a class="btn pri" href="'+e(P.tgLink)+'" target="_blank">'+(P.tgLinked?'Relier un autre téléphone':'Relier mon Telegram')+'</a>':'<p class="mut">Bientôt disponible : en attendant, les demandes arrivent par e-mail.</p>')+'</div>'+
'<div class="card"><b>2 · L\\'assistant sur ton site</b><p class="mut">Copie cette ligne juste avant &lt;/body&gt; de ton site (WordPress : extension « Insert Headers and Footers » → Pied de page ; Wix : Paramètres → Code personnalisé). Ou envoie-la à la personne qui gère ton site — on peut aussi le faire pour toi.</p><pre class="code">'+e(P.widget)+'</pre><button onclick="navigator.clipboard.writeText(P.widget).then(function(){toast(\\'Copié\\')})">📋 Copier</button> <a class="btn" target="_blank" href="'+e(P.demo)+'">👀 Voir la démo</a></div>'+
'<div class="card"><b>3 · Cette appli sur ton téléphone</b><p class="mut">iPhone : Safari → Partager → « Sur l\\'écran d\\'accueil ». Android : Chrome → ⋮ → « Installer l\\'application ».</p></div>'}
boot();
</script></body></html>`;
}

export function appManifest(a: Agent): string {
  return JSON.stringify({ name: `Dzaryx — ${a.name}`, short_name: 'Dzaryx', start_url: `${API_BASE()}/api/dzaryx-loueur/app/${a.id}`, display: 'standalone',
    background_color: '#0b0f14', theme_color: '#0b0f14', icons: [{ src: `${API_BASE()}/api/dzaryx-loueur/icon.svg`, sizes: 'any', type: 'image/svg+xml', purpose: 'any' }] });
}

export const ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="112" fill="#0b0f14"/><circle cx="256" cy="256" r="150" fill="#0f766e"/><path d="M196 186h70c55 0 90 30 90 70s-35 70-90 70h-70z" fill="none" stroke="#fff" stroke-width="34" stroke-linejoin="round"/></svg>`;
