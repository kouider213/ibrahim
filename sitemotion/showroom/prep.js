import * as T from 'three';import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js';import {GLTFExporter} from 'three/examples/jsm/exporters/GLTFExporter.js';import {mergeGeometries} from 'three/examples/jsm/utils/BufferGeometryUtils.js';
// regroupe les 169 pièces par (groupe mobile, matière) ; groupes : body, dfl/dfr (portes avant), drl/drr (portes arrière)
window.prep=async u=>{const g=(await new GLTFLoader().loadAsync(u)).scene;g.updateMatrixWorld(true);const B=new T.Box3().setFromObject(g),c=B.getCenter(new T.Vector3),z=B.getSize(new T.Vector3),k=5/z.z;
const fix=new T.Matrix4().makeScale(k,k,k).multiply(new T.Matrix4().makeTranslation(-c.x,-c.y+z.y/2,-c.z)),mir=new T.Matrix4().makeScale(-1,1,1);let i=-1;const G={};
g.traverse(m=>{if(!m.isMesh)return;i++;const a=m.geometry.clone();a.applyMatrix4(new T.Matrix4().multiplyMatrices(fix,m.matrixWorld));
 if(i>=164&&i<=168)a.translate(0,.05,0);a.translate(0,-.05,0);
 const n=m.material.name.replace(/_shad1?$/,'');let grp='body',mat=n;
 if(i>=64&&i<=81)grp='dfr';if(i>=82&&i<=99)grp='dfl';if(i>=39&&i<=51)grp='drl';if(i>=52&&i<=63||i===112)grp='drr';
 if(i===123||i>=131&&i<=135){a.applyMatrix4(mir);const x=a.index.array;for(let q=0;q<x.length;q+=3){const t=x[q];x[q]=x[q+1];x[q+1]=t}mat=i===123?'dash':i===132||i===133?'wheelhub':'steer'}
 if(i===119)mat='grille';if(i===122)mat='tub';if(i===124||i===125)mat='console';if([126].includes(i)||i>=136&&i<=148)mat='seat';if(i===126)mat='seat';
 if([44,47,48,49,56,59,60,61,70,73,74,75,78,79,88,91,92,93,96,97].includes(i))mat='doortrim';if([45,46,57,58,76,77,94,95].includes(i))mat='doorcard';
 if([48,49,60,61,73,74,91,92].includes(i))mat='doormetal';
 for(const q of Object.keys(a.attributes))if(!['position','normal','uv'].includes(q))a.deleteAttribute(q);
 if(!['wheel_rubber','rim','small_light','tailight_red_strip','brake'].includes(n))a.deleteAttribute('uv');
 const key=grp+'|'+mat;(G[key]=G[key]||[]).push(a)});
const S=new T.Scene,info={};for(const [key,l] of Object.entries(G)){const m=new T.Mesh(mergeGeometries(l),new T.MeshStandardMaterial({name:key.split('|')[1]}));m.name=key.replace('|','__');S.add(m);info[key]=m.geometry.index.count/3}
// textures utiles
const tx={};g.traverse(m=>{if(m.isMesh&&['wheel_rubber_shad','rim_shad'].includes(m.material.name))tx[m.material.name]={map:m.material.map,normalMap:m.material.normalMap}});
S.children.forEach(m=>{const t=tx[m.material.name+'_shad'];if(t)Object.assign(m.material,t)});
const b=await new GLTFExporter().parseAsync(S,{binary:true});let s='';const a=new Uint8Array(b);for(let q=0;q<a.length;q+=32768)s+=String.fromCharCode.apply(null,a.subarray(q,q+32768));return{info,b64:btoa(s)}}
