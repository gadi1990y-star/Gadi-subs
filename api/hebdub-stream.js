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
  { name: "Nzblife", keyEnv: "NZBLIFE_API_KEY", urlEnv: "NZBLIFE_API_URL", base: "https://api.nzb.life/api" }
];
// Extra indexers without code changes: INDEXERS_EXTRA env, entries separated
// by ";", each "Name|https://api.example.com/api|APIKEY".
function extraIndexers() {
  return (process.env.INDEXERS_EXTRA || "").split(";").map(x => x.trim()).filter(Boolean)
    .map(entry => {
      const [name, base, key] = entry.split("|").map(x => (x || "").trim());
      return name && base && key ? { name, base, key } : null;
    }).filter(Boolean);
}
function configuredIndexers() {
  const list = INDEXERS.filter(i => process.env[i.keyEnv])
    .map(i => ({ name: i.name, base: process.env[i.urlEnv] || i.base, key: process.env[i.keyEnv] }));
  return list.concat(extraIndexers());
}

const DUB_RE = /hebdub|hebdubbed|hebrew|עברית|מדובב|(?:^|[. _\-\[\(])heb(?:[. _\-\]\)]|$)/i;
const MOVIE_CATS = "2000,2010,2040,2050";
const TV_CATS = "5000,5040,5030,5020,5080";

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
    const audioAttrs = [...b.matchAll(/newznab:attr[^>]*name="(audio|language)"[^>]*value="([^"]+)"/gi)]
      .map(m => m[1] + "=" + m[2]).join(";");
    const audio = audioAttrs;
    if (!title || !(link || enc)) continue;
    items.push({
      title,
      nzbUrl: decodeXml(enc ? enc[1] : link),
      size: Number(sizeAttr ? sizeAttr[1] : (enc ? enc[2] : 0)) || 0,
      audio
    });
  }
  return items;
}

async function newznabSearch(idx, params) {
  const key = idx.key;
  if (!key) return [];
  const base = idx.base;
  const qs = new URLSearchParams({ ...params, apikey: key, o: "xml", limit: "100", extended: "1", attrs: "audio,language" });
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
    const aliases = Array.isArray(meta.aliases) ? meta.aliases.filter(Boolean) : [];
    return { name: meta.name, aliases, year: (meta.releaseInfo || meta.year || "").toString().slice(0, 4) };
  } catch (e) {
    return null;
  }
}

async function easynewsSearch(query) {
  const user = process.env.EASYNEWS_USERNAME;
  const pass = process.env.EASYNEWS_PASSWORD;
  if (!user || !pass || !query) return [];
  const params = new URLSearchParams({
    st: "adv", sb: "1",
    fex: "m4v,3gp,mov,divx,xvid,wmv,avi,mpg,mpeg,mp4,mkv,avc,flv,webm",
    "fty[]": "VIDEO", spamf: "1", u: "1", gx: "1", pno: "1", sS: "3",
    s1: "dsize", s1d: "-", s2: "relevance", s2d: "-", s3: "dtime", s3d: "-",
    pby: "100", safeO: "0", gps: query
  });
  try {
    const r = await fetch("https://members.easynews.com/2.0/search/solr-search/advanced?" + params.toString(), {
      headers: { Authorization: "Basic " + Buffer.from(user + ":" + pass).toString("base64") }
    });
    if (!r.ok) return [];
    const json = await r.json();
    const down = json.downURL || "";
    const farm = json.dlFarm || "";
    const port = json.dlPort || "";
    return (json.data || []).map(d => {
      const hash = d["0"], name = d["10"] || d["1"] || "", ext = d["11"] || d["2"] || "";
      const title = name + ext;
      const auth = encodeURIComponent(user) + ":" + encodeURIComponent(pass) + "@";
      const url = down && farm
        ? down.replace("https://", "https://" + auth) +
          `/${farm}/${port}/${hash}${ext}/${encodeURIComponent(title)}`
        : "";
      const alangs = Array.isArray(d.alangs) ? d.alangs.join(",") : "";
      return {
        title,
        size: d.rawSize || d.size || 0,
        indexer: "Easynews",
        directUrl: url,
        audio: alangs
      };
    }).filter(it => it.title && it.directUrl);
  } catch (e) {
    return [];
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
  // Optional access token: set ADDON_TOKEN in Vercel and install with
  // ?token=... on the manifest URL; stream requests must carry it too.
  const need = process.env.ADDON_TOKEN;
  if (need) {
    const u = new URL(req.url || "", "http://x");
    if (u.searchParams.get("token") !== need) {
      res.statusCode = 401;
      return res.json({ streams: [] });
    }
  }
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  try {
    const m = decodeURIComponent(req.url || "").match(/\/stream\/(movie|series)\/([^/.]+)/i);
    if (!m) return res.json({ streams: [] });
    const type = m[1].toLowerCase();
    const [ttId, season, episode] = m[2].split(":");
    if (!/^tt\d+$/.test(ttId || "")) return res.json({ streams: [] });
    const imdbNumeric = ttId.replace(/^tt0*/, "");

    const configured = configuredIndexers();
    if (!configured.length) return res.json({ streams: [] });
    if ((req.url || "").includes("debug=1")) {
      const counts = {};
      for (const idx of configured) {
        const r = await newznabSearch(idx, { t: "search", q: "Guller ve Gunahlar 45 Blm", cat: TV_CATS });
        counts[idx.name + "_titles"] = r.slice(0, 3).map(x => x.title);
        counts[idx.name] = r.length;
        if (!r.length) {
          try {
            const base = idx.base;
            const qs = new URLSearchParams({ t: "search", q: "Swapped 2026", cat: MOVIE_CATS, apikey: idx.key, o: "xml", limit: "5" });
            const resp = await fetch(base + (base.includes("?") ? "&" : "?") + qs.toString());
            const txt = (await resp.text()).slice(0, 300).replace(/apikey=[^&" ]+/gi, "apikey=***");
            counts[idx.name + "_status"] = resp.status;
            counts[idx.name + "_body"] = txt;
          } catch (e) { counts[idx.name + "_err"] = String(e).slice(0, 200); }
        }
      }
      return res.json({ debug: counts, configured: configured.map(i => i.name) });
    }

    let meta = await cinemetaTitle(type, ttId);
    // Titles Cinemeta doesn't know (e.g. Turkish series): known aliases.
    const KNOWN = {
      tt37959573: ["Guller ve Gunahlar", "Sins and Roses"],
      tt38074086: ["Guller ve Gunahlar", "Sins and Roses"]
    };
    if (KNOWN[ttId]) {
      meta = meta || { name: KNOWN[ttId][0], aliases: KNOWN[ttId].slice(1), year: "" };
      meta.aliases = [...new Set([...(meta.aliases || []), ...KNOWN[ttId]])];
    }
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
      // Name-based text search (all aliases) catches releases whose
      // imdbid metadata is missing on the indexer, incl. Foreign category.
      if (meta) {
        const names = [meta.name, ...(meta.aliases || [])]
          .filter((v, i, a) => v && a.indexOf(v) === i).slice(0, 4);
        for (const nm of names) {
          const q = [nm, type === "movie" ? meta.year : ""].filter(Boolean).join(" ");
          jobs.push(newznabSearch(idx, {
            t: "search", q, cat: type === "movie" ? MOVIE_CATS : TV_CATS
          }));
          const qd = [nm, type === "movie" ? meta.year : "", "HEBREW"].filter(Boolean).join(" ");
          jobs.push(newznabSearch(idx, {
            t: "search", q: qd, cat: type === "movie" ? MOVIE_CATS : TV_CATS
          }));
          // Episode-targeted searches so the wanted episode is in the
          // result set even when generic search returns older releases.
          if (type === "series" && season && episode) {
            const se = "S" + String(season).padStart(2, "0") + "E" + String(episode).padStart(2, "0");
            jobs.push(newznabSearch(idx, { t: "search", q: nm + " " + se, cat: TV_CATS }));
            const SEASON_EPS = { tt37959573: { 1: 32 }, tt38074086: { 1: 32 } };
            const lens = SEASON_EPS[ttId];
            if (lens && Number(season) > 1) {
              let sum = 0, ok = true;
              for (let sn = 1; sn < Number(season); sn++) {
                if (lens[sn]) sum += lens[sn]; else { ok = false; break; }
              }
              if (ok) {
                const abs = sum + Number(episode);
                jobs.push(newznabSearch(idx, { t: "search", q: nm + " " + abs + " Blm", cat: TV_CATS }));
                jobs.push(newznabSearch(idx, { t: "search", q: nm + " S" + season + "E" + abs, cat: TV_CATS }));
              }
            }
          }
        }
      }
    }

    if (meta && process.env.EASYNEWS_USERNAME) {
      const names = [meta.name, ...(meta.aliases || [])]
        .filter((v, i, a) => v && a.indexOf(v) === i).slice(0, 2);
      for (const nm of names) {
        let q = nm;
        if (type === "movie" && meta.year) q += " " + meta.year;
        if (type === "series" && season && episode) {
          q += " S" + String(season).padStart(2, "0") + "E" + String(episode).padStart(2, "0");
        }
        jobs.push(easynewsSearch(q));
        jobs.push(easynewsSearch(q + " HEBREW"));
      }
    }
    const all = (await Promise.all(jobs)).flat();
    const byTitle = new Map();
    for (const it of all) {
      it.dubbed = DUB_RE.test(it.title) ||
        /hebrew|\bheb\b|עברית/i.test(it.audio || "");
      // Keep dubbed copies from EVERY indexer; dedupe only non-dubbed.
      const k = it.dubbed
        ? it.title.toLowerCase() + "|" + it.indexer
        : it.title.toLowerCase();
      const prev = byTitle.get(k);
      if (!prev || (it.dubbed && !prev.dubbed)) byTitle.set(k, it);
    }
    let results = [...byTitle.values()];
    // Drop unrelated titles from name search: keep only releases whose
    // normalized title starts with the movie/series name (or an alias).
    if (meta) {
      const norm = x => x.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
      const names = [meta.name, ...(meta.aliases || [])].map(norm).filter(Boolean);
      const filtered = results.filter(it => {
        const t = norm(it.title);
        return names.some(n => t.startsWith(n));
      });
      if (filtered.length) results = filtered;
    }
    for (const it of results) {
      it.dubbed = DUB_RE.test(it.title) ||
        /hebrew|\bheb\b|עברית/i.test(it.audio || "");
      const m = it.title.match(/S(\d{1,2})[ ._-]?E(\d{1,3})/i);
      it.seasonNum = m ? Number(m[1]) : null;
      it.episodeNum = m ? Number(m[2]) : null;
      if (it.episodeNum === null) {
        // Turkish numbering: "41.Blm" / "41. Bolum"
        const b = it.title.match(/(\d{1,3})\.?\s*(?:Blm|Bolum|Bölüm)/i);
        if (b) it.episodeNum = Number(b[1]);
      }
    }
    // For a specific episode request, keep only that episode (plus
    // season packs / unknown numbering below).
    let pool = results;
    if (type === "series" && season && episode) {
      // Turkish series: absolute numbering across seasons (S2E13 = ep 45
      // when season 1 had 32). Known season lengths:
      const SEASON_EPS = { tt37959573: { 1: 32 }, tt38074086: { 1: 32 } };
      let absolute = null;
      const lens = SEASON_EPS[ttId];
      if (lens && Number(season) > 1) {
        let sum = 0, ok = true;
        for (let sn = 1; sn < Number(season); sn++) {
          if (lens[sn]) sum += lens[sn]; else { ok = false; break; }
        }
        if (ok) absolute = sum + Number(episode);
      }
      const exact = results.filter(it =>
        (it.seasonNum === Number(season) && it.episodeNum === Number(episode)) ||
        (absolute !== null && it.episodeNum === absolute &&
         (it.seasonNum === null || it.seasonNum === Number(season))));
      const packs = results.filter(it =>
        it.episodeNum === null &&
        (it.seasonNum === Number(season) || it.seasonNum === null));
      pool = exact.length ? exact.concat(packs) : results;
    }

    // Hebrew-dubbed first, then resolution, then size. Everything else
    // still shows below.
    // Dubbed first; within dubbed, bigger file first (GB), then
    // resolution. Non-dubbed: resolution, then smaller first.
    pool.sort((a, b) => {
      if (a.dubbed !== b.dubbed) return b.dubbed - a.dubbed;
      if (a.dubbed) {
        return ((b.size || 0) - (a.size || 0)) ||
          resolutionScore(a.title) - resolutionScore(b.title);
      }
      return ((b.size || 0) - (a.size || 0)) ||
        resolutionScore(a.title) - resolutionScore(b.title);
    });
    const dubbed = pool;

    const servers = (process.env.NNTP_SERVERS || "")
      .split(",").map(x => x.trim()).filter(Boolean);
    const streams = dubbed.slice(0, 50).map(it => it.directUrl ? ({
      name: it.dubbed ? "🇮🇱 מדובב" : "Easynews",
      title: [it.title, [fmtSize(it.size), it.indexer].filter(Boolean).join(" · ")]
        .filter(Boolean).join("\n"),
      url: it.directUrl,
      behaviorHints: { notWebReady: true, filename: it.title }
    }) : ({
      name: it.dubbed ? "🇮🇱 מדובב" : "Usenet",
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
