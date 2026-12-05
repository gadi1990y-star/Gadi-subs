// POST /api/translate - MULTI-KEY ROTATION: try key1, if quota -> key2, if quota -> key3
// Client sends: x-gemini-keys: key1,key2,key3  (comma or newline separated)
// 3 keys = 3x quota = 1500 requests/day in Lite. Never stuck on one exhausted key.
module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, x-gemini-key, x-gemini-keys');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  try {
    const body = req.body || {};
    const inputSrt = body.srtChunk || body.srt || body.text || '';
    const targetLang = body.targetLang || 'HEB';
    const sourceLang = body.sourceLang || 'ENG';
    if (!inputSrt || inputSrt.length < 10) return res.status(400).json({ error: 'חסר srt' });

    const rawKeys = (req.headers['x-gemini-keys'] || req.headers['x-gemini-key'] || process.env.GEMINI_API_KEY || '').toString();
    const apiKeys = rawKeys.split(/[\n,;]+/).map(k => k.trim()).filter(k => k.length > 10);
    if (apiKeys.length === 0) return res.status(500).json({ error: 'חסר GEMINI_API_KEY - הכנס מפתח אחד או כמה מפתחות מופרדים בפסיק' });

    const langMap = { HEB: 'Hebrew', ENG: 'English', TUR: 'Turkish', ARA: 'Arabic', FRE: 'French', SPA: 'Spanish', RUS: 'Russian' };
    const langName = langMap[targetLang] || 'Hebrew';
    const srcName = langMap[sourceLang] || 'English';
    const prompt = `Translate these SRT subtitles from ${srcName} to spoken ${langName}. Keep cue numbers and timestamps EXACTLY. Remove speaker prefixes like "Phyllis:". Max 2 lines per cue. Return ONLY SRT:\n\n${inputSrt}`;

    const models = ['gemini-3.5-flash-lite', 'gemini-2.5-flash', 'gemini-3.8-flash'];
    let lastErr = null;
    // Outer: keys, Inner: models. If key1 quota -> break to key2. If model 404 -> try next model on same key.
    for (let ki = 0; ki < apiKeys.length; ki++) {
      const apiKey = apiKeys[ki];
      for (let mi = 0; mi < models.length; mi++) {
        const model = models[mi];
        try {
          const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { temperature: 0.2 } })
          });
          const j = await r.json();
          if (j?.error) {
            const msg = j.error.message || JSON.stringify(j.error);
            if (r.status === 404) { lastErr = new Error('Model ' + model + ' not found'); continue; }
            if (r.status === 429) { lastErr = new Error('QUOTA on key ' + (ki+1) + ', trying key ' + (ki+2)); break; }
            if (r.status === 403 || (r.status === 400 && msg.toLowerCase().includes('api key'))) {
              lastErr = new Error('Key ' + (ki+1) + ' invalid (403/400), trying next key');
              break;
            }
            throw new Error('Gemini [' + r.status + '] ' + msg);
          }
          const text = j?.candidates?.[0]?.content?.parts?.[0]?.text || '';
          if (!text) throw new Error('Gemini returned empty');
          const clean = text.replace(/```srt|```/g, '').trim();
          if (!clean.includes('-->')) throw new Error('Gemini returned no timestamps');
          return res.json({ ok: true, srt: clean, model, keyIndex: ki+1, totalKeys: apiKeys.length });
        } catch (e) {
          lastErr = e;
          if (String(e.message).includes('QUOTA') || String(e.message).includes('invalid')) break;
          continue;
        }
      }
      // If we succeeded we already returned. If this key hit quota/invalid, loop continues to next key.
      // If last error was a model error (not quota), we still try next key as fallback.
    }
    return res.status(429).json({ error: 'כל המפתחות נגמרו - ' + String(lastErr?.message || '') + ' - צור מפתח חדש או חכה למחר' });
  } catch (e) {
    return res.status(500).json({ error: String(e.message || e) });
  }
};
