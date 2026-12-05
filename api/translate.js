// POST /api/translate - FINAL: supports both srt (full) and srtChunk (single chunk)
// Model: gemini-3.5-flash-lite (2.0-flash was removed by Google)
// Free tier: small chunks + retry on 429
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, x-gemini-key');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  try {
    const body = req.body || {};
    // Accept BOTH field names - this fixes "חסר srt" when site sends srtChunk
    const inputSrt = body.srtChunk || body.srt || body.text || '';
    const targetLang = body.targetLang || 'HEB';
    const sourceLang = body.sourceLang || 'ENG';
    const isChunk = body.isChunk === true || !!body.srtChunk;
    if (!inputSrt || inputSrt.length < 10) {
      return res.status(400).json({ error: 'חסר srt - השרת קיבל קובץ ריק. ודא שהאתר שולח srtChunk או srt. קיבל שדות: ' + Object.keys(body).join(', ') });
    }
    const apiKey = req.headers['x-gemini-key'] || process.env.GEMINI_API_KEY;
    if (!apiKey) return res.status(500).json({ error: 'חסר GEMINI_API_KEY' });

    const langMapFull = { HEB: 'Hebrew', ENG: 'English', TUR: 'Turkish', ARA: 'Arabic', FRE: 'French', SPA: 'Spanish', RUS: 'Russian', JPN: 'Japanese' };
    const langName = langMapFull[targetLang] || targetLang || 'Hebrew';
    const srcName = langMapFull[sourceLang] || sourceLang || 'English';

    async function translateOneChunk(chunkText, chunkIndex) {
      const prompt = `Translate these SRT subtitles from ${srcName} to spoken ${langName}. Keep cue numbers and timestamps EXACTLY. Remove speaker prefixes like "Phyllis:". Max 2 lines per cue. Return ONLY SRT:\n\n${chunkText}`;
      let lastErr = null;
      for (let attempt = 0; attempt < 4; attempt++) {
        try {
          const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${apiKey}`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] })
          });
          const j = await r.json();
          if (j?.error) {
            const msg = j.error.message || JSON.stringify(j.error);
            if (r.status === 429 || msg.toLowerCase().includes('quota') || msg.toLowerCase().includes('rate')) {
              const wait = [15000, 30000, 60000][attempt] || 60000;
              console.log(`Chunk ${chunkIndex}: quota, waiting ${wait}ms`);
              await sleep(wait);
              lastErr = new Error('Quota: ' + msg);
              continue;
            }
            throw new Error('Gemini API error: ' + msg);
          }
          const text = j?.candidates?.[0]?.content?.parts?.[0]?.text || '';
          if (!text) throw new Error('Gemini returned empty');
          return text.replace(/```srt|```/g, '').trim();
        } catch (e) {
          lastErr = e;
          if (attempt < 3) { await sleep(4000); // Lite: 15 RPM, 4s is safe continue; }
        }
      }
      throw lastErr || new Error('Failed chunk ' + chunkIndex);
    }

    if (isChunk) {
      const out = await translateOneChunk(inputSrt, 0);
      return res.json({ ok: true, srt: out, isChunk: true });
    }

    // Full mode: 30 cues + 5s pause
    const cues = inputSrt.trim().split(/\n\s*\n/);
    const out = [];
    for (let i = 0; i < cues.length; i += 150) {
      const chunk = cues.slice(i, i + 150).join('\n\n');
      const translated = await translateOneChunk(chunk, Math.floor(i/30)+1);
      out.push(translated);
      if (i + 30 < cues.length) await sleep(4000); // Lite: 15 RPM, 4s is safe
    }
    const finalSrt = out.join('\n\n') + '\n';
    const outCues = finalSrt.trim().split(/\n\s*\n/).filter(b => b.includes('-->')).length;
    if (finalSrt.length < 500) return res.status(500).json({ error: 'Gemini החזיר תשובה ריקה' });
    if (outCues < cues.length * 0.5) return res.status(500).json({ error: `Gemini החזיר רק ${outCues} מתוך ${cues.length}` });
    return res.json({ ok: true, srt: finalSrt, cues: cues.length, outCues });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: String(e.message || e) });
  }
};
