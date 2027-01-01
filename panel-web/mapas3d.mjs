/* Mapas del juego para el Observatorio: la misma geometría y los mismos colores, en un formato compacto.
   Cabecera (8 números de 32 bits): vértices, índices, mín x y z, máx x y z en milímetros. Después: posición (3 × uint16), color (3 × uint8), normal (3 × int8) e índices (uint32). */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
const TIPO = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array }, N = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
const mul = (a, b) => { const r = Array(16).fill(0); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) for (let k = 0; k < 4; k++) r[j * 4 + i] += a[k * 4 + i] * b[j * 4 + k]; return r; };
function local(n) { if (n.matrix) return n.matrix; const [x, y, z, w] = n.rotation ?? [0, 0, 0, 1], [a, b, c] = n.scale ?? [1, 1, 1], [p, q, r] = n.translation ?? [0, 0, 0];
  return [(1 - 2 * (y * y + z * z)) * a, 2 * (x * y + z * w) * a, 2 * (x * z - y * w) * a, 0, 2 * (x * y - z * w) * b, (1 - 2 * (x * x + z * z)) * b, 2 * (y * z + x * w) * b, 0, 2 * (x * z + y * w) * c, 2 * (y * z - x * w) * c, (1 - 2 * (x * x + y * y)) * c, 0, p, q, r, 1]; }
const srgb = v => Math.round(255 * Math.min(1, Math.max(0, v <= .0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - .055)));
export function exportar(glb, salida) {
  const b = readFileSync(glb), n = b.readUInt32LE(12), j = JSON.parse(b.subarray(20, 20 + n)), bin = b.subarray(28 + n), P = [], C = [], M = [], I = [];
  const lee = i => { const a = j.accessors[i], v = j.bufferViews[a.bufferView], T = TIPO[a.componentType], k = N[a.type], paso = v.byteStride || k * T.BYTES_PER_ELEMENT, r = new T(a.count * k), o = (v.byteOffset ?? 0) + (a.byteOffset ?? 0), d = new DataView(bin.buffer, bin.byteOffset + o), g = { 5120: 'getInt8', 5121: 'getUint8', 5122: 'getInt16', 5123: 'getUint16', 5125: 'getUint32', 5126: 'getFloat32' }[a.componentType]; for (let e = 0; e < a.count; e++) for (let q = 0; q < k; q++) r[e * k + q] = d[g](e * paso + q * T.BYTES_PER_ELEMENT, true); return { r, k, n: a.count, e: a.normalized || a.componentType !== 5126 ? { 5121: 255, 5123: 65535 }[a.componentType] ?? 1 : 1 }; };
  const baja = (i, m) => { const q = j.nodes[i], w = mul(m, local(q)); if (q.mesh !== undefined && q.name !== 'fondo') for (const p of j.meshes[q.mesh].primitives) {
    const mat = j.materials[p.material]?.pbrMetallicRoughness?.baseColorFactor ?? [1, 1, 1, 1], em = j.materials[p.material]?.emissiveFactor ?? [0, 0, 0], po = lee(p.attributes.POSITION), no = lee(p.attributes.NORMAL), co = p.attributes.COLOR_0 !== undefined ? lee(p.attributes.COLOR_0) : null, b0 = P.length / 3;
    for (let e = 0; e < po.n; e++) { const [x, y, z] = po.r.subarray(e * 3, e * 3 + 3), [nx, ny, nz] = no.r.subarray(e * 3, e * 3 + 3); P.push(w[0] * x + w[4] * y + w[8] * z + w[12], w[1] * x + w[5] * y + w[9] * z + w[13], w[2] * x + w[6] * y + w[10] * z + w[14]); const t = [w[0] * nx + w[4] * ny + w[8] * nz, w[1] * nx + w[5] * ny + w[9] * nz, w[2] * nx + w[6] * ny + w[10] * nz], l = Math.hypot(...t) || 1; M.push(...t.map(v => Math.round(v / l * 127))); for (let c = 0; c < 3; c++) C.push(srgb((co ? co.r[e * co.k + c] / co.e : 1) * mat[c] + em[c])); }
    if (p.indices !== undefined) for (const v of lee(p.indices).r) I.push(b0 + v); else for (let e = 0; e < po.n; e++) I.push(b0 + e);
  } for (const h of q.children ?? []) baja(h, w); };
  const ID = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]; for (const i of j.scenes[j.scene ?? 0].nodes) baja(i, ID);
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity]; P.forEach((v, i) => { const k = i % 3; if (v < mn[k]) mn[k] = v; if (v > mx[k]) mx[k] = v; });
  const nV = P.length / 3, pos = new Uint16Array(P.map((v, i) => Math.round((v - mn[i % 3]) / (mx[i % 3] - mn[i % 3]) * 65535))), cab = new Int32Array([nV, I.length, ...mn.map(v => Math.round(v * 1000)), ...mx.map(v => Math.round(v * 1000))]), rel = Buffer.alloc((4 - (nV * 12) % 4) % 4);
  const s = Buffer.concat([Buffer.from(cab.buffer), Buffer.from(pos.buffer), Buffer.from(Uint8Array.from(C).buffer), Buffer.from(Int8Array.from(M).buffer), rel, Buffer.from(Uint32Array.from(I).buffer)]); writeFileSync(salida, s); return [nV, I.length / 3, s.length];
}
