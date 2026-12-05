// POST /api/translate - AUTOMATIC + REPAIR like Meta translation
// Fix: Gemini often breaks numbers/timestamps. We IGNORE Gemini's numbers/timestamps,
// keep ONLY its translated text, and rebuild SRT with ORIGINAL numbers/timestamps.
// This guarantees valid SRT even if Gemini returns broken formatting.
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
    if (apiKeys.length === 0) return res.status(500).json({ error: 'חסר GEMINI_API_KEY' });

    // Parse ORIGINAL cues - these are source of truth for numbers + timestamps
    const parseCues = (srtText) => {
      const blocks = srtText.trim().split(/\n\s*\n/);
      const cues = [];
      for (const b of blocks) {
        const lines = b.trim().split('\n').map(l => l.trim()).filter(Boolean);
        if (lines.length < 2) continue;
        // Find timestamp line
        const tsIdx = lines.findIndex(l => l.includes('-->'));
        if (tsIdx === -1) continue;
        const num = lines[0].match(/^\d+$/) ? lines[0] : String(cues.length + 1);
        const ts = lines[tsIdx];
        const text = lines.slice(tsIdx + 1).join('\n');
        // Clean text: remove speaker prefixes, remove markdown
        const cleanText = text.replace(/```/g, '').trim();
        if (!cleanText) continue;
        cues.push({ num, ts, text: cleanText });
      }
      return cues;
    };
    const origCues = parseCues(inputSrt);
    if (origCues.length === 0) return res.status(400).json({ error: 'קובץ מקור לא תקין - אין זמנים' });

    const langMap = { HEB: 'Hebrew', ENG: 'English', TUR: 'Turkish', ARA: 'Arabic', FRE: 'French', SPA: 'Spanish', RUS: 'Russian' };
    const langName = langMap[targetLang] || 'Hebrew';
    const srcName = langMap[sourceLang] || 'English';

    // Send ONLY text lines to Gemini (numbered), ask for translated text only - no timestamps to break
    const textOnly = origCues.map((c, i) => `${i+1}. ${c.text.replace(/\n/g, ' / ')}`).join('\n');
    const prompt = `Translate these ${origCues.length} subtitle lines from ${srcName} to spoken ${langName}.
STRICT RULE: 1 input line = 1 output line. NEVER merge 2 lines into 1, NEVER split 1 line into 2.
CRITICAL - FRAGMENTS: English subtitles split ONE sentence across 2-3 cues. Translate EACH FRAGMENT ALONE, do NOT complete it from the next cue.
Example - DO NOT DO THIS:
Input: 1. Do you want / 2. some more? / 3. No, no thanks.
WRONG output: 1. רוצה עוד? / 2. לא, לא תודה. (merged!)
CORRECT output: 1. אתה רוצה / 2. עוד? / 3. לא, לא תודה.
Keep fragments as fragments, even if they sound incomplete. If input has 100 lines, output MUST have exactly 100 lines with same numbers. Return ONLY numbered lines in same order, same numbering, no timestamps, no extra text, no markdown.
Remove speaker prefixes like "Phyllis:".
Max 2 lines per cue, use " / " for line break if needed.
Example:
1. שלום, מה שלומך?
2. אני בסדר, תודה.

Lines to translate:
${textOnly}`;

    const models = ['gemini-3.5-flash-lite', 'gemini-2.5-flash', 'gemini-3.8-flash'];
    let lastErr = null;
    let translatedTexts = null;
    let usedModel = '', usedKey = 1;
    for (let ki = 0; ki < apiKeys.length && !translatedTexts; ki++) {
      const apiKey = apiKeys[ki];
      for (let mi = 0; mi < models.length && !translatedTexts; mi++) {
        const model = models[mi];
        try {
          const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { temperature: 0.2 } })
          });
          const j = await r.json();
          if (j?.error) {
            const msg = j.error.message || JSON.stringify(j.error);
            if (r.status === 404) { lastErr = new Error('Model not found'); continue; }
            if (r.status === 429 || r.status === 403 || (r.status === 400 && msg.toLowerCase().includes('api key'))) { lastErr = new Error('Key ' + (ki+1) + ' quota/invalid, trying next'); break; }
            throw new Error('Gemini [' + r.status + '] ' + msg);
          }
          const text = j?.candidates?.[0]?.content?.parts?.[0]?.text || '';
          if (!text) throw new Error('Gemini empty');
          // Parse translated numbered lines
          const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
          const out = [];
          for (const l of lines) {
            const m = l.match(/^\d+[\.\)\:\-]\s*(.*)$/);
            if (m) out.push(m[1].trim());
            else if (out.length) out[out.length-1] += ' ' + l; // continuation
          }
          // Clean: remove markdown, speaker prefixes
          const cleaned = out.map(t => t.replace(/```/g, '').replace(/^[A-Za-zא-ת]+:\s*/, '').trim()).filter(Boolean);
          // STRICT 1:1 + NO ENGLISH LEFTOVER
          const engLines = cleaned.filter(l => /[A-Za-z]{3,}/.test(l) && !/^\s*(<i>|<\/i>|\[|\()/i.test(l)).length;
          if (engLines > 5) throw new Error(`STRICT ENGLISH: ${engLines} lines still in English - Gemini copied instead of translating, retrying`);
          // STRICT 1:1 - if Gemini merged even 1 cue, reject and retry. No 80% tolerance.
          if (cleaned.length !== origCues.length) throw new Error(`STRICT MISMATCH: Gemini returned ${cleaned.length}/${origCues.length} lines - merged cues, retrying`);
          translatedTexts = cleaned;
          usedModel = model; usedKey = ki+1;
        } catch (e) {
          lastErr = e;
          if (String(e.message).includes('quota') || String(e.message).includes('invalid')) break;
          continue;
        }
      }
    }
    if (!translatedTexts) return res.status(422).json({ error: 'תרגום נדחה - ג\'מיני חיבר משפטים (לא 1:1). נסה שוב, לא נשמר קובץ עם סטייה. פרט: ' + String(lastErr?.message || '') });

    // Extra guard: if any translated line has 2x words of original, it likely merged 2 cues - reject
    for (let i = 0; i < origCues.length; i++) {
      const ow = origCues[i].text.split(/\s+/).length;
      const tw = (translatedTexts[i] || '').split(/\s+/).length;
      if (tw > ow * 2.5 + 4) throw new Error(`STRICT MERGE at line ${i+1}: orig ${ow} words -> trans ${tw} words, likely merged 2 cues`);
    }
    // REBUILD SRT with ORIGINAL numbers + timestamps + TRANSLATED text only
    // This is exactly what Meta translation does - guarantees valid SRT
    const rebuilt = origCues.map((c, i) => {
      const txt = (translatedTexts[i] || c.text).replace(/ \/ /g, '\n');
      // Max 2 lines, split long lines at ~42 chars
      let finalTxt = txt;
      if (!txt.includes('\n') && txt.length > 42) {
        const mid = txt.lastIndexOf(' ', 42);
        if (mid > 10) finalTxt = txt.slice(0, mid) + '\n' + txt.slice(mid+1);
      }
      return `${c.num}\n${c.ts}\n${finalTxt}`;
    }).join('\n\n') + '\n';

    return res.json({ ok: true, srt: rebuilt, model: usedModel, keyIndex: usedKey, totalKeys: apiKeys.length, cues: origCues.length });
  } catch (e) {
    return res.status(500).json({ error: String(e.message || e) });
  }
};
