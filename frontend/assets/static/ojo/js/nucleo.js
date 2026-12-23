/* Núcleo: estado, utilidades e interfaz común. */
let E=crearEstado();
const $=(s,r=document)=>r.querySelector(s),$$=(s,r=document)=>[...r.querySelectorAll(s)];
const h=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const num=(n,d=0)=>Number(n).toLocaleString('es-ES',{minimumFractionDigits:d,maximumFractionDigits:d,useGrouping:'always'});
const usd=n=>'US$ '+num(n,2),nu=(n,d)=>n==null?'—':num(n,d),dos=n=>String(n).padStart(2,'0');
const reloj=s=>dos(Math.max(0,s)/60|0)+':'+dos(Math.max(0,s)%60|0);
const hora=t=>new Date(t).toLocaleTimeString('es-ES',{hour:'2-digit',minute:'2-digit'});
const fecha=t=>new Date(t).toLocaleDateString('es-ES',{day:'numeric',month:'short'});
const hace=t=>{if(!t)return'—';const m=Math.max(0,(Date.now()-t)/6e4);return m<1?'ahora':m<60?`hace ${m|0} min`:m<1440?`hace ${m/60|0} h`:`hace ${m/1440|0} d`};
const lim=(v,a,b)=>Math.min(b,Math.max(a,v)),mayus=s=>s[0].toUpperCase()+s.slice(1);
const _idx=new Map(CATALOGO.items.map(x=>[x.id,x])),item=id=>_idx.get(id);

/* — Iconos (trazo) — */
const IC={panel:'M4 4h7v9H4zM13 4h7v5h-7zM13 11h7v9h-7zM4 15h7v5H4z',ojo:'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 100 6 3 3 0 000-6z',partidas:'M7 7h10a5 5 0 015 5c0 3-1 6-3 6s-2.500-3-4-3H9c-1.500 0-2 3-4 3s-3-3-3-6a5 5 0 015-5zM7 10v4M5 12h4M16 11v0M18 13v0',gente:'M9 11a3.500 3.500 0 100-7 3.500 3.500 0 000 7zM2 20c0-4 3-6 7-6s7 2 7 6M16 4.500a3.500 3.500 0 010 6.500M18 14.500c2.500.5 4 2.500 4 5.500',nodo:'M12 9a3 3 0 100 6 3 3 0 000-6zM5 3a2 2 0 100 4 2 2 0 000-4zM19 3a2 2 0 100 4 2 2 0 000-4zM5 17a2 2 0 100 4 2 2 0 000-4zM19 17a2 2 0 100 4 2 2 0 000-4zM6.500 6.500l3 3M17.500 6.500l-3 3M6.500 17.500l3-3M17.500 17.500l-3-3',regalo:'M3 8h18v4H3zM5 12v9h14v-9M12 8v13M12 8C9 8 7 7 7 5s4-3 5 3c1-6 5-5 5-3s-2 3-5 3z',cal:'M4 6h16v15H4zM4 10h16M8 3v5M16 3v5M8 14h3v3H8z',caja:'M3 4h18v5H3zM5 9v11h14V9M10 13h4',eco:'M3 6h18v12H3zM12 9a3 3 0 100 6 3 3 0 000-6zM6 9v0M18 15v0',serv:'M4 4h16v6H4zM4 14h16v6H4zM8 7v0M8 17v0M12 7h5M12 17h5',graf:'M4 4v16h16M8 16v-5M12 16V8M16 16v-3M20 16V6',ajuste:'M4 7h9M17 7h3M4 17h3M11 17h9M15 5a2 2 0 100 4 2 2 0 000-4zM9 15a2 2 0 100 4 2 2 0 000-4z',escudo:'M12 3l8 3v6c0 5-3.500 8-8 9-4.500-1-8-4-8-9V6zM9 12l2 2 4-4',hist:'M4 12a8 8 0 108-8c-3 0-5.500 1.500-7 4M4 4v4h4M12 8v5l3 2',lupa:'M10.500 4a6.500 6.500 0 100 13 6.500 6.500 0 000-13zM15.500 15.500L21 21',camp:'M6 17V11a6 6 0 1112 0v6l2 2H4zM10 21h4',menu:'M4 6h16M4 12h16M4 18h16',x:'M5 5l14 14M19 5L5 19',play:'M7 4l13 8-13 8z',pausa:'M8 5v14M16 5v14',rayo:'M13 2L4 14h7l-1 8 9-12h-7z',nieve:'M12 2v20M3.500 7l17 10M20.500 7l-17 10M9 3l3 3 3-3M9 21l3-3 3 3',bandera:'M5 21V4h13l-3 5 3 5H5',balanza:'M12 3v18M7 21h10M5 7h14M5 7l-3 7h6zM19 7l-3 7h6z',bot:'M5 8h14v11H5zM12 8V4M9 13v0M15 13v0M9 16h6M2 12v4M22 12v4',vuelta:'M9 14L4 9l5-5M4 9h10a6 6 0 010 12h-3',alerta:'M12 3l10 18H2zM12 10v5M12 18v0',ok:'M4 12l5 5L20 6',mas:'M12 5v14M5 12h14',baja:'M12 3v12M7 11l5 5 5-5M4 20h16',mira:'M12 5a7 7 0 100 14 7 7 0 000-14zM12 2v5M12 17v5M2 12h5M17 12h5',salir:'M10 4H4v16h6M9 12h12M17 8l4 4-4 4',mega:'M4 10v4h4l8 5V5l-8 5zM19 9c1.500 2 1.500 4 0 6',vida:'M12 20S4 15 4 9a4 4 0 018-1 4 4 0 018 1c0 6-8 11-8 11z',lado:'M4 4h16v16H4zM9 4v16M16 10l-2 2 2 2',amplia:'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',cand:'M6 11h12v9H6zM8 11V8a4 4 0 018 0v3',info:'M12 3a9 9 0 100 18 9 9 0 000-18zM12 11v5M12 8v0',capas:'M12 3l9 5-9 5-9-5zM3 13l9 5 9-5'};
const ic=n=>`<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="${IC[n]||IC.info}"/></svg>`;

/* — Piezas de interfaz — */
const chip=(t,c='')=>`<span class="ch ${c}">${t}</span>`;
const bt=(t,a,o={})=>`<button type="button" class="b ${o.c||''}" data-a="${a}" ${o.id!=null?`data-id="${h(o.id)}"`:''} ${o.v!=null?`data-v="${h(o.v)}"`:''} ${o.off?'disabled':''} ${o.t?`title="${h(o.t)}"`:''}>${o.i?ic(o.i):''}${t}</button>`;
const sw=(on,a,et,o={})=>`<button type="button" class="sw ${o.c||''}" role="switch" aria-checked="${!!on}" aria-label="${h(et)}" data-a="${a}" ${o.id!=null?`data-id="${h(o.id)}"`:''}></button>`;
const sel=(id,ops,v,o={})=>`<select class="c ${o.c||''}" id="${id}" aria-label="${h(o.et||id)}" ${o.a?`data-c="${o.a}"`:''} ${o.id!=null?`data-id="${h(o.id)}"`:''}>${ops.map(x=>{const[a,b]=Array.isArray(x)?x:[x,x];return`<option value="${h(a)}" ${String(a)===String(v)?'selected':''}>${h(b)}</option>`}).join('')}</select>`;
const inp=(id,v,o={})=>`<input class="c ${o.c||''}" id="${id}" value="${h(v)}" type="${o.tipo||'text'}" aria-label="${h(o.et||o.ph||id)}" placeholder="${h(o.ph||'')}" ${o.min!=null?`min="${o.min}"`:''} ${o.max!=null?`max="${o.max}"`:''} ${o.step?`step="${o.step}"`:''} ${o.a?`data-c="${o.a}"`:''} ${o.e?`data-e="${o.e}"`:''} ${o.id!=null?`data-id="${h(o.id)}"`:''} autocomplete="off">`;
const campo=(t,x)=>`<label class="campo"><span>${t}</span>${x}</label>`;
const pan=(cls,tit,cuerpo,o={})=>`<section class="p ${cls}"><header><h2>${o.i?ic(o.i):''}${tit}</h2>${o.fin?`<div class="fin">${o.fin}</div>`:''}</header>${o.crudo?cuerpo:`<div class="cu" data-s="${h(tit)}">${cuerpo}</div>`}</section>`;
const tabla=(cab,filas,s='t')=>`<div class="tw" data-s="${s}"><table><thead><tr>${cab.map(c=>{const d=c[0]==='>';return`<th class="${d?'d':''}">${d?c.slice(1):c}</th>`}).join('')}</tr></thead><tbody>${filas.join('')||`<tr><td colspan="${cab.length}" class="vacio">No hay resultados con este filtro.</td></tr>`}</tbody></table></div>`;
const kpi=(t,v,s,o={})=>`<section class="p kpi ${o.col||'col3'}"><small>${t}${o.ch||''}</small>${o.d3?lz(o.d3,'','mini3'):''}<strong ${o.id?`id="${o.id}"`:''} class="${o.c||''}">${v}</strong><em>${s}</em>${o.x||''}${o.gr?chispa(o.gr):''}</section>`;
const tabs=(a,l,v,c='')=>`<div class="tabs">${l.map(([k,t])=>`<button type="button" class="b ${c} ${k===v?'on':''}" data-a="${a}" data-id="${k}" aria-pressed="${k===v}">${t}</button>`).join('')}</div>`;
const barra=(p,c)=>`<div class="barra"><i style="width:${lim(p,0,100)}%;background:${c||'var(--azul)'}"></i></div>`;

function aviso(t,tipo=''){const d=document.createElement('div');d.className='av '+tipo;d.innerHTML=ic(tipo==='mal'?'alerta':tipo==='oro'?'info':'ok')+'<span></span>';d.lastChild.textContent=t;$('#avisos').append(d);while($('#avisos').children.length>3)$('#avisos').firstChild.remove();setTimeout(()=>d.remove(),4600)}
let _al,_foco;
function modal(tit,cuerpo,o={}){_foco=document.activeElement;_al=o.al;$('#velo').innerHTML=`<form class="modal ${o.ancho?'ancho':''}" role="dialog" aria-modal="true" aria-label="${h(tit)}"><header><h2>${h(tit)}</h2><button type="button" class="b lim mini" data-a="cerrar" aria-label="Cerrar">${ic('x')}</button></header><div class="in">${cuerpo}</div><footer><button type="button" class="b" data-a="cerrar">${o.no||'Cancelar'}</button>${o.si?`<button class="b ${o.c||'oro'}">${o.si}</button>`:''}</footer></form>`;$('#velo').classList.add('on');($('#velo .in input:not([type=hidden]),#velo .in select,#velo .in textarea')||$('#velo footer button:last-child')).focus()}
function cerrar(){$('#velo').classList.remove('on');$('#velo').innerHTML='';_foco?.focus?.()}
const confirmar=(tit,txt,si,fn,o={})=>modal(tit,`<p>${txt}</p>`,{si,c:o.c||'rojo',al:fn});

/* — Pendiente de integración: controles visibles pero sin función, para no aparentar cambios que el juego no recibe — */
const PEND='Pendiente de integración',T_PEND=PEND+': el servidor todavía no admite esta función';
const chP=()=>chip(PEND,'oro');
const bp=(t,o={})=>bt(t,'',{...o,off:1,t:T_PEND});
const apaga=x=>x.replace(/<(input|select)/,`<$1 disabled title="${T_PEND}"`);
const ip=(id,o={})=>apaga(inp(id,o.v??'',o)),sp=(id,ops,o={})=>apaga(sel(id,ops,o.v??'',o));
const swp=et=>`<button type="button" class="sw nd" role="switch" aria-checked="false" aria-label="${h(et)}: estado desconocido" disabled title="${T_PEND}"></button>`;
const vp=t=>`<div class="vacio pendi">${ic('capas')}<b>${PEND}</b><span>${t}</span></div>`;
const kp=(t,s,o={})=>kpi(t,'—',PEND,{...o,x:`<span class="peq tenue">${s}</span>`});
const tp=(cab,t,s)=>tabla(cab,[`<tr><td colspan="${cab.length}">${vp(t)}</td></tr>`],s);
/* Valores de serie del juego que usa el dibujo del mapa */
const leer=k=>{const[g,a]=k.split('.');return(g==='f'?FISICA:OBJETIVOS)[a][2]};

const chispa=d=>{const a=Math.min(...d),b=Math.max(...d)-a||1,p=d.map((v,i)=>`${i?'L':'M'}${(i/(d.length-1)*100).toFixed(1)} ${(27-(v-a)/b*24).toFixed(1)}`).join('');return`<svg class="chispa" viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true"><path d="${p}L100 30L0 30Z" fill="rgba(52,136,255,.10)"/><path d="${p}" fill="none" stroke="#3488FF" stroke-width="1.5" vector-effect="non-scaling-stroke"/></svg>`};
/* — Gráficas — */
const LAZUL='#3488FF',LORO='#B8892F';
function lineas(el,series,o={}){ // series:[{n,c,d:[]}], o.x etiquetas, o.f formato
 if(!el)return;const W=el.clientWidth||600,H=el.clientHeight||220,n=series[0].d.length,todo=series.flatMap(s=>s.d).filter(v=>v!=null);if(n<2||!todo.length)return;let mn=o.cero===false?Math.min(...todo):0,mx=Math.max(...todo);if(o.cero===false){const k=(mx-mn)*.15||1;mn-=k;mx+=k}else mx=mx*1.12||1;
 const pas=Math.max(paso((mx-mn)/4),(o.f||num)===num?1:0);mn=Math.floor(mn/pas)*pas;if(Math.min(...todo)>=0)mn=Math.max(0,mn);mx=Math.ceil(mx/pas)*pas;const f=o.f||num,L=o.ml||54,R=12,T=10,B=24,X=i=>L+(W-L-R)*i/(n-1),Y=v=>T+(H-T-B)*(1-(v-mn)/(mx-mn));let g='';
 for(let v=mn;v<=mx+pas/9;v+=pas)g+=`<line x1="${L}" x2="${W-R}" y1="${Y(v)}" y2="${Y(v)}" stroke="#1C2536"/><text x="${L-8}" y="${Y(v)+4}" text-anchor="end">${f(v)}</text>`;
 const k=Math.max(1,Math.ceil(n/Math.max(2,(W-L)/76)));for(let i=n-1;i>=0;i-=k)g+=`<text x="${X(i)}" y="${H-5}" text-anchor="${i===n-1?'end':'middle'}">${h(o.x(i))}</text>`;
 series.forEach(s=>{const p=s.d.map((v,i)=>v==null?'':`${i&&s.d[i-1]!=null?'L':'M'}${X(i).toFixed(1)} ${Y(v).toFixed(1)}`).join(''),u=s.d.findLastIndex(v=>v!=null);if(series.length===1&&!s.d.includes(null))g+=`<path d="${p}L${X(n-1)} ${Y(mn)}L${X(0)} ${Y(mn)}Z" fill="${s.c}" opacity=".1"/>`;g+=`<path d="${p}" fill="none" stroke="${s.c}" stroke-width="2" stroke-linejoin="round"/><circle cx="${X(u)}" cy="${Y(s.d[u])}" r="4" fill="${s.c}" stroke="#141B27" stroke-width="2"/>`});
 el.setAttribute('viewBox',`0 0 ${W} ${H}`);el.innerHTML=g+`<line class="cruz" y1="${T}" y2="${H-B}" stroke="#8995A8" stroke-dasharray="3 3" visibility="hidden"/>`;
 el.onpointermove=e=>{const q=el.getBoundingClientRect(),i=lim(Math.round((e.clientX-q.left-L)/(W-L-R)*(n-1)),0,n-1),c=$('.cruz',el);c.setAttribute('x1',X(i));c.setAttribute('x2',X(i));c.setAttribute('visibility','visible');pista(e,`<span class="tenue">${h(o.x(i))}</span><br>`+series.map(s=>`<span style="color:${s.c}">■</span> ${h(s.n)} <b>${s.d[i]==null?'Sin datos':f(s.d[i])}</b>`).join('<br>'))};
 el.onpointerleave=()=>{pista();$('.cruz',el)?.setAttribute('visibility','hidden')}}
const paso=x=>{const p=10**Math.floor(Math.log10(x)),m=x/p;return(m<=1?1:m<=2?2:m<=5?5:10)*p};
function pista(e,t){const p=$('#pista');if(!e){p.style.display='none';return}p.innerHTML=t;p.style.display='block';const r=p.getBoundingClientRect();p.style.left=Math.min(e.clientX+14,innerWidth-r.width-8)+'px';p.style.top=Math.max(8,Math.min(e.clientY+14,innerHeight-r.height-8))+'px'}

/* — Exportar — */
function exportar(nombre,texto){const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([texto],{type:'text/plain;charset=utf-8'}));a.download=nombre;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),4e3);aviso(`Archivo ${nombre} preparado.`)}
const csv=(cab,filas)=>'\ufeff'+[cab,...filas].map(f=>f.map(x=>{let s=String(x??'');if(/^[=+\-@]/.test(s)&&isNaN(s))s="'"+s;return'"'+s.replace(/"/g,'""')+'"'}).join(';')).join('\r\n');

/* — Registro de vistas y acciones — */
const VISTAS={},AC={},CAMBIO={},ENTRADA={};const U={}; // U: estado de interfaz (pestañas, filtros)
