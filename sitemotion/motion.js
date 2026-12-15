const $=s=>document.querySelector(s),esc=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c])),RM=matchMedia('(prefers-reduced-motion:reduce)').matches,cl=(v,a=0,b=1)=>Math.min(b,Math.max(a,v));
/* ---------- film au scroll ---------- */
const films=[];let loaded=0,total=0;
function film(id,cfg){
  const el=$('#'+id);el.style.height=(RM?100*cfg.beats.length:cfg.len)+'vh';
  el.innerHTML='<div class="st"><canvas></canvas>'+cfg.beats.map(b=>`<div class="beat"><${b[2]}>${b[3]}</${b[2]}><p>${b[4]}</p></div>`).join('')+(id==='film1'?'<div class="hint"></div>':'')+'</div>';
  const cv=el.querySelector('canvas'),x=cv.getContext('2d'),f={el,cfg,cur:0,last:-1};
  f.shots=cfg.shots.map(([k,n,a,b])=>({a,b,im:FR[k].map(()=>null),src:FR[k]}));
  f.load=()=>Promise.all(f.shots.flatMap(s=>s.src.map((u,i)=>new Promise(r=>{const m=new Image;m.onload=m.onerror=()=>{loaded++;f.last=-1;r()};m.src=u;s.im[i]=m}))));
  f.size=()=>{const d=Math.min(devicePixelRatio||1,2);cv.width=cv.clientWidth*d;cv.height=cv.clientHeight*d;f.last=-1};
  const put=(s,p,al)=>{let i=Math.round(cl((p-s.a)/(s.b-s.a))*(s.im.length-1)),m;while(i>=0&&!((m=s.im[i])&&m.complete&&m.naturalWidth))i--;if(i<0)return;
    const W=cv.width,H=cv.height,w=m.naturalWidth,h=m.naturalHeight;x.globalAlpha=al;
    const cover=Math.max(W/w,H/h);
    if(W/H<w/h*1.35){x.drawImage(m,(W-w*cover)/2,(H-h*cover)/2,w*cover,h*cover);return}
    /* grand écran : fond agrandi assombri + image nette fondue sur les côtés */
    x.drawImage(m,0,h*.3,w,w*H/W,0,0,W,H);x.fillStyle='rgba(9,9,10,.8)';x.fillRect(0,0,W,H);
    const k=H/h*1.12,dw=w*k,dh=h*k,dx=W*.97-dw,o=f.off||(f.off=document.createElement('canvas'));o.width=dw;o.height=H;const c=o.getContext('2d');
    c.drawImage(m,0,(H-dh)/2,dw,dh);c.globalCompositeOperation='destination-in';const g=c.createLinearGradient(0,0,dw,0);g.addColorStop(0,'transparent');g.addColorStop(.28,'#000');g.addColorStop(.82,'#000');g.addColorStop(1,'transparent');c.fillStyle=g;c.fillRect(0,0,dw,H);
    x.drawImage(o,dx,0)};
  f.draw=()=>{const r=el.getBoundingClientRect(),sp=el.offsetHeight-innerHeight,t=cl(-r.top/sp);if(r.bottom<-200||r.top>innerHeight+200)return;
    f.cur+=(t-f.cur)*(RM?1:.16);if(Math.abs(t-f.cur)<.0004)f.cur=t;const p=f.cur;if(p===f.last)return;f.last=p;
    x.globalAlpha=1;x.fillStyle='#0b0b0c';x.fillRect(0,0,cv.width,cv.height);
    f.shots.forEach((s,i)=>{if(p<s.a||p>s.b&&i<f.shots.length-1)return;const pv=f.shots[i-1];put(s,p,pv&&p<pv.b?(p-s.a)/(pv.b-s.a):1)});x.globalAlpha=1;
    el.querySelectorAll('.beat').forEach((b,i)=>{const [a,z]=cfg.beats[i],e=.045,o=cl(Math.min((p-a)/e,(z-p)/e));b.style.opacity=o;b.style.transform=RM?'':`translateY(${(p<(a+z)/2?1:-1)*(1-o)*46}px)`;b.style.visibility=o?'visible':'hidden'})};
  films.push(f);total+=cfg.shots.reduce((n,s)=>n+s[1],0);return f}
const f1=film('film1',C.film1),f2=film('film2',C.film2);
/* ---------- contenu ---------- */
const cars=()=>$('#row').innerHTML=C.cars.map(c=>`<article class="car"><div class="ph"><img src="${esc(IMG[c.img]||c.img)}" alt="${esc(c.name)}" style="object-position:${esc(c.pos||'50% 60%')}"></div><h3>${esc(c.name)}</h3><p>${esc([c.tag,c.info].filter(Boolean).join(' · '))}</p><button data-car="${esc(c.id)}">Demander cette voiture</button></article>`).join('');
$('#wt').textContent=C.wipe.title;$('#wp').textContent=C.wipe.text;$('#wi').src=IMG[C.wipe.img];
cars();const foot=()=>$('#fl').innerHTML=(C.map?`<a class="btn" href="${esc(C.map)}" target="_blank" rel="noopener">Itinéraire</a>`:'')+C.phones.map(p=>`<a class="btn l" href="tel:${esc(p.replace(/[^\d+]/g,''))}">${esc(p)}</a>`).join('')+[['instagram','Instagram'],['tiktok','TikTok']].filter(([k])=>C[k]).map(([k,t])=>`<a class="btn l" href="${esc(C[k])}" target="_blank" rel="noopener">${t}</a>`).join('');foot();
document.querySelectorAll('.tiles').forEach(t=>{const c=innerWidth>=900?16:8;t.innerHTML=Array.from({length:c*4},(_,i)=>`<i class="${((i%c)+(i/c|0))%2?'b':''}"></i>`).join('')});
/* ---------- boucle ---------- */
const fl=$('#flotte'),row=$('#row'),tiles=[...document.querySelectorAll('.tiles i')];
function size(){films.forEach(f=>f.size());fl.style.height=innerHeight+Math.max(0,row.scrollWidth-innerWidth)+'px';wipeSize()}
let fx=0;function tick(){films.forEach(f=>f.draw());
  const r=fl.getBoundingClientRect(),max=Math.max(0,row.scrollWidth-innerWidth);
  if(r.top<innerHeight&&r.bottom>0){const t=cl(-r.top/(fl.offsetHeight-innerHeight||1));fx+=(t*max-fx)*(RM?1:.18);row.style.transform=`translate3d(${-fx}px,0,0)`;row.querySelectorAll('img').forEach(m=>{const b=m.parentNode.getBoundingClientRect();m.style.transform=`translateX(${-cl(b.left/innerWidth,-.2,1.1)*9}%)`})}
  const tr=$('.tiles').getBoundingClientRect();if(tr.top<innerHeight+200&&tr.bottom>-200){const c=innerWidth>=900?16:8;tiles.forEach((e,i)=>{const y=tr.top+(i/c|0)*tr.width/c,k=cl((innerHeight*.97-y)/(innerHeight*.28)-(i%c)/c*.5);e.style.transform=RM?'none':`scale(${k*1.01}) rotate(${(1-k)*35}deg)`})}
  $('#hd').classList.toggle('s',scrollY>innerHeight*.5);const ag=$('#reserver').getBoundingClientRect();$('#fab').classList.toggle('on',scrollY>innerHeight*.8&&!(ag.top<innerHeight*.6&&ag.bottom>innerHeight*.5));requestAnimationFrame(tick)}
/* ---------- vitre ---------- */
const gl=$('#glass'),gc=gl.querySelector('canvas'),gx=gc.getContext('2d',{willReadFrequently:true}),rag=gl.querySelector('.rag'),pc=gl.querySelector('.pc');let wp=null,clean=false,touched=false,wN=0;
function wipeSize(){const w=gl.clientWidth,h=gl.clientHeight,m=$('#wi');if(!m.naturalWidth||!w||clean||(gc.width===w&&gc.height===h))return;gc.width=w;gc.height=h;
  const k=Math.max(w/m.naturalWidth,h/m.naturalHeight),s=document.createElement('canvas');s.width=w/14;s.height=h/14;s.getContext('2d').drawImage(m,(w-m.naturalWidth*k)/28,(h-m.naturalHeight*k)/28,m.naturalWidth*k/14,m.naturalHeight*k/14);
  gx.globalCompositeOperation='source-over';gx.imageSmoothingQuality='high';gx.drawImage(s,0,0,w,h);gx.fillStyle='rgba(176,168,154,.66)';gx.fillRect(0,0,w,h);
  for(let i=0;i<w*h/260;i++){const a=Math.random();gx.fillStyle=a<.5?`rgba(96,84,66,${a*.5})`:`rgba(235,230,220,${(a-.5)*.45})`;gx.beginPath();gx.arc(Math.random()*w,Math.random()*h,Math.random()*2.6+.3,0,7);gx.fill()}
  for(let i=0;i<w/9;i++){const x=Math.random()*w,y=Math.random()*h,l=40+Math.random()*h*.3,g=gx.createLinearGradient(0,y,0,y+l);g.addColorStop(0,'rgba(90,78,60,0)');g.addColorStop(1,'rgba(90,78,60,.2)');gx.fillStyle=g;gx.fillRect(x,y,1+Math.random()*3,l)}
  rag.style.left='50%';rag.style.top='45%'}
function wipe(x,y){if(clean)return;gx.globalCompositeOperation='destination-out';gx.lineCap='round';const a=wp||[x,y];[[104,.35],[84,.6],[64,1]].forEach(([w,o])=>{gx.strokeStyle=`rgba(0,0,0,${o})`;gx.lineWidth=w;gx.beginPath();gx.moveTo(...a);gx.lineTo(x,y+.1);gx.stroke()});wp=[x,y];
  rag.style.left=x+'px';rag.style.top=y+'px';if(++wN%7)return;const d=gx.getImageData(0,0,gc.width,gc.height).data;let n=0,t=0;for(let i=3;i<d.length;i+=4*97){t++;if(d[i]<90)n++}const p=n/t;pc.textContent=Math.round(Math.min(1,p/.62)*100)+' %';
  if(p>.62){clean=true;gc.style.transition='opacity .8s';gc.style.opacity=0;rag.style.opacity=0;pc.textContent='100 %';$('#wt').textContent='Impeccable';$('#wp').textContent=C.wipe.done}}
const gp=e=>{const r=gl.getBoundingClientRect();return[e.clientX-r.left,e.clientY-r.top]};
gl.addEventListener('pointermove',e=>{touched=true;wipe(...gp(e))});gl.addEventListener('pointerdown',e=>{touched=true;wp=null;wipe(...gp(e))});['pointerup','pointerleave','pointercancel'].forEach(n=>gl.addEventListener(n,()=>wp=null));
new IntersectionObserver((es,o)=>{if(!es[0].isIntersecting)return;o.disconnect();if(RM)return;let t=0;const w=gl.clientWidth,h=gl.clientHeight,go=()=>{if(touched||clean)return;t+=.011;wipe(w*(.12+.76*(.5-.5*Math.cos(t*Math.PI*2))),h*(.34+.16*t));t<1?requestAnimationFrame(go):wp=null};setTimeout(go,350)},{threshold:.55}).observe(gl);
/* ---------- demande (le site ne montre ni agenda ni conversation : tout arrive dans l'espace de l'agence) ---------- */
const iso=d=>new Date(d-d.getTimezoneOffset()*6e4).toISOString().slice(0,10),F=$('#frm'),today=new Date;
const opts=()=>$('#fcar').innerHTML=C.cars.map(c=>`<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('');opts();
$('#fa').min=iso(today);$('#fb').min=iso(new Date(+today+864e5));$('#fa').onchange=e=>{if(!e.target.value)return;const n=iso(new Date(+new Date(e.target.value+'T12:00')+864e5));$('#fb').min=n;if($('#fb').value<n)$('#fb').value=n};
const goForm=id=>{if(id)$('#fcar').value=id;$('#reserver').scrollIntoView({behavior:RM?'auto':'smooth'})};
$('#row').onclick=e=>{const b=e.target.closest('[data-car]');if(b)goForm(b.dataset.car)};
F.onsubmit=e=>{e.preventDefault();const v=Object.fromEntries(new FormData(F)),er=!v.a||!v.b?'Choisissez vos deux dates.':v.b<=v.a?'Le retour doit être après le départ.':v.who.trim().length<2?'Il manque votre nom.':v.tel.replace(/\D/g,'').length<8?'Il manque votre numéro WhatsApp.':'';
  $('#sum').textContent=er;if(er)return;const bt=F.querySelector('button');bt.disabled=true;
  fetch(`/api/public/${C.slug}/demande`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(v)}).then(async r=>{const j=await r.json().catch(()=>({}));if(!r.ok)throw new Error(j.err||'Envoi impossible, réessayez.');F.classList.add('ok');F.innerHTML='<h3>Demande reçue</h3><p>Merci. L’agence vérifie la voiture et vous répond sur WhatsApp.</p>'}).catch(x=>{$('#sum').textContent=x.message;bt.disabled=false})};
/* la fiche de l'agence (voitures, téléphones, horaires) vient de son espace : modifiée là-bas, à jour ici */
fetch('/api/public/'+C.slug).then(r=>r.json()).then(x=>{if(!x.name)return;Object.assign(C,{cars:x.cars,phones:x.phones,address:x.address,hours:x.hours});['map','instagram','tiktok'].forEach(k=>C[k]=x[k]);cars();opts();foot();$('#ad').textContent=x.address;$('#hr').textContent=x.hours?'Ouvert '+x.hours:'';if(!x.demo)document.querySelectorAll('.demo,.sm').forEach(e=>e.remove());size()}).catch(()=>{});
$('#fab').onclick=()=>goForm();
/* ---------- départ ---------- */
addEventListener('resize',size);$('#wi').addEventListener('load',wipeSize);size();tick();
const bar=setInterval(()=>{$('#load b').style.transform=`scaleX(${cl(loaded/C.film1.shots[0][1])})`},60);
const go=()=>{clearInterval(bar);$('#load').classList.add('ok');size()};
Promise.race([f1.load(),new Promise(r=>setTimeout(r,9000))]).then(()=>{go();f2.load()});
