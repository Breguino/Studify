// Versione web: gli errori dell'app vanno al registro degli errori (/api/segnala → tabella error_log di Supabase).
// Il testo si ripulisce già qui (shared/errors.js): dal browser non esce niente di ciò che l'utente ha scritto o caricato.
import { cleanText, isNoise, routeShape, stackFrames } from "../shared/errors.js";

const RELEASE = String(import.meta.url).split("/").pop().replace(/\.js.*$/, ""); // es. «app-3F2K9QX1»: la versione del sito

const defaultSend = (report) =>
  fetch("/api/segnala", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(report), keepalive: true }).catch(() => {});

/**
 * Ascolta gli errori non gestiti e restituisce `report(errore, tipo)` per quelli gestiti (es. una pagina che non si disegna).
 * Al massimo `max` segnalazioni per apertura della pagina, e una sola per messaggio.
 */
export function installErrorReports({ send = defaultSend, max = 10, win = globalThis, online = () => globalThis.navigator?.onLine !== false } = {}) {
  const seen = new Set();
  const report = (e, kind = "error") => {
    if (e?.name === "AbortError" || !online()) return; // senza rete un fetch fallito non è un errore di Studify
    const raw = e instanceof Error ? `${e.name}: ${e.message}` : String(e?.message ?? e ?? "");
    const stack = String(e?.stack ?? "");
    if (!raw || isNoise(raw, stack) || seen.has(`${kind}|${raw}`) || seen.size >= max) return;
    seen.add(`${kind}|${raw}`);
    send({ kind, message: cleanText(raw), stack: stackFrames(stack), where: routeShape(win.location?.hash ?? ""), release: RELEASE });
  };
  win.addEventListener?.("error", (ev) => report(ev.error ?? ev.message, "error"));
  win.addEventListener?.("unhandledrejection", (ev) => report(ev.reason, "promise"));
  return report;
}
