// GET /api/subtitles.js - Dynamic Stremio subtitles endpoint for Nuvio
// Nuvio calls: /subtitles/series/:id.json where id = ttXXXX:Season:Episode  e.g. tt0574496:51:169
// This scans GitHub repo Gadi-subs for *.srt files containing S51E169 and returns them.
// Also supports query: /api/subtitles?season=51&episode=169  or  ?sxxexx=S51E169

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Content-Type', 'application/json');
  if (req.method === 'OPTIONS') return res.status(200).end();
  try {
    const url = new URL(req.url, 'http://localhost');
    // Try to get SxxExx from query or from path
    let sxxexx = (url.searchParams.get('sxxexx') || url.searchParams.get('episodeId') || '').toUpperCase();
    let season = url.searchParams.get('season');
    let episode = url.searchParams.get('episode');

    // Parse Stremio path: /subtitles/series/tt123:51:169.json  -> req.url contains it when using vercel rewrite
    // Also Vercel passes /api/subtitles? id in query if rewrite uses ?id=
    const rawId = url.searchParams.get('id') || url.searchParams.get('type') || '';
    const pathParts = url.pathname.split('/');
    // Look for something like tt...:51:169 in path or query
    const combined = req.url + ' ' + JSON.stringify(req.query || {});
    const m = combined.match(/:(\d{1,3}):(\d{1,3})/);
    if (m) { season = m[1]; episode = m[2]; }
    // Also S51E169 directly in URL
    const m2 = combined.match(/S(\d{1,3})E(\d{1,3})/i);
    if (m2) { season = m2[1]; episode = m2[2]; }

    if (!sxxexx && season && episode) {
      sxxexx = 'S' + String(season).padStart(2,'0') + 'E' + String(episode).padStart(2,'0');
    }
    if (!sxxexx) {
      // No episode - return empty, Nuvio will show no subs (not error)
      return res.json({ subtitles: [] });
    }

    const token = process.env.GITHUB_TOKEN;
    const user = process.env.GITHUB_USER || 'gadi1990y-star';
    const repo = process.env.GITHUB_REPO || 'Gadi-subs';
    // Public repo - try WITH token first, if 401 (token expired) try WITHOUT token
    let listRes = null;
    const headers = { Accept: 'application/vnd.github+json', 'User-Agent': 'gadi-subs-addon' };
    if (token) headers.Authorization = `Bearer ${token}`;
    listRes = await fetch(`https://api.github.com/repos/${user}/${repo}/contents/`, { headers });
    if (!listRes.ok && token) {
      console.log('GitHub with token failed ' + listRes.status + ', retrying without token (public repo)');
      const headers2 = { Accept: 'application/vnd.github+json', 'User-Agent': 'gadi-subs-addon' };
      listRes = await fetch(`https://api.github.com/repos/${user}/${repo}/contents/`, { headers: headers2 });
    }
    if (!listRes.ok) {
      console.error('GitHub list failed', listRes.status);
      // Return debug info so user sees token problem, not just empty
      if (url.searchParams.get('debug') === '1') {
        return res.json({ debug: true, sxxexx, error: 'GitHub list failed ' + listRes.status + ' - token expired? repo=' + user + '/' + repo });
      }
      return res.json({ subtitles: [] });
    }
    const files = await listRes.json();
    if (url.searchParams.get('debug') === '1') {
      return res.json({ debug: true, sxxexx, totalFiles: files.length, allNames: files.map(f=>f.name) });
    }
    const subs = [];
    for (const f of files) {
      if (f.type !== 'file') continue;
      // Accept .srt AND files without extension that end with _HEB (user forgot .srt)
      const isSrt = f.name.toLowerCase().endsWith('.srt') || /_(HEB|ENG|TUR|ARA)$/i.test(f.name);
      if (!isSrt) continue;
      if (!f.name.toUpperCase().includes(sxxexx)) continue;
      // Language from suffix _HEB / _ENG / _TUR etc, default HEB
      const langM = f.name.match(/_(HEB|ENG|TUR|ARA|FRE|SPA|RUS)(\.srt)?$/i);
      const langCode = (langM ? langM[1].toLowerCase() : 'heb');
      const langName = langCode === 'heb' ? 'עברית' : langCode === 'eng' ? 'English' : langCode.toUpperCase();
      subs.push({
        id: `gadi-${sxxexx.toLowerCase()}-${langCode}`,
        url: `https://raw.githubusercontent.com/${user}/${repo}/main/${encodeURIComponent(f.name)}`,
        lang: langCode === 'heb' ? 'heb' : langCode,
        name: `${langName} (Gadi)`,
      });
    }
    return res.json({ subtitles: subs });
  } catch (e) {
    console.error(e);
    return res.json({ subtitles: [] });
  }
};
