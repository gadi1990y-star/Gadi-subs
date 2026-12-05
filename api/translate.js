// POST /api/translate - RELIABLE like Shonti: one chunk per request, slow but never fails
// Client sends one chunk at a time, waits 15s between chunks, retries on 429
// Vercel timeout is 10s on Hobby - so server must finish FAST (one chunk only), client does the waiting
module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, x-gemini-key');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  try {
    const body = req.body || {};
    const inputSrt = body.srtChunk || body.srt || body.text || '';
    const targetLang = body.targetLang || 'HEB';
    const sourceLang = body.sourceLang || 'ENG';
    if (!inputSrt || inputSrt.length < 10) return res.status(400).json({ error: 'חסר srt' });
    const apiKey = (req.headers['x-gemini-key'] || process.env.GEMINI_API_KEY || '').toString().trim();
    if (!apiKey) return res.status(500).json({ error: 'חסר GEMINI_API_KEY - הכנס מפתח כמו בשונטי' });

    const langMap = { HEB: 'Hebrew', ENG: 'English', TUR: 'Turkish', ARA: 'Arabic', FRE: 'French', SPA: 'Spanish', RUS: 'Russian' };
    const langName = langMap[targetLang] || 'Hebrew';
    const srcName = langMap[sourceLang] || 'English';

    const prompt = `Translate these SRT subtitles from ${srcName} to spoken ${langName}. Keep cue numbers and timestamps EXACTLY. Remove speaker prefixes like "Phyllis:". Max 2 lines per cue. Return ONLY SRT:\n\n${inputSrt}`;

    // Try models in order - if one is down, try next
    const models = ['gemini-2.5-flash', 'gemini-3.5-flash-lite', 'gemini-3.8-flash'];
    let lastErr = null;
    for (const model of models) {
      try {
        const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { temperature: 0.2 } })
        });
        const j = await r.json();
        if (j?.error) {
          const msg = j.error.message || JSON.stringify(j.error);
          if (r.status === 404) { lastErr = new Error('Model ' + model + ' not found'); continue; }
          // Return quota error to client so client waits and retries - do NOT fail
          if (r.status === 429) return res.status(429).json({ error: 'QUOTA: ' + msg, retryAfter: 60 });
          if (r.status === 403) return res.status(403).json({ error: 'מפתח לא תקין (403) - בדוק את המפתח כמו בשונטי' });
          if (r.status === 400 && msg.toLowerCase().includes('api key')) return res.status(400).json({ error: 'מפתח API לא תקין' });
          throw new Error('Gemini [' + r.status + '] ' + msg);
        }
        const text = j?.candidates?.[0]?.content?.parts?.[0]?.text || '';
        if (!text) throw new Error('Gemini returned empty');
        const clean = text.replace(/```srt|```/g, '').trim();
        if (!clean.includes('-->')) throw new Error('Gemini returned no timestamps');
        return res.json({ ok: true, srt: clean, model });
      } catch (e) {
        lastErr = e;
        if (String(e.message).includes('not found')) continue;
        // Other error - try next model
        continue;
      }
    }
    return res.status(500).json({ error: String(lastErr?.message || 'All models failed') });
  } catch (e) {
    return res.status(500).json({ error: String(e.message || e) });
  }
};
