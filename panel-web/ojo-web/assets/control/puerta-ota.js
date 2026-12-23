/* Pantalla de actualización previa al login. La usan el juego y la vista previa del panel, con el mismo código:
   lo que se ve en El Ojo de Dios es lo que verá el jugador. Las medidas son relativas al recuadro que la contiene. */
export const ESTILO = `
.ota{position:absolute;inset:0;container-type:size;overflow:hidden;background:radial-gradient(90cqw 80cqh at 70% 20%,#18324a,#05070c);color:#eef4fb;font-family:Saira,"Saira Condensed",system-ui,sans-serif;text-align:left}
.ota *{box-sizing:border-box;margin:0}
.ota-fondo img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:0;transition:opacity .9s ease}
.ota-fondo img.on{opacity:1}
.ota-sombra{position:absolute;inset:0;background:linear-gradient(0deg,#05070cf5 0,#05070cbf 24%,#05070c26 58%,#05070c73 100%)}
.ota-pie{position:absolute;left:3.4cqw;right:3.4cqw;bottom:4.6cqh;display:flex;gap:3cqw;align-items:flex-end;justify-content:space-between}
.ota-info{flex:1;min-width:0;max-width:62cqw}
.ota-ver{font-size:max(9px,1.05cqw);letter-spacing:.08em;color:#ffb52e;font-weight:600}
.ota h1{font-size:max(15px,3.3cqw);line-height:1.08;font-weight:800;margin:.5cqh 0 1cqh;text-wrap:balance;text-shadow:0 2px 18px #000a}
.ota-notas{font-size:max(9px,1.12cqw);line-height:1.5;color:#c9d6e4;max-height:20cqh;overflow:auto;scrollbar-width:thin;scrollbar-color:#ffffff40 transparent;padding-bottom:.4em;white-space:pre-wrap;overflow-wrap:anywhere}
.ota-estado{display:flex;justify-content:space-between;gap:12px;margin-top:2cqh;font-size:max(9px,1.02cqw);color:#c9d6e4;font-variant-numeric:tabular-nums}
.ota-estado span{color:inherit}
.ota-barra{height:max(4px,.8cqh);margin-top:.8cqh;background:#ffffff24;border-radius:99px;overflow:hidden}
.ota-barra i{display:block;height:100%;width:0;border-radius:99px;background:linear-gradient(90deg,#f27a1a,#ffb52e);transition:width .25s linear}
.ota-acc{display:flex;gap:1cqw;flex:none}
.ota button{font:700 max(10px,1.35cqw)/1.2 Saira,system-ui,sans-serif;padding:1.7cqh 2.6cqw;border-radius:.5cqw;border:1px solid #ffffff3d;background:#0b1520d9;color:#eef4fb;cursor:pointer;white-space:nowrap}
.ota button.ota-si{background:linear-gradient(180deg,#ffc65a,#f27a1a);border-color:#ffd88f;color:#1d0d02}
.ota button:hover{filter:brightness(1.1)}
.ota button:disabled{opacity:.55;cursor:default;filter:none}
.ota button:focus-visible{outline:3px solid #fff;outline-offset:3px}
.ota-puntos{position:absolute;top:4cqh;right:3.4cqw;display:flex;gap:.6cqw}
.ota-puntos i{width:max(12px,2cqw);height:max(2px,.45cqh);border-radius:9px;background:#ffffff4d}
.ota-puntos i.on{background:#ffb52e}
@media(prefers-reduced-motion:reduce){.ota-fondo img,.ota-barra i{transition:none}}`;

const nodo = (tag, clase, texto) => { const e = document.createElement(tag); if (clase) e.className = clase; if (texto != null) e.textContent = texto; return e; };

/** Dibuja la pantalla dentro de `caja`. `imagen(sha)` devuelve la dirección de cada imagen del carrusel. */
export function pintarPuerta(caja, m, { imagen, obligatoria = m.obligatoria, alActualizar = () => {}, alPosponer = () => {} }) {
  if (!document.getElementById('ota-estilo')) { const s = nodo('style'); s.id = 'ota-estilo'; s.textContent = ESTILO; document.head.append(s); }
  const raiz = nodo('section', 'ota'), fondo = nodo('div', 'ota-fondo'), puntos = nodo('div', 'ota-puntos'), pie = nodo('div', 'ota-pie'), info = nodo('div', 'ota-info'), acc = nodo('div', 'ota-acc');
  raiz.setAttribute('aria-label', 'Actualización del juego');
  const estado = nodo('div', 'ota-estado'), texto = nodo('span', '', obligatoria ? 'Hay que actualizar para poder jugar.' : 'Hay una versión nueva.'), cifra = nodo('span'), barra = nodo('div', 'ota-barra'), avance = nodo('i');
  texto.setAttribute('role', 'status'); estado.append(texto, cifra); barra.append(avance); barra.hidden = true;
  info.append(nodo('p', 'ota-ver', 'Versión ' + m.version), nodo('h1', '', m.titulo)); if (m.notas) { const n = nodo('p', 'ota-notas', m.notas); n.tabIndex = 0; info.append(n); } info.append(estado, barra);
  const si = nodo('button', 'ota-si', m.cta || 'Actualizar'); si.type = 'button'; si.onclick = () => alActualizar();
  let luego = null; if (!obligatoria) { luego = nodo('button', '', 'Más tarde'); luego.type = 'button'; luego.onclick = () => alPosponer(); acc.append(luego); }
  acc.append(si); pie.append(info, acc); raiz.append(fondo, nodo('div', 'ota-sombra'), puntos, pie); caja.append(raiz);
  let reloj, i = -1; const fotos = (m.splash ?? []).map(s => { const f = nodo('img'); f.alt = s.texto || ''; f.src = imagen(s.sha); f.onerror = () => { f.dataset.mal = '1'; }; fondo.append(f); puntos.append(nodo('i')); return { f, ms: s.ms }; });
  puntos.hidden = fotos.length < 2;
  const pasar = () => { if (!fotos.length) return; i = (i + 1) % fotos.length; for (let n = 0; fotos[i].f.dataset.mal && n < fotos.length; n++) i = (i + 1) % fotos.length; fotos.forEach((x, k) => { x.f.classList.toggle('on', k === i); puntos.children[k].classList.toggle('on', k === i); }); if (fotos.length > 1) reloj = setTimeout(pasar, fotos[i].ms); };
  pasar();
  return { raiz, boton: si, destruir() { clearTimeout(reloj); raiz.remove(); },
    /** `pct` null oculta la barra. `ocupado` bloquea los botones. */
    avisar(t, { pct = null, detalle = '', ocupado = false, boton } = {}) { texto.textContent = t; cifra.textContent = detalle; barra.hidden = pct == null; avance.style.width = (pct ?? 0) + '%'; si.disabled = ocupado; if (luego) luego.disabled = ocupado; if (boton) si.textContent = boton; } };
}
