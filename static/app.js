{
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const NS = 'http://www.w3.org/2000/svg';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
const params = new URLSearchParams(location.search);
const state = { health: null, moments: [], voice: true, yuzus: 0, audio: null, replay: null, queue: [], feeding: false };
const MAX_YUZUS = 40;

async function api(path, opts = {}) {
  const res = await fetch(path, opts);
  if (!res.ok) {
    let msg = `${res.status} ${res.statusText}`;
    try { const j = await res.json(); if (j.detail) msg = typeof j.detail === 'string' ? j.detail : JSON.stringify(j.detail); } catch {}
    throw new Error(msg);
  }
  return res.status === 204 ? null : res.json();
}
const post = (path, body) => api(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

const pad = n => String(n).padStart(2, '0');
const localIso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
const hhmm = ts => {
  if (!ts) return '';
  const [h, m] = ts.slice(11, 16).split(':').map(Number);
  return `${(h % 12) || 12}:${pad(m)} ${h < 12 ? 'am' : 'pm'}`;
};
// SQL results return timestamps as ISO strings ("2026-12-05T13:30:00.000Z"). They are already the
// person's wall-clock time, so show "Dec 5, 1:30 pm" from the digits, with no time-zone conversion.
const ISO_TS = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?Z?$/;
const cell = v => {
  const s = v == null ? '' : String(v);
  if (!ISO_TS.test(s)) return s;
  const day = new Date(`${s.slice(0, 10)}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  return `${day}, ${hhmm(s)}`;
};
const dayLabel = ts => new Date(`${ts.slice(0, 10)}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });

/* ---------- Capy ---------- */
function mood(m) {
  const c = $('#capy');
  c.classList.remove('happy', 'think');
  if (m) { void c.getBoundingClientRect(); c.classList.add(m); }
}
function say(text, { speak = true } = {}) {
  $('#bubble').textContent = text;
  if (speak && state.voice) speakOut(text);
}
async function speakOut(text) {
  try { state.audio?.pause(); window.speechSynthesis?.cancel(); } catch {}
  try {
    const res = await fetch('/api/tts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }) });
    if (res.status === 200) {
      const a = new Audio(URL.createObjectURL(await res.blob()));
      state.audio = a;
      await a.play();
      return;
    }
  } catch {}
  if ('speechSynthesis' in window) {
    const u = new SpeechSynthesisUtterance(text);
    u.rate = 0.95; u.pitch = 1.2;
    speechSynthesis.speak(u);
  }
}

/* ---------- yuzus floating in the onsen ---------- */
function spot(i) {
  let s = ((i + 7) * 7919) % 2147483647;
  const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let k = 0; k < 80; k++) {
    const x = 70 + r() * 500, y = 268 + r() * 100;
    const inPool = ((x - 320) / 265) ** 2 + ((y - 308) / 66) ** 2 < 0.85;
    const onCapy = x > 158 && x < 500 && y < 298;
    const onRock = (x < 112 && y > 318) || (x > 530 && y > 320);
    if (inPool && !onCapy && !onRock) return [x, y];
  }
  return [320, 340];
}
function addYuzu(i, animate) {
  const [x, y] = spot(i);
  const u = document.createElementNS(NS, 'use');
  u.setAttribute('href', '#yz');
  u.setAttribute('width', '34');
  u.setAttribute('height', '37.4');
  u.setAttribute('x', (x - 17).toFixed(1));
  u.setAttribute('y', (y - 20.4).toFixed(1));
  u.dataset.y = y;
  u.classList.add('yuzu');
  if (animate) u.classList.add('new'); else u.style.animationDelay = `${-(i % 7) * 0.5}s`;
  const g = $('#yuzus');
  g.insertBefore(u, [...g.children].find(c => +c.dataset.y > y) || null);
  if (animate) setTimeout(() => splash(x, y + 12), 700);
}
function splash(x, y) {
  const e = document.createElementNS(NS, 'ellipse');
  for (const [k, v] of Object.entries({ cx: x, cy: y, rx: 22, ry: 6, fill: 'none', stroke: '#fff', 'stroke-width': 3 })) e.setAttribute(k, v);
  e.classList.add('splash');
  $('#splashes').appendChild(e);
  setTimeout(() => e.remove(), 1000);
}
function setTally(n) { state.yuzus = n; $('#yuzuToday').textContent = n; $('#yuzuWord').textContent = n === 1 ? 'yuzu' : 'yuzus'; }
function renderYuzus(n) {
  $('#yuzus').innerHTML = '';
  for (let i = 0; i < Math.min(n, MAX_YUZUS); i++) addYuzu(i, false);
  setTally(n);
}
function gainYuzu() {
  const i = state.yuzus;
  setTally(i + 1);
  if (i < MAX_YUZUS) addYuzu(i, true);
  mood('happy');
}
function syncStats(s) {
  if (s && typeof s.yuzus_today === 'number' && s.yuzus_today > state.yuzus) {
    for (let i = state.yuzus; i < Math.min(s.yuzus_today, MAX_YUZUS); i++) addYuzu(i, false);
    setTally(s.yuzus_today);
  }
}

/* ---------- tabs ---------- */
function showTab(name) {
  $$('.tabs [role=tab]').forEach(b => b.setAttribute('aria-selected', String(b.dataset.tab === name)));
  $$('.tab').forEach(t => { t.hidden = t.id !== `tab-${name}`; });
  try { localStorage.setItem('datacapy-tab', name); } catch {}
  if (name === 'memories') renderMemories();
}

/* ---------- memories ---------- */
async function loadMoments() {
  const r = await api('/api/moments');
  state.moments = r.moments;
  updateCount();
  renderMemories();
}
function updateCount() { $('#memCount').textContent = state.moments.length; }
function renderMemories() {
  const list = $('#memList');
  const ms = [...state.moments].sort((a, b) => b.happened_at.localeCompare(a.happened_at));
  if (!ms.length) { list.innerHTML = '<p class="empty-note">No memories yet. Feed Capy a few photos from today.</p>'; return; }
  let html = '', day = '';
  for (const m of ms) {
    const d = m.happened_at.slice(0, 10);
    if (d !== day) { day = d; html += `<h3 class="day">${esc(dayLabel(m.happened_at))}</h3>`; }
    const chips = [m.people, m.place].filter(Boolean).map(c => `<span>${esc(c)}</span>`).join('');
    html += `<article class="mem">
      ${m.photo_url ? `<img loading="lazy" src="${esc(m.photo_url)}" alt="">` : `<div class="note-thumb">${esc(m.note || m.caption)}</div>`}
      <div class="body"><time>${esc(hhmm(m.happened_at))}</time>${esc(m.caption)}${chips ? `<div class="chips">${chips}</div>` : ''}</div>
      <button class="ghost del" type="button" data-del="${esc(m.id)}">Forget</button>
    </article>`;
  }
  list.innerHTML = html;
}
$('#memList').addEventListener('click', async e => {
  const b = e.target.closest('[data-del]');
  if (!b) return;
  if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = 'Forget it?'; return; }
  b.disabled = true;
  try {
    await api(`/api/moments/${encodeURIComponent(b.dataset.del)}`, { method: 'DELETE' });
    state.moments = state.moments.filter(m => m.id !== b.dataset.del);
    updateCount();
    renderMemories();
  } catch (err) {
    b.disabled = false;
    say(`Capy couldn't forget that one: ${err.message}`, { speak: false });
  }
});

/* ---------- voice input ---------- */
const MIC_SVG = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="M12 15a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.92V21h2v-2.08A7 7 0 0 0 19 12z"/></svg>';
function micButton(input, onDone) {
  if (!SR) return null;
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'ghost mic';
  b.innerHTML = MIC_SVG;
  b.setAttribute('aria-label', 'Answer by voice');
  b.onclick = () => {
    const rec = new SR();
    rec.lang = 'en-US';
    rec.interimResults = false;
    b.classList.add('on');
    rec.onresult = e => { input.value = e.results[0][0].transcript; onDone?.(); };
    rec.onend = () => b.classList.remove('on');
    rec.onerror = () => b.classList.remove('on');
    try { rec.start(); } catch { b.classList.remove('on'); }
  };
  return b;
}

/* ---------- one recall: try first, then hints, then the answer ---------- */
function recallCard(el, item, { startHints = 0, label = '', mode = 'replay', onDone }) {
  let shown = Math.min(startHints, item.hints.length), finished = false, lastAttempt = '';
  el.innerHTML = `<div class="card">
    <div class="cue">${esc(label)}</div>
    <h3 class="q">${esc(item.question)}</h3>
    <ol class="hints"></ol>
    <form class="row answer">
      <input type="text" autocomplete="off" placeholder="Type or say what you remember" aria-label="Your answer">
      <button class="primary" type="submit">Check</button>
    </form>
    <div class="row actions"><button type="button" class="ghost hint-btn"></button><button type="button" class="ghost reveal-btn">Show me</button></div>
    <div class="result" hidden></div>
  </div>`;
  const form = $('form', el), input = $('input', el), hintsEl = $('.hints', el), hintBtn = $('.hint-btn', el), result = $('.result', el);
  const mic = micButton(input, () => form.requestSubmit());
  if (mic) form.insertBefore(mic, form.lastElementChild);
  const drawHints = () => {
    hintsEl.innerHTML = item.hints.slice(0, shown).map((h, i) => `<li><b>Hint ${i + 1}</b>${esc(h)}</li>`).join('');
    const left = item.hints.length - shown;
    hintBtn.textContent = left ? `Hint (${left} left)` : 'No hints left';
    hintBtn.disabled = !left;
  };
  const finish = (correct, line) => {
    if (finished) return;
    finished = true;
    form.hidden = true;
    $('.actions', el).hidden = true;
    result.hidden = false;
    result.className = `result ${correct ? 'good' : 'miss'}`;
    result.innerHTML = `<strong>${correct ? 'You remembered!' : 'Here it is:'}</strong> ${esc(item.answer)}
      ${item.photo_url ? `<img src="${esc(item.photo_url)}" alt="The moment you were remembering">` : ''}
      <div class="row end"><button type="button" class="primary next-btn">${mode === 'replay' ? 'Next' : 'Ask another'}</button></div>`;
    $('.next-btn', result).onclick = () => onDone?.(correct);
    if (correct) gainYuzu(); else mood();
    say(line || (correct ? 'Plop! A yuzu for you.' : 'Now you have seen it again. It will stick better next time.'));
    post('/api/recall', { moment_id: item.moment_id || '', question: item.question, answer: item.answer, attempt: lastAttempt, hints_used: shown, correct, mode })
      .then(syncStats).catch(() => {});
  };
  hintBtn.onclick = () => {
    if (shown >= item.hints.length) return;
    shown++;
    drawHints();
    mood('think');
    say(item.hints[shown - 1]);
  };
  $('.reveal-btn', el).onclick = () => finish(false);
  form.onsubmit = async e => {
    e.preventDefault();
    const attempt = input.value.trim();
    if (!attempt || finished) return;
    lastAttempt = attempt;
    const btn = $('button[type=submit]', form);
    btn.disabled = true;
    mood('think');
    try {
      const g = await post('/api/check', { question: item.question, answer: item.answer, attempt });
      if (g.verdict === 'correct') { finish(true, g.capy_line); return; }
      mood();
      say(g.capy_line || (g.verdict === 'close' ? 'So close. Keep going.' : 'Hmm, not quite.'));
      if (g.verdict === 'wrong' && shown < item.hints.length) { shown++; drawHints(); }
      input.select();
    } catch (err) {
      say(`Capy dozed off: ${err.message}`, { speak: false });
    } finally {
      btn.disabled = false;
    }
  };
  drawHints();
  input.focus();
}

/* ---------- evening replay ---------- */
async function startReplay() {
  const btn = $('#replayGo');
  btn.disabled = true;
  mood('think');
  say('Let me look back through your day…', { speak: false });
  try {
    const r = await post('/api/replay', { count: Number($('#replayCount').value) });
    if (!r.questions?.length) { mood(); say(r.capy_line || 'Feed me some photos first.'); showTab('feed'); return; }
    state.replay = { qs: r.questions, i: 0, got: 0 };
    $('#replayStart').hidden = true;
    $('#replayCard').hidden = false;
    nextQuestion();
  } catch (err) {
    mood();
    say(`Capy dozed off: ${err.message}`, { speak: false });
  } finally {
    btn.disabled = false;
  }
}
function nextQuestion() {
  const r = state.replay, card = $('#replayCard');
  if (r.i >= r.qs.length) {
    const n = r.qs.length;
    card.innerHTML = `<div class="card"><h3 class="q">You recalled ${r.got} of ${n}.</h3>
      <p>${r.got ? `${r.got} new ${r.got === 1 ? 'yuzu is' : 'yuzus are'} soaking with Capy.` : 'Capy will ask again tomorrow. A second try makes memories stronger.'}</p>
      <div class="row"><button class="primary" type="button" id="againBtn">Replay again</button></div></div>`;
    $('#againBtn').onclick = () => { card.hidden = true; $('#replayStart').hidden = false; };
    say(r.got === n ? 'Every single one. Capy is so proud.' : `You remembered ${r.got} of ${n}. A good soak.`);
    return;
  }
  const q = r.qs[r.i];
  mood();
  say(`${q.capy_line ? `${q.capy_line} ` : ''}${q.question}`);
  recallCard(card, q, {
    label: `${hhmm(q.happened_at)} · Question ${r.i + 1} of ${r.qs.length}`,
    mode: 'replay',
    onDone: ok => { if (ok) r.got++; r.i++; nextQuestion(); },
  });
}

/* ---------- ask Capy: Genie looks it up, Capy turns it into hints ---------- */
function showGenie(g) {
  const box = $('#genieBox');
  if (!g || (!g.sql && !g.text)) { box.hidden = true; return; }
  box.hidden = false;
  $('#genieText').innerHTML = esc(g.text || g.description || '').replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
  $('#genieSql').textContent = g.sql || '';
  $('#genieSql').hidden = !g.sql;
  const cols = g.columns || [], rows = g.rows || [];
  $('#genieRows').innerHTML = rows.length
    ? `<div class="table-wrap"><table><thead><tr>${cols.map(c => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${rows.slice(0, 8).map(row => `<tr>${row.map(v => `<td>${esc(cell(v))}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`
    : '';
}
async function askCapy(e) {
  e.preventDefault();
  const q = $('#askInput').value.trim();
  if (!q) return;
  const card = $('#askCard'), btn = $('#askForm button[type=submit]');
  btn.disabled = true;
  mood('think');
  showGenie(null);
  let genie = null;
  try {
    if (state.health?.genie) {
      say('Sniffing through your memories…', { speak: false });
      card.innerHTML = '<p class="loading">Genie is writing SQL over your memories…</p>';
      try { genie = await post('/api/genie', { question: q }); showGenie(genie); } catch {}
    }
    card.innerHTML = '<p class="loading">Capy is thinking of hints…</p>';
    const r = await post('/api/ask', { question: q, genie });
    if (!r.found) { card.innerHTML = ''; mood(); say(r.capy_line || "I can't find that one in my onsen."); return; }
    mood();
    say(r.capy_line || 'I know this one. Try to remember first.');
    recallCard(card, { ...r, question: q }, {
      startHints: 1,
      mode: 'ask',
      label: r.happened_at ? `From ${hhmm(r.happened_at)}` : 'Ask Capy',
      onDone: () => { card.innerHTML = ''; showGenie(null); $('#askInput').value = ''; $('#askInput').focus(); },
    });
  } catch (err) {
    card.innerHTML = '';
    mood();
    say(`Capy dozed off: ${err.message}`, { speak: false });
  } finally {
    btn.disabled = false;
  }
}

/* ---------- feeding Capy photos ---------- */
async function exifDate(file) {
  try {
    const v = new DataView(await file.slice(0, 256 * 1024).arrayBuffer());
    if (v.getUint16(0) !== 0xFFD8) return null;
    let off = 2;
    while (off + 10 < v.byteLength) {
      const marker = v.getUint16(off), size = v.getUint16(off + 2);
      if (marker === 0xFFE1 && v.getUint32(off + 4) === 0x45786966) {
        const tiff = off + 10, le = v.getUint16(tiff) === 0x4949;
        const u16 = o => v.getUint16(o, le), u32 = o => v.getUint32(o, le);
        const ifd = at => { const tags = {}, n = u16(tiff + at); for (let i = 0; i < n; i++) { const e = tiff + at + 2 + i * 12; tags[u16(e)] = e; } return tags; };
        const str = e => { const n = u32(e + 4), at = n > 4 ? tiff + u32(e + 8) : e + 8; let s = ''; for (let i = 0; i < n - 1; i++) s += String.fromCharCode(v.getUint8(at + i)); return s; };
        const ifd0 = ifd(u32(tiff + 4));
        let dt = null;
        if (ifd0[0x8769]) { const ex = ifd(u32(ifd0[0x8769] + 8)); if (ex[0x9003]) dt = str(ex[0x9003]); }
        if (!dt && ifd0[0x0132]) dt = str(ifd0[0x0132]);
        const m = dt && dt.match(/(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2})/);
        return m ? `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}` : null;
      }
      if ((marker & 0xFF00) !== 0xFF00) break;
      off += 2 + size;
    }
  } catch {}
  return null;
}
async function shrink(file, max = 1280) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((ok, fail) => { const i = new Image(); i.onload = () => ok(i); i.onerror = fail; i.src = url; });
    const s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * s);
    c.height = Math.round(img.naturalHeight * s);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return await new Promise(ok => c.toBlob(b => ok(b || file), 'image/jpeg', 0.85));
  } catch {
    return file;
  } finally {
    URL.revokeObjectURL(url);
  }
}
function drawQueue() {
  const q = state.queue;
  $('#queue').innerHTML = q.map((it, i) => `<li>
    <img src="${esc(it.url)}" alt="">
    <div class="fields">
      <div class="row"><input type="datetime-local" data-i="${i}" data-k="when" value="${esc(it.when)}" aria-label="When this happened"><span class="status">${esc(it.status)}</span></div>
      <input type="text" data-i="${i}" data-k="note" value="${esc(it.note)}" placeholder="Note: who was there, what was said" aria-label="Note">
    </div></li>`).join('');
  const todo = q.filter(it => it.status !== 'Done').length;
  $('#feedGo').disabled = !todo || state.feeding;
  $('#feedGo').textContent = todo ? `Feed Capy ${todo} photo${todo === 1 ? '' : 's'}` : 'Feed Capy';
}
$('#photoInput').addEventListener('change', async e => {
  for (const f of e.target.files) {
    const when = (await exifDate(f)) || localIso(new Date(f.lastModified || Date.now()));
    state.queue.push({ file: f, url: URL.createObjectURL(f), when, note: '', status: 'Ready' });
  }
  e.target.value = '';
  drawQueue();
});
$('#queue').addEventListener('input', e => {
  const i = e.target.dataset.i;
  if (i !== undefined) state.queue[i][e.target.dataset.k] = e.target.value;
});
$('#feedGo').addEventListener('click', async () => {
  const todo = state.queue.filter(it => it.status !== 'Done');
  if (!todo.length) return;
  state.feeding = true;
  mood('think');
  let ok = 0;
  for (const it of todo) {
    it.status = 'Capy is looking…';
    drawQueue();
    try {
      const fd = new FormData();
      fd.append('photo', await shrink(it.file), 'photo.jpg');
      fd.append('note', it.note || '');
      fd.append('happened_at', it.when || '');
      const r = await api('/api/moments', { method: 'POST', body: fd });
      state.moments.push(r.moment);
      ok++;
      it.status = 'Done';
      say(r.warning || r.moment.caption, { speak: false });
    } catch (err) {
      it.status = `Failed: ${err.message.slice(0, 80)}`;
    }
    drawQueue();
  }
  state.feeding = false;
  updateCount();
  mood(ok ? 'happy' : '');
  say(ok ? `Mmm, ${ok} new ${ok === 1 ? 'memory' : 'memories'}. Warm and safe in my onsen.` : 'Hmm, Capy could not read those.');
  setTimeout(() => {
    state.queue = state.queue.filter(it => { if (it.status === 'Done') { URL.revokeObjectURL(it.url); return false; } return true; });
    drawQueue();
  }, 2500);
});
$('#noteGo').addEventListener('click', async () => {
  const text = $('#noteText').value.trim();
  if (!text) return;
  const b = $('#noteGo');
  b.disabled = true;
  mood('think');
  try {
    const fd = new FormData();
    fd.append('note', text);
    fd.append('happened_at', $('#noteTime').value || localIso(new Date()));
    const r = await api('/api/moments', { method: 'POST', body: fd });
    state.moments.push(r.moment);
    updateCount();
    $('#noteText').value = '';
    mood('happy');
    say("Got it. I'll keep it warm until you need a hint.");
  } catch (err) {
    mood();
    say(`Capy dozed off: ${err.message}`, { speak: false });
  } finally {
    b.disabled = false;
  }
});

/* ---------- start ---------- */
async function loadHealth() {
  try {
    const h = await api('/api/health');
    state.health = h;
    const bits = [h.store === 'delta' ? `Memories in Delta: <b>${esc(h.table)}</b>`
      : h.offline ? '<b>Demo mode</b>: rule-based Capy (no AI models), memories saved on this computer'
      : 'Memories saved on this computer'];
    const model = h.model_status?.vision || h.models?.vision?.[0];
    if (h.databricks && model) bits.push(`Vision model: <b>${esc(model)}</b>`);
    if (h.genie) bits.push('Genie space: <b>Capy</b>');
    if (h.tracing) bits.push('MLflow tracing on');
    if (h.errors?.length) bits.push(`Problem: ${esc(h.errors.join('; '))}`);
    $('#powered').innerHTML = bits.join(' · ');
  } catch (err) {
    $('#powered').textContent = `Can't reach the DataCapy server: ${err.message}`;
  }
}
$$('.tabs [role=tab]').forEach(b => b.addEventListener('click', () => showTab(b.dataset.tab)));
$('#replayGo').addEventListener('click', startReplay);
$('#askForm').addEventListener('submit', askCapy);
{
  const m = micButton($('#askInput'), () => $('#askForm').requestSubmit());
  if (m) $('.mic-slot').replaceWith(m); else $('.mic-slot').remove();
}
function setVoice(on) {
  state.voice = on;
  $('#voiceBtn').setAttribute('aria-pressed', String(on));
  $('#voiceBtn').textContent = on ? 'Voice on' : 'Voice off';
  if (!on) { try { state.audio?.pause(); window.speechSynthesis?.cancel(); } catch {} }
}
$('#voiceBtn').addEventListener('click', () => {
  setVoice(!state.voice);
  try { localStorage.setItem('datacapy-voice', state.voice ? '1' : '0'); } catch {}
});
(async () => {
  let voice = true, tab = 'replay';
  try { voice = localStorage.getItem('datacapy-voice') !== '0'; tab = localStorage.getItem('datacapy-tab') || 'replay'; } catch {}
  setVoice(params.get('voice') === '0' ? false : voice);
  showTab(params.get('tab') || tab);
  $('#noteTime').value = localIso(new Date());
  say("Hi, I'm Capy. Feed me photos from your day, and tonight I'll help you remember them.", { speak: false });
  await loadHealth();
  try { await loadMoments(); } catch (err) { say(`Capy can't find its memories: ${err.message}`, { speak: false }); }
  try { renderYuzus((await api('/api/stats')).yuzus_today || 0); } catch {}
  if (state.moments.length) say(`I'm holding ${state.moments.length} memories from your day. Ready for a replay?`, { speak: false });
})();
}
