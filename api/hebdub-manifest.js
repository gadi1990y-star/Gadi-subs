// GET /hebdub/manifest.json - manifest for the Hebrew-dubbed streams addon.
// Separate addon from the subtitles addon (api/manifest.js); install both in Nuvio.
module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Content-Type', 'application/json');
  return res.json({
    id: "gadi-hebdub",
    version: "1.0.0",
    name: "Gadi HebDub - מדובב עברית",
    description: "גרסאות מדובבות בעברית מ-Usenet (HEBREW/HEBDUB), כולל קטגוריית Foreign",
    resources: ["stream"],
    types: ["movie", "series"],
    idPrefixes: ["tt"],
    catalogs: []
  });
};
