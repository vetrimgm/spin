// Orange Travel Solutions – Spin & Win (live version)
const FB = 'https://www.gstatic.com/firebasejs/13.4.0/';

export const PRIZES = [
  {id:'intl',short:'Free Intl Trip',name:'Lucky Draw: Free International Trip',lucky:1,cond:'1 of 4 members goes free, valid on a booking of 4 members',
   terms:'Free trip prizes are decided by lucky draw among entries and are valid on a booking of 4 members (1 of 4 members goes free).'},
  {id:'dom',short:'Free Domestic Trip',name:'Lucky Draw: Free Domestic Trip',lucky:1,cond:'1 of 4 members goes free, valid on a booking of 4 members',
   terms:'Free trip prizes are decided by lucky draw among entries and are valid on a booking of 4 members (1 of 4 members goes free).'},
  {id:'din',short:'Couple Buffet Dinner',name:'Lucky Draw: Free Couple Buffet Dinner',lucky:1,cond:'Valid for 2 persons on advance booking',
   terms:'Free couple buffet dinner is decided by lucky draw among entries and is valid for 2 persons on advance booking.'},
  {id:'cash',short:'₹151 Cash',name:'₹151 Cash Prize',lucky:0,cond:'Collect at the counter',
   terms:'Collect ₹151 at the counter after following our Instagram and filling the form.'},
  {id:'i5',short:'5% Off Intl',name:'5% off International Package',lucky:0,cond:'On any international package you choose',
   terms:'5% off any international package you choose with Orange Travel Solutions.'},
  {id:'d5',short:'5% Off Domestic',name:'5% off Domestic Package',lucky:0,cond:'On any domestic package you choose',
   terms:'5% off any domestic package you choose with Orange Travel Solutions.'}
];
const DEF_W = {intl:2,dom:3,din:5,i5:45,d5:45};
const COLOR = {intl:'#163d82', dom:'#f37f1f', din:'#0fa3b1', cash:'#7a2a98', i5:'#4b9a1e', d5:'#f4c21b'};
const INK = {d5:'#6b3500'};

/* ---- Prize rule ----
   Spins are counted in blocks of 25 across ALL phones. At the start of each block
   one random position (0-24) is picked; the spin at that position wins ₹151 cash.
   Every other spin is drawn by weight from the other five prizes. */
export function decide(c, w, rnd = Math.random){
  const n = c.n || 0, pos = n % 25;
  let slot = c.slot;
  if (pos === 0 || slot === null || slot === undefined) slot = Math.floor(rnd() * 25);
  let id;
  if (pos === slot) id = 'cash';
  else {
    const ids = Object.keys(DEF_W).filter(k => k !== 'cash');
    const ws = ids.map(k => Math.max(0, +((w || DEF_W)[k] ?? 0) || 0));
    const tot = ws.reduce((a, b) => a + b, 0) || 1;
    let r = rnd() * tot; id = ids[ids.length - 1];
    for (let i = 0; i < ids.length; i++){ r -= ws[i]; if (r < 0){ id = ids[i]; break } }
  }
  const counts = {...(c.counts || {})}; counts[id] = (counts[id] || 0) + 1;
  return {id, next:{n:n + 1, slot, counts}};
}

const $ = i => document.getElementById(i);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const withTimeout = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('timeout')), ms))]);
const DEV = 'ots-device-v1', PEND = 'ots-pending-v1', EID = 'ots-entry-v1';
const ls = {get(k){try{return JSON.parse(localStorage.getItem(k))}catch(e){return null}},
            set(k,v){try{localStorage.setItem(k,JSON.stringify(v))}catch(e){}},
            del(k){try{localStorage.removeItem(k)}catch(e){}}};

/* ---------- backend (Firebase) ---------- */
async function firebaseBackend(){
  const cfg = window.FIREBASE_CONFIG;
  if (!cfg || !cfg.projectId || cfg.projectId === 'PASTE_HERE') throw new Error('Firebase config missing');
  const [{initializeApp}, F, A] = await Promise.all([
    import(FB + 'firebase-app.js'), import(FB + 'firebase-firestore.js'), import(FB + 'firebase-auth.js')]);
  const app = initializeApp(cfg);
  const db = F.getFirestore(app), auth = A.getAuth(app);
  const counterRef = F.doc(db, 'meta', 'counter'), setRef = F.doc(db, 'meta', 'settings');
  return {
    async settings(){ const s = await F.getDoc(setRef); return s.exists() ? s.data() : {} },
    async spin(w){
      return F.runTransaction(db, async tx => {
        const s = await tx.get(counterRef);
        const r = decide(s.exists() ? s.data() : {n:0, slot:null, counts:{}}, w);
        tx.set(counterRef, r.next);
        return r.id;
      }, {maxAttempts: 15});
    },
    saveLead(lead){ return F.addDoc(F.collection(db, 'leads'), {...lead, ts: F.serverTimestamp()}) },
    onAuth(cb){ A.onAuthStateChanged(auth, u => cb(u ? u.email : null)) },
    login(e, p){ return A.signInWithEmailAndPassword(auth, e, p) },
    logout(){ return A.signOut(auth) },
    watchCounter(cb, err){ return F.onSnapshot(counterRef, s => cb(s.exists() ? s.data() : {n:0, counts:{}}), err) },
    watchLeads(cb, err){ return F.onSnapshot(F.query(F.collection(db, 'leads'), F.orderBy('ts', 'desc')),
      s => cb(s.docs.map(d => { const x = d.data(); return {...x, _ts: x.ts?.toDate ? x.ts.toDate().toISOString() : '', t: x.ts?.toDate ? x.ts.toDate().toLocaleString('en-IN') : (x.t || '')} })), err) },
    saveSettings(v){ return F.setDoc(setRef, v, {merge:true}) },
    resetCounter(){ return F.setDoc(counterRef, {n:0, slot:null, counts:{}}) }
  };
}

let B = null, W = {...DEF_W}, IG = {ig:'', igh:''};
const ready = (async () => {
  try { B = window.__TEST_BACKEND__ || await withTimeout(firebaseBackend(), 15000) }
  catch (e) { console.warn('Backend unavailable:', e.message); B = null; return }
  try { const s = await withTimeout(B.settings(), 8000); if (s.w) W = {...DEF_W, ...s.w}; IG = {ig:s.ig || '', igh:s.igh || ''}; applyIg() } catch (e) {}
  flushPending();
})();

/* leads that could not be saved (bad network) are kept on the phone and retried */
async function saveLeadSafe(lead){
  if (!B) await ready;
  try { if (!B) throw 0; await withTimeout(B.saveLead(lead), 10000); return true }
  catch (e) { const p = ls.get(PEND) || []; const k = x => (x.eid || '') + '|' + (x.stage || '') + '|' + (x.code || ''); if (!p.some(x => k(x) === k(lead))) p.push(lead); ls.set(PEND, p); return false }
}
async function flushPending(){
  const p = ls.get(PEND) || []; if (!p.length || !B) return;
  const left = [];
  for (const l of p){ try { await withTimeout(B.saveLead(l), 10000) } catch (e) { left.push(l) } }
  if (left.length) ls.set(PEND, left); else ls.del(PEND);
}
addEventListener('online', flushPending);

/* ---------- routing ---------- */
let staff = null;
function show(v){
  if (v === 'admin' && !staff) v = 'gate';
  for (const s of ['venue','phone','gate','admin']) $(s).classList.toggle('hide', s !== v);
  $('staffBar').classList.toggle('hide', !staff || v === 'venue');
  if (v === 'admin') startAdmin();
  if (v === 'phone') resume();
  if (v === 'venue') drawQR();
}
function route(){ const h = location.hash.slice(1); show(h === 'venue' ? 'venue' : h === 'admin' ? 'admin' : 'phone') }
addEventListener('hashchange', route);

/* ---------- venue ---------- */
$('prizeChips').innerHTML = PRIZES.map(p => `<span><b>${esc(p.name.replace('Lucky Draw: ', ''))}</b><br><small>${esc(p.cond)}</small></span>`).join('');
$('prizeChips').style.cssText = 'display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:8px';
document.querySelectorAll('#prizeChips span').forEach(e => e.style.borderRadius = '14px');
{ // prize list with conditions on the customer's first screen
  const d = document.createElement('div'); d.className = 'plist';
  d.innerHTML = '<h4>Prizes on the wheel</h4>' + PRIZES.map(p => `<div><i style="background:${COLOR[p.id]}"></i><span><b>${esc(p.name)}</b>${esc(p.cond)}</span></div>`).join('');
  $('s1').appendChild(d);
}
let qrDone = false;
function drawQR(){
  if (qrDone) return;
  const url = location.href.split('#')[0];
  $('qrUrl').textContent = url;
  const go = () => { try { new QRCode($('qr'), {text:url, width:360, height:360, colorDark:'#1d1d1d', colorLight:'#ffffff', correctLevel:QRCode.CorrectLevel.M}); qrDone = true } catch (e) { setTimeout(go, 500) } };
  go();
}

/* ---------- wheel ---------- */
const cv = $('wheel'), cx = cv.getContext('2d'), seg = 2 * Math.PI / 6;
function paint(){
  const R = 360; cx.clearRect(0, 0, 720, 720);
  PRIZES.forEach((p, i) => {
    const a0 = -Math.PI / 2 + i * seg - seg / 2;
    const g = cx.createRadialGradient(R, R, 40, R, R, R);
    g.addColorStop(0, shade(COLOR[p.id], 18)); g.addColorStop(1, COLOR[p.id]);
    cx.beginPath(); cx.moveTo(R, R); cx.arc(R, R, R, a0, a0 + seg); cx.closePath();
    cx.fillStyle = g; cx.fill();
    cx.strokeStyle = 'rgba(255,255,255,.85)'; cx.lineWidth = 4; cx.stroke();
    cx.save(); cx.translate(R, R); cx.rotate(a0 + seg / 2); cx.fillStyle = INK[p.id] || '#fff'; cx.textAlign = 'right';
    const L = {intl:['FREE','Intl Trip','1 of 4 members'], dom:['FREE','Domestic Trip','1 of 4 members'], din:['FREE','Couple Buffet','Dinner'],
               cash:['₹151','Cash Prize'], i5:['5% OFF','International'], d5:['5% OFF','Domestic']}[p.id];
    const X = R - 70, maxW = R - 70 - 95;          // keep clear of the pointer and the hub
    const rows = (p.lucky ? [['LUCKY DRAW', 19, 700, .85]] : []).concat(L.map((t, k) => [t, k === 0 ? 38 : (k === 2 && p.id !== 'din' ? 17 : 25), k === 0 ? 900 : (k === 2 && p.id !== 'din' ? 600 : 700), k === 2 && p.id !== 'din' ? .85 : 1]));
    const lh = r => r[1] * 1.12, total = rows.reduce((a, r) => a + lh(r), 0);
    let y = -total / 2;
    for (const r of rows){
      let fs = r[1]; do { cx.font = `${r[2]} ${fs}px Poppins, sans-serif`; fs-- } while (fs > 12 && cx.measureText(r[0]).width > maxW);
      y += lh(r); cx.globalAlpha = r[3]; cx.fillText(r[0], X, y - r[1] * .22); cx.globalAlpha = 1;
    }
    cx.restore();
  });
}
function shade(hex, pct){ const n = parseInt(hex.slice(1), 16), f = v => Math.min(255, Math.round(v + (255 - v) * pct / 100));
  return '#' + [n >> 16, (n >> 8) & 255, n & 255].map(f).map(v => v.toString(16).padStart(2, '0')).join('') }
// lights around the rim (they stay still while the wheel turns)
{ const rim = $('rim'); if (rim) rim.innerHTML = Array.from({length:18}, (_, i) => { const a = i / 18 * 2 * Math.PI; return `<span class="bulb" style="left:${50 + 46.5 * Math.cos(a)}%;top:${50 + 46.5 * Math.sin(a)}%"></span>` }).join('') }
paint(); document.fonts?.ready.then(paint);

/* ---------- customer flow ---------- */
let cur = {}, rot = 0, spinning = false;
const step = n => { ['s1','s2','s3','s4'].forEach((s, i) => $(s).classList.toggle('hide', i !== n - 1));
  const at = n <= 1 ? 1 : n === 2 ? 2 : 3;
  document.querySelectorAll('#steps li').forEach(li => { const k = +li.dataset.s; li.className = k < at || n === 4 ? 'done' : k === at ? 'on' : '' });
  if (n === 2 && innerHeight < 700) setTimeout(() => $('s2').scrollIntoView({behavior:'smooth', block:'start'}), 60); else scrollTo({top:0, behavior:'smooth'}) };
const ten = v => /^[6-9]\d{9}$/.test(String(v).trim());
function resume(){
  const m = ls.get(DEV);
  if (!m){ step(1); return }
  cur = {name:m.name, mobile:m.mobile, eid:m.eid, prize:PRIZES.find(p => p.id === m.id) || PRIZES[5]};
  if (m.code) showVoucher(m.code); else result();
}
$('s1').addEventListener('submit', e => { e.preventDefault();
  const n = $('nm').value.trim(), m = $('mb').value.trim();
  if (n.length < 2) return $('e1').textContent = 'Please enter your name.';
  if (!ten(m)) return $('e1').textContent = 'Please enter a valid 10-digit mobile number.';
  $('e1').textContent = '';
  // every entry counts as a lead: save name + mobile straight away (in the background)
  let eid = ls.get(EID); if (!eid || eid.mobile !== m){ eid = {id:Date.now().toString(36) + Math.random().toString(36).slice(2, 8), mobile:m}; ls.set(EID, eid) }
  cur = {name:n, mobile:m, eid:eid.id};
  saveLeadSafe({eid:eid.id, stage:'1 Entered', name:n, mobile:m, prize:'', t:new Date().toLocaleString('en-IN')});
  $('hi').textContent = 'Good luck, ' + n.split(' ')[0] + '!'; step(2) });

$('spinBtn').onclick = async () => {
  if (spinning || ls.get(DEV)) return; spinning = true; $('spinBtn').disabled = true; $('spinBtn').textContent = 'Spinning…'; $('e2').textContent = '';
  // start the wheel moving at once so the customer never waits on a frozen screen
  cv.style.transition = 'transform 30s linear'; rot += 3600; cv.style.transform = `rotate(${rot}deg)`;
  let id, offline = false;
  try { if (!B) await withTimeout(ready, 15000); if (!B) throw new Error('no backend'); id = await withTimeout(B.spin(W), 12000) }
  catch (e) { offline = true; id = Math.random() < .5 ? 'i5' : 'd5' } // never stuck: safe prize if the network fails
  const idx = PRIZES.findIndex(p => p.id === id);
  cur.prize = PRIZES[idx]; cur.offline = offline;
  ls.set(DEV, {name:cur.name, mobile:cur.mobile, id, eid:cur.eid});
  saveLeadSafe({eid:cur.eid, stage:'2 Spun', name:cur.name, mobile:cur.mobile, prize:cur.prize.name, offlineSpin:offline, t:new Date().toLocaleString('en-IN')});
  // settle on the right segment
  const now = getComputedStyle(cv).transform, mt = now && now !== 'none' ? now.match(/matrix\(([^,]+),([^,]+)/) : null;
  const curDeg = mt ? (Math.atan2(+mt[2], +mt[1]) * 180 / Math.PI + 360) % 360 : 0;
  cv.style.transition = 'none'; rot = curDeg; cv.style.transform = `rotate(${rot}deg)`; cv.offsetWidth;
  const jitter = (Math.random() - .5) * 60 * 0.7, target = 360 - idx * 60 + jitter;
  rot += 360 * 5 + ((target - (rot % 360)) % 360 + 360) % 360;
  cv.style.transition = ''; cv.style.transform = `rotate(${rot}deg)`;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  setTimeout(() => { spinning = false; $('spinBtn').disabled = false; $('spinBtn').textContent = 'Spin the wheel'; result(); if (!reduce) confetti() }, reduce ? 200 : 5400);
};
function confetti(){
  const cols = Object.values(COLOR);
  for (let i = 0; i < 70; i++){ const c = document.createElement('i'); c.className = 'confetti';
    c.style.cssText = `left:${Math.random() * 100}vw;background:${cols[i % cols.length]};animation-delay:${Math.random() * .6}s;animation-duration:${2 + Math.random() * 1.4}s;border-radius:${i % 3 ? '2px' : '50%'}`;
    document.body.appendChild(c); setTimeout(() => c.remove(), 4200) }
}
function result(){
  const p = cur.prize;
  $('winCard').className = 'win';
  $('winCard').style.background = `linear-gradient(135deg, ${COLOR[p.id]}, ${shade(COLOR[p.id], 25)})`;
  $('winCard').style.color = INK[p.id] || '#fff';
  $('winCard').innerHTML = `<span class="tag">${p.lucky ? 'LUCKY DRAW ENTRY' : 'YOU WON'}</span><h3>${esc(p.name.replace('Lucky Draw: ', ''))}</h3><div class="cond">${esc(p.cond)}</div><small>${p.lucky ? 'Fill the form below to confirm your lucky draw entry.' : 'Fill the form below to claim it.'}</small>`;
  $('terms').textContent = 'Terms: ' + p.terms + ' Discounts apply on already discounted itineraries. One spin per person. Following Orange Travel Solutions on Instagram is required to claim any prize. Winner must be reachable. Management decision is final.';
  if (!$('fn').value) $('fn').value = cur.name;
  if (!$('fm').value) $('fm').value = cur.mobile;
  if (!$('wa').value) $('wa').value = cur.mobile;
  step(3);
}
$('igBtn').addEventListener('click', () => { cur.igClicked = true });
function applyIg(){ $('igBtn').href = /^https:\/\//.test(IG.ig) ? IG.ig : 'https://www.instagram.com/'; $('igH').textContent = IG.igh || 'us' }

$('s3').addEventListener('submit', async e => { e.preventDefault();
  const g = i => $(i).value.trim(), err = t => $('e3').textContent = t;
  if (g('fn').length < 2) return err('Please enter your name.');
  if (!ten(g('fm')) || !ten(g('wa'))) return err('Please check the mobile and WhatsApp numbers (10 digits).');
  if (!g('co') || !g('de')) return err('Please enter your company and designation.');
  if (!g('ci') || !g('ds')) return err('Please enter your city and where you want to go.');
  if (g('rm') && !ten(g('rm'))) return err("Friend's mobile should be 10 digits.");
  if (!$('fol').checked) return err('Please follow us on Instagram to claim.');
  if (!$('cn').checked) return err('Please tick the consent box to claim.');
  err('');
  const p = cur.prize;
  const code = 'OTS-' + (p.lucky ? 'LD' : p.id === 'cash' ? 'CA' : 'DS') + '-' + Math.random().toString(36).slice(2, 6).toUpperCase();
  const lead = {eid:cur.eid || '', stage:'3 Claimed', name:g('fn'), mobile:g('fm'), whatsapp:g('wa'), email:g('em'), company:g('co'), designation:g('de'), city:g('ci'),
    tripType:$('tt').value, destination:g('ds'), when:$('wh').value, travellers:$('px').value, budget:$('bd').value,
    friend:g('rn'), friendMobile:g('rm'), prize:p.name, code, igClicked:!!cur.igClicked, offlineSpin:!!cur.offline,
    t:new Date().toLocaleString('en-IN')};
  $('claimBtn').disabled = true; $('claimBtn').textContent = 'Saving…';
  await saveLeadSafe(lead);           // if it fails it is kept on the phone and retried
  const m = ls.get(DEV) || {}; m.code = code; ls.set(DEV, m);
  $('claimBtn').disabled = false; $('claimBtn').textContent = 'Claim my prize';
  showVoucher(code);
});
function showVoucher(code){
  $('vcode').textContent = code; $('vprize').textContent = cur.prize.name;
  const p = cur.prize;
  $('s4msg').textContent = p.lucky ? 'Your lucky draw entry is confirmed. The winner will be announced by Orange Travel Solutions.'
    : p.id === 'cash' ? 'Collect your ₹151 at the counter now.' : 'Your 5% discount is saved against your number. Our team will WhatsApp you with packages.';
  if (p.id !== 'cash') $('s4msg').textContent += ' (' + p.cond + ')';
  step(4);
}


/* one row per customer: entry → spin → claim records are merged, latest stage wins */
const STATUS = {'1 Entered':'Entered, not spun','2 Spun':'Spun, not claimed','3 Claimed':'Claimed'};
function mergeLeads(all){
  const by = new Map();
  for (const l of all){
    const key = l.eid || ('code:' + (l.code || Math.random()));
    const stage = l.stage || '3 Claimed';
    const old = by.get(key);
    if (!old || stage > old.stage) by.set(key, {...(old || {}), ...l, stage, t: old ? old.t : l.t});
  }
  // a customer who re-entered without spinning: drop the bare "entered" rows if the same mobile went further
  const rows = [...by.values()], best = new Map();
  for (const r of rows){ const b = best.get(r.mobile); if (!b || r.stage > b) best.set(r.mobile, r.stage) }
  const seen = new Set();
  return rows.filter(r => {
    if (r.stage === '1 Entered'){ if (best.get(r.mobile) > '1 Entered' || seen.has(r.mobile)) return false; seen.add(r.mobile) }
    return true;
  }).map(r => ({...r, status: STATUS[r.stage] || 'Claimed'}))
    .sort((a, b) => String(b._ts || '').localeCompare(String(a._ts || '')));
}

/* ---------- admin ---------- */
let leads = [], counter = {n:0, counts:{}}, watching = false;
ready.then(() => { if (B) B.onAuth(email => { staff = email; $('who').textContent = email ? 'Staff · ' + email : 'Staff'; if (location.hash !== '#phone' && location.hash) route() }) });
$('gateForm').addEventListener('submit', async e => { e.preventDefault();
  $('eg').textContent = 'Logging in…';
  try { await ready; if (!B) throw new Error('Cannot reach the server. Check internet.'); await B.login($('aem').value.trim(), $('apw').value); $('apw').value = ''; $('eg').textContent = '' }
  catch (x) { $('eg').textContent = /network|reach/i.test(x.message) ? 'Cannot reach the server. Check internet.' : 'Wrong email or password.' } });
$('logout').onclick = async () => { await B?.logout(); location.hash = ''; };

function startAdmin(){
  renderAdmin();
  if (watching || !B) return; watching = true;
  B.watchCounter(c => { counter = c; renderAdmin() }, () => { $('live').textContent = '· not connected' });
  B.watchLeads(l => { leads = mergeLeads(l); renderAdmin() }, () => { $('live').textContent = '· not connected' });
  $('oddsBox').innerHTML = PRIZES.filter(p => p.id !== 'cash').map(p => `<div class="o"><label for="w_${p.id}">${esc(p.name)}</label><input id="w_${p.id}" type="number" min="0" step="0.5" value="${+W[p.id] || 0}"></div>`).join('');
  $('igUrl').value = IG.ig; $('igHandle').value = IG.igh; pct();
}
function renderAdmin(){
  const c = counter.counts || {}, n = counter.n || 0, ld = (c.intl || 0) + (c.dom || 0) + (c.din || 0), mx = Math.max(1, ...PRIZES.map(p => c[p.id] || 0));
  $('kSp').textContent = n; $('kCa').textContent = c.cash || 0; $('kLd').textContent = ld; $('kLe').textContent = leads.length;
  const st = k => leads.filter(l => l.status === k).length;
  $('kLe').nextElementSibling.textContent = `Leads: ${st('Claimed')} claimed · ${st('Spun, not claimed')} spun only · ${st('Entered, not spun')} entered only`;
  const th = document.querySelector('#leadRows')?.previousElementSibling; if (th) th.innerHTML = '<tr><th>Time</th><th>Name</th><th>Mobile</th><th>Status</th><th>Prize</th><th>Company</th><th>Designation</th><th>Destination</th><th>Code</th></tr>';
  $('bars').innerHTML = PRIZES.map(p => { const v = c[p.id] || 0; return `<div class="bar${p.id === 'cash' ? ' c' : ''}"><span>${esc(p.name.replace('Lucky Draw: ', '🎟 '))}</span><i style="width:${v / mx * 100}%"></i><em>${v}</em></div>` }).join('');
  $('cashRule').textContent = `Cash rule check: ${n} spins → ${Math.floor(n / 25)}–${Math.ceil(n / 25)} cash winners expected. Actual: ${c.cash || 0}.`;
  $('leadRows').innerHTML = leads.map(l => `<tr><td>${esc(l.t)}</td><td>${esc(l.name)}</td><td>${esc(l.mobile)}</td><td>${esc(l.status)}</td><td>${esc(l.prize)}</td><td>${esc(l.company)}</td><td>${esc(l.designation)}</td><td>${esc(l.destination)}</td><td>${esc(l.code)}</td></tr>`).join('') || '<tr><td colspan="9">No leads yet.</td></tr>';
}
function readW(){ const w = {}; PRIZES.forEach(p => { if (p.id !== 'cash'){ const el = $('w_' + p.id); w[p.id] = Math.max(0, +(el ? el.value : W[p.id]) || 0) } }); return w }
function pct(){
  const w = readW(), tot = Object.values(w).reduce((a, b) => a + b, 0) || 1, f = 24 / 25, lucky = (w.intl + w.dom + w.din) / tot * f * 100;
  $('oddsPct').textContent = `Real chance per spin → Lucky draw (all 3): ${lucky.toFixed(1)}% · ₹151 cash: 4% · 5% discounts: ${((w.i5 + w.d5) / tot * f * 100).toFixed(1)}%. For 500 walk-ins that's about ${Math.round(lucky * 5)} lucky draw entries.`;
}
$('oddsBox').addEventListener('input', pct);
$('saveSet').onclick = async () => {
  const v = {w:readW(), ig:$('igUrl').value.trim(), igh:$('igHandle').value.trim()};
  try { await withTimeout(B.saveSettings(v), 10000); W = {...DEF_W, ...v.w}; IG = {ig:v.ig, igh:v.igh}; applyIg(); $('setOut').textContent = 'Saved. New spins use these settings.' }
  catch (e) { $('setOut').textContent = 'Could not save. Check internet and try again.' } };
$('sim500').onclick = () => {
  let c = {n:0, slot:null, counts:{}}; const w = readW();
  for (let i = 0; i < 500; i++) c = decide(c, w).next;
  $('simOut').textContent = 'Test only, nothing saved. 500 spins → ' + PRIZES.map(p => `${p.short}: ${c.counts[p.id] || 0}`).join(' · ');
};
$('unlockDev').onclick = () => { ls.del(DEV); $('s1').reset(); $('s3').reset(); $('simOut').textContent = 'This phone can spin once more (the spin still counts in the total).' };
$('reset').onclick = async () => {
  const b = $('reset');
  if (!b.dataset.ok){ b.dataset.ok = 1; b.textContent = 'Tap again: resets the spin count to 0'; return }
  delete b.dataset.ok; b.textContent = 'Reset spin counter';
  try { await B.resetCounter(); $('simOut').textContent = 'Spin counter reset to 0. Leads are kept.' } catch (e) { $('simOut').textContent = 'Could not reset.' } };

/* exports */
const COLS = [['t','Time'],['status','Status'],['name','Name'],['mobile','Mobile'],['whatsapp','WhatsApp'],['email','Email'],['company','Company'],['designation','Designation'],['city','City'],
  ['tripType','Trip type'],['destination','Destination'],['when','When'],['travellers','Travellers'],['budget','Budget'],['friend','Referred friend'],['friendMobile','Friend mobile'],
  ['prize','Prize'],['code','Voucher code'],['igClicked','Opened Instagram']];
const rows = () => leads.map(l => Object.fromEntries(COLS.map(([k, h]) => [h, k === 'igClicked' ? (l[k] ? 'Yes' : 'No') : (l[k] ?? '')])));
const fname = ext => 'OTS-leads-' + new Date().toLocaleDateString('en-CA') + '.' + ext;
function download(name, blob){ const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove() }, 1000) }
$('dlCsv').onclick = () => {
  if (!leads.length) return $('dlMsg').textContent = 'No leads yet.';
  const q = v => '"' + String(v ?? '').replace(/"/g, '""') + '"';
  const csv = [COLS.map(c => q(c[1])).join(','), ...rows().map(r => COLS.map(c => q(r[c[1]])).join(','))].join('\r\n');
  download(fname('csv'), new Blob(['\ufeff' + csv], {type:'text/csv'})); $('dlMsg').textContent = `CSV downloaded: ${leads.length} leads.`;
};
let xp = null;
const loadX = () => xp || (xp = new Promise(ok => { const s = document.createElement('script'); s.src = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js'; s.onload = ok; s.onerror = () => { xp = null; ok() }; document.head.appendChild(s) }));
$('dlXlsx').onclick = async () => {
  if (!leads.length) return $('dlMsg').textContent = 'No leads yet.';
  if (!window.XLSX){ $('dlMsg').textContent = 'Preparing Excel…'; await loadX() }
  if (!window.XLSX) return $('dlMsg').textContent = 'Excel export could not load. Use Export CSV.';
  const ws = XLSX.utils.json_to_sheet(rows(), {header:COLS.map(c => c[1])}); ws['!cols'] = COLS.map(() => ({wch:18}));
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'Leads');
  XLSX.writeFile(wb, fname('xlsx')); $('dlMsg').textContent = `Excel downloaded: ${leads.length} leads.`;
};

route();
