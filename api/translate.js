// POST /api/translate { srt, targetLang, sourceLang }
// FREE TIER FRIENDLY: small chunks + pause + retry on 429
// - Chunk size: 30 cues (was 80) - smaller = less quota per request
// - Pause: 5 seconds between chunks (was 0) - lets Free tier recover
// - Retry: on 429 / quota error, waits 15s, 30s, 60s and retries same chunk (max 3 retries)
// - Progress: returns after each chunk? No - Vercel function must finish in one call, so it does all chunks slowly.
//   For 1156 cues = ~39 chunks x (1s translate + 5s pause) = ~4 minutes. Vercel Hobby max is 60s, so for long episodes
//   the SITE will split the SRT itself and call this endpoint per chunk. This endpoint also supports { srtChunk, isChunk: true }
//   for single-chunk mode.

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, x-gemini-key');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  try {
    const { srt, targetLang, sourceLang, srtChunk, isChunk } = req.body || {};
    const inputSrt = srtChunk || srt;
    if (!inputSrt) return res.status(400).json({ error: 'חסר srt' });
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
          const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${apiKey}`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] })
          });
          const j = await r.json();
          if (j?.error) {
            const msg = j.error.message || JSON.stringify(j.error);
            // 429 = quota / rate limit - wait and retry
            if (r.status === 429 || msg.toLowerCase().includes('quota') || msg.toLowerCase().includes('rate')) {
              const wait = [15000, 30000, 60000][attempt] || 60000;
              console.log(`Chunk ${chunkIndex}: quota hit, waiting ${wait}ms, attempt ${attempt+1}`);
              await sleep(wait);
              lastErr = new Error('Quota: ' + msg);
              continue;
            }
            throw new Error('Gemini API error: ' + msg);
          }
          const text = j?.candidates?.[0]?.content?.parts?.[0]?.text || '';
          if (!text) throw new Error('Gemini returned empty - retrying');
          return text.replace(/```srt|```/g, '').trim();
        } catch (e) {
          lastErr = e;
          if (attempt < 3) { await sleep(5000); continue; }
        }
      }
      throw lastErr || new Error('Failed chunk ' + chunkIndex);
    }

    // Single-chunk mode (used by site for long episodes): translate just this chunk, no pause needed here, site pauses
    if (isChunk) {
      const out = await translateOneChunk(inputSrt, 0);
      return res.json({ ok: true, srt: out, isChunk: true });
    }

    // Full mode (short episodes): chunk 30 cues + 5s pause between chunks
    const cues = inputSrt.trim().split(/\n\s*\n/);
    const CHUNK_SIZE = 30;
    const out = [];
    const totalChunks = Math.ceil(cues.length / CHUNK_SIZE);
    for (let i = 0; i < cues.length; i += CHUNK_SIZE) {
      const chunkIdx = Math.floor(i / CHUNK_SIZE) + 1;
      const chunk = cues.slice(i, i + CHUNK_SIZE).join('\n\n');
      console.log(`Translating chunk ${chunkIdx}/${totalChunks} (free tier, 5s pause)`);
      const translated = await translateOneChunk(chunk, chunkIdx);
      out.push(translated);
      // Pause 5s between chunks - EXCEPT after last chunk
      if (i + CHUNK_SIZE < cues.length) {
        console.log('Pausing 5s for free tier...');
        await sleep(5000);
      }
    }

    const finalSrt = out.join('\n\n') + '\n';
    const outCues = finalSrt.trim().split(/\n\s*\n/).filter(b => b.includes('-->')).length;
    if (finalSrt.length < 500) return res.status(500).json({ error: `Gemini החזיר תשובה ריקה (${finalSrt.length} bytes). בדוק GEMINI_API_KEY.` });
    if (outCues < cues.length * 0.5) return res.status(500).json({ error: `Gemini החזיר רק ${outCues} מתוך ${cues.length} כתוביות.` });
    return res.json({ ok: true, srt: finalSrt, cues: cues.length, outCues, bytes: finalSrt.length, chunks: totalChunks });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: String(e.message || e) });
  }
};
