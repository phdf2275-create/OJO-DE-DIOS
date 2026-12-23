/** Acceso HTTP al servidor de cuentas (backend/). Sin dirección configurada, el juego funciona sólo en local. */
export const TOKEN_KEY = 'wsr.cloud.token';
export const REV_KEY = (uid: string) => 'wsr.cloud.rev:' + uid;

/** Dirección del servidor: cloud-config.js. En desarrollo (localhost) se puede cambiar con localStorage['wsr.api']. */
export function apiUrl(): string {
  const w = window as unknown as { WSR_API_URL?: string; /** el que se elige en El Ojo de Dios; solo lo usa ese panel */ OJO_SERVIDOR?: string };
  let u = String(w.OJO_SERVIDOR || w.WSR_API_URL || '');
  if (!w.OJO_SERVIDOR && /^(localhost|127\.0\.0\.1)$/.test(location.hostname)) { try { u = localStorage.getItem('wsr.api') ?? u; } catch { /* sin almacenamiento */ } }
  u = u.trim().replace(/\/+$/, '');
  return /^https:\/\/|^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(u) ? u : '';   // nunca contraseñas por http sin cifrar
}

export interface Reply<T = any> { status: number; body: T | null }
/** Nunca lanza: status 0 = sin conexión o tiempo agotado. */
export async function call<T = any>(method: string, path: string, o: { token?: string | null; body?: unknown; raw?: string; rev?: number; timeout?: number; keepalive?: boolean } = {}): Promise<Reply<T>> {
  const body = o.raw ?? (o.body === undefined ? undefined : JSON.stringify(o.body));
  try {
    const r = await fetch(apiUrl() + path, {
      method, body, keepalive: o.keepalive, signal: AbortSignal.timeout(o.timeout ?? 90000 /* un hosting gratuito dormido tarda ~1 min */), credentials: 'omit', cache: 'no-store',
      headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(o.token ? { authorization: 'Bearer ' + o.token } : {}), ...(o.rev ? { 'if-match': String(o.rev) } : {}) },
    });
    return { status: r.status, body: await r.json().catch(() => null) };
  } catch { return { status: 0, body: null }; }
}

export function readToken(uid: string): string | null {
  for (const st of [sessionStorage, localStorage]) { try { const t = JSON.parse(st.getItem(TOKEN_KEY) || 'null'); if (t?.uid === uid) return t.token; } catch { /* siguiente */ } }
  return null;
}
export function writeToken(uid: string, token: string, remember: boolean) {
  for (const st of [sessionStorage, localStorage]) st.removeItem(TOKEN_KEY);
  (remember ? localStorage : sessionStorage).setItem(TOKEN_KEY, JSON.stringify({ uid, token }));
}
