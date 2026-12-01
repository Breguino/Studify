// Punto d'ingresso della versione web (Vercel + Supabase): come la pagina Claude, ma con accesso,
// dati sincronizzati su Supabase e Claude tramite /api/claude.
import demo from "../public/demo/module.json";
import { core } from "../public/js/core.js";
import { boot } from "../public/js/app.js";
import { flush } from "../public/js/store.js";
import { backend } from "./backend.js";
import { hasText, plainLines } from "../public/js/pdf-table.js";
import { pdfImages, readPdf } from "../artifact/pdf-text.js";
import { createAuth } from "./auth.js";
import { creditUsage, installClaude } from "./claude.js";
import { createGate } from "./gate.js";
import { installErrorReports } from "./report.js";

/* global __SUPABASE_URL__, __SUPABASE_KEY__ */
const url = __SUPABASE_URL__;
const key = __SUPABASE_KEY__;

// Il link delle email di Supabase porta la sessione nel frammento (#access_token=…): va tolto prima che il router lo legga.
const initialHash = /access_token=|error_code=|error=/.test(location.hash) ? location.hash : "";
if (initialHash) history.replaceState(null, "", `${location.pathname}#/`);
// link incollato nella scheda già aperta: cambia solo il frammento, quindi si ricarica per leggerlo all'avvio
addEventListener("hashchange", () => /access_token=|error_code=/.test(location.hash) && location.reload());

// registro degli errori (solo testo tecnico ripulito): gli errori non gestiti e le pagine che non si disegnano
core.reportError = installErrorReports();

const auth = createAuth({ url, key });
let claude = null;
const gate = createGate({
  auth, url, key,
  beforeLeave: async ({ save, undo }) => {
    if (undo) return claude?.reopen(); // eliminazione non riuscita: si torna a salvare
    if (save) await flush().catch(() => {}); // uscita entro il secondo e mezzo da una modifica: la si salva prima
    claude?.close();
  },
});
claude = installClaude({ ready: gate.ready, auth, url, key });

core.demoModule = demo;
// credito di Claude del mese (public/js/credit.js): letto al massimo ogni 30 secondi
let credit = null;
core.credit = async () => {
  if (!credit || Date.now() - credit.at > 30_000) credit = { at: Date.now(), value: creditUsage({ url, key, auth }).catch((e) => { credit = null; throw e; }) };
  return credit.value;
};
core.creditChanged = () => (credit = null); // dopo una richiesta a Claude il consumo è cambiato
// PDF e foto online (web/files.js): che cosa dire accanto a un file che su questo dispositivo manca
core.filesHint = async () => {
  if (((await backend.files.usage())?.quota ?? 0) > 0) return "Con il tuo piano PDF e foto vanno online da soli: apri Studify una volta dal dispositivo dove l'hai caricato e qui arriva.";
  return (await core.credit().catch(() => null))?.billing ? "Con Base o Pro PDF e foto ti seguono su ogni dispositivo (Account → Abbonamento)." : null;
};
core.pdfText = async (file) => {
  const { pages, numPages } = await readPdf(await file.arrayBuffer(), { maxPages: 1000 });
  return { text: hasText(pages) ? pages.map((p) => plainLines([p]).join("\n")).join("\f") : "", pages: numPages };
};
core.pdfImages = async (file) => pdfImages(await file.arrayBuffer());
core.pdfPageImages = (data, from, to) => pdfImages(data, { from, to, maxPages: 1000, scale: 2 });

document.getElementById("account-btn")?.addEventListener("click", () => gate.account());
if (new URLSearchParams(location.search).has("eliminato")) {
  history.replaceState(null, "", location.pathname);
  queueMicrotask(() => document.getElementById("toasts")?.append(Object.assign(document.createElement("div"), { className: "toast ok", role: "status", textContent: "Account eliminato, con tutti i dati salvati online." })));
}
// ritorno dalla pagina di pagamento di Stripe (o link «Scegli un piano» della landing)
const billingParam = new URLSearchParams(location.search).get("abbonamento");
if (billingParam) {
  history.replaceState(null, "", location.pathname + location.hash);
  const say = { ok: ["Pagamento riuscito: l'abbonamento si attiva entro qualche secondo.", "ok"], annullato: ["Pagamento annullato: non ti è stato addebitato nulla.", "info"] }[billingParam];
  if (say) queueMicrotask(() => document.getElementById("toasts")?.append(Object.assign(document.createElement("div"), { className: `toast ${say[1]}`, role: "status", textContent: say[0] })));
  if (billingParam === "ok") core.creditChanged?.();
  if (billingParam === "scegli") gate.ready.then(() => gate.account());
}
gate.start(initialHash);
boot();
// installabile e apribile senza connessione (web/sw.js); se il browser non lo permette, l'app funziona lo stesso
if ("serviceWorker" in navigator) addEventListener("load", () => navigator.serviceWorker.register("/sw.js").catch(() => {}));
