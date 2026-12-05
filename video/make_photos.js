// Draws the illustrated "photos" of the sample hackathon day into demo/sample_day/*.jpg.
// Run: node video/make_photos.js   (needs Playwright with Chromium)
const path = require('path');
const { chromium } = require('playwright');

const OUT = path.join(__dirname, '..', 'demo', 'sample_day');
const W = 1200, H = 900;
const FONT = "Fredoka, Nunito, 'Segoe UI', sans-serif";

const heads = (y, n, x0, step, r, fill) =>
  Array.from({ length: n }, (_, i) => {
    const x = x0 + i * step + (i % 2 ? 10 : -6);
    return `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}"/><rect x="${x - r * 1.6}" y="${y + r * 0.7}" width="${r * 3.2}" height="${r * 2.4}" rx="${r}" fill="${fill}"/>`;
  }).join('');

const photos = {
  talk: `
  <defs><radialGradient id="glow" cx=".5" cy=".4" r=".7"><stop offset="0" stop-color="#ffe9c7" stop-opacity=".55"/><stop offset="1" stop-color="#ffe9c7" stop-opacity="0"/></radialGradient>
  <linearGradient id="room" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1f4250"/><stop offset="1" stop-color="#0f2129"/></linearGradient></defs>
  <rect width="${W}" height="${H}" fill="url(#room)"/>
  <ellipse cx="600" cy="330" rx="620" ry="380" fill="url(#glow)"/>
  <rect x="150" y="70" width="900" height="500" rx="16" fill="#fff7ec"/>
  <rect x="150" y="70" width="900" height="64" rx="16" fill="#18837f"/><rect x="150" y="110" width="900" height="24" fill="#18837f"/>
  <text x="190" y="114" font-family="${FONT}" font-size="30" font-weight="600" fill="#fff" letter-spacing="3">KICKOFF · MEMORY AND SENSES</text>
  <text x="600" y="300" text-anchor="middle" font-family="${FONT}" font-size="92" font-weight="700" fill="#2f2219">Enhance humans,</text>
  <text x="600" y="410" text-anchor="middle" font-family="${FONT}" font-size="92" font-weight="700" fill="#2f2219">don't replace them.</text>
  <circle cx="988" cy="510" r="34" fill="#f7c315"/><path d="M988 478 c8 -14 22 -16 32 -10 c-8 10 -20 13 -32 10z" fill="#5c9e3d"/>
  <rect x="200" y="490" width="260" height="14" rx="7" fill="#eedfcc"/><rect x="200" y="516" width="180" height="14" rx="7" fill="#eedfcc"/>
  <rect x="930" y="600" width="150" height="190" rx="8" fill="#0b181e"/><circle cx="1005" cy="572" r="34" fill="#0b181e"/>
  <rect x="955" y="612" width="100" height="26" rx="6" fill="#18837f"/>
  ${heads(760, 9, 70, 132, 40, '#0a1519')}
  ${heads(850, 8, 130, 140, 46, '#060e11')}
  <rect x="300" y="742" width="74" height="40" rx="5" fill="#8ee0d5" opacity=".75"/><rect x="760" y="748" width="70" height="38" rx="5" fill="#8ee0d5" opacity=".6"/>`,

  lunch: `
  <rect width="${W}" height="${H}" fill="#d9a066"/>
  ${[0, 1, 2, 3, 4, 5].map(i => `<rect y="${i * 150}" width="${W}" height="3" fill="#c48a52"/>`).join('')}
  <path d="M60 40 q80 30 160 0" stroke="#c48a52" stroke-width="3" fill="none"/>
  <circle cx="520" cy="470" r="330" fill="#a9724a" opacity=".25"/>
  <circle cx="510" cy="455" r="320" fill="#ffffff"/><circle cx="510" cy="455" r="286" fill="#f6eedd"/>
  ${Array.from({ length: 60 }, (_, i) => `<ellipse cx="${300 + (i * 53) % 230}" cy="${270 + (i * 37) % 170}" rx="15" ry="10" fill="#3b2733" transform="rotate(${i * 23} ${300 + (i * 53) % 230} ${270 + (i * 37) % 170})"/>`).join('')}
  <path d="M520 330 c90 -40 210 10 220 110 c10 100 -90 170 -190 140 c-90 -25 -120 -200 -30 -250z" fill="#7fb24a"/>
  <path d="M560 380 c50 -20 120 10 120 70" stroke="#9fd06a" stroke-width="14" fill="none" stroke-linecap="round"/>
  ${Array.from({ length: 26 }, (_, i) => `<rect x="${330 + (i * 61) % 220}" y="${520 + (i * 41) % 150}" width="26" height="26" rx="5" fill="#e0533d" transform="rotate(${i * 17} ${343 + (i * 61) % 220} ${533 + (i * 41) % 150})"/>`).join('')}
  ${Array.from({ length: 30 }, (_, i) => `<circle cx="${600 + (i * 47) % 170}" cy="${600 + (i * 29) % 110}" r="11" fill="#f7c315"/>`).join('')}
  <path d="M300 470 q-20 -60 30 -90" stroke="#a8d672" stroke-width="16" stroke-linecap="round" fill="none"/>
  <path d="M760 280 l70 40 a80 80 0 0 1 -70 40 z" fill="#b5d96b" stroke="#6e9a2f" stroke-width="8"/>
  <circle cx="990" cy="230" r="120" fill="#e9f5df"/><circle cx="990" cy="230" r="100" fill="#bfe3a6"/>
  <circle cx="990" cy="230" r="40" fill="#e9f5df"/><rect x="1040" y="150" width="16" height="130" rx="8" fill="#e0533d" transform="rotate(30 1048 215)"/>
  <rect x="880" y="590" width="250" height="250" rx="10" fill="#fffdf7" transform="rotate(12 1005 715)"/>
  <path d="M900 640 l200 40" stroke="#eee4d4" stroke-width="4" transform="rotate(12 1005 715)"/>
  <g transform="rotate(-8 230 780)"><rect x="110" y="740" width="240" height="84" rx="14" fill="#fff3c4" stroke="#f0d36a" stroke-width="4"/>
  <text x="230" y="796" text-anchor="middle" font-family="${FONT}" font-size="40" font-weight="700" fill="#5d7f22">+ GUAC</text></g>`,

  locker: `
  <rect width="${W}" height="${H}" fill="#e9f3f1"/><rect y="800" width="${W}" height="100" fill="#cdd8d5"/>
  <rect x="840" y="24" width="300" height="56" rx="10" fill="#2f2219"/>
  <text x="990" y="63" text-anchor="middle" font-family="${FONT}" font-size="30" font-weight="600" fill="#fff">EAST STAIRS  →</text>
  ${[40, 41, 42, 43, 44].map((n, i) => {
    const x = 70 + i * 212;
    const vents = [0, 1, 2, 3].map(v => `<rect x="${x + 50}" y="${150 + v * 22}" width="110" height="8" rx="4" fill="#24706c"/>`).join('');
    const plate = `<rect x="${x + 66}" y="250" width="78" height="46" rx="8" fill="#fff7ec"/><text x="${x + 105}" y="285" text-anchor="middle" font-family="${FONT}" font-size="32" font-weight="700" fill="#2f2219">${n}</text>`;
    if (n !== 42) return `<rect x="${x}" y="110" width="206" height="690" rx="6" fill="#2f8f8a"/>${vents}${plate}<rect x="${x + 168}" y="430" width="12" height="70" rx="6" fill="#d8e6e4"/>`;
    return `<rect x="${x}" y="110" width="206" height="690" rx="6" fill="#163f3c"/>
      <rect x="${x + 14}" y="420" width="178" height="10" fill="#2a5a56"/>
      <rect x="${x + 28}" y="470" width="150" height="250" rx="40" fill="#f7c315"/><rect x="${x + 52}" y="590" width="102" height="96" rx="20" fill="#e6b10d"/>
      <path d="M${x + 60} 480 q43 -70 86 0" stroke="#b8860b" stroke-width="12" fill="none"/>
      <circle cx="${x + 100}" cy="360" r="38" fill="none" stroke="#f4f4f4" stroke-width="10"/><circle cx="${x + 100}" cy="360" r="22" fill="none" stroke="#f4f4f4" stroke-width="8"/>
      <rect x="${x + 70}" y="290" width="60" height="40" rx="8" fill="#f4f4f4"/>
      ${plate}
      <polygon points="${x + 206},110 ${x + 330},70 ${x + 330},840 ${x + 206},800" fill="#3aa49e"/>
      <polygon points="${x + 206},110 ${x + 330},70 ${x + 330},840 ${x + 206},800" fill="#000" opacity=".08"/>`;
  }).join('')}
  <rect x="880" y="840" width="120" height="30" rx="6" fill="#ffd6a0" transform="rotate(-6 940 855)"/>`,

  coffee: `
  <rect width="${W}" height="${H}" fill="#f4efe8"/>
  <path d="M0 200 C200 160 260 260 520 210 S900 260 1200 180" stroke="#e7dfd3" stroke-width="5" fill="none"/>
  <path d="M0 700 C300 640 500 760 800 700 S1100 720 1200 660" stroke="#e7dfd3" stroke-width="4" fill="none"/>
  ${[[300, 300], [610, 230]].map(([x, y]) => `
    <circle cx="${x + 8}" cy="${y + 10}" r="160" fill="#000" opacity=".06"/><circle cx="${x}" cy="${y}" r="155" fill="#ffffff"/>
    <circle cx="${x}" cy="${y}" r="112" fill="#fbf7f1" stroke="#ece4d8" stroke-width="6"/><circle cx="${x}" cy="${y}" r="94" fill="#c58c5c"/>
    <path d="M${x} ${y + 48} C${x - 70} ${y - 8} ${x - 34} ${y - 62} ${x} ${y - 24} C${x + 34} ${y - 62} ${x + 70} ${y - 8} ${x} ${y + 48}z" fill="#f3e1c9"/>
    <rect x="${x + 108}" y="${y - 22}" width="70" height="44" rx="22" fill="#fbf7f1" stroke="#ece4d8" stroke-width="6"/>`).join('')}
  <g transform="rotate(-9 900 560)">
    <rect x="770" y="300" width="270" height="520" rx="40" fill="#222a2e"/><rect x="788" y="330" width="234" height="462" rx="26" fill="#fff7ec"/>
    <text x="905" y="400" text-anchor="middle" font-family="${FONT}" font-size="46" font-weight="700" fill="#18837f">Earshot</text>
    <text x="905" y="440" text-anchor="middle" font-family="${FONT}" font-size="22" fill="#76604e">hear the room</text>
    ${[40, 90, 140, 70, 120, 60, 30].map((h, i) => `<rect x="${822 + i * 26}" y="${560 - h / 2}" width="16" height="${h}" rx="8" fill="#18837f"/>`).join('')}
    <rect x="830" y="680" width="150" height="54" rx="27" fill="#f7c315"/><text x="905" y="716" text-anchor="middle" font-family="${FONT}" font-size="24" font-weight="700" fill="#2f2219">Listen</text>
  </g>
  <g transform="rotate(7 330 690)">
    <rect x="160" y="600" width="350" height="190" rx="12" fill="#ffffff" stroke="#e7dfd3" stroke-width="3"/>
    <text x="190" y="680" font-family="${FONT}" font-size="54" font-weight="700" fill="#2f2219">Jonah</text>
    <text x="192" y="726" font-family="${FONT}" font-size="26" fill="#18837f">Earshot · hearing-aid app</text>
  </g>`,

  table14: `
  <rect width="${W}" height="${H}" fill="#cfe9f4"/>
  <rect x="0" y="0" width="${W}" height="520" fill="#d8eef7"/>
  <path d="M0 470 h90 v-150 h70 v90 h60 v-210 h90 v170 h70 v-120 h80 v210 h60 v-260 h110 v190 h70 v-90 h90 v140 h80 v-200 h100 v220 h130 v30 z" fill="#9cc3d1"/>
  ${[300, 600, 900].map(x => `<rect x="${x - 10}" y="0" width="20" height="520" fill="#f7efe4"/>`).join('')}
  <rect y="500" width="${W}" height="24" fill="#f7efe4"/>
  <rect y="520" width="${W}" height="380" fill="#d9a066"/><rect y="520" width="${W}" height="12" fill="#c48a52"/>
  <path d="M420 560 h420 l50 210 h-520 z" fill="#3b4348"/><rect x="440" y="300" width="380" height="250" rx="16" fill="#2a3135"/>
  <rect x="458" y="318" width="344" height="214" rx="8" fill="#8ee0d5"/><ellipse cx="630" cy="480" rx="150" ry="40" fill="#22948f"/>
  <circle cx="630" cy="430" r="40" fill="#f7c315"/><path d="M630 392 c8 -14 22 -16 32 -10 c-8 10 -20 13 -32 10z" fill="#5c9e3d"/>
  <polygon points="140,800 210,600 330,600 400,800" fill="#fff7ec" stroke="#eedfcc" stroke-width="4"/>
  <text x="270" y="690" text-anchor="middle" font-family="${FONT}" font-size="34" font-weight="600" fill="#18837f">TABLE</text>
  <text x="270" y="770" text-anchor="middle" font-family="${FONT}" font-size="86" font-weight="700" fill="#2f2219">14</text>
  <circle cx="1000" cy="720" r="62" fill="#f7c315"/><path d="M1000 660 c10 -18 28 -20 40 -12 c-10 13 -26 16 -40 12z" fill="#5c9e3d"/>`,
};

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: W, height: H } });
  for (const [name, body] of Object.entries(photos)) {
    await page.setContent(`<!DOCTYPE html><html><head>
      <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Fredoka:wght@500;600;700&family=Nunito:wght@400;700&display=swap">
      <style>html,body{margin:0}svg{display:block}</style></head><body>
      <svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${body}</svg></body></html>`);
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: path.join(OUT, `${name}.jpg`), type: 'jpeg', quality: 86 });
    console.log('wrote', name);
  }
  await browser.close();
})();
