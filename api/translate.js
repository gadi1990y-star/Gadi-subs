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
    const { srt, targetLang } = req.body || {};
    if (!srt) return res.status(400).json({ error: 'חסר srt' });
    const apiKey = req.headers['x-gemini-key'] || process.env.GEMINI_API_KEY;
    if (!apiKey) return res.status(500).json({ error: 'חסר GEMINI_API_KEY' });
    const langName = targetLang === 'HEB' ? 'Hebrew' : targetLang || 'Hebrew';
    const cues = srt.trim().split(/\n\s*\n/);
    const out = [];
    for (let i = 0; i < cues.length; i += 80) {
      const chunk = cues.slice(i, i + 80).join('\n\n');
      const prompt = `Translate these SRT subtitles from English to spoken ${langName}. Keep cue numbers and timestamps EXACTLY. Remove speaker prefixes like "Phyllis:". Max 2 lines per cue. Return ONLY SRT:\n\n${chunk}`;
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${apiKey}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] })
      });
      const j = await r.json();
      const text = j?.candidates?.[0]?.content?.parts?.[0]?.text || '';
      out.push(text.replace(/```srt|```/g, '').trim());
    }
    const finalSrt = out.join('\n\n') + '\n';
    // VALIDATION - never return empty / error text as SRT
    const outCues = finalSrt.trim().split(/\n\s*\n/).filter(b => b.includes('-->')).length;
    console.log(`Input cues: ${cues.length}, Output cues: ${outCues}, Output bytes: ${finalSrt.length}`);
    if (finalSrt.length < 500) {
      return res.status(500).json({ error: `Gemini החזיר תשובה ריקה / קצרה מדי (${finalSrt.length} bytes). בדוק GEMINI_API_KEY ב-Vercel. תשובה: ` + finalSrt.slice(0, 200) });
    }
    if (outCues < cues.length * 0.5) {
      return res.status(500).json({ error: `Gemini החזיר רק ${outCues} מתוך ${cues.length} כתוביות - התרגום נכשל חלקית. נסה שוב.` });
    }
    if (finalSrt.includes('{"error"') || finalSrt.includes('"error"')) {
      return res.status(500).json({ error: 'Gemini החזיר שגיאה במקום תרגום: ' + finalSrt.slice(0, 300) });
    }
    return res.json({ ok: true, srt: finalSrt, cues: cues.length, outCues, bytes: finalSrt.length });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: String(e.message || e) });
  }
};
