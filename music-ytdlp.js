// Adapted from the MIT-licensed Miku music bot's yt-dlp proxy approach.
// Original project: https://github.com/Aryboy240/miku-music-bot
// Copyright (c) 2026 Aryan Kora; see THIRD_PARTY_NOTICES.md.
const { createServer } = require("node:http");
const { createReadStream } = require("node:fs");
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");

const run = promisify(execFile);
const CACHE = process.env.MUSIC_CACHE_DIR || path.join(os.tmpdir(), "zoya-music-cache");
const PROXY = process.env.PROXY_BASE_URL || "http://empyre-discord-bot.railway.internal:8090";
const inFlight = new Map();

function toYtDlpTrack(track, manager, requester) {
  const info = track?.info || {};
  if (info.isStream || String(info.sourceName).toLowerCase() !== "youtube" || !/^[\w-]{11}$/.test(info.identifier || "")) return track;
  if (!manager?.utils?.buildUnresolvedTrack) throw new Error("Lavalink unresolved-track builder is unavailable");
  // Build a real Lavalink-client UnresolvedTrack (including its resolve()
  // method and internal type marker); a plain metadata object is not playable.
  return manager.utils.buildUnresolvedTrack({
    title: info.title,
    author: info.author,
    duration: info.duration,
    artworkUrl: info.artworkUrl,
    identifier: info.identifier,
    uri: PROXY + "/yt/" + info.identifier,
    sourceName: "youtube",
    isSeekable: true,
    isStream: false,
    userData: track.userData
  }, requester || track.requester || track.userData?.requester);
}

async function cachedYouTube(videoId) {
  if (!/^[\w-]{11}$/.test(videoId)) throw new Error("Invalid YouTube video ID");
  if (inFlight.has(videoId)) return inFlight.get(videoId);
  const job = (async () => {
    await fs.mkdir(CACHE, { recursive: true });
    const files = await fs.readdir(CACHE).catch(() => []);
    const existing = files.find(name => name.startsWith("yt-" + videoId + ".") && !name.endsWith(".part"));
    if (existing) return path.join(CACHE, existing);
    const { stdout } = await run("yt-dlp", [
      "--no-warnings", "--ignore-config", "--js-runtimes", "node", "--no-playlist", "--no-progress", "-q",
      "-f", "bestaudio[acodec=opus]/bestaudio[ext=m4a]/bestaudio",
      "-o", path.join(CACHE, "yt-" + videoId + ".%(ext)s"),
      "--print", "after_move:filepath",
      "https://www.youtube.com/watch?v=" + videoId
    ], { timeout: 180000, maxBuffer: 2 * 1024 * 1024 }).catch(error => {
      const line = String(error.stderr || error.message || "yt-dlp failed").split("\n").find(x => /ERROR/i.test(x));
      throw new Error((line || error.message || "yt-dlp failed").slice(0, 280));
    });
    const file = stdout.trim().split("\n").pop();
    if (!file || !file.startsWith(CACHE)) throw new Error("yt-dlp did not return a cached audio file");
    await fs.access(file);
    return file;
  })().finally(() => inFlight.delete(videoId));
  inFlight.set(videoId, job);
  return job;
}

const MIME = { webm: "audio/webm", m4a: "audio/mp4", mp4: "audio/mp4", mp3: "audio/mpeg", opus: "audio/ogg", ogg: "audio/ogg", wav: "audio/wav", flac: "audio/flac" };

async function serveFile(req, res, file) {
  const stat = await fs.stat(file);
  const size = stat.size;
  const range = /bytes=(\d*)-(\d*)/.exec(req.headers.range || "");
  let start = 0, end = size - 1;
  if (range) {
    start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
    end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
    if (start >= size || end < start) {
      res.writeHead(416, { "Content-Range": "bytes */" + size }).end();
      return;
    }
  }
  const ext = path.extname(file).slice(1).toLowerCase();
  res.writeHead(range ? 206 : 200, {
    "Content-Type": MIME[ext] || "application/octet-stream",
    "Accept-Ranges": "bytes",
    "Content-Length": end - start + 1,
    ...(range ? { "Content-Range": "bytes " + start + "-" + end + "/" + size } : {})
  });
  if (req.method === "HEAD") return res.end();
  createReadStream(file, { start, end }).on("error", () => res.destroy()).pipe(res);
}

let server;
function startYtDlpProxy(lavalink) {
  if (server) return server;
  const port = Number(process.env.MUSIC_PROXY_PORT || 8090);
  server = createServer(async (req, res) => {
    const url = new URL(req.url || "/", "http://localhost");
    if (url.pathname === "/health") return res.writeHead(200, { "content-type": "text/plain" }).end("ok");
    const match = /^\/yt\/([\w-]{11})$/.exec(url.pathname);
    if (!match || (req.method !== "GET" && req.method !== "HEAD")) return res.writeHead(404).end();
    try {
      const file = await cachedYouTube(match[1]);
      await serveFile(req, res, file);
    } catch (error) {
      const message = String(error.message || error).slice(0, 300);
      console.error("[MUSIC YT-DLP] Download/proxy failed:", message);
      if (!res.headersSent) res.writeHead(502, { "content-type": "text/plain" }).end(message);
      else res.destroy();
    }
  });
  server.listen(port, "0.0.0.0", () => console.log("[MUSIC YT-DLP] HTTP proxy listening on", port, "for Lavalink", !!lavalink));
  return server;
}

module.exports = { toYtDlpTrack, startYtDlpProxy };
