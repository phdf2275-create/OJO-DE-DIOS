/* Sistema y administración: infraestructura, analítica, ajustes en caliente, administradores y registro. */
VISTAS.infra={t:'Infraestructura',s:'Sistema',i:'serv',
 render(v){v.innerHTML=`<div class="v alto" style="grid-template-rows:minmax(180px,1fr) auto minmax(200px,1fr)">
 <section class="p col12 heroe">${lz('sala','','lleno')}<div class="h-tit"><h2>Tu VPS</h2><p>Una torre por servicio. El color es su último estado comprobado</p></div></section>
 ${servicios().map(x=>`<section class="p kpi col4"><small>${x.n}${chE(x.e)}</small><strong style="font-size:26px;line-height:32px">${E4[x.e][3]}</strong><em>${h(x.d)}</em></section>`).join('')}
 ${pan('col4','Consumo de la VPS',['CPU','Memoria','Disco','Latencia de la base de datos'].map(t=>`<div class="fila"><span class="crece"><b>${t}</b></span><span class="mono peq tenue">—</span></div>`).join(''),{i:'nodo',fin:chP()}).replace('class="cu"','class="cu nada"')}
 ${pan('col4','Copias de seguridad',vp('El panel todavía no puede ver ni crear copias.'),{i:'caja',fin:bp('Crear copia',{c:'oro mini'})})}
 ${pan('col4','Mantenimiento y anuncios',`<div class="pila"><div class="caja"><small>Mantenimiento</small><b>Estado desconocido</b><div style="margin-top:8px">${bp('Programar mantenimiento',{c:'mini',i:'cal'})}</div></div><div class="caja"><small>Anuncio global</small><b>Estado desconocido</b><div style="margin-top:8px">${bp('Emitir anuncio',{c:'mini',i:'mega'})}</div></div></div>`,{i:'cal',fin:chP()})}</div>`}};

/* ───── Analítica: solo sale de los guardados reales ───── */
Object.assign(U,{ad:30});
const altasDia=n=>{const l=E.anal.l.map(c=>c.creada).filter(Boolean);if(!l.length)return null;const d0=new Date();d0.setHours(0,0,0,0);const out=[];for(let i=n-1;i>=0;i--){const a=new Date(d0);a.setDate(a.getDate()-i);const b=new Date(a);b.setDate(b.getDate()+1);out.push({t:+a,n:l.filter(t=>t>=+a&&t<+b).length})}return out};
const suma=k=>{const l=E.anal.l.map(c=>c[k]).filter(v=>v!=null);return l.length?l.reduce((a,b)=>a+b,0):null};
VISTAS.analitica={t:'Analítica',s:'Sistema',i:'graf',
 render(v){const A=E.anal?.t?E.anal:null,al=A&&altasDia(U.ad);
 v.innerHTML=`<div class="v alto" style="grid-template-rows:minmax(260px,1.1fr) minmax(260px,1fr)">
 ${pan('col8','Cuentas nuevas por día',!A?pideAnal('Lee todas las cuentas del servidor y resume sus guardados.'):al?'<svg class="graf" id="gA"></svg>':'<p class="vacio">El listado del servidor no incluye la fecha de creación. Hace falta para dibujar esta gráfica.</p>',{i:'graf',fin:`${finAnal()}<div class="seg">${[7,14,30].map(d=>`<button type="button" class="${U.ad===d?'on':''}" data-a="ad" data-id="${d}">${d} días</button>`).join('')}</div>${bt('Exportar','expA',{i:'baja',off:!al})}`})}
 <div class="col4" style="display:grid;gap:14px;grid-template-rows:repeat(3,minmax(0,1fr))">${[['Partidas jugadas','partidas'],['Victorias','victorias'],['Eliminaciones','bajas']].map(([t,k])=>`<section class="p kpi" style="justify-content:center"><small>${t}</small><strong>${A?nu(suma(k)):'—'}</strong><em>${A?'suma de los guardados':'sin analizar'}</em></section>`).join('')}</div>
 ${pan('col5','Cuentas por nivel',A?(()=>{const g=[[1,9],[10,24],[25,49],[50,99],[100,1/0]],l=A.l.filter(c=>c.nivel!=null);return barras([...g.map(([a,b])=>[b===1/0?`${a} o más`:`${a} a ${b}`,l.filter(c=>c.nivel>=a&&c.nivel<=b).length]),['Sin nivel guardado',A.l.length-l.filter(c=>c.nivel>=1).length]])})():'<p class="vacio">Aparecerá al analizar las cuentas.</p>',{i:'gente'})}
 ${pan('col7','Retención y uso de armas',vp('El servidor no guarda la actividad por día ni el uso de cada arma.'),{i:'mira'})}</div>`},
 grafs(){if(!E.anal?.t)return;const s=altasDia(U.ad);if(s)lineas($('#gA'),[{n:'Cuentas nuevas',c:LAZUL,d:s.map(d=>d.n)}],{x:i=>fecha(s[i].t)})}};
AC.ad=id=>{U.ad=+id;refrescar()};AC.expA=()=>exportar('cuentas-nuevas.csv',csv(['Día','Cuentas nuevas'],altasDia(U.ad).map(d=>[iso(d.t),d.n])));
const iso=t=>{const d=new Date(t);return`${d.getFullYear()}-${dos(d.getMonth()+1)}-${dos(d.getDate())}`};

/* ───── Ajustes en caliente ───── */
const CORTES=[['Pausar tiendas','Bloquea compras y canje'],['Pausar clasificatorias','Cierra las partidas con puntos de rango'],['Bloquear artículo con fallos','Lo oculta en el juego'],['Nube en solo lectura','Nadie puede guardar cambios'],['Forzar motor Three.js','Reserva si falla Bevy o WebGPU'],['Sistema antitrampas','Señales y detecciones automáticas']];
Object.assign(U,{ht:'armas',hq:'',hc:''});
VISTAS.ajustes={t:'Ajustes en caliente',s:'Sistema',i:'ajuste',
 render(v){const q=U.hq.toLowerCase(),armas=CATALOGO.items.filter(x=>x.tipo==='arma'),c=(k,x,d)=>`<td class="mono">${x.melee&&['carg','rec','caida'].includes(k)?'<span class="tenue">—</span>':num(x.s[k],d&&x.s[k]%1?d:0)}</td>`;let cu;
 if(U.ht==='armas')cu=tabla(['Arma','Daño','Cadencia','Cargador','Recarga s','Caída %','Cabeza ×','>Daño por s'],armas.filter(x=>(x.nombre+x.cat).toLowerCase().includes(q)&&(!U.hc||x.cat===U.hc)).map(x=>`<tr><td><span class="f" style="justify-content:flex-start">${miniI(claveMin(x),'m-arma')}<span><b style="font-weight:600">${h(x.nombre)}</b><br><span class="peq tenue">${x.cat} · ${RAREZAS[x.rareza]}</span></span></span></td>${c('dano',x,1)}${c('rpm',x)}${c('carg',x)}${c('rec',x,2)}${c('caida',x)}${c('cab',x,1)}<td class="d mono">${num(x.s.dano*x.s.rpm/60)}</td></tr>`),'hw');
 else cu=`<div class="cu" data-s="hw"><div class="g3" style="grid-template-columns:repeat(auto-fill,minmax(230px,1fr))">${Object.values(U.ht==='fis'?FISICA:OBJETIVOS).filter(x=>x[0].toLowerCase().includes(q)).map(([t,u,val,a,b])=>`<div class="caja"><small>${t}</small><b>${num(val,val%1?2:0)} ${u}</b><div style="margin-top:8px">${barra((val-a)/(b-a)*100,'var(--oro)')}</div></div>`).join('')}</div></div>`;
 v.innerHTML=`<div class="v alto" style="grid-template-rows:auto minmax(320px,1fr)">
 ${pan('col8','Interruptores de emergencia',`<div class="g3">${CORTES.map(([t,d])=>`<div class="caja ks"><div><b>${t}</b><p>${d}</p></div>${swp(t)}</div>`).join('')}</div>`,{i:'alerta',fin:chP()})}
 ${pan('col4','Despliegue gradual',vp('El servidor no gestiona versiones del juego.'),{i:'nodo'})}
 <section class="p col12"><header>${tabs('ht',[['armas',`Armas (${armas.length})`],['fis','Física y supervivencia'],['obj','Objetivos y granadas']],U.ht)}<div class="fin">${chip('Valores de serie','oro')}${bp('Historial',{i:'hist'})}</div></header>
 <div class="cu f w" style="flex:none;border-bottom:1px solid var(--linea);padding-block:9px;overflow:visible"><div style="width:230px">${inp('hq',U.hq,{ph:'Filtrar por nombre',e:'hq'})}</div>${U.ht==='armas'?`<div style="width:180px">${sel('hc',[['','Todas las categorías'],...new Set(armas.map(x=>x.cat))],U.hc,{a:'hc',et:'Categoría'})}</div>`:''}<div class="fin f w" style="margin-left:auto"><span class="tenue peq">Son los del código del juego, no los de una partida</span>${bp('Probar en el 10 %',{c:'azul'})}${bp('Publicar al 100 %',{c:'oro'})}</div></div>${cu}</section></div>`}};
ENTRADA.hq=e=>{U.hq=e.value;refrescar()};CAMBIO.hc=e=>{U.hc=e.value;refrescar()};AC.ht=id=>{U.ht=id;U.hq='';U.hc='';refrescar()};

/* ───── Administradores ───── */
VISTAS.admins={t:'Administradores',s:'Administración',i:'escudo',
 render(v){v.innerHTML=`<div class="v alto" style="grid-template-rows:auto minmax(0,1fr)">
 ${pan('col12','Solicitudes de aprobación',vp('La doble aprobación necesita varias cuentas de administrador.'),{i:'balanza'})}
 ${pan('col7','Equipo',tabla(['Administrador','Acceso','>Caduca en','>Acciones'],[`<tr><td><span class="f" style="justify-content:flex-start">${cara('Tú')}<span><b style="font-weight:600">Administrador</b><br><span class="peq c-oro">Tu sesión, desde las ${hora(E.ses.ini)}</span></span></span></td><td>${chip('Solo consulta','verde')}</td><td class="d mono"><span data-queda>${reloj((E.ses.fin-Date.now())/1000)}</span></td><td class="d">${bt('Cerrar sesión','salir',{c:'mini rojo'})}</td></tr>`]),{crudo:1,i:'gente',fin:bp('Añadir administrador',{c:'oro',i:'mas'})})}
 ${pan('col5','Qué puede hacer esta sesión',`<table><tbody>${[['Ver cuentas y guardados',1],['Ver jugadores en salas',1],['Recibir cambios en directo',1],['Mover saldos e inventario',0],['Sancionar jugadores',0],['Intervenir salas',0],['Publicar ajustes, eventos y anuncios',0],['Restaurar cuentas',0]].map(([t,s])=>`<tr><td>${t}</td><td class="d ${s?'c-verde':'tenue'}">${s?'Sí':'No'}</td></tr>`).join('')}</tbody></table>`,{i:'cand'}).replace('class="cu"','class="cu nada"')}</div>`}};

/* ───── Registro ───── */
Object.assign(U,{gq:'',gc:'',gn:80});
const filtLog=()=>E.act.filter(l=>(!U.gc||l.tipo===U.gc)&&(l.txt+l.d).toLowerCase().includes(U.gq.toLowerCase()));
VISTAS.auditoria={t:'Auditoría',s:'Administración',i:'hist',
 render(v){const l=filtLog();v.innerHTML=`<div class="v alto" style="grid-template-rows:minmax(0,1fr)"><section class="p col12"><header><h2>${ic('hist')}Actividad recibida en esta sesión</h2>${chip(`${num(l.length)} entradas`)}<div class="fin"><div style="width:230px">${inp('gq',U.gq,{ph:'Buscar en la actividad',e:'gq'})}</div><div style="width:170px">${sel('gc',[['','Todo'],...Object.entries(VER_EV).map(([k,x])=>[k,x[1]])],U.gc,{a:'gc',et:'Tipo'})}</div>${bt('Exportar','expLog',{i:'baja'})}</div></header><div class="nota">${ic('info')}<span>Son sucesos reales vistos por este panel y se borran al salir. El registro permanente de acciones está pendiente de integración.</span></div>${tabla(['Fecha','Tipo','Suceso','Detalle'],l.slice(0,U.gn).map(x=>`<tr><td class="mono tenue" style="white-space:nowrap">${fecha(x.t)} ${new Date(x.t).toLocaleTimeString('es-ES')}</td><td>${chip(VER_EV[x.tipo][1],VER_EV[x.tipo][0])}</td><td>${x.uid?`<button class="en" style="font-family:var(--ui)" data-a="ficha" data-id="${h(x.uid)}">${h(x.txt)}</button>`:h(x.txt)}</td><td class="tenue" style="white-space:normal">${h(x.d||'—')}</td></tr>`).concat(l.length>U.gn?[`<tr><td colspan="4" style="text-align:center">${bt('Mostrar más','masLog',{c:'lim'})}</td></tr>`]:[]),'au')}</section></div>`}};
ENTRADA.gq=e=>{U.gq=e.value;refrescar()};CAMBIO.gc=e=>{U.gc=e.value;refrescar()};
Object.assign(AC,{masLog(){U.gn+=100;refrescar()},expLog(){exportar('actividad.csv',csv(['Fecha','Tipo','Suceso','Detalle'],filtLog().map(x=>[new Date(x.t).toLocaleString('es-ES'),VER_EV[x.tipo][1],x.txt,x.d])))}});
