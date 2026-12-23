// Ejecutar con Node 24+ en una PC externa. Sin dependencias npm.
import assert from 'node:assert/strict';
import { setTimeout as pausa } from 'node:timers/promises';
import { cuentas, documentoNuevo, PRODUCCION, LOCAL, nuevaSala, conectarSala, saludRelay } from './cliente/hdf.mjs';

const args = process.argv.slice(2);
if (args.some(a => !['--local','--cuenta','--solo-salas','--solo-api'].includes(a)) ||
    (args.includes('--solo-salas') && (args.includes('--cuenta') || args.includes('--solo-api')))) {
  console.error('Uso: node probar.mjs [--local] [--solo-api | --solo-salas] [--cuenta]');
  process.exit(2);
}
const temporal = args.includes('--local') && process.env.HDF_ENSAYO === 'aislado';
function puertoLocal(x) {
  if (!/^\d{1,5}$/.test(x) || Number(x)<1024 || Number(x)>65535) throw new Error('Puerto de prueba inválido');
  return x;
}
const destino = temporal ? {
  api:'http://127.0.0.1:' + puertoLocal(process.env.HDF_TEST_API),
  ws:'ws://127.0.0.1:' + puertoLocal(process.env.HDF_TEST_MP) + '/'
} : args.includes('--local') ? LOCAL : PRODUCCION;
const api = cuentas(destino);
console.log('Destino:', destino.api, destino.ws);
async function paso(nombre, test) {
  try { await test(); console.log('OK  ' + nombre); }
  catch (e) {
    console.error('FALLO  ' + nombre + ' — ' + (e.status ? 'HTTP ' + e.status + ' ' : '') + e.message);
    process.exitCode = 1;
  }
}
async function probarCuenta() {
  const email = 'hdf-' + nuevaSala() + '@example.invalid';
  const password = nuevaSala();
  if (!temporal) console.log('Se creará una cuenta de prueba permanente y sin puntos:', email);
  const sesion = await api.registrar(email, 'PruebaHDF', password);
  let s;
  try {
    assert.ok(sesion.uid && sesion.token && sesion.code, 'Respuesta de registro incompleta');
    assert.equal(sesion.doc, null);
    await api.salir(sesion);
    await assert.rejects(api.cargar(sesion), e => e.status === 401, 'El token cerrado debe dar 401');
    s = await api.entrar(email,password);
    assert.equal(s.uid, sesion.uid);
    console.log('OK  Registro, logout, rechazo 401 y login');
    await assert.rejects(api.cargar(s), e => e.status === 404, 'Debe dar 404 antes del primer guardado');
    const doc = documentoNuevo(s);
    doc.extra.data.prueba = 'primera';
    const uno = await api.guardar(s,doc);
    assert.equal(uno.rev,1);
    const primera = await api.cargar(s);
    assert.equal(primera.rev,1);
    assert.equal(primera.extra.data.prueba,'primera');
    console.log('OK  PUT inicial sin If-Match y GET rev 1');
    const segunda = structuredClone(primera);
    segunda.extra.data.prueba = 'segunda';
    segunda.extra.updatedAt = Date.now();
    const dos = await api.guardar(s,segunda);
    assert.equal(dos.rev,2);
    const vieja = structuredClone(primera);
    vieja.extra.data.prueba = 'no debe sobrescribir';
    await assert.rejects(api.guardar(s,vieja), e => e.status === 409 && e.remoto?.rev === 2,
      'Falta 409 con documento remoto rev 2');
    const final = await api.cargar(s);
    assert.equal(final.rev,2);
    assert.equal(final.extra.data.prueba,'segunda');
    assert.deepEqual((await api.versiones(s)).map(v => v.rev),[2,1]);
    console.log('OK  PUT con If-Match "1", conflicto 409, GET rev 2 y versiones [2,1]');
    await api.salir(s);
    const cerrada = s;
    s = undefined;
    await assert.rejects(api.cargar(cerrada), e => e.status === 401);
  } finally {
    if (s) await api.salir(s).catch(()=>{});
  }
}

async function probarSalas() {
  const codigo = nuevaSala();
  const otros = nuevaSala();
  const mensajes = [[],[],[]], estados = [null,null,null];
  const conexiones = [codigo,codigo,otros].map((room,i) => conectarSala(room,{
    destino, estado(e) {
      if (e.fase === 'diagnostico') console.log('Sonda del relay:', e.motivo);
      else estados[i] = e;
    }, mensaje(e) { if (e.type === 'test-hdf') mensajes[i].push(e); }
  }));
  async function hasta(condicion, motivo) {
    const fin = Date.now() + 15000;
    while (!condicion()) {
      const rechazo = estados.find(e => e?.fase === 'rechazada');
      if (rechazo) throw new Error('Sala rechazada: ' + rechazo.motivo);
      if (Date.now() > fin) throw new Error(motivo + ' (' + estados.map(e=>e?.fase).join(', ') + ')');
      await pausa(50);
    }
  }
  try {
    await hasta(() => conexiones.every(c=>c.listo), 'Falta joined por WebSocket. Comprueba el proxy, la ruta / y el origen');
    const ida = nuevaSala(), vuelta = nuevaSala(), aislado = nuevaSala();
    assert.ok(conexiones[0].enviar({type:'test-hdf', valor:ida}));
    assert.ok(conexiones[2].enviar({type:'test-hdf', valor:aislado}));
    await hasta(() => mensajes[1].some(m=>m.valor===ida), 'B no recibió el mensaje de A');
    assert.ok(conexiones[1].enviar({type:'test-hdf', valor:vuelta}));
    await hasta(() => mensajes[0].some(m=>m.valor===vuelta), 'A no recibió la respuesta de B');
    await pausa(400);
    assert.deepEqual(mensajes.map(lista=>lista.map(m=>m.valor)),[[vuelta],[ida],[]],
      'Se detectó eco, duplicado o cruce entre salas');
    assert.equal(mensajes[0][0].from,estados[1].id);
    assert.equal(mensajes[1][0].from,estados[0].id);
  } finally { conexiones.forEach(c=>c.cerrar()); }
}

if (!args.includes('--solo-salas')) {
  await paso('API /health',async()=>assert.equal((await api.salud()).ok,true));
  await paso('Proveedores y clasificación',async()=>{
    assert.equal(typeof (await api.proveedores()).google,'boolean');
    assert.ok(Array.isArray((await api.clasificacion()).entries));
  });
  if (args.includes('--cuenta')) await paso('Ciclo completo de la cuenta y cierre de sesión',probarCuenta);
  else console.log('Sin escrituras de cuenta. Para probar registro y guardado añade --cuenta.');
}
if (!args.includes('--solo-api')) {
  await paso('Relay HTTP /health',async()=>{
    const r = await saludRelay(destino);
    assert.ok(r.ok && r.service === 'HDF Multiplayer Relay', 'La URL no apunta a este relay.');
  });
  await paso('WebSocket real, joined, A ↔ B, sin eco y sala C aislada', probarSalas);
}
if (process.exitCode) console.error('Hay fallos. Revisa primero los mismos pasos con --local en el VPS.');
