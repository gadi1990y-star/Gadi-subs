// GET /api/aio-fetch?imdb=tt0069658&season=51&episode=192
module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Content-Type', 'application/json');
  if (req.method === 'OPTIONS') return res.status(200).end();
  try {
    const url = new URL(req.url, 'http://localhost');
    const imdb = url.searchParams.get('imdb') || 'tt0069658';
    const season = url.searchParams.get('season');
    const episode = url.searchParams.get('episode');
    if (!season || !episode) return res.status(400).json({ ok: false, error: 'חסר season או episode' });

    const aioBase = process.env.AIO_ADDON_URL || 'https://aiostreams.elfhosted.com/stremio/2d6ee141-611d-4ffe-a2e0-39651000a10c/eyJpIjoiSng5TnFmTFN6Vld6a1A5dUdPWUVMZz09IiwiZSI6IlJpaVBwcDcxZFNVa0l1bkhab09ONmc9PSIsInQiOiJhIn0';
    const target = `${aioBase.replace(/\/manifest\.json$/i, '')}/stream/series/${imdb}:${season}:${episode}.json`;

    const r = await fetch(target, { headers: { 'User-Agent': 'gadi-subs-addon' } });
    if (!r.ok) return res.status(r.status).json({ ok: false, error: `AIOStreams החזיר שגיאה ${r.status}` });

    const data = await r.json();
    const streams = data.streams || [];
    const easynews = streams.find(s => ((s.name || '') + ' ' + (s.description || '')).toLowerCase().includes('easynews') && s.url) || streams.find(s => s.url);

    if (!easynews) {
      return res.json({ ok: false, error: 'לא נמצא סטרים זמין ב-Easynews לפרק זה', totalStreams: streams.length });
    }
    return res.json({
      ok: true,
      title: easynews.title || easynews.description || easynews.name || 'Easynews Stream',
      url: easynews.url,
      totalStreams: streams.length
    });
  } catch (e) {
    return res.status(500).json({ ok: false, error: String(e.message || e) });
  }
};
