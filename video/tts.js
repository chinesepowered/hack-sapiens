// Narration audio: one clip per segment of video/narration.json, into video/build/audio/.
// Needs ELEVENLABS_API_KEY in the environment. Clips are cached by text, so re-runs only redo changed lines.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const ROOT = __dirname;
const OUT = path.join(ROOT, 'build', 'audio');
const nar = JSON.parse(fs.readFileSync(path.join(ROOT, 'narration.json'), 'utf8'));
const key = process.env.ELEVENLABS_API_KEY;
if (!key) { console.error('Set ELEVENLABS_API_KEY'); process.exit(1); }
fs.mkdirSync(OUT, { recursive: true });

const duration = f => Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f]).toString().trim());

(async () => {
  const segs = nar.segments, durations = {};
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    const body = {
      text: s.text,
      model_id: nar.model_id,
      voice_settings: { stability: 0.45, similarity_boost: 0.8, style: 0.25, use_speaker_boost: true },
      previous_text: segs[i - 1]?.text,
      next_text: segs[i + 1]?.text,
    };
    const hash = crypto.createHash('sha1').update(JSON.stringify([nar.voice_id, body])).digest('hex').slice(0, 10);
    const file = path.join(OUT, `${s.id}.mp3`), stamp = `${file}.${hash}`;
    if (!fs.existsSync(stamp)) {
      const r = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${nar.voice_id}?output_format=mp3_44100_128`, {
        method: 'POST', headers: { 'xi-api-key': key, 'content-type': 'application/json', accept: 'audio/mpeg' },
        body: JSON.stringify(body),
      });
      if (!r.ok) throw new Error(`${s.id}: ${r.status} ${(await r.text()).slice(0, 300)}`);
      fs.writeFileSync(file, Buffer.from(await r.arrayBuffer()));
      for (const old of fs.readdirSync(OUT)) if (old.startsWith(`${s.id}.mp3.`)) fs.unlinkSync(path.join(OUT, old));
      fs.writeFileSync(stamp, '');
    }
    durations[s.id] = duration(file);
    console.log(`${s.id.padEnd(8)} ${durations[s.id].toFixed(2)}s`);
  }
  fs.writeFileSync(path.join(OUT, 'durations.json'), JSON.stringify(durations, null, 1));
  console.log('total speech', Object.values(durations).reduce((a, b) => a + b, 0).toFixed(1), 's');
})().catch(e => { console.error(e.message); process.exit(1); });
