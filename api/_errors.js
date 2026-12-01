// Registro degli errori: /api/segnala (errori del browser) e gli errori delle funzioni Vercel, nella tabella error_log
// di Supabase (supabase/schema.sql, parte 7). Ogni errore è una riga al giorno con un contatore, tenuta 30 giorni.
// Niente utente, niente IP, niente contenuti: solo il messaggio ripulito (shared/errors.js), la pagina e il browser.
import { createHash } from "node:crypto";
import { browserFamily, cleanText, isNoise, routeShape, stackFrames } from "../shared/errors.js";

export const MAX_REPORT_BYTES = 4096;
const KINDS = new Set(["error", "promise", "render"]);

export const fingerprint = ({ source, kind, message, stack }) =>
  createHash("sha256").update([source, kind, message.replace(/\d+/g, "#"), stack.split(" ")[0] ?? ""].join("|")).digest("hex").slice(0, 16);

/** Corpo di /api/segnala → riga del registro, o null se non è un errore da tenere. */
export function clientReport(body, ua = "") {
  let b = body;
  if (typeof b === "string") {
    if (b.length > MAX_REPORT_BYTES) return null;
    try { b = JSON.parse(b); } catch { return null; }
  }
  if (!b || typeof b !== "object" || JSON.stringify(b).length > MAX_REPORT_BYTES) return null;
  const message = cleanText(b.message);
  const stack = stackFrames(b.stack);
  if (!message || isNoise(String(b.message ?? ""), String(b.stack ?? ""))) return null;
  const kind = KINDS.has(b.kind) ? b.kind : "error";
  const row = { source: "browser", kind, message, stack, place: routeShape(b.where), release: cleanText(b.release, 40), browser: browserFamily(ua) };
  return { ...row, fingerprint: fingerprint(row) };
}

/** Riga del registro per un errore delle funzioni Vercel (quello che finisce anche nei log di Vercel). */
export function serverReport(source, e) {
  const message = cleanText(e instanceof Error ? `${e.name}: ${e.message}` : e);
  const row = { source, kind: "server", message, stack: "", place: "", release: cleanText(process.env.VERCEL_GIT_COMMIT_SHA ?? "", 7), browser: "" };
  return { ...row, fingerprint: fingerprint(row) };
}

/** Scrive la riga con la chiave di servizio (la tabella non è leggibile né scrivibile dagli utenti). */
export async function recordError(env, row, fetchFn = fetch) {
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY || !row) return false;
  const params = Object.fromEntries(Object.entries(row).map(([k, v]) => [`p_${k}`, v]));
  const r = await fetchFn(`${env.SUPABASE_URL}/rest/v1/rpc/log_error`, {
    method: "POST",
    headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });
  return r.ok;
}

/**
 * Il `log` delle funzioni: scrive nei log di Vercel come prima e in più nel registro.
 * `flush()` aspetta le scritture in corso: una funzione Vercel può fermarsi appena la risposta è chiusa.
 */
export function serverLogger(env, source, { fetchFn = fetch, base = console.error } = {}) {
  const pending = new Set();
  const log = (e) => {
    base(e);
    const p = recordError(env, serverReport(source, e), fetchFn).catch(() => false);
    pending.add(p);
    p.finally(() => pending.delete(p));
  };
  log.flush = () => Promise.all([...pending]);
  return log;
}

/** Chiude la risposta solo dopo aver scritto il registro (vedi serverLogger). */
export function withErrorLog(handler, log) {
  return async (req, res) => {
    const end = res.end.bind(res);
    let endArgs = null;
    res.end = (...a) => { endArgs = a; return res; };
    try {
      await handler(req, res);
    } finally {
      await log.flush?.();
      res.end = end;
      if (endArgs) end(...endArgs);
    }
  };
}

const sameOrigin = (req) => {
  const host = req.headers?.host;
  const origin = req.headers?.origin;
  if (!host || !origin) return false;
  try { return new URL(origin).host === host; } catch { return false; }
};

/** /api/segnala: il browser segnala un errore dell'app. Risponde sempre 204, salvo richieste da altri siti. */
export function createReportHandler({ env, fetchFn = fetch }) {
  return async function handler(req, res) {
    if (req.method !== "POST") { res.statusCode = 405; return res.end(); }
    if (!sameOrigin(req)) { res.statusCode = 403; return res.end(); }
    const row = clientReport(req.body, req.headers?.["user-agent"] ?? "");
    if (row) await recordError(env, row, fetchFn).catch(() => false);
    res.statusCode = 204;
    res.setHeader?.("Cache-Control", "no-store");
    return res.end();
  };
}
