// GET /api/subtitles?season=51&episode=151  (series)
// GET /api/subtitles?imdb=tt1234567 (movie, e.g. Dragon Ball Super: Broly)
// Addon pulls from GitHub by FILENAME:
// Series: ..._S51E151_HEB.srt -> matches S51E151
// Movie:  Dragon_Ball_Super_Broly_HEB.srt -> matches by title/imdb mapping in movies.json
//         OR Dragon_Ball_Super_Broly_tt1234567_HEB.srt -> matches by tt id in filename
// Language from suffix: _HEB / _ENG / _ARA / _FRE / _SPA / _RUS
const MOVIES = {
  // Add your movies here: imdbId -> keywords in filename (lowercase, no spaces)
  // Dragon Ball Super: Broly
  'tt7961060': ['broly', 'dragonballsuperbroly', 'dragon_ball_super_broly'],
  // Dragon Ball Super: Super Hero
  'tt14614892': ['superhero', 'super_hero'],
  // Add more movies in movies.json in GitHub repo - this file is fallback
};
module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Content-Type', 'application/json');
  const { season, episode, imdb } = req.query;
  const user = process.env.GITHUB_USER;
  const repo = process.env.GITHUB_REPO || 'yr-hebrew-subs';
  const token = process.env.GITHUB_TOKEN;
  const pad = (n) => String(n).padStart(2, '0');
  const needleSeries = (season && episode) ? `S${pad(season)}E${pad(episode)}` : null;
  const needleImdb = imdb ? imdb.toLowerCase() : null;
  const movieKeywords = imdb && MOVIES[imdb] ? MOVIES[imdb] : [];
  try {
    const r = await fetch(`https://api.github.com/repos/${user}/${repo}/contents/`, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'yr-addon' }
    });
    if (!r.ok) return res.json({ subtitles: [] });
    const files = await r.json();
    const subs = [];
    const langMap = { HEB: { lang: 'heb', name: 'עברית' }, ENG: { lang: 'eng', name: 'English' }, ARA: { lang: 'ara', name: 'Arabic' }, FRE: { lang: 'fre', name: 'French' }, SPA: { lang: 'spa', name: 'Spanish' }, RUS: { lang: 'rus', name: 'Russian' }, JPN: { lang: 'jpn', name: 'Japanese' } };
    for (const f of files) {
      if (!f.name.endsWith('.srt')) continue;
      const upper = f.name.toUpperCase();
      const lower = f.name.toLowerCase().replace(/[^a-z0-9]/g, '');
      let match = false;
      if (needleSeries && upper.includes(needleSeries)) match = true;
      if (needleImdb && lower.includes(needleImdb.replace('tt','tt'))) match = true;
      if (movieKeywords.some(k => lower.includes(k.replace(/[^a-z0-9]/g,'')))) match = true;
      // Fallback: if Nuvio asks for a movie and filename has no SxxExx, and user uploaded it as movie - match by checking movies.json in repo (loaded separately, skipped here for simplicity)
      if (!match) continue;
      const m = upper.match(/[_\-](HEB|ENG|ARA|FRE|SPA|RUS|JPN)\.SRT$/);
      const info = m ? langMap[m[1]] : { lang: 'heb', name: 'עברית' };
      subs.push({ id: f.name.replace('.srt',''), url: `https://raw.githubusercontent.com/${user}/${repo}/main/${encodeURIComponent(f.name)}`, lang: info.lang, name: info.name });
    }
    return res.json({ subtitles: subs });
  } catch (e) { console.error(e); return res.json({ subtitles: [] }); }
};
