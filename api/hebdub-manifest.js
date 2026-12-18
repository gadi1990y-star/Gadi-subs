// GET /hebdub/manifest.json - manifest for the Hebrew-dubbed streams addon.
// Separate addon from the subtitles addon (api/manifest.js); install both in Nuvio.
module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  const need = process.env.ADDON_TOKEN;
  if (need) {
    const u = new URL(req.url || '', 'http://x');
    if (u.searchParams.get('token') !== need) {
      res.statusCode = 401;
      return res.json({ error: 'unauthorized' });
    }
  }
  res.setHeader('Content-Type', 'application/json');
  return res.json({
    id: "gadi-hebdub",
    version: "2.0.0",
    name: "גדי & Meta - Usenet",
    description: "חיפוש Usenet בכל הקטגוריות, מדובב עברית ראשון",
    resources: ["stream"],
    types: ["movie", "series"],
    idPrefixes: ["tt"],
    catalogs: []
  });
};
