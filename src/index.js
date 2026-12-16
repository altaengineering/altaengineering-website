import { AwsClient } from "aws4fetch";
import { XMLParser } from "fast-xml-parser";
import { zipSync } from "fflate";
import { handleDms, tenantsFor, listTenants } from "./dms.js";
import { renderHandbookPage } from "./handbook-view.js";
import { collectKv, gzipJson, runBackup, listBackups } from "./backup.js";
import { normalizeDomain, runSecurityCheck } from "./security-check.js";
import { handleCad } from "./cad.js";
import { handleShareView, isShareViewPath } from "./share-view.js";
import { handleDatenspur } from "./datenspur.js";
import { handleProjekte } from "./projekte.js";
import { refreshStorage, describe as describeStorage, checkStorageAlert, getQuota, parseQuotaGb, setQuota } from "./storage.js";

// Alta Engineering Kundenportal — Cloudflare Worker
//
// Auth: Cloudflare Access sitzt vor diesem Worker (Zero Trust Application).
// Jede Anfrage traegt bei erfolgreichem Access-Login den Header
// "Cf-Access-Authenticated-User-Email" mit der E-Mail der eingeloggten Person.
// Dieser Worker vertraut diesem Header vollstaendig (Access verifiziert ihn
// bereits per JWT, bevor die Anfrage hier ankommt).
//
// Storage: Dateien liegen NICHT in Cloudflare R2, sondern in Backblaze B2
// (S3-kompatible API), angesprochen via aws4fetch (AWS SigV4-Signierung).
// Jede Person hat einen eigenen "Ordner" im Bucket, benannt nach ihrer
// (kleingeschriebenen) E-Mail-Adresse. Admins sehen/verwalten alle Ordner.
//
// Zugriffsanfragen (neue Kund:innen, die noch keinen Access-Zugang haben)
// werden in der KV-Namespace REQUESTS gespeichert und muessen von einem
// Admin manuell freigegeben werden — das haengt die E-Mail-Adresse dann per
// Cloudflare-API automatisch in die Access-Policy ein.

const ADMIN_EMAILS = [
  "s.herger@alta-engineering.ch",
  "m.kueng@alta-engineering.ch",
];

// Alle festangestellten Mitarbeitenden (inkl. Admins). Dient nur zur Anzeige im Kundenportal
// ("Mitarbeiter" statt "Kunde" im Badge oben) -- hat keinen Einfluss auf Zugriffsrechte, die
// laufen weiterhin ausschliesslich ueber die Cloudflare-Access-Policy. Liste manuell nachpflegen,
// wenn neue Personen dazukommen oder das Unternehmen verlassen.
const MITARBEITER_EMAILS = [
  ...ADMIN_EMAILS,
  "d.gruber@alta-engineering.ch",
  "f.kurzmeyer@alta-engineering.ch",
  "m.sidler@alta-engineering.ch",
  "d.hofmann@alta-engineering.ch",
  "t.kempf@alta-engineering.ch",
  "m.czekalla@alta-engineering.ch",
  "s.steiner@alta-engineering.ch",
  "s.zihlmann@alta-engineering.ch",
  "f.christen@alta-engineering.ch",
  "a.stojkaj@alta-engineering.ch",
  "s.mohler@alta-engineering.ch",
  "r.vonlanthen@alta-engineering.ch",
];

// Empfaenger fuer Benachrichtigungen (neue Anfragen, Uploads, Warnungen). Standard sind die Administratoren
// im Code. Mit der Variable NOTIFY_EMAILS (Komma getrennt, in wrangler.toml) lassen sich andere Adressen
// festlegen, zum Beispiel ein gemeinsames Firmenpostfach. So haengt der Mailempfang nicht an einer Person.
function notifyList(env) {
  const custom = String(env.NOTIFY_EMAILS || "").split(",").map((s) => s.trim()).filter(Boolean);
  return custom.length ? custom : ADMIN_EMAILS;
}

function isAdminEmail(email) {
  return ADMIN_EMAILS.includes(email.toLowerCase());
}

function isMitarbeiterEmail(email) {
  return MITARBEITER_EMAILS.includes(email.toLowerCase());
}

function folderFor(email) {
  return email.trim().toLowerCase();
}

// Dateischluessel duerfen keine "."- oder ".."-Segmente enthalten. Die URL-Bibliothek loest sie auf,
// bevor die Anfrage an B2 geht: "eigene@mail.ch/../fremde@mail.ch/datei.pdf" besteht die
// Praefix-Pruefung auf den eigenen Ordner, meint dann aber eine Datei in einem fremden Ordner.
function isSafeKey(key) {
  if (!key || key.includes("\\") || key.includes("\0")) return false;
  return key.split("/").every((seg) => seg !== "" && seg !== "." && seg !== "..");
}

function b2Client(env) {
  return new AwsClient({
    accessKeyId: env.B2_KEY_ID,
    secretAccessKey: env.B2_APPLICATION_KEY,
    service: "s3",
    region: env.B2_REGION,
  });
}

function bucketUrl(env) {
  return `https://${env.B2_BUCKET_NAME}.${env.B2_ENDPOINT}`;
}

// parseTagValue false: Dateinamen und Token bleiben Text (sonst wird aus einer Datei "123" die Zahl 123).
const xml = new XMLParser({ ignoreAttributes: false, parseTagValue: false });

async function listObjects(env, prefix, delimiter, { maxPages = 30 } = {}) {
  const client = b2Client(env);
  const objects = [];
  const prefixes = [];
  let token = "";
  let truncated = false;
  for (let page = 0; ; page++) {
    const url = new URL(bucketUrl(env) + "/");
    url.searchParams.set("list-type", "2");
    if (prefix) url.searchParams.set("prefix", prefix);
    if (delimiter) url.searchParams.set("delimiter", delimiter);
    if (token) url.searchParams.set("continuation-token", token);

    const res = await client.fetch(url.toString());
    if (!res.ok) {
      throw new Error("B2-Liste fehlgeschlagen: " + res.status + " " + (await res.text()));
    }

    const body = xml.parse(await res.text());
    const result = body.ListBucketResult || {};

    let contents = result.Contents || [];
    if (!Array.isArray(contents)) contents = [contents];
    let commonPrefixes = result.CommonPrefixes || [];
    if (!Array.isArray(commonPrefixes)) commonPrefixes = [commonPrefixes];

    for (const c of contents) {
      if (c && c.Key) objects.push({ key: c.Key, size: Number(c.Size || 0), uploaded: c.LastModified, etag: String(c.ETag || "").replace(/"/g, "") });
    }
    for (const p of commonPrefixes) {
      if (p && p.Prefix) prefixes.push(p.Prefix);
    }

    // Mehr als 1000 Eintraege kommen seitenweise: ohne Weiterblaettern waeren alle Dateien ab Nr. 1001 unsichtbar.
    const more = String(result.IsTruncated) === "true" && result.NextContinuationToken;
    if (!more) break;
    if (page + 1 >= maxPages) {
      truncated = true;
      break;
    }
    token = result.NextContinuationToken;
  }

  return { objects, prefixes, truncated };
}

// E-Mail-Versand ist optional, analog zum selben Muster im Zeiterfassungstool: ohne
// RESEND_API_KEY (z.B. noch nicht als Secret gesetzt) wird nur eine Konsolen-Warnung geloggt,
// keine der Kernfunktionen (Upload, Zugangsanfrage) darf davon abhaengen. Direkter fetch-Aufruf
// an die Resend-REST-API statt des npm-Pakets, um keine zusaetzliche Abhaengigkeit im ohnehin
// schlanken Worker-Bundle zu brauchen.
// replyTo: Adresse, an die "Antworten" im Mailprogramm geht (bei Anfragen die des Absenders)
async function sendMail(env, { to, subject, text, replyTo }) {
  if (!env.RESEND_API_KEY) {
    console.warn("RESEND_API_KEY nicht gesetzt, E-Mail wurde nicht versendet:", subject);
    return false;
  }
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: env.RESEND_FROM_EMAIL || "onboarding@resend.dev",
        to,
        subject,
        text,
        ...(replyTo ? { reply_to: replyTo } : {}),
      }),
    });
    const body = await res.text();
    let id = "";
    try { id = JSON.parse(body).id || ""; } catch {}
    await logMail(env, { to, subject, status: res.status, id, error: res.ok ? "" : body.slice(0, 500) });
    if (!res.ok) {
      console.error("Resend-Versand fehlgeschlagen:", res.status, body);
      return false;
    }
    return true;
  } catch (e) {
    console.error("Resend-Versand fehlgeschlagen:", e);
    await logMail(env, { to, subject, status: 0, id: "", error: String(e).slice(0, 500) });
    return false;
  }
}

// Versandprotokoll (KV REQUESTS, Schluessel stat:mail-log, letzte 30 Mails). Damit laesst sich
// nachvollziehen, ob Resend eine Mail angenommen hat und was danach passiert ist (zugestellt,
// abgewiesen, ...), ohne ins Resend-Konto zu muessen:
//   wrangler kv key get --binding REQUESTS stat:mail-log --remote
const MAIL_LOG_KEY = "stat:mail-log";
async function logMail(env, entry) {
  try {
    const list = JSON.parse((await env.REQUESTS.get(MAIL_LOG_KEY)) || "[]");
    list.unshift({ at: new Date().toISOString(), ...entry, to: [].concat(entry.to).join(", "), subject: String(entry.subject || "").slice(0, 120) });
    await env.REQUESTS.put(MAIL_LOG_KEY, JSON.stringify(list.slice(0, 30)));
  } catch (e) {
    console.error("Mail-Protokoll fehlgeschlagen:", e);
  }
}

// Fragt bei Resend den Zustellstatus (last_event) der letzten angenommenen Mails ab und traegt ihn
// ins Protokoll ein. Laeuft im naechtlichen Cron und ueber /api/request-access/mailstatus.
async function refreshMailLog(env) {
  if (!env.RESEND_API_KEY) return;
  const list = JSON.parse((await env.REQUESTS.get(MAIL_LOG_KEY)) || "[]");
  let changed = false;
  for (const e of list.slice(0, 10)) {
    if (!e.id || ["delivered", "bounced", "complained"].includes(e.lastEvent)) continue;
    try {
      const r = await fetch("https://api.resend.com/emails/" + e.id, {
        headers: { Authorization: `Bearer ${env.RESEND_API_KEY}` },
      });
      const t = await r.text();
      if (r.ok) {
        e.lastEvent = JSON.parse(t).last_event || "";
      } else {
        e.lastEvent = "abfrage " + r.status + ": " + t.slice(0, 200);
      }
      e.checkedAt = new Date().toISOString();
      changed = true;
    } catch (err) {
      e.lastEvent = "abfrage fehlgeschlagen: " + String(err).slice(0, 200);
      changed = true;
    }
  }
  if (changed) await env.REQUESTS.put(MAIL_LOG_KEY, JSON.stringify(list));
}

// Themen der Kontaktanfragen (Schluessel kommen vom Formular auf der Website).
const INQUIRY_TOPICS = {
  websites: "Websites",
  portale: "Web-Apps und Portale",
  betriebssoftware: "Betriebssoftware",
  automatisierung: "Automatisierung und KI",
  hardware: "Hardware und Steuerungen",
  modernisierung: "Firmenmodernisierung",
  pentesting: "Pentesting",
  konstruktion: "Konstruktion und Entwicklung",
  "cad-support": "CAD-Support",
  "management-systeme": "Management-Systeme",
  projektleitung: "Projektleitung",
  berechnung: "Berechnung",
  sonstiges: "Sonstiges",
};

async function sha256Hex(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// Einfache Mengenbegrenzung pro Absender (gehashte IP, ohne die Adresse selbst zu speichern):
// hoechstens 8 Formularaufrufe pro Stunde. Der Zaehler verfaellt von selbst (KV-Ablauf).
async function rateLimited(env, request, { prefix = "rl:", max = 8 } = {}) {
  const ip = request.headers.get("CF-Connecting-IP") || "unbekannt";
  const key = prefix + (await sha256Hex("alta-portal:" + prefix + ip)).slice(0, 24);
  const n = Number((await env.REQUESTS.get(key)) || 0);
  if (n >= max) return true;
  await env.REQUESTS.put(key, String(n + 1), { expirationTtl: 3600 });
  return false;
}

// Gesamtgrenze ueber alle Absender (pro Stunde), damit der oeffentliche Sicherheitscheck nicht als
// Werkzeug fuer Massenabfragen fremder Seiten missbraucht werden kann.
async function globalRateLimited(env, name, max) {
  const key = `rlg:${name}:${new Date().toISOString().slice(0, 13)}`;
  const n = Number((await env.REQUESTS.get(key)) || 0);
  if (n >= max) return true;
  await env.REQUESTS.put(key, String(n + 1), { expirationTtl: 7200 });
  return false;
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}

async function cfApi(env, path, options = {}) {
  const res = await fetch(`https://api.cloudflare.com/client/v4${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${env.CF_API_TOKEN}`,
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
  });
  const data = await res.json();
  if (!data.success) {
    throw new Error("Cloudflare-API-Fehler: " + JSON.stringify(data.errors || data));
  }
  return data.result;
}

function appMatchesHostname(app, hostname) {
  const target = hostname.toLowerCase();
  if (app.domain && app.domain.toLowerCase() === target) {
    return true;
  }
  if (Array.isArray(app.destinations)) {
    return app.destinations.some((d) => ((d && d.uri) || "").toLowerCase() === target);
  }
  return false;
}

async function findAccessPolicy(env) {
  const apps = await cfApi(env, `/accounts/${env.CF_ACCOUNT_ID}/access/apps`);
  const app = apps.find((a) => appMatchesHostname(a, env.PORTAL_HOSTNAME));
  if (!app) throw new Error("Access-Applikation fuer " + env.PORTAL_HOSTNAME + " nicht gefunden.");

  const policies = await cfApi(env, `/accounts/${env.CF_ACCOUNT_ID}/access/apps/${app.id}/policies`);
  const policy = policies.find((p) => p.decision === "allow") || policies[0];
  if (!policy) throw new Error("Keine Policy in der Access-Applikation gefunden.");

  return { appId: app.id, policy };
}

async function addEmailToAccessPolicy(env, email) {
  const { appId, policy } = await findAccessPolicy(env);
  const include = Array.isArray(policy.include) ? policy.include.slice() : [];
  const already = include.some(
    (i) => i.email && i.email.email && i.email.email.toLowerCase() === email.toLowerCase()
  );
  if (!already) include.push({ email: { email } });

  const body = JSON.stringify({
    name: policy.name,
    decision: policy.decision,
    include,
    exclude: policy.exclude || [],
    require: policy.require || [],
  });

  const path = policy.reusable
    ? `/accounts/${env.CF_ACCOUNT_ID}/access/policies/${policy.id}`
    : `/accounts/${env.CF_ACCOUNT_ID}/access/apps/${appId}/policies/${policy.id}`;

  await cfApi(env, path, { method: "PUT", body });
}

function shareIsUsable(share) {
  if (!share || share.revoked) return false;
  if (share.expiresAt && new Date(share.expiresAt).getTime() < Date.now()) return false;
  return true;
}

// Datei aus B2 an den Browser weiterreichen. Die Berechtigung prueft immer die aufrufende Stelle.
async function fileResponse(env, key, inline) {
  const client = b2Client(env);
  const objectUrl = bucketUrl(env) + "/" + key.split("/").map(encodeURIComponent).join("/");
  const upstream = await client.fetch(objectUrl);
  if (!upstream.ok) return json({ error: "Datei nicht gefunden." }, 404);
  const headers = new Headers(upstream.headers);
  const filename = key.split("/").pop();
  // Ansehen im Browser nur fuer harmlose Typen (PDF, Bilder, Text). HTML oder SVG werden nie inline
  // ausgeliefert, sie koennten Skripte enthalten. Alles andere kommt als Download.
  const previewTypes = { pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", txt: "text/plain; charset=utf-8" };
  const previewType = previewTypes[filename.split(".").pop().toLowerCase()];
  if (inline && previewType) {
    headers.set("Content-Type", previewType);
    headers.set("Content-Disposition", `inline; filename="${filename.replace(/"/g, "")}"`);
    headers.set("X-Content-Type-Options", "nosniff");
    if (previewType.startsWith("text/")) headers.set("Content-Security-Policy", "default-src 'none'");
  } else {
    headers.set("Content-Disposition", `attachment; filename="${filename.replace(/"/g, "")}"`);
  }
  return new Response(upstream.body, { headers });
}

// Pruefsumme (ETag) einer Datei in B2, leer wenn es sie nicht gibt
async function fileEtag(env, key) {
  const res = await b2Client(env).fetch(bucketUrl(env) + "/" + key.split("/").map(encodeURIComponent).join("/"), { method: "HEAD" });
  if (res.status === 404) return "";
  if (!res.ok) throw new Error("B2 HEAD " + res.status);
  return (res.headers.get("etag") || "").replace(/"/g, "");
}

function formatSize(bytes) {
  if (bytes < 1024) return bytes + " B";
  const units = ["KB", "MB", "GB", "TB"];
  let val = bytes;
  let i = -1;
  do {
    val /= 1024;
    i++;
  } while (val >= 1024 && i < units.length - 1);
  return val.toFixed(1) + " " + units[i];
}

// Aktivitaets-Log fuers Admin-Panel ("was wurde gemacht, wer hat's erledigt"). Key-Format
// "log:<ISO-Zeitstempel>:<zufall>" sorgt dafuer, dass env.ACTIVITY.list() die Eintraege ganz von
// selbst chronologisch liefert (KV listet Keys alphabetisch, ISO-Zeitstempel sortieren dabei
// automatisch richtig). Absichtlich fire-and-forget: ein Logging-Fehler darf nie die eigentliche
// Aktion (Upload, Loeschen, Freigabe erstellen) verhindern.
async function logActivity(env, { email, action, detail }) {
  try {
    const key = `log:${new Date().toISOString()}:${crypto.randomUUID().slice(0, 8)}`;
    await env.ACTIVITY.put(key, JSON.stringify({ email, action, detail: detail || "", at: new Date().toISOString() }));
  } catch (e) {
    console.error("Aktivitaets-Log fehlgeschlagen:", e);
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // Oeffentliche Freigabe-Seite (/share/<id>): liefert public/share.html aus,
    // egal welche ID im Pfad steht -- die Seite selbst laedt die Details per
    // /api/share-info. Muss wie /request-access in der Cloudflare-Access-Policy
    // als Bypass markiert sein, sonst kommen Empfaenger ohne Access-Login nicht
    // durch Access selbst.
    // 3D-Ansicht fuer Freigabe-Links ohne Login (/share/<id>/3d und /share/<id>/a/...), siehe
    // src/share-view.js. Muss vor der allgemeinen Freigabe-Seite stehen, sonst fangen deren Block
    // auch diese Unterpfade ab.
    // Zustellstatus der letzten Benachrichtigungsmails bei Resend nachfragen (siehe refreshMailLog).
    // Liefert bewusst keine Inhalte zurueck; das Protokoll selbst liegt nur in der KV.
    if (url.pathname === "/api/request-access/mailstatus" && request.method === "GET") {
      await refreshMailLog(env);
      return new Response(JSON.stringify({ ok: true }), { headers: { "Content-Type": "application/json" } });
    }

    if (isShareViewPath(url.pathname)) {
      return handleShareView(request, env, shareIsUsable);
    }

    if (url.pathname.startsWith("/share/") && request.method === "GET") {
      // Die "saubere" URL /share (ohne .html) anfordern, nicht /share.html direkt --
      // sonst leitet Cloudflares Asset-Routing mit 307 auf /share um, statt den
      // Seiteninhalt zurueckzugeben (gleiches Verhalten wie bei /request-access).
      return env.ASSETS.fetch(new Request(new URL("/share", request.url), request));
    }

    // QM-Handbuch, eingeloggter Direktzugriff: absichtlich nur fuer Admins (Stefan/Michael), nicht
    // automatisch fuer alle Mitarbeitenden oder Kunden. Wer sonst Zugriff braucht (eine bestimmte
    // Mitarbeiterin, ein Kunde), bekommt stattdessen einen Freigabe-Link (siehe /handbook/<id>
    // weiter unten), den ein Admin gezielt erstellt und zurueckziehen kann, statt pauschal allen
    // eingeloggten Personen Zugriff zu geben. Die tatsaechliche HTML-Datei liegt unter dem Namen
    // "_qm-handbuch-inner.html" (fuehrender Unterstrich, bewusst nicht die eigentliche URL), damit
    // niemand sie an den Checks hier vorbei direkt ueber den Static-Asset-Pfad abrufen kann.
    if (url.pathname === "/qm-handbuch" && request.method === "GET") {
      const email = request.headers.get("Cf-Access-Authenticated-User-Email");
      if (!email || !isAdminEmail(email)) {
        return new Response("Kein Zugriff. Frag Stefan oder Michael nach einem Freigabe-Link.", {
          status: 403,
          headers: { "Content-Type": "text/plain; charset=utf-8" },
        });
      }
      // Das Handbuch ist jetzt online editierbar und liegt pro Kunde in der Dokumentenlenkung.
      return Response.redirect(new URL("/dms#/handbuch", request.url).toString(), 302);
    }

    // Oeffentliche Freigabe-Seite fuers Handbuch (/handbook/<id>): kein Access-Login noetig,
    // funktioniert wie die Datei-Freigabe-Links (/share/<id>) ueber einen zeitlich begrenzten,
    // jederzeit zurueckziehbaren Eintrag in derselben SHARES-KV (Prefix "hshare:" statt "share:",
    // damit beide Arten nebeneinander in derselben KV-Namespace leben koennen, ohne ein neues
    // Binding in wrangler.toml zu brauchen). WICHTIG: dieser Pfad muss zusaetzlich als Bypass in
    // der Cloudflare-Access-Policy eingetragen werden (Zero Trust Dashboard), genau wie /share/*
    // und /request-access, sonst kommt niemand ohne Access-Login hierher durch Access selbst.
    if (url.pathname.startsWith("/handbook/") && request.method === "GET") {
      const id = url.pathname.slice("/handbook/".length);
      const raw = id && (await env.SHARES.get("hshare:" + id));
      const hshare = raw && JSON.parse(raw);
      if (!hshare || !shareIsUsable(hshare)) {
        return new Response(
          "Dieser Link ist nicht (mehr) gueltig, abgelaufen oder wurde zurueckgezogen.",
          { status: 410, headers: { "Content-Type": "text/plain; charset=utf-8" } },
        );
      }
      hshare.viewCount = (hshare.viewCount || 0) + 1;
      hshare.lastViewedAt = new Date().toISOString();
      await env.SHARES.put("hshare:" + id, JSON.stringify(hshare));
      // Aktuelle, veroeffentlichte Fassung des Alta-Handbuchs aus der Dokumentenlenkung. Nur wenn es
      // dort (noch) keine gibt, die alte statische Datei als Rueckfall.
      const tenants = await listTenants(env);
      const altaTenant = tenants.find((t) => /alta engineering/i.test(t.name)) || tenants[0];
      const pubRaw = altaTenant && (await env.DMS.get("hbpub:" + altaTenant.id));
      if (pubRaw) {
        const hbRaw = await env.DMS.get("hb:" + altaTenant.id);
        const revisions = hbRaw ? JSON.parse(hbRaw).revisions || [] : [];
        return new Response(renderHandbookPage(JSON.parse(pubRaw), revisions), {
          headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" },
        });
      }
      return env.ASSETS.fetch(new Request(new URL("/_qm-handbuch-inner", request.url), request));
    }

    // Direkten Zugriff auf die rohe Datei blockieren, sonst koennte jede eingeloggte Person
    // (auch Kunden, die nur fuer den eigenen Ordner freigeschaltet sind) den Dateinamen erraten
    // und die Checks oben umgehen.
    if (url.pathname === "/_qm-handbuch-inner.html" || url.pathname === "/_qm-handbuch-inner") {
      return new Response("Not found.", { status: 404 });
    }

    // Alles ausser /api/* wird als statische Datei aus ./public ausgeliefert
    // (siehe [assets] in wrangler.toml) — inkl. portal.html, Login-Seite etc.
    if (!url.pathname.startsWith("/api/")) {
      return env.ASSETS.fetch(request);
    }

    // --- Oeffentlicher Sicherheitscheck (/sicherheitscheck.html auf der Hauptwebsite) ---
    // Passive Pruefung einer fremden Domain, Details und Grenzen in src/security-check.js. Braucht wie
    // /api/request-access einen Bypass in der Cloudflare-Access-Policy (Pfad /api/security-check).
    // Zusaetzlich unter /api/request-access/security-check erreichbar: Der bestehende Bypass fuer
    // /api/request-access in Cloudflare Access gilt auch fuer Unterpfade, so braucht es keine neue Regel.
    if (url.pathname === "/api/security-check" || url.pathname === "/api/request-access/security-check") {
      const origin = request.headers.get("Origin") || "";
      // Erlaubt: die Hauptwebsite, die Websites aus CHECK_ORIGINS (z.B. underpressure.ch) und lokale Tests
      const allowed = [env.MAIN_SITE_ORIGIN, ...(env.CHECK_ORIGINS || "").split(",")].map((s) => (s || "").trim()).filter(Boolean);
      const allowOrigin = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin) || allowed.includes(origin) ? origin : env.MAIN_SITE_ORIGIN || "*";
      const cors = {
        "Access-Control-Allow-Origin": allowOrigin,
        "Access-Control-Allow-Methods": "POST,OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type",
        "Cache-Control": "no-store",
        Vary: "Origin",
      };
      const reply = (data, status = 200) =>
        new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json; charset=utf-8", ...cors } });
      if (request.method === "OPTIONS") return new Response(null, { headers: cors });
      if (request.method !== "POST") return reply({ error: "Methode nicht erlaubt." }, 405);

      const body = await request.json().catch(() => ({}));
      if ((body.website || "").trim()) return reply({ error: "Anfrage abgelehnt." }, 400);
      const target = normalizeDomain(body.domain);
      if (!target) return reply({ error: "Bitte eine gueltige Domain eingeben, zum Beispiel ihre-firma.ch." }, 400);

      if ((await rateLimited(env, request, { prefix: "rlc:", max: 20 })) || (await globalRateLimited(env, "check", 400))) {
        return reply({ error: "Zu viele Pruefungen in kurzer Zeit. Bitte in einer Stunde erneut versuchen." }, 429);
      }
      try {
        return reply(await runSecurityCheck(target, { lang: body.lang === "en" ? "en" : "de" }));
      } catch (e) {
        console.error("Sicherheitscheck fehlgeschlagen:", e);
        return reply({ error: "Die Pruefung konnte nicht abgeschlossen werden. Bitte spaeter erneut versuchen." }, 502);
      }
    }

    // --- Oeffentliche Endpunkte fuer Freigabe-Links (kein Access-Login) ---
    // Ebenfalls Bypass-Policy in Cloudflare Access noetig (siehe oben).

    if (url.pathname === "/api/share-info" && request.method === "GET") {
      const id = url.searchParams.get("id") || "";
      const raw = id && (await env.SHARES.get("share:" + id));
      const share = raw && JSON.parse(raw);
      if (!share) return json({ error: "Link nicht gefunden." }, 404);
      if (!shareIsUsable(share)) {
        return json({ error: "Dieser Link ist abgelaufen oder wurde zurueckgezogen." }, 410);
      }
      return json({
        label: share.label || "",
        expiresAt: share.expiresAt,
        files: share.files.map((f) => ({ ...f, sizeLabel: formatSize(f.size) })),
      });
    }

    if (url.pathname === "/api/share-download" && request.method === "GET") {
      const id = url.searchParams.get("id") || "";
      const key = url.searchParams.get("file") || "";
      const raw = id && (await env.SHARES.get("share:" + id));
      const share = raw && JSON.parse(raw);
      if (!share) return json({ error: "Link nicht gefunden." }, 404);
      if (!shareIsUsable(share)) {
        return json({ error: "Dieser Link ist abgelaufen oder wurde zurueckgezogen." }, 410);
      }
      if (!share.files.some((f) => f.key === key)) {
        return json({ error: "Diese Datei ist in diesem Link nicht freigegeben." }, 403);
      }
      const client = b2Client(env);
      const objectUrl = bucketUrl(env) + "/" + key.split("/").map(encodeURIComponent).join("/");
      const upstream = await client.fetch(objectUrl);
      if (!upstream.ok) return json({ error: "Datei nicht gefunden." }, 404);

      share.downloadCount = (share.downloadCount || 0) + 1;
      share.lastDownloadAt = new Date().toISOString();
      await env.SHARES.put("share:" + id, JSON.stringify(share));

      const headers = new Headers(upstream.headers);
      const filename = key.split("/").pop();
      headers.set("Content-Disposition", `attachment; filename="${filename}"`);
      return new Response(upstream.body, { headers });
    }

    // Oeffentlicher Endpunkt: Zugriff anfragen (fuer Leute, die noch keinen
    // Cloudflare-Access-Zugang haben). Kein Auth-Check, daher eigenes CORS +
    // Honeypot-Feld ("website") gegen simple Bots.
    if (url.pathname === "/api/request-access") {
      const corsHeaders = {
        "Access-Control-Allow-Origin": env.MAIN_SITE_ORIGIN || "*",
        "Access-Control-Allow-Methods": "POST,OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type",
      };

      if (request.method === "OPTIONS") {
        return new Response(null, { headers: corsHeaders });
      }
      if (request.method !== "POST") {
        return new Response(JSON.stringify({ error: "Methode nicht erlaubt." }), {
          status: 405,
          headers: { "Content-Type": "application/json", ...corsHeaders },
        });
      }

      const body = await request.json().catch(() => ({}));
      const reqEmail = (body.email || "").trim().toLowerCase();
      const name = (body.name || "").trim().slice(0, 200);
      const company = (body.company || "").trim().slice(0, 200);
      const message = (body.message || "").trim().slice(0, 1000);
      const honeypot = (body.website || "").trim();

      const respond = (data, status) =>
        new Response(JSON.stringify(data), {
          status,
          headers: { "Content-Type": "application/json", ...corsHeaders },
        });

      if (honeypot) {
        // Bot hat das versteckte Feld ausgefuellt -> stillschweigend "erfolgreich" tun.
        return respond({ ok: true }, 200);
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(reqEmail)) {
        return respond({ error: "Ungueltige E-Mail-Adresse." }, 400);
      }

      if (await rateLimited(env, request)) {
        return respond({ error: "Zu viele Anfragen von dieser Adresse. Bitte später erneut versuchen." }, 429);
      }

      if (body.type === "kontakt") {
        const phone = String(body.phone || "").trim().slice(0, 40);
        const topic = Object.prototype.hasOwnProperty.call(INQUIRY_TOPICS, body.topic) ? body.topic : "";
        const text = String(body.message || "").trim().slice(0, 2000);
        if (name.length < 2) return respond({ error: "Bitte Ihren Namen angeben." }, 400);
        if (text.length < 10) return respond({ error: "Bitte kurz beschreiben, worum es geht." }, 400);
        if (body.consent !== true) return respond({ error: "Bitte der Datenschutzerklärung zustimmen." }, 400);
        const inqId = crypto.randomUUID();
        const inquiry = {
          id: inqId,
          type: "kontakt",
          name,
          email: reqEmail,
          company,
          phone,
          topic,
          message: text,
          submittedAt: new Date().toISOString(),
          status: "neu",
        };
        await env.REQUESTS.put("inq:" + inqId, JSON.stringify(inquiry));
        const notified = await sendMail(env, {
          to: notifyList(env),
          replyTo: reqEmail,
          subject: `Website-Anfrage: ${topic ? INQUIRY_TOPICS[topic] : "Kontakt"} von ${name}`,
          text:
            `Neue Anfrage über das Kontaktformular der Website.\n\n` +
            `Name: ${name}\n` +
            `Firma: ${company || "(keine Angabe)"}\n` +
            `E-Mail: ${reqEmail}\n` +
            `Telefon: ${phone || "(keine Angabe)"}\n` +
            `Thema: ${topic ? INQUIRY_TOPICS[topic] : "(keine Angabe)"}\n\n` +
            `Nachricht:\n${text}\n\n` +
            `Bearbeiten im Portal: https://${env.PORTAL_HOSTNAME}`,
        });
        return respond({ ok: true, notified }, 200);
      }

      const id = crypto.randomUUID();
      const record = {
        id,
        email: reqEmail,
        name,
        company,
        message,
        submittedAt: new Date().toISOString(),
        status: "pending",
      };
      await env.REQUESTS.put("req:" + id, JSON.stringify(record));
      await sendMail(env, {
        to: notifyList(env),
        replyTo: reqEmail,
        subject: `Kundenportal: neue Zugangsanfrage von ${name || reqEmail}`,
        text:
          `Neue Zugangsanfrage fuers Kundenportal.\n\n` +
          `E-Mail: ${reqEmail}\n` +
          `Name: ${name || "(keine Angabe)"}\n` +
          `Firma: ${company || "(keine Angabe)"}\n` +
          `Nachricht: ${message || "(keine Angabe)"}\n\n` +
          `Freigeben oder ablehnen unter: https://${env.PORTAL_HOSTNAME}`,
      });
      return respond({ ok: true }, 200);
    }

    // Ab hier: alle Endpunkte verlangen einen eingeloggten Cloudflare-Access-User.
    const email = request.headers.get("Cf-Access-Authenticated-User-Email");
    if (!email) {
      return json({ error: "Nicht eingeloggt." }, 401);
    }
    const admin = isAdminEmail(email);
    const ownFolder = folderFor(email);

    if (url.pathname === "/api/me" && request.method === "GET") {
      // DMS-Zugang mitliefern (siehe src/dms.js): Alta-Admins sehen alle Kunden, alle anderen nur die
      // Kunden, bei denen sie als Mitglied eingetragen sind, jeweils mit ihrer Rolle.
      const dmsAccess = await tenantsFor(env, admin, email);
      const dmsTenants = dmsAccess.map((x) => ({ id: x.tenant.id, name: x.tenant.name, role: x.role }));
      return json({
        email,
        isAdmin: admin,
        isMitarbeiter: isMitarbeiterEmail(email),
        folder: ownFolder,
        dmsTenants,
      });
    }

    // --- Admin: offene Zugriffsanfragen verwalten ---

    if (url.pathname === "/api/access-requests" && request.method === "GET") {
      if (!admin) return json({ error: "Keine Berechtigung." }, 403);
      const list = await env.REQUESTS.list({ prefix: "req:" });
      const items = [];
      for (const k of list.keys) {
        const raw = await env.REQUESTS.get(k.name);
        if (raw) items.push(JSON.parse(raw));
      }
      const pending = items
        .filter((r) => r.status === "pending")
        .sort((a, b) => new Date(a.submittedAt) - new Date(b.submittedAt));
      return json({ requests: pending });
    }

    if (url.pathname === "/api/access-requests/approve" && request.method === "POST") {
      if (!admin) return json({ error: "Keine Berechtigung." }, 403);
      const body = await request.json().catch(() => ({}));
      const raw = await env.REQUESTS.get("req:" + body.id);
      if (!raw) return json({ error: "Anfrage nicht gefunden." }, 404);
      const record = JSON.parse(raw);
      await addEmailToAccessPolicy(env, record.email);
      record.status = "approved";
      await env.REQUESTS.put("req:" + record.id, JSON.stringify(record));
      await logActivity(env, { email, action: "Zugangsanfrage freigegeben", detail: record.email });
      return json({ ok: true });
    }

    if (url.pathname === "/api/access-requests/deny" && request.method === "POST") {
      if (!admin) return json({ error: "Keine Berechtigung." }, 403);
      const body = await request.json().catch(() => ({}));
      const raw = await env.REQUESTS.get("req:" + body.id);
      if (!raw) return json({ error: "Anfrage nicht gefunden." }, 404);
      const record = JSON.parse(raw);
      record.status = "denied";
      await env.REQUESTS.put("req:" + record.id, JSON.stringify(record));
      await logActivity(env, { email, action: "Zugangsanfrage abgelehnt", detail: record.email });
      return json({ ok: true });
    }

    // --- Admin: Kontaktanfragen von der Website ---

    if (url.pathname === "/api/inquiries" && request.method === "GET") {
      if (!admin) return json({ error: "Keine Berechtigung." }, 403);
      const list = await env.REQUESTS.list({ prefix: "inq:" });
      const items = [];
      for (const k of list.keys) {
        const raw = await env.REQUESTS.get(k.name);
        if (raw) items.push(JSON.parse(raw));
      }
      items.sort((a, b) => (a.status === b.status ? 0 : a.status === "neu" ? -1 : 1) || new Date(b.submittedAt) - new Date(a.submittedAt));
      return json({
        inquiries: items.map((i) => ({ ...i, topicLabel: INQUIRY_TOPICS[i.topic] || "" })),
        mailConfigured: !!env.RESEND_API_KEY,
      });
    }

    if (url.pathname === "/api/inquiries/status" && request.method === "POST") {
      if (!admin) return json({ error: "Keine Berechtigung." }, 403);
      const body = await request.json().catch(() => ({}));
      const raw = body.id && (await env.REQUESTS.get("inq:" + body.id));
      if (!raw) return json({ error: "Anfrage nicht gefunden." }, 404);
      const inq = JSON.parse(raw);
      inq.status = body.status === "neu" ? "neu" : "erledigt";
      inq.handledBy = inq.status === "erledigt" ? email : undefined;
      inq.handledAt = inq.status === "erledigt" ? new Date().toISOString() : undefined;
      await env.REQUESTS.put("inq:" + inq.id, JSON.stringify(inq));
      await logActivity(env, { email, action: inq.status === "erledigt" ? "Kontaktanfrage erledigt" : "Kontaktanfrage wieder geöffnet", detail: inq.name });
      return json({ ok: true });
    }

    if (url.pathname === "/api/inquiries" && request.method === "DELETE") {
      if (!admin) return json({ error: "Keine Berechtigung." }, 403);
      const id = url.searchParams.get("id") || "";
      const raw = id && (await env.REQUESTS.get("inq:" + id));
      if (!raw) return json({ error: "Anfrage nicht gefunden." }, 404);
      await env.REQUESTS.delete("inq:" + id);
      await logActivity(env, { email, action: "Kontaktanfrage gelöscht", detail: JSON.parse(raw).name });
      return json({ ok: true });
    }

    // --- Dateiverwaltung (B2) ---

    if (url.pathname === "/api/folders" && request.method === "GET") {
      if (!admin) return json({ error: "Keine Berechtigung." }, 403);
      // Eine einzige Auflistung des ganzen Buckets (eine Abfrage pro 1000 Dateien) statt einer Abfrage
      // je Kundenordner. Namen mit fuehrendem Unterstrich sind keine Kundenordner ("_dms" = Ablage der
      // Dokumentenlenkung, "_backups" = Sicherungen), Kundenordner sind E-Mail-Adressen.
      const summary = await refreshStorage(env, { listObjects }, { maxAgeMs: 60 * 1000 });
      const folders = summary.folders
        .map((f) => ({ name: f.name, fileCount: f.count, size: f.size, lastUploaded: f.lastUploaded }))
        .sort((a, b) => a.name.localeCompare(b.name));
      return json({ folders });
    }

    // Speicheruebersicht fuer das Admin-Panel "Speicherplatz" (Details in src/storage.js)
    if (url.pathname === "/api/storage" && request.method === "GET") {
      if (!admin) return json({ error: "Keine Berechtigung." }, 403);
      try {
        const summary = await refreshStorage(env, { listObjects }, { force: url.searchParams.get("refresh") === "1" });
        return json(describeStorage(env, summary, await getQuota(env)));
      } catch (e) {
        return json({ error: String((e && e.message) || e) }, 502);
      }
    }

    // Planungsgrenze im Portal aendern (nur Admins). Kein Deploy noetig, gilt sofort.
    if (url.pathname === "/api/storage/quota" && request.method === "POST") {
      if (!admin) return json({ error: "Keine Berechtigung." }, 403);
      const body = await request.json().catch(() => ({}));
      const gb = parseQuotaGb(body.gb);
      if (!gb) return json({ error: "Bitte eine ganze Zahl zwischen 1 und 100000 GB eingeben." }, 400);
      const before = await getQuota(env);
      await setQuota(env, gb);
      await logActivity(env, { email, action: "Planungsgrenze Speicher geaendert", detail: before.gb + " GB auf " + gb + " GB" });
      const summary = await refreshStorage(env, { listObjects });
      await checkStorageAlert(env, summary, { sendMail, adminEmails: notifyList(env), logActivity });
      return json(describeStorage(env, summary, await getQuota(env)));
    }

    if (url.pathname === "/api/list" && request.method === "GET") {
      let folder = url.searchParams.get("folder") || ownFolder;
      if (!admin) folder = ownFolder;
      const prefix = folder + "/";
      const listed = await listObjects(env, prefix, null);
      const files = listed.objects
        .filter((o) => o.key !== prefix)
        .map((o) => ({
          key: o.key,
          name: o.key.slice(prefix.length),
          size: o.size,
          sizeLabel: formatSize(o.size),
          uploaded: o.uploaded,
        }))
        .sort((a, b) => new Date(b.uploaded) - new Date(a.uploaded));
      return json({ folder, files });
    }

    if (url.pathname === "/api/upload-url" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const filename = (body.filename || "").trim();
      if (!filename) return json({ error: "Kein Dateiname uebergeben." }, 400);
      if (filename.includes("/") || !isSafeKey(filename)) {
        return json({ error: "Ungueltiger Dateiname." }, 400);
      }
      const folder = admin && body.folder ? folderFor(body.folder) : ownFolder;
      const key = `${folder}/${filename}`;

      const client = b2Client(env);
      const objectUrl = new URL(bucketUrl(env) + "/" + key.split("/").map(encodeURIComponent).join("/"));
      objectUrl.searchParams.set("X-Amz-Expires", "3600");
      const signed = await client.sign(new Request(objectUrl, { method: "PUT" }), {
        aws: { signQuery: true },
      });
      return json({ uploadUrl: signed.url, key, folder });
    }

    // Der Worker sieht die eigentlichen Datei-Bytes nie (Upload laeuft direkt Browser -> B2 ueber
    // die presigned URL oben), daher meldet der Client hier separat "fertig", nur damit Admins per
    // Mail benachrichtigt werden koennen. Keine eigene Berechtigung ausser eingeloggt: der Ordner
    // kommt vom Client, ein falscher Ordnername fuehrt hoechstens zu einer falsch beschrifteten
    // Mail, nicht zu einem Zugriff auf fremde Daten (die eigentliche Datei liegt ja schon in B2).
    if (url.pathname === "/api/upload-done" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const key = (body.key || "").trim();
      const folder = (body.folder || "").trim();
      if (!key) return json({ error: "Kein Key uebergeben." }, 400);
      const empfaenger = notifyList(env).filter((a) => a.toLowerCase() !== email.toLowerCase());
      await sendMail(env, {
        to: empfaenger,
        subject: `Kundenportal: neue Datei von ${email}`,
        text:
          `${email} hat eine Datei hochgeladen.\n\n` +
          `Ordner: ${folder}\n` +
          `Datei: ${key.split("/").pop()}\n\n` +
          `Ansehen unter: https://${env.PORTAL_HOSTNAME}`,
      });
      await logActivity(env, { email, action: "Datei hochgeladen", detail: `${folder}/${key.split("/").pop()}` });
      return json({ ok: true });
    }

    if (url.pathname === "/api/download" && request.method === "GET") {
      const key = url.searchParams.get("key") || "";
      if (!isSafeKey(key)) return json({ error: "Ungueltiger Dateischluessel." }, 400);
      if (!admin && !key.startsWith(ownFolder + "/")) {
        return json({ error: "Keine Berechtigung fuer diese Datei." }, 403);
      }
      return fileResponse(env, key, url.searchParams.get("inline") === "1");
    }

    // Ganzen Ordner als ZIP: laedt alle Dateien einzeln aus B2 und packt sie im Arbeitsspeicher
    // des Workers zusammen (fflate.zipSync, synchron, keine Node-Streams noetig). Fuer die
    // ueblichen Projektabgaben dieser Firma (CAD-Dateien, PDFs, keine riesigen Videos) ist das
    // unproblematisch, bei sehr grossen Ordnern (naeher am Worker-Speicherlimit von 128MB) waere
    // eine echte Streaming-Loesung noetig, das ist hier bewusst nicht gebaut.
    if (url.pathname === "/api/download-zip" && request.method === "GET") {
      const folder = folderFor(url.searchParams.get("folder") || "");
      if (!folder) return json({ error: "Kein Ordner angegeben." }, 400);
      if (!admin && folder !== ownFolder) {
        return json({ error: "Keine Berechtigung fuer diesen Ordner." }, 403);
      }
      const prefix = folder + "/";
      const listed = await listObjects(env, prefix, null);
      const files = listed.objects.filter((o) => o.key !== prefix);
      if (files.length === 0) return json({ error: "Ordner ist leer." }, 404);

      const client = b2Client(env);
      const zipInput = {};
      for (const f of files) {
        const objectUrl = bucketUrl(env) + "/" + f.key.split("/").map(encodeURIComponent).join("/");
        const upstream = await client.fetch(objectUrl);
        if (!upstream.ok) continue;
        const bytes = new Uint8Array(await upstream.arrayBuffer());
        zipInput[f.key.slice(prefix.length)] = bytes;
      }

      const zipped = zipSync(zipInput);
      return new Response(zipped, {
        headers: {
          "Content-Type": "application/zip",
          "Content-Disposition": `attachment; filename="${folder}.zip"`,
        },
      });
    }

    if (url.pathname === "/api/delete" && request.method === "DELETE") {
      const key = url.searchParams.get("key") || "";
      if (!isSafeKey(key)) return json({ error: "Ungueltiger Dateischluessel." }, 400);
      if (!admin && !key.startsWith(ownFolder + "/")) {
        return json({ error: "Keine Berechtigung fuer diese Datei." }, 403);
      }
      const client = b2Client(env);
      const objectUrl = bucketUrl(env) + "/" + key.split("/").map(encodeURIComponent).join("/");
      const upstream = await client.fetch(objectUrl, { method: "DELETE" });
      if (!upstream.ok && upstream.status !== 404) {
        return json({ error: "Loeschen fehlgeschlagen." }, 502);
      }
      await logActivity(env, { email, action: "Datei geloescht", detail: key });
      return json({ ok: true });
    }

    // --- Freigabe-Links fuer Personen ohne Access-Zugang ---
    // Jede eingeloggte Person darf Freigabe-Links erstellen, aber nur fuer
    // Dateien im eigenen Ordner (Admins duerfen wie ueberall sonst auch
    // fremde Ordner). Beim Einsehen/Zuruecknehmen sieht man dementsprechend
    // nur die eigenen Links, Admins sehen und verwalten alle.

    if (url.pathname === "/api/shares" && request.method === "GET") {
      const list = await env.SHARES.list({ prefix: "share:" });
      const items = [];
      for (const k of list.keys) {
        const raw = await env.SHARES.get(k.name);
        if (raw) items.push(JSON.parse(raw));
      }
      const visible = admin
        ? items
        : items.filter((s) => (s.createdBy || "").toLowerCase() === email.toLowerCase());
      visible.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
      return json({ shares: visible });
    }

    if (url.pathname === "/api/share" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const fileKeys = Array.isArray(body.fileKeys) ? body.fileKeys.filter(Boolean) : [];
      if (fileKeys.length === 0) {
        return json({ error: "Keine Dateien ausgewaehlt." }, 400);
      }
      if (!fileKeys.every(isSafeKey)) {
        return json({ error: "Ungueltiger Dateischluessel." }, 400);
      }
      if (!admin && fileKeys.some((k) => !k.startsWith(ownFolder + "/"))) {
        return json({ error: "Keine Berechtigung fuer eine der ausgewaehlten Dateien." }, 403);
      }
      const label = (body.label || "").trim().slice(0, 200);
      const expiresAt = (body.expiresAt || "").trim();
      if (!expiresAt || Number.isNaN(new Date(expiresAt).getTime())) {
        return json({ error: "Kein gueltiges Ablaufdatum." }, 400);
      }
      if (new Date(expiresAt).getTime() <= Date.now()) {
        return json({ error: "Das Ablaufdatum muss in der Zukunft liegen." }, 400);
      }

      // Dateigroessen fuer die Anzeige auf der Freigabe-Seite nachschlagen.
      const files = [];
      for (const key of fileKeys) {
        const folder = key.split("/")[0] + "/";
        const listed = await listObjects(env, folder, null);
        const found = listed.objects.find((o) => o.key === key);
        if (found) files.push({ key: found.key, name: found.key.slice(folder.length), size: found.size });
      }
      if (files.length === 0) {
        return json({ error: "Keine der ausgewaehlten Dateien wurde gefunden." }, 404);
      }

      const id = crypto.randomUUID();
      const share = {
        id,
        createdBy: email,
        createdAt: new Date().toISOString(),
        expiresAt: new Date(expiresAt).toISOString(),
        label,
        files,
        revoked: false,
        downloadCount: 0,
      };
      await env.SHARES.put("share:" + id, JSON.stringify(share));
      const shareUrl = new URL("/share/" + id, url).toString();
      await logActivity(env, {
        email,
        action: "Freigabe-Link erstellt",
        detail: files.map((f) => f.name).join(", "),
      });
      return json({ ok: true, id, url: shareUrl });
    }

    if (url.pathname === "/api/share-revoke" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const raw = body.id && (await env.SHARES.get("share:" + body.id));
      if (!raw) return json({ error: "Link nicht gefunden." }, 404);
      const share = JSON.parse(raw);
      if (!admin && (share.createdBy || "").toLowerCase() !== email.toLowerCase()) {
        return json({ error: "Keine Berechtigung." }, 403);
      }
      share.revoked = true;
      await env.SHARES.put("share:" + share.id, JSON.stringify(share));
      await logActivity(env, { email, action: "Freigabe-Link zurueckgezogen", detail: share.label || share.id });
      return json({ ok: true });
    }

    // --- Freigabe-Links fuers QM-Handbuch (admin-only, siehe /handbook/<id> oben) ---
    // Anders als Datei-Freigabe-Links darf das nur ein Admin erstellen/einsehen/zurueckziehen,
    // nicht jede eingeloggte Person: das Handbuch ist kein eigener Upload einer Person, sondern
    // ein einziges, firmenweites Dokument, dessen Weitergabe bewusst kontrolliert werden soll.

    if (url.pathname === "/api/handbook-shares" && request.method === "GET") {
      if (!admin) return json({ error: "Keine Berechtigung." }, 403);
      const list = await env.SHARES.list({ prefix: "hshare:" });
      const items = [];
      for (const k of list.keys) {
        const raw = await env.SHARES.get(k.name);
        if (raw) items.push(JSON.parse(raw));
      }
      items.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
      return json({ shares: items });
    }

    if (url.pathname === "/api/handbook-share" && request.method === "POST") {
      if (!admin) return json({ error: "Keine Berechtigung." }, 403);
      const body = await request.json().catch(() => ({}));
      const label = (body.label || "").trim().slice(0, 200);
      const expiresAt = (body.expiresAt || "").trim();
      if (!expiresAt || Number.isNaN(new Date(expiresAt).getTime())) {
        return json({ error: "Kein gueltiges Ablaufdatum." }, 400);
      }
      if (new Date(expiresAt).getTime() <= Date.now()) {
        return json({ error: "Das Ablaufdatum muss in der Zukunft liegen." }, 400);
      }

      const id = crypto.randomUUID();
      const hshare = {
        id,
        createdBy: email,
        createdAt: new Date().toISOString(),
        expiresAt: new Date(expiresAt).toISOString(),
        label,
        revoked: false,
        viewCount: 0,
      };
      await env.SHARES.put("hshare:" + id, JSON.stringify(hshare));
      const shareUrl = new URL("/handbook/" + id, url).toString();
      await logActivity(env, { email, action: "Handbuch-Freigabe-Link erstellt", detail: label || id });
      return json({ ok: true, id, url: shareUrl });
    }

    if (url.pathname === "/api/handbook-share-revoke" && request.method === "POST") {
      if (!admin) return json({ error: "Keine Berechtigung." }, 403);
      const body = await request.json().catch(() => ({}));
      const raw = body.id && (await env.SHARES.get("hshare:" + body.id));
      if (!raw) return json({ error: "Link nicht gefunden." }, 404);
      const hshare = JSON.parse(raw);
      hshare.revoked = true;
      await env.SHARES.put("hshare:" + hshare.id, JSON.stringify(hshare));
      await logActivity(env, { email, action: "Handbuch-Freigabe-Link zurueckgezogen", detail: hshare.label || hshare.id });
      return json({ ok: true });
    }

    // --- Admin-Aktivitaets-Log ---
    if (url.pathname === "/api/activity" && request.method === "GET") {
      if (!admin) return json({ error: "Keine Berechtigung." }, 403);
      // KV listet Schluessel aufsteigend, die neuesten stehen also ganz hinten. Darum erst alle
      // Schluesselnamen seitenweise einsammeln und nur fuer die letzten 100 den Wert laden.
      const names = [];
      let cursor;
      do {
        const page = await env.ACTIVITY.list({ prefix: "log:", cursor, limit: 1000 });
        for (const k of page.keys) names.push(k.name);
        cursor = page.list_complete ? undefined : page.cursor;
      } while (cursor);
      const items = [];
      for (const name of names.slice(-100)) {
        const raw = await env.ACTIVITY.get(name);
        if (raw) items.push(JSON.parse(raw));
      }
      items.sort((a, b) => new Date(b.at) - new Date(a.at));
      return json({ activity: items });
    }

    // --- Sicherung der KV-Daten (admin-only), Details in src/backup.js ---
    if (url.pathname === "/api/admin/backups" && request.method === "GET") {
      if (!admin) return json({ error: "Keine Berechtigung." }, 403);
      return json({ backups: await listBackups(env, { listObjects }) });
    }

    if (url.pathname === "/api/admin/backup" && request.method === "GET") {
      if (!admin) return json({ error: "Keine Berechtigung." }, 403);
      const gz = gzipJson(await collectKv(env));
      await logActivity(env, { email, action: "Sicherung heruntergeladen", detail: "" });
      return new Response(gz, {
        headers: {
          "Content-Type": "application/gzip",
          "Content-Disposition": `attachment; filename="alta-kv-${new Date().toISOString().slice(0, 10)}.json.gz"`,
        },
      });
    }

    if (url.pathname === "/api/admin/backup/run" && request.method === "POST") {
      if (!admin) return json({ error: "Keine Berechtigung." }, 403);
      try {
        const result = await runBackup(env, { b2Client, bucketUrl, listObjects });
        await logActivity(env, { email, action: "Sicherung erstellt", detail: result.key });
        return json({ ok: true, ...result });
      } catch (e) {
        return json({ error: String((e && e.message) || e) }, 502);
      }
    }

    // --- CAD-Viewer (/viewer): Kommentare und Freigaben, siehe src/cad.js ---
    const cadResponse = await handleCad({
      request, url, env, admin, email, ownFolder, json, isSafeKey, b2Client, bucketUrl, logActivity,
    });
    if (cadResponse) return cadResponse;

    // --- Datenspur: eigene Daten rueckwaerts suchen (nur Admins), siehe src/datenspur.js ---
    const spurResponse = await handleDatenspur({ request, url, env, admin, email, json, listObjects, logActivity });
    if (spurResponse) return spurResponse;

    // --- Projekte (/portal, Reiter «Projekte»): komplett in src/projekte.js ---
    const projektResponse = await handleProjekte({
      request, url, env, admin, email, json, isSafeKey, logActivity, sendMail,
      isMitarbeiter: isMitarbeiterEmail(email), mitarbeiter: [...new Set(MITARBEITER_EMAILS)], notify: notifyList(env),
      addAccess: addEmailToAccessPolicy, fileEtag: (key) => fileEtag(env, key), fileResponse: (key) => fileResponse(env, key, url.searchParams.get("inline") === "1"),
    });
    if (projektResponse) return projektResponse;

    // --- Dokumentenlenkung / DMS (/dms): komplett in src/dms.js ---
    const dmsResponse = await handleDms({
      request, url, env, admin, email, json, b2Client, bucketUrl, logActivity, sendMail,
      isAdminEmail, addAccess: addEmailToAccessPolicy,
    });
    if (dmsResponse) return dmsResponse;

    return json({ error: "Unbekannter Endpunkt." }, 404);
  },

  // Cron-Trigger (siehe [triggers] in wrangler.toml): taegliche Sicherung der KV-Daten nach B2.
  // Ein Fehlschlag steht im Aktivitaets-Log (Wer: "system") und geht per Mail an die Admins.
  async scheduled(event, env, ctx) {
    try { await refreshMailLog(env); } catch (e) { console.error("Mailstatus:", e); }
    ctx.waitUntil(
      (async () => {
        try {
          const result = await runBackup(env, { b2Client, bucketUrl, listObjects });
          if (result.truncated) {
            await logActivity(env, { email: "system", action: "Sicherung unvollstaendig", detail: result.key });
          }
          // Speicherverbrauch aktualisieren und bei 80, 95 und 100 Prozent der Planungsgrenze warnen
          const summary = await refreshStorage(env, { listObjects }, { force: true });
          await checkStorageAlert(env, summary, { sendMail, adminEmails: notifyList(env), logActivity });
        } catch (e) {
          const msg = String((e && e.message) || e);
          console.error("Automatische Sicherung fehlgeschlagen:", msg);
          await logActivity(env, { email: "system", action: "Sicherung fehlgeschlagen", detail: msg.slice(0, 300) });
          await sendMail(env, {
            to: notifyList(env),
            subject: "Kundenportal: automatische Sicherung fehlgeschlagen",
            text: "Die taegliche Sicherung der Portal-Daten ist fehlgeschlagen.\n\n" + msg + "\n\nBitte im Portal unter Aktivitaet nachsehen und die Sicherung von Hand ausloesen.",
          });
        }
      })()
    );
  },
};
