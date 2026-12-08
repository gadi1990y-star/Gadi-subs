export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Headers", "*");
  res.setHeader("Content-Type", "application/json; charset=utf-8");

  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }

  try {
    const rawUrl = req.url || "";
    const decoded = decodeURIComponent(rawUrl);

    // חילוץ type ו-id מנתיב הבקשה (למשל /subtitles/series/tt0069658:52:36.json)
    const match = decoded.match(/\/subtitles\/([^/]+)\/([^/.]+)(?:\.json)?/i);
    if (!match) {
      return res.status(200).json({ subtitles: [] });
    }

    const type = match[1];
    const fullId = match[2];
    const parts = fullId.split(":");
    const imdbId = parts[0];
    const season = parts[1] ? parseInt(parts[1], 10) : null;
    const episode = parts[2] ? parseInt(parts[2], 10) : null;

    const OWNER = "gadi1990y-star";
    const REPO = "Gadi-subs";
    const BRANCH = "main";

    const headers = {
      "User-Agent": "gadi-subs-addon",
      "Accept": "application/vnd.github.v3+json"
    };
    if (process.env.GITHUB_TOKEN) {
      headers["Authorization"] = `Bearer ${process.env.GITHUB_TOKEN}`;
    }

    // סריקה רקורסיבית של כל הקבצים והתיקיות בריפו
    const treeRes = await fetch(
      `https://api.github.com/repos/${OWNER}/${REPO}/git/trees/${BRANCH}?recursive=1`,
      { headers }
    );

    if (!treeRes.ok) {
      return res.status(200).json({ subtitles: [] });
    }

    const treeData = await treeRes.json();
    const srtItems = (treeData.tree || []).filter(
      (item) => item.type === "blob" && item.path.toLowerCase().endsWith(".srt")
    );

    const matchedSubtitles = [];

    for (const item of srtItems) {
      const fileName = item.path.split("/").pop();
      const encodedPath = item.path.split("/").map(encodeURIComponent).join("/");
      const downloadUrl = `https://raw.githubusercontent.com/${OWNER}/${REPO}/${BRANCH}/${encodedPath}`;

      if (type === "series" && season !== null && episode !== null) {
        // התאמה גמישה ל-S52E01, S52E36, S51E192 וכו'
        const seMatch = fileName.match(/S(\d{1,2})E(\d{1,3})/i);
        if (seMatch) {
          const fSeason = parseInt(seMatch[1], 10);
          const fEpisode = parseInt(seMatch[2], 10);
          if (fSeason === season && fEpisode === episode) {
            matchedSubtitles.push({
              id: `gadi-${item.sha.slice(0, 8)}`,
              url: downloadUrl,
              lang: "heb",
              SubFileName: fileName
            });
          }
        }
      } else if (type === "movie") {
        if (fileName.toLowerCase().includes(imdbId.toLowerCase())) {
          matchedSubtitles.push({
            id: `gadi-${item.sha.slice(0, 8)}`,
            url: downloadUrl,
            lang: "heb",
            SubFileName: fileName
          });
        }
      }
    }

    return res.status(200).json({ subtitles: matchedSubtitles });
  } catch (err) {
    return res.status(200).json({ subtitles: [] });
  }
}
