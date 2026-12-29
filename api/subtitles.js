const M = {
  "tt39395275": "dragon ball beerus",
  "tt8433216": "dragon ball beerus",
  "tt15451622": "dragon ball beerus",
  "tt4663062": "dragon ball beerus",
  "tt39796923": "dragon ball beerus",
  "tt4644488": "dragon ball beerus",
  "tt38073688": "dragon ball beerus",
  "tt36264308": "dragon ball beerus",
  "tt0069658": "The.Young.and.the.Restless",
  "tt37959573": "Guller.ve.Gunahlar",
  "tt38074086": "Guller.ve.Gunahlar",
  "tt31589662": "Georgie.and.Mandys.First.Marriage",
  "tt23791028": "Kan.Cicekleri"
};

// Movies: IMDb id -> repo folder + subtitle language. English movie
// subtitles live under "english subs/", not in the Hebrew "subs/" tree,
// and must be served with their real language, never as "heb".
const MOVIES = {
  "tt43612870": { dir: "english subs/Kupa Rashit The Movie", lang: "eng" }, // קופה ראשית: הסרט
  "tt12839480": { dir: "english subs/Saving Shuli", lang: "eng" }, // לשחרר את שולי (2021)
  "tt37624414": { dir: "english subs/Saving Shuli San", lang: "eng" } // לשחרר את שולי סאן (2025)
};

// Nuvio sends some series with a TMDB id (Guller ve Gunahlar arrives as
// tmdb:300388:2:15), so resolve tmdb:<id> to IMDb before the lookup --
// otherwise this addon returns nothing and another addon's Hebrew shows.
const KNOWN_TMDB = { "300388": "tt38074086", "219290": "tt23791028" };
const tmdbCache = new Map();
async function resolveTmdb(tmdbId) {
  if (KNOWN_TMDB[tmdbId]) return KNOWN_TMDB[tmdbId];
  const hit = tmdbCache.get(tmdbId);
  if (hit && Date.now() - hit.at < 6 * 3600 * 1000) return hit.ttId;
  let ttId = null;
  try {
    const r = await fetch("https://tmdb.elfhosted.com/meta/series/tmdb:" + tmdbId + ".json",
      { signal: AbortSignal.timeout(2500) });
    if (r.ok) {
      const d = await r.json();
      const cand = d && d.meta && (d.meta.imdb_id || d.meta.id);
      if (/^tt\d+$/.test(cand || "")) ttId = cand;
    }
  } catch (e) {}
  tmdbCache.set(tmdbId, { at: Date.now(), ttId });
  return ttId;
}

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
    const movie = decodeURIComponent(req.url || "").match(/\/subtitles\/movie\/([^/.]+)/i);
    if (movie) {
      const entry = MOVIES[movie[1]];
      if (!entry) return res.json({ subtitles: [] });
      const files = await getRepoFiles();
      const prefix = entry.dir + "/";
      const matched = files.filter(p =>
        p.toLowerCase().startsWith(prefix.toLowerCase()));
      const subs = matched.map((p, idx) => ({
        id: `gadi-movie-${movie[1]}-${idx}`,
        url: `https://raw.githubusercontent.com/gadi1990y-star/Gadi-subs/main/${p.split("/").map(encodeURIComponent).join("/")}`,
        lang: entry.lang,
        SubFileName: p.split("/").pop()
      }));
      return res.json({ subtitles: subs });
    }
    const m = decodeURIComponent(req.url || "").match(/\/subtitles\/series\/([^/.]+)/i);
    if (!m) return res.json({ subtitles: [] });
    const parts = m[1].split(":");
    let id, s, e;
    if (parts[0] === "tmdb") {
      id = await resolveTmdb(parts[1]);
      s = parts[2]; e = parts[3];
    } else {
      [id, s, e] = parts;
    }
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
