// Records the DataCapy demo video: title cards plus a walk through the running app, timed to the
// narration clips from tts.js, then cuts and joins everything with ffmpeg into video/out/datacapy-demo.mp4.
//
//   node video/record.js              record + assemble (server at DATACAPY_URL, default http://localhost:8020)
//   node video/record.js --assemble   only re-run the ffmpeg step from the last recording
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { chromium } = require('playwright');

const ROOT = __dirname, REPO = path.join(ROOT, '..'), BUILD = path.join(ROOT, 'build');
const BASE = process.env.DATACAPY_URL || 'http://localhost:8000';
const OUT = path.join(ROOT, 'out', 'datacapy-demo.mp4');
const W = 1920, H = 1080, ZOOM = 1.5, GAP = 0.45, FF = 3, TZ = process.env.DATACAPY_TZ || 'America/Los_Angeles';
const TODAY = new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());  // YYYY-MM-DD
const nar = JSON.parse(fs.readFileSync(path.join(ROOT, 'narration.json'), 'utf8'));
const dur = JSON.parse(fs.readFileSync(path.join(BUILD, 'audio', 'durations.json'), 'utf8'));
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* ---------- pieces of the app reused on the cards ---------- */
const indexHtml = fs.readFileSync(path.join(REPO, 'static', 'index.html'), 'utf8');
const SCENE = indexHtml.match(/<svg id="scene"[\s\S]*?<\/svg>/)[0];
const APP_CSS = fs.readFileSync(path.join(REPO, 'static', 'style.css'), 'utf8');
const SPOT = `function spot(i){let s=((i+7)*7919)%2147483647;const r=()=>(s=(s*16807)%2147483647)/2147483647;
  for(let k=0;k<80;k++){const x=70+r()*500,y=268+r()*100;const inPool=((x-320)/265)**2+((y-308)/66)**2<0.85;
  const onCapy=x>158&&x<500&&y<298;const onRock=(x<112&&y>318)||(x>530&&y>320);if(inPool&&!onCapy&&!onRock)return[x,y];}return[320,340];}
  function yuzus(n){const g=document.querySelector('#yuzus');for(let i=0;i<n;i++){const[x,y]=spot(i);
  const u=document.createElementNS('http://www.w3.org/2000/svg','use');u.setAttribute('href','#yz');u.setAttribute('width','34');
  u.setAttribute('height','37.4');u.setAttribute('x',(x-17).toFixed(1));u.setAttribute('y',(y-20.4).toFixed(1));u.classList.add('yuzu');
  u.style.animationDelay=(-(i%7)*0.5)+'s';g.appendChild(u);}}
  function on(sel){document.querySelectorAll(sel).forEach(e=>e.classList.add('on'));}
  function bubble(t){const b=document.querySelector('.bubble');b.classList.remove('pop');void b.offsetWidth;b.textContent=t;b.classList.add('pop');}`;

const CARD_CSS = `
  html,body{margin:0;width:${W}px;height:${H}px;overflow:hidden;background:#fff7ec}
  .slide{position:relative;width:${W}px;height:${H}px;box-sizing:border-box;padding:120px 130px}
  .kicker{font:800 28px/1 Nunito,sans-serif;letter-spacing:.16em;color:#18837f;text-transform:uppercase}
  .big{font-family:Fredoka,sans-serif;font-weight:700;color:#2f2219;letter-spacing:-.01em}
  .fade{opacity:0;transform:translateY(18px);transition:opacity .8s ease,transform .8s ease}
  .fade.on{opacity:1;transform:none}
  .dim{opacity:.18;transition:opacity .8s ease}
  .dim.on{opacity:1}
  .scene-wrap{position:absolute}
  .scene-wrap svg{display:block;width:100%;height:auto;border-radius:36px}
  .scene-wrap .bubble{font-size:34px;padding:18px 26px;border-radius:26px;max-width:62%;left:5%;top:6%}
  .bubble.pop{animation:pop .45s cubic-bezier(.3,1.6,.6,1)}
  @keyframes pop{from{transform:scale(.85);opacity:.2}to{transform:none;opacity:1}}
  .rows{margin-top:70px;display:grid;gap:44px;max-width:1150px}
  .row2{display:grid;grid-template-columns:64px 1fr;gap:26px;align-items:start}
  .row2 svg{width:58px;height:64px;margin-top:2px}
  .row2 b{display:block;font:800 46px/1.2 Nunito,sans-serif;color:#2f2219}
  .row2 small{display:block;margin-top:8px;font:700 26px/1.3 Nunito,sans-serif;color:#76604e}
  .t1{font:700 50px Fredoka,sans-serif;fill:#2f2219}.t2{font:800 33px Nunito,sans-serif;fill:#2f2219}
  .t3{font:700 26px Nunito,sans-serif;fill:#76604e}.w{fill:#fff}
  .pill.glow rect{stroke:#f7c315;stroke-width:6;animation:glow 1.2s ease-in-out infinite alternate}
  @keyframes glow{from{stroke-opacity:.35}to{stroke-opacity:1}}`;

const page = (body, extraCss = '') => `<!DOCTYPE html><html><head><meta charset="utf-8">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Fredoka:wght@500;600;700&family=Nunito:wght@400;600;700;800&display=swap">
<style>${APP_CSS}</style><style>${CARD_CSS}${extraCss}</style></head><body>${body}<script>${SPOT}</script></body></html>`;
const yz = (w = 58) => `<svg viewBox="-20 -24 40 44" width="${w}" height="${w * 1.1}"><use href="#yz" x="-20" y="-24" width="40" height="44"/></svg>`;

const CARDS = {
  title: page(`<div class="slide">
    <div class="kicker">Memory and Senses track</div>
    <div style="display:flex;align-items:center;gap:20px;margin-top:40px">${yz(96)}<h1 class="big" style="font-size:128px;margin:0;line-height:1">DataCapy</h1></div>
    <p class="big" style="font-size:54px;font-weight:600;margin:46px 0 0;max-width:720px;line-height:1.2">Remember your day yourself.</p>
    <p style="font:700 40px/1.3 Nunito,sans-serif;color:#76604e;margin:18px 0 0;max-width:700px">Capy gives hints, not answers.</p>
    <div class="scene-wrap" style="right:70px;top:210px;width:930px">${SCENE}<p class="bubble">What did you have for lunch on Tuesday?</p></div>
  </div>`),
  problem: page(`<div class="slide">
    <div class="kicker fade" id="k">The problem</div>
    <h2 class="big fade" id="h" style="font-size:82px;line-height:1.1;margin:26px 0 0;max-width:1500px">We photograph everything,<br>and remember less of it.</h2>
    <div class="rows">
      <div class="row2 fade" id="r1">${yz()}<div><b>A photo can leave us with fewer details of the moment.</b><small>Photo-taking-impairment effect · Henkel, 2014, Psychological Science</small></div></div>
      <div class="row2 fade" id="r2">${yz()}<div><b>Search hands back the answer and skips the remembering.</b><small>Google effects on memory · Sparrow, Liu &amp; Wegner, 2011, Science</small></div></div>
      <div class="row2 fade" id="r3">${yz()}<div><b>Recalling it yourself is what makes a memory stick.</b><small>Testing effect · Roediger &amp; Karpicke, 2006, Psychological Science</small></div></div>
    </div>
    <div class="scene-wrap" style="right:70px;bottom:60px;width:560px">${SCENE}</div>
  </div>`),
  arch: page(`<div class="slide">
    <div class="kicker">Under the hood</div>
    <h2 class="big" style="font-size:76px;margin:20px 0 0">Built on Databricks</h2>
    <svg viewBox="0 0 ${W} ${H}" style="position:absolute;inset:0;width:${W}px;height:${H}px">
      <defs><marker id="ah" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10z" fill="#b9a084"/></marker></defs>
      <g>
        <rect x="130" y="480" width="400" height="240" rx="30" fill="#fff" stroke="#eedfcc" stroke-width="3"/>
        <text x="330" y="566" text-anchor="middle" class="t1">You</text>
        <text x="330" y="622" text-anchor="middle" class="t2">Feed · Replay · Ask</text>
        <text x="330" y="664" text-anchor="middle" class="t3">in the browser</text>
      </g>
      <path d="M534 600 H652" stroke="#b9a084" stroke-width="5" marker-start="url(#ah)" marker-end="url(#ah)"/>
      <g>
        <rect x="660" y="425" width="490" height="350" rx="34" fill="#18837f"/>
        <text x="905" y="525" text-anchor="middle" class="t1 w">DataCapy app</text>
        <text x="905" y="580" text-anchor="middle" class="t2 w" style="font-weight:700">FastAPI + the onsen UI</text>
        <g class="pill" id="pill"><rect x="725" y="630" width="360" height="76" rx="38" fill="#11625f"/>
        <text x="905" y="679" text-anchor="middle" class="t2 w" style="font-size:30px">on Databricks Apps</text></g>
      </g>
      ${[['Unity Catalog Volume', 'your photos, governed'], ['Foundation Model APIs', 'vision + text models: caption, quiz, grade'],
         ['Delta tables · SQL warehouse', 'moments and recalls'], ['Genie space “Capy”', 'plain-English questions, real SQL'],
         ['MLflow Tracing', 'every prompt and response']].map(([t, s], i) => {
        const y = 245 + i * 152;
        return `<g class="dim" id="b${i}"><path d="M1154 600 C1240 600 1220 ${y + 66} 1296 ${y + 66}" stroke="#b9a084" stroke-width="5" fill="none" marker-end="url(#ah)"/>
          <rect x="1305" y="${y}" width="500" height="132" rx="26" fill="#fff" stroke="#eedfcc" stroke-width="3"/>
          <rect x="1305" y="${y}" width="14" height="132" rx="7" fill="${['#f7c315', '#18837f', '#e0533d', '#7a5cc4', '#2f6fb3'][i]}"/>
          <text x="1345" y="${y + 58}" class="t2">${t}</text><text x="1345" y="${y + 100}" class="t3">${s}</text></g>`;
      }).join('')}
    </svg>
  </div>`),
  close: page(`<div class="slide" style="text-align:center;padding-top:70px">
    <div class="scene-wrap" style="left:460px;top:60px;width:1000px">${SCENE}</div>
    <div style="position:absolute;left:0;right:0;top:720px">
      <p class="big fade" id="c1" style="font-size:72px;margin:0">DataCapy doesn't remember for you.</p>
      <p class="big fade" id="c2" style="font-size:72px;margin:10px 0 0;color:#18837f">It helps you remember.</p>
      <p class="fade" id="c3" style="font:700 30px Nunito,sans-serif;color:#76604e;margin:34px 0 0">Built on Databricks · Unity Catalog · Delta Lake · Foundation Model APIs · Genie · MLflow · Apps</p>
    </div>
  </div>`),
};

/* ---------- a visible cursor (headless recordings have none) and the app's zoom ---------- */
function overlay(zoom) {
  const setup = () => {
    const st = document.createElement('style');
    st.textContent = `${zoom !== 1 ? `body{zoom:${zoom}}` : ''}
      #fake-cursor{position:fixed;left:0;top:0;pointer-events:none;z-index:2147483647;transform:translate(-200px,-200px)}
      #fake-cursor svg{display:block;width:40px;height:40px;filter:drop-shadow(0 2px 3px rgba(0,0,0,.35));transition:transform .12s;transform-origin:20% 10%}
      #fake-cursor.down svg{transform:scale(.8)}
      .click-ring{position:fixed;width:60px;height:60px;margin:-30px 0 0 -30px;border-radius:50%;border:5px solid #f7c315;pointer-events:none;z-index:2147483646;animation:clickring .6s ease-out forwards}
      @keyframes clickring{from{opacity:1;transform:scale(.3)}to{opacity:0;transform:scale(1.25)}}`;
    document.documentElement.appendChild(st);
    const c = document.createElement('div');
    c.id = 'fake-cursor';
    c.innerHTML = '<svg viewBox="0 0 24 24"><path d="M5 2.5v17.2l4.6-4.3 3.2 6.6 3-1.4-3.1-6.5h6.4z" fill="#2f2219" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>';
    document.documentElement.appendChild(c);
    addEventListener('mousemove', e => { c.style.transform = `translate(${e.clientX - 5}px,${e.clientY - 3}px)`; }, true);
    addEventListener('mousedown', e => {
      c.classList.add('down');
      const r = document.createElement('div');
      r.className = 'click-ring';
      r.style.left = `${e.clientX}px`; r.style.top = `${e.clientY}px`;
      document.documentElement.appendChild(r);
      setTimeout(() => r.remove(), 800);
    }, true);
    addEventListener('mouseup', () => c.classList.remove('down'), true);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', setup); else setup();
}

let mouse = [W * 0.6, H * 0.9];
async function glide(page, target, ms = 550) {
  let x, y;
  if (Array.isArray(target)) [x, y] = target;
  else {
    const loc = page.locator(target).first();
    let box = await loc.boundingBox();
    if (!box) throw new Error(`not visible: ${target}`);
    if (box.y < 0 || box.y + box.height > H - 8) {  // off screen: scroll it into view first, like a person would
      await loc.evaluate(el => el.scrollIntoView({ behavior: 'smooth', block: 'center' }));
      await sleep(750);
      box = await loc.boundingBox();
    }
    x = box.x + box.width / 2; y = box.y + box.height / 2;
  }
  const [x0, y0] = mouse, n = Math.max(10, Math.round(ms / 18));
  for (let i = 1; i <= n; i++) {
    const t = i / n, e = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
    await page.mouse.move(x0 + (x - x0) * e, y0 + (y - y0) * e);
    await sleep(ms / n * 0.55);
  }
  mouse = [x, y];
}
async function click(page, target, ms) {
  await glide(page, target, ms);
  await sleep(110);
  await page.mouse.down(); await sleep(80); await page.mouse.up();
}
const type = (page, text, delay = 50) => page.keyboard.type(text, { delay });
const smoothScroll = (page, top) => page.evaluate(t => window.scrollTo({ top: t, behavior: 'smooth' }), top);

/* ---------- one continuous recording per scene; segments are timed to their narration ---------- */
async function recordScene(browser, name, { url, html, zoom = 1, ready }, plan) {
  const dir = path.join(BUILD, 'raw', name);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, timezoneId: TZ, recordVideo: { dir, size: { width: W, height: H } } });
  await ctx.addInitScript(overlay, zoom);
  const pg = await ctx.newPage();
  const t0 = Date.now(), now = () => (Date.now() - t0) / 1000;
  if (url) await pg.goto(url); else await pg.setContent(html, { waitUntil: 'load' });
  await pg.evaluate(() => document.fonts.ready);
  if (ready) await ready(pg);
  mouse = [W * 0.6, H * 0.9];
  await pg.mouse.move(...mouse);
  await sleep(700);
  const log = [];
  for (const [id, actions, opts = {}] of plan) {
    const start = now(), lead = opts.lead || 0;
    const at = async s => { const w = (start + lead + s - now()) * 1000; if (w > 0) await sleep(w); };
    let arrived = null;
    pg.arrived = () => { arrived = now() - start; };  // a live model call just came back (see assemble)
    if (actions) await actions(pg, at);
    const w = (start + lead + dur[id] + GAP + (opts.tail || 0) - now()) * 1000;
    if (w > 0) await sleep(w);
    log.push({ id, scene: name, start, end: now(), lead, ...(arrived != null && { arrived }) });
    console.log(`  ${id.padEnd(8)} ${start.toFixed(2)} → ${now().toFixed(2)}  (speech ${dur[id].toFixed(2)})`);
  }
  await sleep(300);
  await ctx.close();
  const video = path.join(dir, fs.readdirSync(dir).find(f => f.endsWith('.webm')));
  return log.map(l => ({ ...l, video }));
}

const card = (name, plan) => [name, browser => recordScene(browser, name, { html: CARDS[name] }, plan)];

const SCENES = [
  card('title', [['hook', async (p, at) => {
    await at(2.7); await p.evaluate(() => bubble('Who did you meet last month?'));
    await at(5.6); await p.evaluate(() => bubble("Let's remember it together."));
  }, { lead: 0.8, tail: 0.3 }]]),
  card('problem', [
    ['prob1', async p => { await p.evaluate(() => { on('#k'); on('#h'); }); }, { lead: 0.2 }],
    ['prob2', async (p, at) => { await at(0.2); await p.evaluate(() => on('#r1')); }],
    ['prob3', async (p, at) => { await at(0.2); await p.evaluate(() => on('#r2')); await at(4.2); await p.evaluate(() => on('#r3')); }, { tail: 0.7 }],
  ]),
  ['app', browser => recordScene(browser, 'app', {
    url: `${BASE}/?voice=0&tab=replay`, zoom: ZOOM,
    ready: async p => {
      p.setDefaultTimeout(120000);
      await p.waitForFunction(() => !/Waking/.test(document.querySelector('#powered').textContent)
        && +document.querySelector('#memCount').textContent > 0 && /holding/.test(document.querySelector('#bubble').textContent));
    },
  }, [
    ['meet', async (p, at) => {
      await at(1.2); await glide(p, '#capy', 900);
      await at(10.2); await glide(p, '.tally', 900);
    }],
    ['feed1', async (p, at) => {
      await click(p, '[data-tab=feed]');
      await at(0.9); await glide(p, '.drop'); await p.setInputFiles('#photoInput', path.join(REPO, 'demo', 'sample_day', 'table14.jpg'));
      await p.locator('#queue input[data-k=when]').fill(`${TODAY}T16:05`);
      await at(1.8); await click(p, '#queue input[data-k=note]', 400); await type(p, 'Demo table: 14, by the window', 38);
    }],
    ['feed2', async (p, at) => {
      await click(p, '#feedGo', 400);
      await at(2.5); await glide(p, '#capy', 800);
      await p.waitForFunction(() => /Mmm|couldn't/.test(document.querySelector('#bubble').textContent));
      p.arrived();
      await sleep(1500); await click(p, '[data-tab=memories]');
      await sleep(1200); await glide(p, '.mem', 700);
      await sleep(1600); await smoothScroll(p, 330);
      await at(13.2); await glide(p, '#powered', 800);
      await at(15.6); await smoothScroll(p, 0);
    }],
    ['replay1', async (p, at) => {
      await click(p, '[data-tab=replay]');
      await at(2.4); await glide(p, '#replayCount'); await p.selectOption('#replayCount', '3');
      await at(3.6);
      const res = p.waitForResponse(r => r.url().endsWith('/api/replay'));
      await click(p, '#replayGo', 450);
      p.replay = (await (await res).json()).questions;
      await p.waitForSelector('#replayCard .hint-btn');
      p.arrived();
    }],
    ['replay2', async (p, at) => {
      await at(2.3); await click(p, '#replayCard .hint-btn');
      await at(6.4); await click(p, '#replayCard .hint-btn', 350);
      await at(9.0); await click(p, '#replayCard .hint-btn', 350);
    }],
    ['replay3', async (p, at) => {
      await click(p, '#replayCard input', 350); await type(p, p.replay[0].answer, 30);
      await p.keyboard.press('Enter');
      await p.waitForSelector('#replayCard .next-btn');
    }, { tail: 0.6 }],
    ['replay4', async (p, at) => {
      await click(p, '#replayCard .next-btn', 400); await smoothScroll(p, 0);
      await p.waitForSelector('#replayCard form:not([hidden]) input');
      const ans = p.replay[1].answer.replace(/[.!]+$/, ''), words = ans.split(/\s+/);
      await at(0.8); await click(p, '#replayCard input', 300);
      await type(p, words.length > 1 ? words[0] : `${ans.slice(0, 2)}…`, 60);
      await p.keyboard.press('Enter');
      await sleep(300);
      await p.waitForFunction(() => { const b = document.querySelector('#replayCard form button[type=submit]'); return !b || !b.disabled; });
      await sleep(900);
      if (await p.locator('#replayCard form:not([hidden]) input').count()) {
        await p.keyboard.press('Control+A'); await type(p, ans, 34); await p.keyboard.press('Enter');
      }
      await p.waitForSelector('#replayCard .next-btn');
    }, { tail: 0.8 }],
    ['replay5', async (p, at) => {
      await click(p, '#replayCard .next-btn', 400); await smoothScroll(p, 0);
      if (!p.replay[2]) return;  // the model wrote fewer questions: the summary is already showing
      await p.waitForSelector('#replayCard form:not([hidden]) input');
      await at(0.9); await click(p, '#replayCard input', 300); await type(p, p.replay[2].answer.replace(/[.!]+$/, ''), 34);
      await p.keyboard.press('Enter');
      await p.waitForSelector('#replayCard .next-btn');
      await sleep(1300); await click(p, '#replayCard .next-btn', 400); await smoothScroll(p, 0);
    }, { tail: 1.0 }],
    ['ask1', async (p, at) => {
      await click(p, '[data-tab=ask]');
      await at(1.6); await click(p, '#askInput', 400); await type(p, "What's my locker number again?", 32);
      p.ask = p.waitForResponse(r => r.url().endsWith('/api/ask'), { timeout: 180000 }).then(r => r.json());
      await p.keyboard.press('Enter');
    }],
    ['ask2', async (p, at) => {
      await at(1.0); await glide(p, '#capy', 900);
      p.askRes = await p.ask;
      await p.waitForSelector('#askCard .hint-btn', { timeout: 180000 });
      p.arrived();
      await sleep(600); await glide(p, '#askCard .hints', 700);
    }, { tail: 0.3 }],
    ['ask3', async (p, at) => {
      if (await p.locator('#askCard .hint-btn:not([disabled])').count()) await click(p, '#askCard .hint-btn');
      await at(2.2); await click(p, '#askCard input', 350); await type(p, p.askRes.answer.replace(/[.!]+$/, ''), 90);
      await p.keyboard.press('Enter');
      await p.waitForSelector('#askCard .next-btn');
    }, { tail: 0.6 }],
    ['ask4', async (p, at) => {
      if (await p.locator('#genieBox:not([hidden]) summary').count()) {
        await smoothScroll(p, 0); await sleep(400);
        await click(p, '#genieBox summary', 600);
        await sleep(900); await glide(p, '#genieSql', 800);
        // then rest the pointer just past the end of the SQL, where it covers no text
        await sleep(1100);
        const end = await p.locator('#genieSql').evaluate(el => {
          const r = document.createRange(); r.selectNodeContents(el);
          const rects = [...r.getClientRects()].filter(x => x.width > 0), last = rects[rects.length - 1];
          const box = el.getBoundingClientRect();
          return last && { fx: (last.right - box.left) / box.width, fy: (last.top + last.height / 2 - box.top) / box.height };
        });
        const b = await p.locator('#genieSql').boundingBox();
        if (end && b) await glide(p, [Math.min(b.x + end.fx * b.width + 18, b.x + b.width - 34), b.y + end.fy * b.height], 600);
      }
    }, { tail: 2.2 }],
  ])],
  card('arch', [
    ['arch1', null, { lead: 0.2 }],
    ['arch2', async (p, at) => {
      await at(0.2); await p.evaluate(() => on('#b0'));
      await at(2.9); await p.evaluate(() => on('#b1'));
      await at(6.8); await p.evaluate(() => on('#b2'));
    }],
    ['arch3', async (p, at) => { await at(0.2); await p.evaluate(() => on('#b3')); }],
    ['arch4', async (p, at) => {
      await at(0.2); await p.evaluate(() => on('#b4'));
      await at(3.6); await p.evaluate(() => document.querySelector('#pill').classList.add('glow'));
    }, { tail: 0.6 }],
  ]),
  ['close', browser => recordScene(browser, 'close', {
    html: CARDS.close,
    ready: async p => p.evaluate(() => { yuzus(4); document.querySelector('#capy').classList.add('happy'); }),
  }, [['close', async (p, at) => {
    await p.evaluate(() => on('#c1'));
    await at(2.2); await p.evaluate(() => on('#c2'));
    await at(4.6); await p.evaluate(() => on('#c3'));
  }, { lead: 0.3, tail: 2.2 }]])],
];

/* ---------- the "3x speed" label shown over a sped-up wait ---------- */
async function renderBadge(browser) {
  const file = path.join(BUILD, 'badge-ff.png');
  const page = await browser.newPage();
  await page.setContent(`<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Fredoka:wght@600&display=swap">
    <style>body{margin:0;background:transparent}#w{display:inline-block;padding:14px 18px 22px}
    #b{display:flex;align-items:center;gap:14px;padding:12px 30px 12px 24px;border-radius:999px;background:#11625f;color:#fff;
      font:600 34px/1.2 "Fredoka",system-ui,sans-serif;box-shadow:0 6px 16px rgba(47,34,25,.28)}</style>
    <div id="w"><div id="b"><svg width="38" height="26" viewBox="0 0 38 26"><path d="M1 1l17 12L1 25zM19 1l17 12-17 12z" fill="#f7c315"/></svg>${FF}× speed</div></div>`,
    { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready);
  await page.locator('#w').screenshot({ path: file, omitBackground: true });
  await page.close();
  return file;
}

/* ---------- ffmpeg: cut each segment, lay its narration under it, join ---------- */
function assemble(log, badge) {
  const segDir = path.join(BUILD, 'segments');
  fs.rmSync(segDir, { recursive: true, force: true });
  fs.mkdirSync(segDir, { recursive: true });
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  const list = [];
  log.forEach((s, i) => {
    const len = s.end - s.start, out = path.join(segDir, `${String(i).padStart(2, '0')}-${s.id}.mkv`);
    // A live model call that came back well after the narration ended leaves dead air. Play that wait
    // at FF x speed with a label saying so, and return to normal speed just before the answer shows.
    const from = s.lead + dur[s.id] + 0.35, to = s.arrived != null ? s.arrived - 0.25 : 0;
    const ff = to - from > 2;
    const outLen = ff ? len - (to - from) * (1 - 1 / FF) : len;
    let fades = '', af = `adelay=${Math.round(s.lead * 1000)}:all=1,apad,aresample=48000`;
    if (i === 0) fades += ',fade=t=in:st=0:d=0.6';
    if (i === log.length - 1) {
      fades += `,fade=t=out:st=${(outLen - 1.2).toFixed(2)}:d=1.2`;
      af += `,afade=t=out:st=${(outLen - 1.2).toFixed(2)}:d=1.2`;
    }
    const inputs = ['-ss', s.start.toFixed(3), '-t', len.toFixed(3), '-i', s.video, '-i', path.join(BUILD, 'audio', `${s.id}.mp3`)];
    let vg = `[0:v]fps=30,format=yuv420p${fades}[v]`;
    if (ff) {
      inputs.push('-loop', '1', '-i', badge);
      vg = `[0:v]fps=30,split=3[p0][p1][p2];`
        + `[p0]trim=end=${from.toFixed(3)},setpts=PTS-STARTPTS[x0];`
        + `[p1]trim=start=${from.toFixed(3)}:end=${to.toFixed(3)},setpts=(PTS-STARTPTS)/${FF}[x1];`
        + `[x1][2:v]overlay=x=(W-w)/2:y=H-h-48:shortest=1[y1];`
        + `[p2]trim=start=${to.toFixed(3)},setpts=PTS-STARTPTS[x2];`
        + `[x0][y1][x2]concat=n=3:v=1:a=0,fps=30,format=yuv420p${fades}[v]`;
      console.log(`  ${s.id}: ${(to - from).toFixed(1)} s wait on a live call after the narration, shown at ${FF}x`);
    }
    execFileSync('ffmpeg', ['-loglevel', 'error', '-y', ...inputs,
      '-filter_complex', `${vg};[1:a]${af}[a]`, '-map', '[v]', '-map', '[a]', '-t', outLen.toFixed(3),
      '-c:v', 'libx264', '-preset', 'medium', '-crf', '17', '-c:a', 'pcm_s16le', '-ac', '2', out]);
    list.push(`file '${out}'`);
  });
  const listFile = path.join(segDir, 'list.txt');
  fs.writeFileSync(listFile, list.join('\n') + '\n');
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', listFile,
    '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', OUT]);
  const total = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', OUT]).toString().trim();
  console.log(`wrote ${OUT} (${Number(total).toFixed(1)} s)`);
}

(async () => {
  const logFile = path.join(BUILD, 'timeline.json');
  // --only title,close re-records just those scenes and keeps the rest of the last recording
  const onlyArg = process.argv.find(a => a.startsWith('--only='));
  const only = onlyArg ? onlyArg.slice(7).split(',') : null;
  if (!process.argv.includes('--assemble')) {
    const old = only ? JSON.parse(fs.readFileSync(logFile, 'utf8')) : [];
    const browser = await chromium.launch();
    const log = [];
    for (const [name, record] of SCENES) {
      if (!only || only.includes(name)) log.push(...await record(browser));
      else log.push(...old.filter(l => l.scene === name));
    }
    await browser.close();
    fs.writeFileSync(logFile, JSON.stringify(log, null, 1));
  }
  const browser = await chromium.launch();
  const badge = await renderBadge(browser);
  await browser.close();
  assemble(JSON.parse(fs.readFileSync(logFile, 'utf8')), badge);
})().catch(e => { console.error(e); process.exit(1); });
