// POST /api/upload { filename, srt, lang }
// Site: user uploads SRT file, chooses language (heb/eng/...), site sends SRT here.
// Server: saves SRT to GitHub repo with name based on original filename + language suffix.
// Example: upload "S51E151.srt" + lang heb -> saved as "The_Young_and_the_Restless_S51E151_HEB.srt"
// Auth: uses GITHUB_TOKEN from Vercel env, OR token sent from site form (x-github-token header).
module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, x-github-token, x-gemini-key');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  try {
    const { filename, srt, lang } = req.body || {};
    if (!filename || !srt) return res.status(400).json({ error: 'חסר filename או srt' });
        if (srt.length < 500) return res.status(400).json({ error: 'SRT קטן מדי - לא כתוביות אמיתיות, כנראה שגיאת תרגום. לא שומר.' });
        if (!srt.includes('-->')) return res.status(400).json({ error: 'SRT בלי זמנים - לא תקין.' });
    const token = req.headers['x-github-token'] || process.env.GITHUB_TOKEN;
    const user = process.env.GITHUB_USER || 'gadi1990y-star';
    const repo = process.env.GITHUB_REPO || 'Gadi-subs';
    if (!token || !user) return res.status(500).json({ error: 'חסר GITHUB_TOKEN או GITHUB_USER ב-Vercel Env' });
    // Normalize filename: ensure it has SxxExx and language suffix _HEB / _ENG
    let outName = filename.trim();
    if (!outName.toLowerCase().endsWith('.srt')) outName += '.srt';
    const langSuffix = (lang || 'HEB').toUpperCase();
    // Remove old lang suffix if exists, add chosen one
    outName = outName.replace(/[_\-](HEB|ENG|ARA|FRE|SPA|RUS)\.srt$/i, '.srt');
    outName = outName.replace(/\.srt$/i, `_${langSuffix}.srt`);
    // Check if exists (need sha for update)
    let sha;
    const check = await fetch(`https://api.github.com/repos/${user}/${repo}/contents/${encodeURIComponent(outName)}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'yr-addon' }
    });
    if (check.ok) { const j = await check.json(); sha = j.sha; }
    const put = await fetch(`https://api.github.com/repos/${user}/${repo}/contents/${encodeURIComponent(outName)}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'yr-addon', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: `Upload subtitle ${outName} via Vercel site`,
        content: Buffer.from(srt, 'utf-8').toString('base64'),
        ...(sha ? { sha } : {})
      })
    });
    const pj = await put.json();
    if (!put.ok) return res.status(put.status).json({ error: pj.message || 'GitHub upload failed' });
    return res.json({ ok: true, filename: outName, githubUrl: pj.content?.html_url, rawUrl: `https://raw.githubusercontent.com/${user}/${repo}/main/${encodeURIComponent(outName)}`, message: `נשמר ב-GitHub כ-${outName}. נוביו ימשוך אותו אוטומטית לפי שם הקובץ.` });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: String(e.message || e) });
  }
};
