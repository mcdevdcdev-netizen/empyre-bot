"use strict";
const http = require("node:http");
const crypto = require("node:crypto");

const CLIENT_ID = process.env.DISCORD_CLIENT_ID || "1583736984298590230";
const CLIENT_SECRET = process.env.DISCORD_CLIENT_SECRET;
const REDIRECT_URI = process.env.DISCORD_REDIRECT_URI || "https://empyre-discord-bot-production.up.railway.app/auth/discord/callback";
const FRONTEND_ORIGIN = process.env.DASHBOARD_ORIGIN || "https://zoya-bot.pages.dev";
const sessions = new Map();
const oauthStates = new Map();
const COOKIE = "zoya_dash_session";
const MAX_BODY = 24 * 1024;

function send(res, status, data, extra = {}) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...extra });
  res.end(JSON.stringify(data));
}
function parseCookies(req) {
  const out = {};
  for (const part of (req.headers.cookie || "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", chunk => { raw += chunk; if (raw.length > MAX_BODY) { reject(new Error("Request too large")); req.destroy(); } });
    req.on("end", () => { try { resolve(JSON.parse(raw || "{}")); } catch (_) { reject(new Error("Invalid JSON")); } });
    req.on("error", reject);
  });
}
async function discord(path, options = {}) {
  const response = await fetch("https://discord.com/api/v10" + path, options);
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.message || "Discord API error");
  return body;
}
function cleanConfig(cfg = {}) {
  return {
    enabled: cfg.enabled !== false,
    channelId: String(cfg.channelId || ""),
    title: String(cfg.title || "WELCOME TO THE {server}").slice(0, 256),
    description: String(cfg.description || "Welcome {user} to {server}!").slice(0, 4000),
    image: String(cfg.image || "").slice(0, 1000),
    color: String(cfg.color || "7C4DFF").replace(/^#/, "").toUpperCase(),
    footer: String(cfg.footer || "{server}").slice(0, 2048),
    avatar: cfg.avatar !== false
  };
}
function createDashboardServer({ client, welcomeSettings, saveWelcomeSettings }) {
  const server = http.createServer(async (req, res) => {
    const origin = req.headers.origin;
    if (origin && origin !== FRONTEND_ORIGIN && !/^https:\/\/[a-z0-9-]+\.zoya-bot\.pages\.dev$/.test(origin)) {
      return send(res, 403, { error: "Origin not allowed" });
    }
    if (origin) res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Credentials", "true");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, X-Dashboard-CSRF");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, OPTIONS");
    if (req.method === "OPTIONS") { res.writeHead(204); return res.end(); }

    const url = new URL(req.url, "http://localhost");
    if (req.method === "GET" && url.pathname === "/health") return send(res, 200, { ok: true, service: "zoya-dashboard-api" });
    if (!CLIENT_SECRET) return send(res, 503, { error: "Discord OAuth is not configured on the bot service." });

    if (req.method === "GET" && url.pathname === "/auth/discord") {
      const state = crypto.randomBytes(24).toString("hex");
      oauthStates.set(state, Date.now() + 10 * 60 * 1000);
      const auth = new URL("https://discord.com/oauth2/authorize");
      auth.search = new URLSearchParams({ client_id: CLIENT_ID, redirect_uri: REDIRECT_URI, response_type: "code", scope: "identify guilds", state }).toString();
      res.writeHead(302, { Location: auth.toString(), "Cache-Control": "no-store" }); return res.end();
    }
    if (req.method === "GET" && url.pathname === "/auth/discord/callback") {
      const state = url.searchParams.get("state");
      const expires = oauthStates.get(state);
      oauthStates.delete(state);
      if (!state || !expires || expires < Date.now() || !url.searchParams.get("code")) {
        res.writeHead(302, { Location: FRONTEND_ORIGIN + "/dashboard.html?login=failed" }); return res.end();
      }
      try {
        const form = new URLSearchParams({ client_id: CLIENT_ID, client_secret: CLIENT_SECRET, grant_type: "authorization_code", code: url.searchParams.get("code"), redirect_uri: REDIRECT_URI });
        const token = await discord("/oauth2/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: form });
        const me = await discord("/users/@me", { headers: { Authorization: "Bearer " + token.access_token } });
        const sid = crypto.randomBytes(32).toString("hex");
        const csrf = crypto.randomBytes(24).toString("hex");
        sessions.set(sid, { accessToken: token.access_token, refreshToken: token.refresh_token, expiresAt: Date.now() + token.expires_in * 1000, user: { id: me.id, username: me.username, avatar: me.avatar }, csrf });
        res.writeHead(302, { Location: FRONTEND_ORIGIN + "/dashboard.html", "Set-Cookie": COOKIE + "=" + sid + "; HttpOnly; Secure; SameSite=None; Path=/; Max-Age=604800", "Cache-Control": "no-store" }); return res.end();
      } catch (e) {
        console.error("[DASHBOARD OAUTH]", e.message);
        res.writeHead(302, { Location: FRONTEND_ORIGIN + "/dashboard.html?login=failed" }); return res.end();
      }
    }
    if (req.method === "POST" && url.pathname === "/auth/logout") {
      const sid = parseCookies(req)[COOKIE]; if (sid) sessions.delete(sid);
      return send(res, 200, { ok: true }, { "Set-Cookie": COOKIE + "=; HttpOnly; Secure; SameSite=None; Path=/; Max-Age=0" });
    }

    const sid = parseCookies(req)[COOKIE];
    const session = sid && sessions.get(sid);
    if (!session || session.expiresAt < Date.now()) {
      if (sid) sessions.delete(sid);
      return send(res, 401, { error: "Please sign in with Discord." });
    }
    if (req.method === "GET" && url.pathname === "/api/me") return send(res, 200, { user: session.user, csrf: session.csrf });

    let guilds;
    if (req.method === "GET" && url.pathname === "/api/guilds") {
      try {
        guilds = await discord("/users/@me/guilds", { headers: { Authorization: "Bearer " + session.accessToken } });
        const manageable = guilds.filter(g => {
          const p = BigInt(g.permissions || "0");
          return (p & 0x8n) === 0x8n || (p & 0x20n) === 0x20n;
        }).map(g => ({ id: g.id, name: g.name, icon: g.icon, botPresent: client.guilds.cache.has(g.id) }));
        return send(res, 200, { guilds: manageable });
      } catch (e) { return send(res, 502, { error: e.message }); }
    }

    const channelMatch = url.pathname.match(/^\/api\/guilds\/(\d+)\/channels$/);
    if (channelMatch && req.method === "GET") {
      const guildId = channelMatch[1];
      try {
        const userGuilds = await discord("/users/@me/guilds", { headers: { Authorization: "Bearer " + session.accessToken } });
        const userGuild = userGuilds.find(g => g.id === guildId);
        if (!userGuild) return send(res, 403, { error: "You do not have access to this server." });
        const perms = BigInt(userGuild.permissions || "0");
        if ((perms & 0x8n) !== 0x8n && (perms & 0x20n) !== 0x20n) return send(res, 403, { error: "Manage Server permission is required." });
        const guild = client.guilds.cache.get(guildId);
        if (!guild) return send(res, 409, { error: "Invite ZOYA to this server first." });
        const channels = await guild.channels.fetch();
        return send(res, 200, { channels: [...channels.values()].filter(ch => ch && ch.isTextBased() && ch.isSendable()).map(ch => ({ id: ch.id, name: ch.name, type: ch.type })).sort((a,b) => a.name.localeCompare(b.name)) });
      } catch (e) { return send(res, 502, { error: e.message }); }
    }

    const match = url.pathname.match(/^\/api\/guilds\/(\d+)\/welcome$/);
    if (match && (req.method === "GET" || req.method === "PUT")) {
      const guildId = match[1];
      let userGuilds;
      try { userGuilds = await discord("/users/@me/guilds", { headers: { Authorization: "Bearer " + session.accessToken } }); }
      catch (e) { return send(res, 502, { error: e.message }); }
      const userGuild = userGuilds.find(g => g.id === guildId);
      if (!userGuild) return send(res, 403, { error: "You do not have access to this server." });
      const perms = BigInt(userGuild.permissions || "0");
      if ((perms & 0x8n) !== 0x8n && (perms & 0x20n) !== 0x20n) return send(res, 403, { error: "Manage Server permission is required." });
      const guild = client.guilds.cache.get(guildId);
      if (!guild) return send(res, 409, { error: "Invite ZOYA to this server first." });
      if (req.method === "GET") return send(res, 200, { config: cleanConfig(welcomeSettings[guildId]) });
      if (req.headers["x-dashboard-csrf"] !== session.csrf) return send(res, 403, { error: "Security check failed. Refresh and try again." });
      try {
        const body = await readBody(req);
        const current = cleanConfig(welcomeSettings[guildId]);
        const next = { ...current };
        for (const key of ["enabled", "title", "description", "image", "color", "footer", "avatar", "channelId"]) {
          if (Object.prototype.hasOwnProperty.call(body, key)) next[key] = body[key];
        }
        next.title = String(next.title).slice(0, 256);
        next.description = String(next.description).slice(0, 4000);
        next.footer = String(next.footer).slice(0, 2048);
        next.image = String(next.image || "").slice(0, 1000);
        next.color = String(next.color || "").replace(/^#/, "").toUpperCase();
        if (!/^[0-9A-F]{6}$/.test(next.color)) return send(res, 400, { error: "Color must be a six-digit hex value." });
        if (next.image && !/^https?:\/\//i.test(next.image)) return send(res, 400, { error: "Image must be an http or https URL." });
        if (next.channelId) {
          const channel = await guild.channels.fetch(String(next.channelId)).catch(() => null);
          if (!channel || !channel.isTextBased() || !channel.isSendable()) return send(res, 400, { error: "Choose a valid text channel in this server." });
        }
        next.enabled = Boolean(next.enabled); next.avatar = Boolean(next.avatar); next.channelId = String(next.channelId || "");
        welcomeSettings[guildId] = next;
        saveWelcomeSettings();
        return send(res, 200, { ok: true, config: next });
      } catch (e) { return send(res, 400, { error: e.message || "Could not save settings." }); }
    }
    return send(res, 404, { error: "Not found" });
  });
  server.listen(Number(process.env.PORT || 3000), "0.0.0.0", () => console.log("[DASHBOARD] API listening on " + (process.env.PORT || 3000)));
  return server;
}
module.exports = { createDashboardServer };
