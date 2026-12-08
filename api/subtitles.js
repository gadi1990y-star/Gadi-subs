const SERIES_MAP = {
  "tt0069658": "The.Young.and.the.Restless"
};

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Headers", "*");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  if (req.method === "OPTIONS") return res.status(200).end();
  try {
    const m = decodeURIComponent(req.url || "").match(/\/subtitles\/([^/]+)\/([^/.]+)(?:\.json)?/i);
    if (!m || m[1] !== "series") return res.status(200).json({ subtitles: [] });
    const p = m[2].split(":");
    const imdb = p[0];
    if (!p[1] || !p[2] || !SERIES_MAP[imdb]) return res.status(200).json({ subtitles: [] });
    const show = SERIES_MAP[imdb];
    const sNum = parseInt(p[1], 10);
    const s = p[1].padStart(2, "0"), e2 = p[2].padStart(2, "0"), e3 = p[2].padStart(3, "0");
    const base = `https://raw.githubusercontent.com/gadi1990y-star/Gadi-subs/main/subs/${show}/Season%20${sNum}`;
    const files = [`${show}.S${s}E${e2}.HEB.srt`, `${show}.S${s}E${e3}.HEB.srt`];
    const subs = [];
    for (const fn of files) {
      const url = `${base}/${fn}`;
      if ((await fetch(url, { method: "HEAD" })).ok) {
        subs.push({ id: `gadi-${s}-${e2}`, url, lang: "heb", SubFileName: fn });
        break;
      }
    }
    return res.status(200).json({ subtitles: subs });
  } catch (e) { return res.status(200).json({ subtitles: [] }); }
}