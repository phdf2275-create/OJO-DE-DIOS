// Une los módulos y reparte: rutas públicas para el juego (/v1/ota, /v1/contenido, /v1/vivo, /v1/fallos, /v1/live, /v1/codes, /v1/report),
// el servidor MCP (/v1/mcp) y las operaciones del panel (POST / con {op}).
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { pipeline } from 'node:stream';
import { abrirControl, sha, HUELLA, azar } from './base.mjs';
import { crearAdmins, ROLES } from './admins.mjs';
import { crearOta, comparar } from './ota.mjs';
import { crearContenido } from './contenido.mjs';
import { crearFallos } from './fallos.mjs';
import { crearHerramientas } from './herramientas.mjs';
import { crearTerminal } from './terminal.mjs';
import { crearMcp } from './mcp.mjs';
import { crearJuego } from './juego.mjs';
import { crearDiscord } from './discord.mjs';

const MAX_VIVO = 4000;
export function crearControl({ datos, reservado, Fallo, limitar, cuerpo, permitidos, verificarDueno, avisarPanel, cerrada, puente }) {
  const error = (estado, motivo) => { throw new Fallo(estado, motivo); };
  const ctl = abrirControl({ datos, reservado }), { q, auditar, almacen, boveda } = ctl, vivos = new Set(), sal = azar();
  /** Avisa al panel y, si no es interno, también a los juegos abiertos. */
  function emitir(e, interno = false) {
    avisarPanel(e.tipo, e); if (interno) return;
    const t = 'data: ' + JSON.stringify({ tipo: e.tipo, v: e.version ?? e.seq ?? 0 }) + '\n\n'; for (const r of vivos) if (!r.destroyed) r.write(t);
  }
  setInterval(() => { for (const r of vivos) if (r.destroyed || r.writableLength > 65536) { r.destroy(); vivos.delete(r); } else r.write(': pulso\n\n'); }, 20000).unref();
  const ota = crearOta(ctl, { error, emitir }), contenido = crearContenido(ctl, { error, emitir }), fallos = crearFallos(ctl, { error, emitir, ota });
  const registros = reservado && path.join(reservado, 'logs'), herramientas = crearHerramientas(ctl, { error, emitir, ota, contenido, fallos, registros });
  const discord = crearDiscord(ctl, { error }), juego = crearJuego(ctl, { error, emitir, limitar, cuerpo, puente, avisos: discord.avisar });
  const terminal = crearTerminal(ctl, { error, herramientas }), mcp = crearMcp(ctl, { error, herramientas });
  const admins = crearAdmins(ctl, { verificarDueno, error, cerrada: f => { terminal.olvidar(f); cerrada(f); } });

  /* ---------------- bóveda de la VPS ---------------- */
  const claveVps = u => 'vps:' + u;
  async function probarVps(clave) {
    const f = boveda.ficha(clave) ?? error(404, 'Este perfil no tiene una VPS vinculada.'), v = boveda.leer(clave);
    const r = await new Promise(ok => { const t = Date.now(), s = net.createConnection({ host: v.servidor, port: v.puerto }); let hecho = false; const fin = (bien, texto) => { if (hecho) return; hecho = true; s.destroy(); ok({ ok: bien, texto, ms: Date.now() - t }); };
      s.setTimeout(6000, () => fin(false, 'La VPS no respondió a tiempo.')); s.once('error', () => fin(false, 'No se pudo abrir la conexión.'));
      s.once('connect', () => { if (v.protocolo !== 'ssh') return fin(true, 'El puerto responde.'); s.once('data', d => fin(/^SSH-/.test(d.toString('latin1')), /^SSH-/.test(d.toString('latin1')) ? 'Responde un servidor SSH.' : 'El puerto responde, pero no es SSH.')); }); });
    const { fecha, ...info } = f; boveda.anotar(clave, { ...info, prueba: { ...r, fecha: Date.now() } }); return r;
  }
  // Reintento automático: se comprueba cada 5 minutos y el panel ve si se cae o vuelve.
  setInterval(async () => { for (const { clave, prueba } of boveda.fichas('vps:')) { const r = await probarVps(clave).catch(() => null); if (r && prueba && r.ok !== prueba.ok) avisarPanel('vps', { ok: r.ok }); } }, 5 * 60e3).unref();
  function guardarVps(b, yo) {
    const u = b.usuario_panel ? String(b.usuario_panel) : yo.usuario; if (!q('SELECT 1 FROM admins WHERE usuario=? AND activo=1').get(u)) error(404, 'Ese administrador no existe.');
    const servidor = String(b.servidor ?? '').trim(), usuario = String(b.usuario_vps ?? '').trim(), puerto = Number(b.puerto), protocolo = b.protocolo, secreto = b.secreto;
    if (!/^[a-zA-Z0-9.:-]{3,253}$/.test(servidor) || !Number.isInteger(puerto) || puerto < 1 || puerto > 65535 || !['ssh', 'rdp', 'winrm'].includes(protocolo) || !usuario || usuario.length > 64) error(400, 'Revisa el servidor, el puerto y el usuario.');
    if (typeof secreto !== 'string' || !secreto || secreto.length > 16384) error(400, 'Falta la clave.');
    boveda.guardar(claveVps(u), { servidor, puerto, protocolo, usuario, secreto }, { servidor, puerto, protocolo, usuario }); auditar(yo.usuario, 'vps-vincular', u, { servidor, puerto, protocolo, usuario }); return boveda.ficha(claveVps(u));
  }

  /* ---------------- operaciones del panel ---------------- */
  const OPS = {
    yo: ['lectura', (b, yo) => ({ usuario: yo.usuario, rol: yo.rol, permisos: yo.permisos, vps: boveda.ficha(claveVps(yo.usuario)), claude: boveda.ficha('anthropic'), firma: ctl.publica })],
    admins: ['admins', () => ({ lista: admins.lista(), roles: ROLES, vps: boveda.fichas('vps:').map(v => v.clave.slice(4)) })],
    'admin-crear': ['admins', admins.crear], 'admin-cambiar': ['admins', admins.cambiar], 'admin-probar': ['admins', admins.probar],
    'admin-eliminar': ['admins', (b, yo) => { const r = admins.eliminar(b, yo); boveda.borrar(claveVps(r.usuario)); return r; }], ...juego.OPS, ...discord.OPS,
    auditoria: ['lectura', b => ({ filas: q("SELECT id,fecha,quien,accion,objeto,detalle FROM auditoria WHERE (?='' OR instr(lower(quien||' '||accion||' '||objeto||' '||detalle),lower(?))) AND (? = 0 OR id<?) ORDER BY id DESC LIMIT 100").all(String(b.buscar ?? ''), String(b.buscar ?? ''), Number(b.antes) || 0, Number(b.antes) || 0), intacta: b.comprobar ? ctl.auditoriaIntacta() : undefined })],
    'vps-guardar': ['secretos', guardarVps], 'vps-probar': ['lectura', (b, yo) => probarVps(claveVps(yo.usuario))],
    'vps-revocar': ['secretos', (b, yo) => { const u = String(b.usuario_panel ?? yo.usuario); if (!boveda.borrar(claveVps(u))) error(404, 'No hay ninguna VPS vinculada.'); auditar(yo.usuario, 'vps-revocar', u); return { ok: true }; }],
    'claude-guardar': ['secretos', (b, yo) => { const k = String(b.clave ?? '').trim(); if (!/^sk-ant-[\w-]{20,}$/.test(k)) error(400, 'No parece una clave de la API de Claude.'); boveda.guardar('anthropic', k, { final: k.slice(-4) }); auditar(yo.usuario, 'claude-vincular'); return boveda.ficha('anthropic'); }],
    'claude-revocar': ['secretos', (b, yo) => { boveda.borrar('anthropic'); auditar(yo.usuario, 'claude-revocar'); return { ok: true }; }],
    versiones: ['lectura', () => ({ lista: ota.lista(), firma: ctl.publica })], 'version-subir': ['ota', ota.subir], 'version-preparar': ['ota', ota.preparar], 'version-publicar': ['ota', ota.publicar], 'version-desplegar': ['ota', ota.desplegar], 'version-revertir': ['ota', ota.revertir],
    pantalla: ['lectura', () => ota.pantalla()], 'pantalla-guardar': ['ota', ota.guardarPantalla], 'pantalla-imagen': ['ota', contenido.animada],
    imagen: ['contenido', contenido.imagen], contenido: ['lectura', () => contenido.lista()], 'contenido-guardar': ['contenido', contenido.guardar],
    fallos: ['lectura', b => ({ fallos: fallos.lista(b), arreglos: fallos.arreglos(), limites: fallos.limites(), ...fallos.resumen() })], fallo: ['lectura', b => fallos.uno(String(b.huella))], 'fallo-estado': ['fallos', fallos.cambiar],
    'arreglo-proponer': ['fallos', fallos.proponer], 'arreglo-aplicar': ['ota', fallos.aplicar], 'arreglo-comprobar': ['fallos', fallos.comprobar], cortacircuitos: ['ota', fallos.ajustarLimites],
    'mcp-claves': ['admins', () => mcp.claves()], 'mcp-crear': ['admins', mcp.crear], 'mcp-revocar': ['admins', mcp.revocar], herramientas: ['lectura', (b, yo) => herramientas.definiciones(yo.permisos)],
    aprobaciones: ['lectura', () => herramientas.aprobaciones()], aprobar: ['aprobar', herramientas.decidir], maquina: ['lectura', () => herramientas.salud()], 'terminal-historial': ['terminal', (b, yo) => ({ lineas: terminal.historial(yo), claude: terminal.hayClaude() })],
  };

  async function operar(b, yo) { const o = OPS[b.op]; if (!yo.permisos.includes(o[0])) error(403, 'Tu rol no permite esta acción.'); return await o[1](b, yo); }

  /* ---------------- rutas públicas ---------------- */
  const equipoDe = v => /^[\w-]{16,64}$/.test(v ?? '') ? sha(v).slice(0, 24) : null, VERSION = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/;
  async function publico(req, res, ip) {
    const url = new URL(req.url, 'http://x'), p = url.pathname; if (!/^\/v1\/(ota|contenido|vivo|fallos|mcp|live|codes|report|appeal)(\/|$)/.test(p)) return false;
    const o = req.headers.origin, h = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', Vary: 'Origin', 'X-Content-Type-Options': 'nosniff' };
    if (permitidos.has(o)) Object.assign(h, { 'Access-Control-Allow-Origin': o, 'Access-Control-Allow-Methods': 'GET, POST', 'Access-Control-Allow-Headers': 'authorization, content-type', 'Access-Control-Max-Age': '3600' });
    const json = (s, v) => { res.writeHead(s, h).end(v === null ? undefined : JSON.stringify(v)); return true; };
    try {
      if (req.method === 'OPTIONS') return json(204, null);
      const get = req.method === 'GET';
      const archivo = /^\/v1\/(ota\/trozo|contenido\/imagen)\/([0-9a-f]{64})$/.exec(p);
      if (get && archivo) {
        limitar('archivo|' + ip, 3000); if (!almacen.tiene(archivo[2])) error(404, 'No existe.');
        const esImagen = archivo[1] !== 'ota/trozo'; let mime = 'application/octet-stream';
        if (esImagen) { const c = Buffer.alloc(12), f = fs.openSync(almacen.ruta(archivo[2]), 'r'); try { fs.readSync(f, c, 0, 12, 0); } finally { fs.closeSync(f); } mime = c.toString('latin1', 8, 12) === 'WEBP' ? 'image/webp' : /^GIF8[79]a/.test(c.toString('latin1', 0, 6)) ? 'image/gif' : error(404, 'No existe.'); }
        const f = almacen.ruta(archivo[2]);
        res.writeHead(200, { ...h, 'Content-Type': mime, 'Content-Length': fs.statSync(f).size, 'Cache-Control': 'public, max-age=31536000, immutable', 'Cross-Origin-Resource-Policy': 'cross-origin' }); pipeline(fs.createReadStream(f), res, () => {}); return true;
      }
      if (get && p === '/v1/ota/manifiesto') {
        limitar('ota|' + ip, 60); const version = url.searchParams.get('version') ?? '', equipo = equipoDe(url.searchParams.get('equipo'));
        if (equipo && VERSION.test(version)) fallos.presente(version, equipo);
        return json(200, ota.paraCliente({ version, canal: url.searchParams.get('canal') ?? 'stable', equipo: equipo ?? ip }));
      }
      if (get && p === '/v1/contenido') { limitar('contenido|' + ip, 120); const c = contenido.publico(); h.ETag = `"${c.version}"`; h['Cache-Control'] = 'no-cache'; if (req.headers['if-none-match'] === h.ETag) return json(304, null); return json(200, c); }
      if (get && p === '/v1/vivo') {
        limitar('vivo|' + ip, 40); if (vivos.size >= MAX_VIVO) error(503, 'Demasiadas conexiones.');
        res.writeHead(200, { ...h, 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store, no-transform', 'X-Accel-Buffering': 'no' }); vivos.add(res); res.on('close', () => vivos.delete(res)); res.on('error', () => vivos.delete(res)); res.write('data: {"tipo":"inicio"}\n\n'); return true;
      }
      if (req.method === 'POST' && p === '/v1/fallos') {
        if (o && !permitidos.has(o)) error(403, 'Origen no permitido.'); limitar('fallos|' + ip, 12); const b = await cuerpo(req, 128 * 1024), equipo = equipoDe(b.equipo);
        if (!equipo || !VERSION.test(b.version ?? '') || !Array.isArray(b.fallos) || !b.fallos.length) error(400, 'Informe incorrecto.'); return json(200, fallos.recibir(b.fallos, { version: b.version, equipo, red: sha(sal + ip).slice(0, 16) }));
      }
      const delJuego = await juego.ruta(req, p, ip); if (delJuego !== undefined) return json(200, delJuego);
      if (p === '/v1/mcp') {
        if (o) error(403, 'El servidor MCP no se usa desde páginas web.'); limitar('mcp-ip|' + ip, 240); const yo = mcp.identidad(req);
        if (req.method !== 'POST') { h.Allow = 'POST'; error(405, 'Usa POST.'); }
        const r = await mcp.mensaje(await cuerpo(req, 512 * 1024), yo); return r ? json(200, r) : json(202, null);
      }
      error(404, 'No existe.');
    } catch (e) { if (res.headersSent) { res.destroy(); return true; } if (e instanceof Fallo) return json(e.estado, e.cuerpo); console.error('[control]', e); return json(503, { ok: false, reason: 'El servidor no puede atender esto ahora.' }); }
  }
  auditar('sistema', 'arranque', process.version);
  return { publico, admins, juego, terminal, operar, conoce: op => Object.hasOwn(OPS, op), comparar };
}
