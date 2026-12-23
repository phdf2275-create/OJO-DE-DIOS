// Los dos servicios Node ya manejan SIGINT. Permite su cierre ordenado también en Windows.
if (process.send) {
  let closing = false;
  function stop() {
    if (closing) return;
    closing = true;
    if (!process.emit('SIGINT')) process.exit(0);
    setTimeout(()=>process.exit(0),6000).unref();
  }
  process.on('message',m=>{ if (m === 'hdf:stop') stop(); });
  process.on('disconnect',stop);
}
