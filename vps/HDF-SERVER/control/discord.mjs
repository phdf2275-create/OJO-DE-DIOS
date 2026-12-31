// Avisos en Discord por webhook. La dirección es un secreto: vive cifrada en la bóveda y nunca vuelve al panel ni sale en la auditoría.
const TIPOS = { sancion: 'Sanciones', apelacion: 'Apelaciones', mantenimiento: 'Mantenimiento', aviso: 'Anuncios' };
const URL_OK = /^https:\/\/(?:canary\.|ptb\.)?discord(?:app)?\.com\/api\/webhooks\/\d{5,25}\/[\w-]{20,120}$/;
export function crearDiscord(ctl, { error }) {
  const { boveda, auditar } = ctl; let cola = Promise.resolve(), enCola = 0;
  const estado = () => ({ ficha: boveda.ficha('discord'), tipos: TIPOS });
  async function mandar(texto) {
    const url = boveda.leer('discord'); if (!url) return { ok: false, texto: 'No hay ningún canal vinculado.' };
    try { const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'El Ojo de Dios', content: String(texto).slice(0, 1800), allowed_mentions: { parse: [] } }), signal: AbortSignal.timeout(8000), redirect: 'error' }); await r.body?.cancel(); return { ok: r.ok, texto: r.ok ? 'Discord recibió el mensaje.' : `Discord respondió ${r.status}.` }; }
    catch { return { ok: false, texto: 'No se pudo conectar con Discord.' }; }
  }
  /** No espera ni falla: un aviso perdido no detiene una sanción. */
  function avisar(tipo, texto) { const f = boveda.ficha('discord'); if (!f?.avisa?.includes(tipo) || enCola > 30) return; enCola++; cola = cola.then(() => mandar(`**${TIPOS[tipo]}** · ${texto}`)).finally(() => { enCola--; }); }
  return { avisar, OPS: {
    discord: ['lectura', estado],
    'discord-guardar': ['secretos', (b, yo) => {
      const avisa = Object.keys(TIPOS).filter(k => !Array.isArray(b.avisa) || b.avisa.includes(k)), url = String(b.url ?? '').trim(), antes = boveda.ficha('discord');
      if (!url) { if (!antes) error(400, 'Pega la dirección del webhook.'); const { fecha, ...i } = antes; boveda.anotar('discord', { ...i, avisa }); } else { if (!URL_OK.test(url)) error(400, 'No parece un webhook de Discord.'); boveda.guardar('discord', url, { canal: url.split('/')[5].slice(-4), avisa }); }
      auditar(yo.usuario, 'discord-vincular', '', { avisa }); return estado(); }],
    'discord-probar': ['secretos', () => mandar('Prueba de conexión desde El Ojo de Dios.')],
    'discord-revocar': ['secretos', (b, yo) => { boveda.borrar('discord'); auditar(yo.usuario, 'discord-revocar'); return estado(); }],
  } };
}
