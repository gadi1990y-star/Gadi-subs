// GET /manifest.json - Nuvio addon manifest
module.exports = (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Content-Type', 'application/json');
  res.json({
    id: 'yr-srt-upload',
    version: '1.0.0',
    name: 'צעירים חסרי מנוח - כתוביות שלי',
    description: 'כתוביות שהעליתי לאתר - נמשכות מ-GitHub לפי שם קובץ',
    resources: ['subtitles'],
    types: ['series'],
    idPrefixes: ['tt'],
    catalogs: []
  });
};
