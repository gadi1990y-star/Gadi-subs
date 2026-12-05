// POST /api/translate { srt, targetLang } - optional
// If user uploads English SRT and chooses target Hebrew, site calls this first,
// gets Hebrew SRT back, then calls /api/upload to save it to GitHub.
// Uses GEMINI_API_KEY from Vercel env, or x-gemini-key header from site form.
module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, x-gemini-key');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  try {
    const { srt, targetLang, sourceLang } = req.body || {};
    if (!srt) return res.status(400).json({ error: 'חסר srt' });
    const apiKey = req.headers['x-gemini-key'] || process.env.GEMINI_API_KEY;
    if (!apiKey) return res.status(500).json({ error: 'חסר GEMINI_API_KEY' });
    const langMapFull = { HEB: 'Hebrew', ENG: 'English', TUR: 'Turkish', ARA: 'Arabic', FRE: 'French', SPA: 'Spanish', RUS: 'Russian', JPN: 'Japanese' };
    const langName = langMapFull[targetLang] || targetLang || 'Hebrew';
    const srcName = langMapFull[sourceLang] || sourceLang || 'English';
    const cues = srt.trim().split(/\n\s*\n/);
    const out = [];
    for (let i = 0; i < cues.length; i += 80) {
      const chunk = cues.slice(i, i + 80).join('\n\n');
      const prompt = `Translate these SRT subtitles from ${srcName} to spoken ${langName}. Keep cue numbers and timestamps EXACTLY. Remove speaker prefixes like "Phyllis:". Max 2 lines per cue. Return ONLY SRT:\n\n${chunk}`;
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${apiKey}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] })
      });
      const j = await r.json();
      const text = j?.candidates?.[0]?.content?.parts?.[0]?.text || '';
      out.push(text.replace(/```srt|```/g, '').trim());
    }
    return res.json({ ok: true, srt: out.join('\n\n') + '\n', cues: cues.length });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: String(e.message || e) });
  }
};
