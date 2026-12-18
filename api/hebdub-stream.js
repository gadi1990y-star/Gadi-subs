// GET /hebdub/stream/{movie|series}/{ttId[:season:episode]}.json
// Hebrew-dubbed Usenet streams addon for Nuvio/Stremio.
//
// Why: Nuvio's built-in Usenet search does not pull the Movies > Foreign
// (2010) category, so Hebrew-dubbed releases (e.g.
// Swapped.2026.HEBREW.1080p.NF.WEB-DL...-ILSTREAM) never show up.
// This addon searches the user's own Newznab indexers across ALL relevant
// categories (incl. 2010) and returns ONLY Hebrew-dubbed releases.
//
// API keys come ONLY from Vercel environment variables (never from code):
//   NZBGEEK_API_KEY, ALTHUB_API_KEY, NZBLIFE_API_KEY
// Optional base-URL overrides: NZBGEEK_API_URL, ALTHUB_API_URL, NZBLIFE_API_URL
// With no key configured the addon cleanly returns { streams: [] }.
//
// NOT YET VERIFIED: whether Nuvio plays an NZB link returned by an addon
// through its built-in Usenet engine. Streams carry the NZB download URL
// (with the indexer API key, as Newznab requires) plus behaviorHints
// filename/notWebReady, which is the most standard shape. Actual playback
// must be tested in Nuvio after installing and setting the env vars.

const INDEXERS = [
  { name: "Nzbgeek", keyEnv: "NZBGEEK_API_KEY", urlEnv: "NZBGEEK_API_URL", base: "https://api.nzbgeek.info/api/" },
  { name: "Althub",  keyEnv: "ALTHUB_API_KEY",  urlEnv: "ALTHUB_API_URL",  base: "https://api.althub.co.za/api" },
  { name: "Nzblife", keyEnv: "NZBLIFE_API_KEY", urlEnv: "NZBLIFE_API_URL", base: "https://api.nzblife.com/api" }
];

const DUB_RE = /hebdub|hebdubbed|hebrew|עברית|מדובב/i;
const MOVIE_CATS = "2000,2010,2040,2050";
const TV_CATS = "5000,5040,5030";

function decodeXml(s) {
  return String(s || "")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, "&").trim();
}

function parseItems(xml) {
  const items = [];
  const blocks = String(xml || "").match(/<item>[\s\S]*?<\/item>/g) || [];
  for (const b of blocks) {
    const title = decodeXml((b.match(/<title>([\s\S]*?)<\/title>/) || [])[1]);
    const link = decodeXml((b.match(/<link>([\s\S]*?)<\/link>/) || [])[1]);
    const enc = b.match(/<enclosure[^>]*url="([^"]+)"[^>]*length="(\d+)"/);
    const sizeAttr = b.match(/newznab:attr[^>]*name="size"[^>]*value="(\d+)"/);
    if (!title || !(link || enc)) continue;
    items.push({
      title,
      nzbUrl: decodeXml(enc ? enc[1] : link),
      size: Number(sizeAttr ? sizeAttr[1] : (enc ? enc[2] : 0)) || 0
    });
  }
  return items;
}

async function newznabSearch(idx, params) {
  const key = process.env[idx.keyEnv];
  if (!key) return [];
  const base = process.env[idx.urlEnv] || idx.base;
  const qs = new URLSearchParams({ ...params, apikey: key, o: "xml", limit: "100" });
  const url = base + (base.includes("?") ? "&" : "?") + qs.toString();
  try {
    const r = await fetch(url, { headers: { "User-Agent": "Gadi-HebDub-addon" } });
    if (!r.ok) return [];
    return parseItems(await r.text()).map(it => ({ ...it, indexer: idx.name }));
  } catch (e) {
    return [];
  }
}

async function cinemetaTitle(type, ttId) {
  try {
    const r = await fetch(`https://v3-cinemeta.strem.io/meta/${type}/${ttId}.json`);
    if (!r.ok) return null;
    const data = await r.json();
    const meta = data && data.meta;
    if (!meta || !meta.name) return null;
    return { name: meta.name, year: (meta.releaseInfo || meta.year || "").toString().slice(0, 4) };
  } catch (e) {
    return null;
  }
}

function resolutionScore(title) {
  const t = title.toLowerCase();
  if (t.includes("1080p")) return 0;      // best for kids / TV
  if (t.includes("720p")) return 1;
  if (t.includes("2160p") || t.includes("4k")) return 2;
  if (t.includes("480p")) return 3;
  return 4;
}

function fmtSize(bytes) {
  if (!bytes) return "";
  const gb = bytes / 1e9;
  return gb >= 1 ? gb.toFixed(1) + " GB" : Math.round(bytes / 1e6) + " MB";
}

module.exports = async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  try {
    const m = decodeURIComponent(req.url || "").match(/\/stream\/(movie|series)\/([^/.]+)/i);
    if (!m) return res.json({ streams: [] });
    const type = m[1].toLowerCase();
    const [ttId, season, episode] = m[2].split(":");
    if (!/^tt\d+$/.test(ttId || "")) return res.json({ streams: [] });
    const imdbNumeric = ttId.replace(/^tt0*/, "");

    const configured = INDEXERS.filter(i => process.env[i.keyEnv]);
    if (!configured.length) return res.json({ streams: [] });

    const meta = await cinemetaTitle(type, ttId);
    const jobs = [];
    for (const idx of configured) {
      if (type === "movie") {
        jobs.push(newznabSearch(idx, { t: "movie", imdbid: imdbNumeric, cat: MOVIE_CATS }));
      } else {
        const p = { t: "tvsearch", imdbid: imdbNumeric, cat: TV_CATS };
        if (season) p.season = season;
        if (episode) p.ep = episode;
        jobs.push(newznabSearch(idx, p));
      }
      // Text search with dub keywords catches Foreign-category releases
      // whose imdbid metadata is missing on the indexer.
      if (meta) {
        const q = [meta.name, type === "movie" ? meta.year : "", "HEBREW"].filter(Boolean).join(" ");
        jobs.push(newznabSearch(idx, {
          t: "search", q, cat: type === "movie" ? MOVIE_CATS : TV_CATS
        }));
      }
    }

    const all = (await Promise.all(jobs)).flat();
    const seen = new Set();
    const dubbed = all.filter(it => {
      if (!DUB_RE.test(it.title)) return false;
      const k = it.title.toLowerCase();
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });

    dubbed.sort((a, b) =>
      resolutionScore(a.title) - resolutionScore(b.title) ||
      (a.size || 9e12) - (b.size || 9e12)
    );

    const servers = (process.env.NNTP_SERVERS || "")
      .split(",").map(x => x.trim()).filter(Boolean);
    const streams = dubbed.slice(0, 30).map(it => ({
      name: "🇮🇱 מדובב",
      title: [it.title, [fmtSize(it.size), it.indexer].filter(Boolean).join(" · ")]
        .filter(Boolean).join("\n"),
      nzbUrl: it.nzbUrl,
      ...(servers.length ? { servers } : {}),
      behaviorHints: { notWebReady: true, filename: it.title + ".nzb" }
    }));

    return res.json({ streams });
  } catch (err) {
    return res.json({ streams: [] });
  }
};
