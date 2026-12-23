
/* ============================================================
   ILUSTRACIONES SVG (sin imágenes externas)
   ============================================================ */
const defs = `<defs>
  <linearGradient id="gm" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#bff0ff"/><stop offset=".5" stop-color="#4fc8f5"/><stop offset="1" stop-color="#1a7fc0"/></linearGradient>
  <linearGradient id="gold" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffe58a"/><stop offset="1" stop-color="#d48f16"/></linearGradient>
  <linearGradient id="iron" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8a96a4"/><stop offset="1" stop-color="#4a5562"/></linearGradient>
  <linearGradient id="wood" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3f5a48"/><stop offset="1" stop-color="#22332a"/></linearGradient>
  <linearGradient id="purp" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5b4aa8"/><stop offset="1" stop-color="#2b2260"/></linearGradient>
  <radialGradient id="glow"><stop offset="0" stop-color="#9fe6ff" stop-opacity=".55"/><stop offset="1" stop-color="#9fe6ff" stop-opacity="0"/></radialGradient>
  <radialGradient id="glowG"><stop offset="0" stop-color="#ffe08a" stop-opacity=".55"/><stop offset="1" stop-color="#ffe08a" stop-opacity="0"/></radialGradient>
</defs>`;
const gem = (x,y,s=1) => `<g transform="translate(${x} ${y}) scale(${s})">
  <path d="M-20-8-12-18H12L20-8 0 18Z" fill="url(#gm)" stroke="#0f5f94" stroke-width="1.5" stroke-linejoin="round"/>
  <path d="M-20-8H20M-12-18-6-8 0 18 6-8 12-18M-6-8 0-18 6-8" fill="none" stroke="#e6fbff" stroke-opacity=".7" stroke-width="1"/>
  <path d="M-12-18-6-8H-20Z" fill="#fff" fill-opacity=".35"/></g>`;
const pile = (cx,cy,n,w) => { let s=""; for(let i=0;i<n;i++){ const a=i/n; s+=gem(cx+(Math.sin(i*2.3)*w), cy-(i%3)*5+Math.cos(i*1.7)*4, .38+ (i%4)*.05); } return s; };
const spark = (x,y,s=1) => `<path transform="translate(${x} ${y}) scale(${s})" d="M0-6 1.5-1.5 6 0 1.5 1.5 0 6-1.5 1.5-6 0-1.5-1.5Z" fill="#fff"/>`;
const coinS = (x,y,s=1) => `<g transform="translate(${x} ${y}) scale(${s})"><ellipse cx="0" cy="2" rx="11" ry="4" fill="#a86c0c"/><ellipse cx="0" cy="0" rx="11" ry="4" fill="url(#gold)" stroke="#a86c0c"/></g>`;

const ART = {
  gem: `<svg viewBox="0 0 120 100">${defs}<circle cx="60" cy="50" r="40" fill="url(#glow)"/>${gem(60,52,1.9)}${spark(92,24)}${spark(30,70,.7)}</svg>`,
  tray: `<svg viewBox="0 0 120 100">${defs}<circle cx="60" cy="50" r="40" fill="url(#glow)"/>
    <path d="M14 66 60 52 106 66 60 82Z" fill="#7a8796" stroke="#3a4552" stroke-width="1.5"/><path d="M14 66v6l46 16v-6Z" fill="#4a5562"/><path d="M106 66v6L60 88v-6Z" fill="#5d6977"/>
    ${gem(44,58,.7)}${gem(72,56,.8)}${gem(58,46,.9)}${gem(84,64,.55)}${gem(36,68,.5)}${spark(94,30)}${spark(28,38,.7)}</svg>`,
  sack: `<svg viewBox="0 0 120 100">${defs}<circle cx="60" cy="50" r="40" fill="url(#glow)"/>
    <path d="M36 50Q30 88 60 90Q90 88 84 50Q80 40 60 40Q40 40 36 50Z" fill="#9a7348" stroke="#5a3f22" stroke-width="2"/>
    <path d="M44 42Q60 34 76 42" stroke="#5a3f22" stroke-width="3" fill="none"/>
    ${pile(60,36,9,14)}${gem(26,84,.5)}${gem(94,86,.5)}${gem(84,78,.4)}${spark(96,24)}${spark(24,30,.6)}</svg>`,
  iron: `<svg viewBox="0 0 120 100">${defs}<circle cx="60" cy="52" r="42" fill="url(#glow)"/>
    <path d="M24 34 96 34 104 22 32 18Z" fill="url(#iron)" stroke="#2c343e" stroke-width="2" transform="rotate(-10 60 34)"/>
    <rect x="22" y="44" width="76" height="40" rx="4" fill="url(#iron)" stroke="#2c343e" stroke-width="2"/>
    ${pile(60,44,12,26)}<rect x="22" y="56" width="76" height="6" fill="#3a4450"/><rect x="54" y="54" width="12" height="12" rx="2" fill="#2c343e"/>
    ${gem(16,86,.45)}${gem(104,84,.45)}${spark(98,20)}</svg>`,
  goldchest: `<svg viewBox="0 0 120 100">${defs}<circle cx="60" cy="52" r="44" fill="url(#glowG)"/>
    <path d="M22 30Q60 6 98 30V40H22Z" fill="url(#wood)" stroke="#c99a2e" stroke-width="2.5" transform="rotate(-8 60 36)"/>
    <rect x="20" y="44" width="80" height="42" rx="4" fill="url(#wood)" stroke="#c99a2e" stroke-width="2.5"/>
    ${pile(60,44,14,28)}<rect x="20" y="56" width="80" height="6" fill="url(#gold)"/><rect x="34" y="44" width="5" height="42" fill="url(#gold)"/><rect x="81" y="44" width="5" height="42" fill="url(#gold)"/>
    <rect x="53" y="54" width="14" height="14" rx="3" fill="url(#gold)" stroke="#8a5a10"/>${gem(14,86,.45)}${gem(106,86,.45)}${spark(100,18)}${spark(18,26,.7)}</svg>`,
  elite: `<svg viewBox="0 0 120 100">${defs}<circle cx="60" cy="52" r="46" fill="url(#glow)"/>
    <path d="M20 30Q60 4 100 30V40H20Z" fill="url(#purp)" stroke="#e0b84a" stroke-width="2.5" transform="rotate(-8 60 36)"/>
    <rect x="18" y="44" width="84" height="42" rx="4" fill="url(#purp)" stroke="#e0b84a" stroke-width="2.5"/>
    ${pile(60,42,18,30)}<rect x="18" y="56" width="84" height="6" fill="url(#gold)"/><rect x="32" y="44" width="5" height="42" fill="url(#gold)"/><rect x="83" y="44" width="5" height="42" fill="url(#gold)"/>
    <rect x="52" y="53" width="16" height="16" rx="3" fill="url(#gold)" stroke="#8a5a10"/>${gem(60,61,.3)}${gem(12,86,.5)}${gem(108,86,.5)}${spark(104,16)}${spark(16,22,.8)}${spark(60,8,.6)}</svg>`,
  offer: `<svg viewBox="0 0 230 100">${defs}<circle cx="115" cy="50" r="60" fill="url(#glowG)"/>
    ${coinS(60,70)}${coinS(64,62)}${coinS(58,54)}${coinS(170,74)}${coinS(168,66)}${coinS(172,58)}${coinS(175,50)}${coinS(40,40,.8)}${coinS(196,34,.8)}
    ${gem(85,60,.8)}${gem(145,62,.8)}${gem(115,48,1.8)}${spark(70,20)}${spark(160,18,.8)}${spark(205,60,.7)}${spark(28,70,.6)}</svg>`,
  dIco: `<svg width="34" height="30" viewBox="-22 -20 44 40">${defs}${gem(0,0,1)}</svg>`,
  gIco: `<svg width="32" height="32" viewBox="0 0 32 32">${defs}<circle cx="16" cy="16" r="13" fill="url(#gold)" stroke="#a86c0c" stroke-width="1.5"/><circle cx="16" cy="16" r="8.5" fill="none" stroke="#a86c0c" stroke-opacity=".6"/></svg>`,
};
document.getElementById("icoD").innerHTML = ART.dIco;
document.getElementById("icoG").innerHTML = ART.gIco;
document.getElementById("offerArt").innerHTML = ART.offer;

/* ============================================================
   DATOS
   ============================================================ */
const PACKS = [
  { id:"hdf_500",   base:500,   bonus:0,    price:4.99,  value:"+0% EXTRA",  art:"gem" },
  { id:"hdf_1100",  base:1000,  bonus:100,  price:9.99,  value:"+10% VALOR", art:"tray",      ribbon:["pop","POPULAR"] },
  { id:"hdf_2400",  base:2000,  bonus:400,  price:19.99, value:"+16% VALOR", art:"sack" },
  { id:"hdf_4200",  base:3400,  bonus:800,  price:34.99, value:"+19% VALOR", art:"iron" },
  { id:"hdf_6500",  base:5000,  bonus:1500, price:49.99, value:"+23% VALOR", art:"goldchest", ribbon:["best","MEJOR VALOR"], cls:"gold" },
  { id:"hdf_14000", base:10000, bonus:4000, price:99.99, value:"+28% VALOR", art:"elite",     ribbon:["eli","ÉLITE"], cls:"elite" },
];
const FIRST_GOLD_BONUS = 1000;          // oro extra de la primera recarga
let RATE = 10;                        // 1 diamante = 10 oro
const EXCHANGE = [50, 100, 250, 500, 1000];
const MILESTONES = [
  { at:500,  name:"Cofre de Oro",  reward:{ oro:2500 } },
  { at:1500, name:"Skin de Arma",  reward:{ item:"skin_arma_temporada3" } },
  { at:3000, name:"Emote Táctico", reward:{ item:"emote_tactico" } },
  { at:6000, name:"Marco Élite",   reward:{ item:"marco_elite" } },
];

/* ============================================================
   ALMACENAMIENTO (mismo monedero que el buzón)
   Cambia esta clase para usar Firebase / PlayFab / Supabase.
   ============================================================ */
class LocalShopStorage {
  load(key, def){ try { return JSON.parse(localStorage.getItem(key)) ?? def; } catch { return def; } }
  save(key, val){ localStorage.setItem(key, JSON.stringify(val)); }
}
const store = new LocalShopStorage();
const EMBED = new URLSearchParams(location.search).has("embed") && parent !== window;
const ACCOUNT = new URLSearchParams(location.search).get("account") || "1";
const S_KEY = `wsr.diamondshop.v1:${ACCOUNT}`;
let wallet = { oro:0, diamantes:0 };
let shop = store.load(S_KEY, { firstUsed:false, accumulated:0, claimed:[], items:[] });
let hostReady = !EMBED;
let requestId = 0;
const pending = new Map();
function save(){
  window.dispatchEvent(new CustomEvent("wsr:wallet-changed", { detail:{ ...wallet } }));
}
function requestHost(op, details){
  if(!EMBED) return Promise.reject(new Error("La tienda debe abrirse desde el lobby"));
  const id=`diamondshop-${Date.now()}-${++requestId}`;
  return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>{pending.delete(id);reject(new Error("El lobby no respondió a la solicitud"))},5000);
    pending.set(id,{resolve,reject,timer});
    parent.postMessage({type:"wsr:diamondshop-request",id,op,...details},location.origin);
  });
}
window.addEventListener("message",e=>{
  if(e.source!==parent||e.origin!==location.origin)return;
  const data=e.data||{};
  if(data.type==="wsr:diamondshop-state"){
    wallet=data.wallet;shop=data.shop;hostReady=true;renderAll();return;
  }
  if(data.type!=="wsr:diamondshop-result")return;
  if(data.wallet)wallet=data.wallet;
  if(data.shop)shop=data.shop;
  renderAll();
  const call=pending.get(data.id);
  if(call){clearTimeout(call.timer);pending.delete(data.id);data.ok?call.resolve(data):call.reject(new Error(data.error||"No se pudo completar"))}
});

/* ============================================================
   PAGO — aquí se conecta la pasarela real
   En Steam: Steamworks MicroTxn (InitTxn → el jugador confirma en
   el overlay → tu servidor valida y devuelve ok). En web: tu
   servidor + proveedor de pagos. Los Diamantes SOLO se deben
   acreditar cuando el servidor confirma el pago.
   ============================================================ */
const Payments = {
  demo: true,
  async purchase(pack){
    if (this.demo){ await new Promise(r => setTimeout(r, 900)); return { ok:true, txId:"DEMO-" + Date.now() }; }
    // const res = await fetch("/api/purchase", { method:"POST", body: JSON.stringify({ sku: pack.id }) });
    // return await res.json();
    throw new Error("Pasarela no configurada");
  },
};

/* ============================================================
   RENDER
   ============================================================ */
const $ = (id) => document.getElementById(id);
const fmt = (n) => n.toLocaleString("en-US");
const usd = (n) => "US$ " + n.toFixed(2);
let exAmount = 100;

function renderWallet(bump){
  $("wD").textContent = fmt(wallet.diamantes);
  $("wG").textContent = fmt(wallet.oro);
  if (bump) for (const id of bump){ const el = $(id); el.classList.remove("bump"); void el.offsetWidth; el.classList.add("bump"); }
}

function renderOffer(){
  const used = !firstOffer();
  $("offerPill").textContent = used ? "CANJEADA" : "DISPONIBLE";
  $("offerPill").classList.toggle("used", used);
  $("offerTxt").textContent = used ? "Ya disfrutaste de tu primera recarga doble. ¡Gracias por apoyar WSR!" : "¡Duplica tu primera compra de Diamantes + Bonus de Oro adicional!";
  $("offerBtn").disabled = used || !hostReady;
}

/** El precio, los paquetes visibles, la tasa y el bono los publica el panel; los trae el lobby. */
function livePacks(){
  const l = shop.live; if (!l) return PACKS;
  RATE = l.rate || 10; return PACKS.filter(p => l.packs[p.id] !== null).map(p => ({ ...p, price: l.packs[p.id] ?? p.price }));
}
const firstOffer = () => !shop.firstUsed && shop.live?.bono !== false;
function renderPacks(){
  const x2 = firstOffer();
  $("packs").innerHTML = livePacks().map((p,i) => {
    const total = p.base + p.bonus;
    return `<div class="pack ${p.cls||""}" data-id="${p.id}" style="animation:in .35s ${i*50}ms ease both">
      ${p.ribbon ? `<div class="ribbon ${p.ribbon[0]}">${p.ribbon[1]}</div>` : ""}
      ${x2 ? `<div class="x2tag">x2</div>` : ""}
      <div class="amt">${fmt(total)}</div>
      <div class="price-s">$${p.price.toFixed(2)}</div>
      <div class="art">${ART[p.art]}</div>
      <div class="gift ${p.bonus ? "on" : ""}">+${fmt(p.bonus)} DE REGALO</div>
      <button class="buy" data-buy="${p.id}" ${hostReady?"":"disabled"}>${usd(p.price)}</button>
      <div class="val">${p.value}</div>
    </div>`;
  }).join("");
}

function renderExchange(){
  $("chips").innerHTML = EXCHANGE.map(v => `<button data-ex="${v}" class="${v===exAmount?"on":""}" ${v>wallet.diamantes?"disabled":""}>${fmt(v)}</button>`).join("");
  $("recvG").textContent = fmt(exAmount * RATE);
  $("exBtn").disabled = !hostReady || exAmount > wallet.diamantes;
}

function renderBonus(){
  const max = MILESTONES[MILESTONES.length-1].at;
  const next = MILESTONES.find(m => shop.accumulated < m.at) || MILESTONES[MILESTONES.length-1];
  $("bProg").textContent = `${fmt(Math.min(shop.accumulated, next.at))} / ${fmt(next.at)}`;
  // escala por tramos para que los hitos queden repartidos como en el diseño
  const pos = (v) => {
    const pts = [0, ...MILESTONES.map(m => m.at)];
    const stops = [0, 0.18, 0.44, 0.7, 1];
    for (let i = 1; i < pts.length; i++) if (v <= pts[i]) return (stops[i-1] + (v - pts[i-1]) / (pts[i] - pts[i-1]) * (stops[i] - stops[i-1])) * 100;
    return 100;
  };
  $("fill").style.width = pos(Math.min(shop.accumulated, max)) + "%";
  $("track").querySelectorAll(".ms").forEach(n => n.remove());
  MILESTONES.forEach(m => {
    const done = shop.accumulated >= m.at, got = shop.claimed.includes(m.at);
    const el = document.createElement("div");
    el.className = "ms" + (done ? " done" : "");
    el.style.left = pos(m.at) + "%";
    el.innerHTML = `<div class="n">${fmt(m.at)}</div><div class="dot"></div>` +
      (done && !got ? `<button class="claim" data-ms="${m.at}">RECLAMAR</button>` : got ? `<div class="got">✓ ${m.name}</div>` : `<div class="r">${m.name}</div>`);
    $("track").appendChild(el);
  });
}

function renderAll(){ renderWallet(); renderOffer(); renderPacks(); renderExchange(); renderBonus(); }

/* ============================================================
   ACCIONES
   ============================================================ */
function openModal(html){ $("modal").innerHTML = html; $("ov").hidden = false; }
function closeModal(){ $("ov").hidden = true; }
$("ov").addEventListener("click", e => { if (e.target === $("ov") || e.target.closest("[data-close]")) closeModal(); });

function confirmPurchase(pack){
  const x2 = firstOffer();
  const total = pack.base + pack.bonus;
  const extra = x2 ? total : 0;
  openModal(`<div class="art">${ART[pack.art]}</div>
    <h4>${fmt(total + extra)} Diamantes</h4>
    <p>Confirma tu compra de <b>${usd(pack.price)}</b>.</p>
    <div class="lines">
      <div><span>Diamantes del paquete</span><b>${fmt(pack.base)}</b></div>
      ${pack.bonus ? `<div><span>Regalo del paquete</span><b>+${fmt(pack.bonus)}</b></div>` : ""}
      ${x2 ? `<div><span>Primera recarga x2</span><b>+${fmt(extra)}</b></div><div><span>Bonus de Oro</span><b class="g">+${fmt(FIRST_GOLD_BONUS)}</b></div>` : ""}
      <div><span>Total</span><b>${fmt(total + extra)}</b></div>
    </div>
    <div class="mb"><button data-close>Cancelar</button><button class="p" id="payBtn">Pagar ${usd(pack.price)}</button></div>
    ${Payments.demo ? `<div class="demo">Modo demostración: no se realiza ningún cobro.</div>` : ""}`);
  $("payBtn").onclick = async () => {
    const b = $("payBtn"); b.disabled = true; b.textContent = "Procesando…";
    try {
      const res = await Payments.purchase(pack);
      if (!res?.ok) throw new Error("Pago rechazado");
      const result=await requestHost("purchase",{sku:pack.id,txId:res.txId});
      save(); closeModal(); renderAll(); renderWallet(result.gold ? ["wD","wG"] : ["wD"]);
      burst(document.querySelector(`[data-buy="${pack.id}"]`), "#6ad6fb", 26);
      toast(`+${fmt(result.diamantes)} Diamantes${result.gold ? ` · +${fmt(result.gold)} Oro` : ""}`);
      window.dispatchEvent(new CustomEvent("wsr:diamonds-purchased", { detail:{ sku:pack.id, diamantes:result.diamantes, txId:res.txId } }));
    } catch (err){
      b.disabled = false; b.textContent = `Pagar ${usd(pack.price)}`;
      toast(err.message||"No se pudo completar el pago");
    }
  };
}

$("packs").addEventListener("click", e => {
  const b = e.target.closest("[data-buy]"); if (!b) return;
  confirmPurchase(livePacks().find(p => p.id === b.dataset.buy));
});

$("offerBtn").onclick = () => {
  document.querySelectorAll(".pack").forEach((p,i) => { p.classList.remove("pulse"); void p.offsetWidth; setTimeout(() => p.classList.add("pulse"), i*60); });
  toast("Elige un paquete: ¡se duplicará!");
};
$("plusD").onclick = $("offerBtn").onclick;
$("plusG").onclick = () => { const box = $("exBox"); box.classList.remove("pulse"); void box.offsetWidth; box.classList.add("pulse"); box.style.animation = "pulse 1.2s ease 2"; setTimeout(() => box.style.animation = "", 2500); };

$("chips").addEventListener("click", e => {
  const b = e.target.closest("[data-ex]"); if (!b || b.disabled) return;
  exAmount = +b.dataset.ex; renderExchange();
});
$("exBtn").onclick = () => {
  if (!hostReady || exAmount > wallet.diamantes) return;
  openModal(`<div class="art">${ART.gIco.replace('width="32" height="32"','width="90" height="90"')}</div>
    <h4>Canjear ${fmt(exAmount)} Diamantes</h4>
    <p>Recibirás <b style="color:var(--gold)">${fmt(exAmount*RATE)} Oro</b>. Este cambio no se puede deshacer.</p>
    <div class="mb"><button data-close>Cancelar</button><button class="p" id="exOk">Cambiar</button></div>`);
  $("exOk").onclick = async () => {
    const amount=exAmount,button=$("exOk");button.disabled=true;button.textContent="Procesando…";
    try{
      const result=await requestHost("exchange",{amount});
      closeModal();renderAll();renderWallet(["wD","wG"]);
      burst($("exBtn"), "#f5c542", 20);
      toast(`+${fmt(result.gold)} Oro`);
    }catch(error){button.disabled=false;button.textContent="Cambiar";toast(error.message)}
  };
};

$("track").addEventListener("click", e => {
  const b = e.target.closest("[data-ms]"); if (!b) return;
  const m = MILESTONES.find(x => x.at === +b.dataset.ms);
  if (!m || shop.claimed.includes(m.at) || shop.accumulated < m.at) return;
  b.disabled=true;b.textContent="PROCESANDO";
  requestHost("claim",{at:m.at}).then(()=>{
    save();renderBonus();renderWallet(m.reward.oro?["wG"]:null);
    burst(b, "#f5c542", 18);
    toast(`¡${m.name} reclamado!`);
    window.dispatchEvent(new CustomEvent("wsr:recharge-bonus-claimed", { detail:{ milestone:m.at, reward:m.reward } }));
  }).catch(error=>{b.disabled=false;b.textContent="RECLAMAR";toast(error.message)});
});

function toast(msg){
  const t = $("toast"); t.textContent = msg; t.classList.add("show");
  clearTimeout(t._t); t._t = setTimeout(() => t.classList.remove("show"), 1900);
}
function burst(el, color, n){
  if (!el) return;
  const r = el.getBoundingClientRect(), cx = r.left + r.width/2, cy = r.top + r.height/2;
  for (let i = 0; i < n; i++){
    const p = document.createElement("div"); p.className = "particle";
    p.style.left = cx + "px"; p.style.top = cy + "px";
    p.style.background = color; p.style.boxShadow = `0 0 10px ${color}`;
    p.style.clipPath = color === "#6ad6fb" ? "polygon(50% 0,100% 40%,50% 100%,0 40%)" : "circle(50%)";
    document.body.appendChild(p);
    const a = Math.random() * Math.PI * 2, d = 60 + Math.random() * 110;
    p.animate([{ transform:"translate(-50%,-50%) scale(1.2)", opacity:1 },
               { transform:`translate(${Math.cos(a)*d}px,${Math.sin(a)*d - 50}px) scale(.3)`, opacity:0 }],
      { duration:800 + Math.random()*300, easing:"cubic-bezier(.2,.8,.3,1)" }).onfinish = () => p.remove();
  }
}

function closeShop(){
  if(EMBED){parent.postMessage({type:"wsr:diamondshop-close"},"*");return}
  $("app").classList.add("closing");
  window.dispatchEvent(new CustomEvent("wsr:diamondshop-closed"));
  setTimeout(() => $("app").classList.remove("closing"), 500); // en el juego: ocultar la pantalla aquí
}
$("closeBtn").onclick = closeShop;
window.addEventListener("keydown", e => { if (e.key === "Escape") ($("ov").hidden ? closeShop() : closeModal()); });

window.WSRDiamondShop = { wallet: () => ({ ...wallet }), state: () => ({ ...shop }), Payments };
renderAll();
if(new URLSearchParams(location.search).get("focus")==="oro")setTimeout(()=>$("exBox").scrollIntoView({block:"center",behavior:"smooth"}),120);
