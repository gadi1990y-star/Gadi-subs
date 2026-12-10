const M = {
  "tt0069658": "The.Young.and.the.Restless",
  "tt38074086": "Guller.ve.Gunahlar" // Sins and Roses,
  "tt0049689": "Guller.ve.Gunahlar" // The Sins of Rose Bernd,
  "tt28313786": "Guller.ve.Gunahlar" // Rose Ayling-Ellis: Signs for Change,
  "tt0143037": "Guller.ve.Gunahlar" // Cutie Pie... Her Loves and Sins,
  "tt0322014": "Guller.ve.Gunahlar" // Diana Ross Live! The Lady Sings... Jazz & Blues: Stolen Moments,
  "tt0390438": "Guller.ve.Gunahlar" // Roses Sing on New Snow,
  "tt0106216": "Guller.ve.Gunahlar" // Acting on Impulse,
  "tt8114882": "Guller.ve.Gunahlar" // Rosen sind Rot
};

let treeCache = { ts: 0, files: [] };

async function getRepoFiles() {
  if (Date.now() - treeCache.ts < 60000 && treeCache.files.length) {
    return treeCache.files;
  }
  const r = await fetch("https://api.github.com/repos/gadi1990y-star/Gadi-subs/git/trees/main?recursive=1", {
    headers: { "User-Agent": "Gadi-subs-addon" }
  });
  if (!r.ok) return treeCache.files;
  const data = await r.json();
  treeCache = {
    ts: Date.now(),
    files: (data.tree || []).filter(f => f.type === "blob" && f.path.toLowerCase().endsWith(".srt")).map(f => f.path)
  };
  return treeCache.files;
}

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  try {
    const m = decodeURIComponent(req.url || "").match(/\/subtitles\/series\/([^/.]+)/i);
    if (!m) return res.json({ subtitles: [] });
    const [id, s, e] = m[1].split(":");
    const show = M[id];
    if (!show || !s || !e) return res.json({ subtitles: [] });

    const sN = parseInt(s, 10);
    const s2 = s.padStart(2, "0");
    const e2 = e.padStart(2, "0");
    const e3 = e.padStart(3, "0");

    const files = await getRepoFiles();
    const prefix = `subs/${show}/`;
    const epRegex = new RegExp(`(?:^|[^0-9a-z])s0?${sN}e(?:0?${parseInt(e, 10)}|${e2}|${e3})(?:[^0-9]|$)`, "i");

    const matched = files.filter(p => {
      if (!p.toLowerCase().startsWith(prefix.toLowerCase())) return false;
      const fileName = p.split("/").pop();
      return epRegex.test(fileName);
    });

    const subs = matched.map((p, idx) => {
      const fn = p.split("/").pop();
      const encodedPath = p.split("/").map(encodeURIComponent).join("/");
      return {
        id: `gadi-${s2}-${e2}-${idx}`,
        url: `https://raw.githubusercontent.com/gadi1990y-star/Gadi-subs/main/${encodedPath}`,
        lang: "heb",
        SubFileName: fn
      };
    });

    return res.json({ subtitles: subs });
  } catch (err) {
    return res.json({ subtitles: [] });
  }
}
