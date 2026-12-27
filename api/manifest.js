// GET /api/manifest - returns manifest.json for Nuvio
module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Content-Type', 'application/json');
  return res.json({
    id: "gadi-subs",
    version: "2.1.0",
    name: "Gadi Subs - עברית",
    description: "כתוביות עברית דינמיות - סורק את Gadi-subs לפי SxxExx",
    resources: ["subtitles"],
    types: ["series", "movie"],
    idPrefixes: ["tt", "tmdb"],
    catalogs: []
  });
};
