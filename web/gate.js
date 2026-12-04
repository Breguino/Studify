// Schermata d'accesso della versione web (accesso, registrazione, password dimenticata, nuova password)
// e finestra «Account» (consumo di Claude, cambio password, uscita, eliminazione dell'account).
import { h, toast } from "../public/js/ui.js";
import { backend, clearLocalFiles } from "./backend.js";
import { bytesLabel } from "./files.js";
import { activePlan, euro, filesSpace, INTERVALS, PAID, planLine, PLANS, yearSaving } from "../public/js/plans.js";
import { billingUrl, creditUsage, rpc } from "./claude.js";

export const TERMS_VERSION = "2026-11-01";
export const PRIVACY_VERSION = "2026-11-01";
const MIN_PASSWORD = 8;
// Che cosa è cambiato nell'informativa dall'ultima versione: lo vede una volta chi si era iscritto prima.
const PRIVACY_CHANGES = "Con un abbonamento Base o Pro, i PDF e le foto che carichi vanno anche online (Supabase, Unione europea), in un archivio privato del tuo account: così li ritrovi su tutti i tuoi dispositivi. Con il piano Gratis restano solo in questo browser, come prima.";

/** L'informativa è cambiata dopo quella accettata (o già vista) da questo account? Solo per chi si è registrato con il consenso. */
export const privacyOutdated = (meta = {}, current = PRIVACY_VERSION) =>
  !!meta.terms_version && ([meta.privacy_version, meta.privacy_seen].filter(Boolean).sort().at(-1) ?? "") < current;

/**
 * Chi entra con Google non passa dal modulo di registrazione: termini, informativa e maggiore età si chiedono dopo,
 * una volta, prima di aprire l'app (puro, testato). Gli account con la password restano come sono.
 */
export function needsGoogleConsent(user) {
  if (!user || user.user_metadata?.terms_version) return false;
  const a = user.app_metadata ?? {};
  return [a.provider, ...(a.providers ?? [])].includes("google");
}

/** Controlli del consenso dopo l'accesso con Google (puri, testati): quelli della registrazione senza email e password. */
export const consentProblems = (v) => signupProblems({ email: "x@x.it", password: "abcdefgh1", ...v });

const redirectTo = () => `${location.origin}${location.pathname}`;
/** Il marchio «G» di Google, come chiedono le sue regole per i pulsanti di accesso (SVG in linea, niente risorse esterne). */
function googleMark() {
  const NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 48 48");
  svg.setAttribute("width", "18");
  svg.setAttribute("height", "18");
  svg.setAttribute("aria-hidden", "true");
  for (const [fill, d] of [
    ["#EA4335", "M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"],
    ["#4285F4", "M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"],
    ["#FBBC05", "M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"],
    ["#34A853", "M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"],
  ]) {
    const p = document.createElementNS(NS, "path");
    p.setAttribute("fill", fill);
    p.setAttribute("d", d);
    svg.append(p);
  }
  return svg;
}

const field = (label, input, hint) => h("label", {}, label, input, hint ? h("span", { class: "hint" }, hint) : null);

/** Controlli del modulo di registrazione (puri, testati): elenco di errori in italiano. */
export function signupProblems({ email, password, terms, privacy, adult }) {
  const out = [];
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email ?? "")) out.push("Inserisci un indirizzo email valido.");
  if ((password ?? "").length < MIN_PASSWORD) out.push(`La password deve avere almeno ${MIN_PASSWORD} caratteri.`);
  else if (!/[a-zA-Z]/.test(password) || !/\d/.test(password)) out.push("La password deve contenere lettere e numeri.");
  if (!terms) out.push("Per registrarti devi accettare i Termini e condizioni.");
  if (!privacy) out.push("Per registrarti devi dichiarare di aver letto l'Informativa privacy.");
  if (!adult) out.push("Studify è riservato a chi ha almeno 18 anni.");
  return out;
}

/** I campi del modulo di registrazione da segnare come sbagliati, nell'ordine in cui compaiono (puro, testato). */
export function signupInvalid({ email, password, terms, privacy, adult }) {
  return [
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email ?? "") && "email",
    ((password ?? "").length < MIN_PASSWORD || !/[a-zA-Z]/.test(password) || !/\d/.test(password)) && "password",
    !terms && "terms",
    !privacy && "privacy",
    !adult && "adult",
  ].filter(Boolean);
}

/** beforeLeave({ save }): prima di uscire o eliminare l'account (salva le modifiche in sospeso, poi blocca le scritture); { undo } le riattiva. */
/**
 * Anti-spam leggero del modulo di registrazione: campo trappola compilato (le persone non lo vedono) o invio
 * troppo rapido. Non ferma chi chiama direttamente l'API di Supabase: per quello serve un CAPTCHA (README).
 */
export const MIN_FILL_MS = 2000;
export function looksLikeBot({ honeypot = "", elapsedMs = Infinity } = {}) {
  return honeypot.trim() !== "" || elapsedMs < MIN_FILL_MS;
}

/**
 * Schermata d'accesso iniziale: quella chiesta dalla landing (?entra=registrati|accedi), altrimenti «Accedi»
 * per chi è già entrato da questo browser e «Registrati» per chi arriva la prima volta.
 */
export function initialMode({ search = "", returning = false } = {}) {
  const wanted = new URLSearchParams(search).get("entra");
  if (wanted === "registrati") return "signup";
  if (wanted === "accedi") return "login";
  return returning ? "login" : "signup";
}

export function createGate({ auth, url, key, beforeLeave = async () => {} }) {
  let resolveReady;
  const ready = new Promise((r) => (resolveReady = r));
  let overlay = null;
  let providers = null; // fornitori di accesso attivi (Google): chiesti a Supabase una volta sola
  let userId = auth.user?.id ?? null;

  const setInert = (on) => {
    for (const el of document.querySelectorAll("body > header, body > main, body > footer")) el.inert = on;
  };

  function close() {
    overlay?.remove();
    overlay = null;
    setInert(false);
  }

  function show(mode = "login", { notice = "", email = "" } = {}) {
    overlay?.remove();
    const status = h("div", { class: "auth-status", id: "auth-status", role: "status", "aria-live": "polite" });
    const say = (msg, kind = "bad") => {
      status.replaceChildren(msg ? h("div", { class: `callout ${kind}` }, msg) : "");
    };
    /** Campi sbagliati: bordo rosso, collegati al messaggio d'errore, e il cursore sul primo. */
    const markInvalid = (form, names = []) => {
      for (const el of form.querySelectorAll("[aria-invalid]")) { el.removeAttribute("aria-invalid"); el.removeAttribute("aria-describedby"); }
      for (const n of names) { const el = form.elements[n]; if (el) { el.setAttribute("aria-invalid", "true"); el.setAttribute("aria-describedby", "auth-status"); } }
      form.elements[names[0]]?.focus();
    };
    /** In attesa: tutto bloccato e il pulsante dice che cosa sta succedendo. */
    const busy = (form, on, label = "Attendi…") => {
      for (const b of form.querySelectorAll("button, input")) b.disabled = on;
      const submit = form.querySelector("button[type=submit]");
      submit.dataset.label ??= submit.textContent;
      submit.textContent = on ? label : submit.dataset.label;
      form.setAttribute("aria-busy", String(on));
    };
    const emailInput = () => h("input", { type: "email", name: "email", autocomplete: "email", required: true, value: email, inputmode: "email" });
    const pwd = (autocomplete) => h("input", { type: "password", name: "password", autocomplete, required: true, minlength: MIN_PASSWORD });

    const box = (name, ...label) => h("label", { class: "check" }, h("input", { type: "checkbox", name, required: true }), h("span", {}, ...label));
    const consentBoxes = () => [
      box("terms", "Ho letto e accetto i ", h("a", { href: "termini.html", target: "_blank", rel: "noopener" }, "Termini e condizioni"), "."),
      box("privacy", "Ho letto l'", h("a", { href: "privacy.html", target: "_blank", rel: "noopener" }, "Informativa privacy"), ", compreso l'invio dei materiali a Claude (Anthropic, Stati Uniti) per generare i contenuti."),
      box("adult", "Ho almeno 18 anni."),
    ];
    /** «Continua con Google»: compare solo se Google è attivo nel progetto Supabase (auth.providers). */
    const googleBlock = () => {
      const block = h("div", { class: "stack oauth", hidden: true },
        h("button", { class: "btn google-btn", type: "button", onclick: () => location.assign(auth.oauthUrl("google", { redirectTo: redirectTo() })) }, googleMark(), "Continua con Google"),
        h("p", { class: "auth-or small muted" }, "oppure con email"));
      (providers ??= auth.providers()).then((p) => (block.hidden = !p.google));
      return block;
    };

    let body;
    if (mode === "login") {
      const form = h("form", { class: "stack", novalidate: true }, field("Email", emailInput()), field("Password", pwd("current-password")),
        h("button", { class: "btn primary", type: "submit" }, "Accedi"),
        h("button", { class: "btn ghost small", type: "button", onclick: () => show("recover", { email: form.email.value }) }, "Password dimenticata?"));
      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        const empty = ["email", "password"].filter((n) => !form.elements[n].value.trim());
        markInvalid(form, empty);
        if (empty.length) return say("Inserisci email e password.");
        busy(form, true, "Accesso in corso…");
        try {
          await auth.signIn({ email: form.email.value.trim(), password: form.password.value });
          await signedIn();
        } catch (err) {
          say(err.message);
          busy(form, false);
        }
      });
      body = h("div", { class: "stack" }, googleBlock(), form);
    } else if (mode === "signup") {
      const shownAt = Date.now();
      const form = h("form", { class: "stack", novalidate: true },
        // campo trappola: fuori dallo schermo, saltato dalla tastiera e dai lettori di schermo; i bot lo compilano
        h("div", { class: "hp", "aria-hidden": "true" }, h("label", {}, "Sito web", h("input", { name: "website", tabindex: "-1", autocomplete: "off" }))),
        field("Email", emailInput()),
        field("Password", pwd("new-password"), `Almeno ${MIN_PASSWORD} caratteri, con lettere e numeri.`),
        h("fieldset", { class: "consents" },
          h("legend", {}, "Per creare l'account"),
          ...consentBoxes()),
        h("button", { class: "btn primary", type: "submit" }, "Crea l'account"));
      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        const v = { email: form.email.value.trim(), password: form.password.value, terms: form.terms.checked, privacy: form.privacy.checked, adult: form.adult.checked };
        const problems = signupProblems(v);
        markInvalid(form, signupInvalid(v));
        if (problems.length) return say(h("ul", {}, ...problems.map((p) => h("li", {}, p))));
        if (looksLikeBot({ honeypot: form.website.value, elapsedMs: Date.now() - shownAt })) {
          // al bot si risponde come a una persona, senza chiamare Supabase
          return show("login", { email: v.email, notice: `Ti abbiamo mandato un'email a ${v.email}: apri il link per attivare l'account, poi accedi. Non la trovi? Controlla anche nello spam.` });
        }
        busy(form, true, "Creazione dell'account…");
        try {
          const { confirm } = await auth.signUp({
            email: v.email,
            password: v.password,
            redirectTo: redirectTo(),
            metadata: { terms_version: TERMS_VERSION, privacy_version: PRIVACY_VERSION, adult: true, accepted_at: new Date().toISOString() },
          });
          if (confirm) show("login", { email: v.email, notice: `Ti abbiamo mandato un'email a ${v.email}: apri il link per attivare l'account, poi accedi. Non la trovi? Controlla anche nello spam.` });
          else await signedIn();
        } catch (err) {
          say(err.message);
          busy(form, false);
        }
      });
      body = h("div", { class: "stack" }, googleBlock(), form);
    } else if (mode === "consent") {
      // primo accesso con Google: l'account esiste già, mancano termini, informativa e maggiore età
      const form = h("form", { class: "stack", novalidate: true },
        h("p", { class: "muted", style: { margin: 0 } }, `Hai fatto l'accesso con Google${auth.user?.email ? ` come ${auth.user.email}` : ""}. Prima di iniziare:`),
        h("fieldset", { class: "consents" }, h("legend", {}, "Per usare Studify"), ...consentBoxes()),
        h("button", { class: "btn primary", type: "submit" }, "Continua"),
        h("button", { class: "btn ghost small", type: "button", onclick: async () => {
          // senza consenso l'account appena creato non serve: si cancella (niente dati salvati), poi si esce
          busy(form, true, "Annullamento…");
          await rpc({ url, key, auth }, "delete_my_account").catch(() => {});
          await auth.signOut().catch(() => {});
          show("signup", { notice: "Account non creato. Puoi registrarti quando vuoi." });
        } }, "Non accetto: annulla"));
      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        const v = { terms: form.terms.checked, privacy: form.privacy.checked, adult: form.adult.checked };
        const problems = consentProblems(v);
        markInvalid(form, ["terms", "privacy", "adult"].filter((n) => !v[n]));
        if (problems.length) return say(h("ul", {}, ...problems.map((p) => h("li", {}, p))));
        busy(form, true, "Un attimo…");
        try {
          await auth.updateMetadata({ terms_version: TERMS_VERSION, privacy_version: PRIVACY_VERSION, adult: true, accepted_at: new Date().toISOString() });
          await signedIn();
        } catch (err) {
          say(err.message);
          busy(form, false);
        }
      });
      body = form;
    } else if (mode === "recover") {
      const form = h("form", { class: "stack", novalidate: true },
        h("p", { class: "muted" }, "Ti mandiamo un link per scegliere una nuova password."),
        field("Email", emailInput()),
        h("button", { class: "btn primary", type: "submit" }, "Invia il link"),
        h("button", { class: "btn ghost small", type: "button", onclick: () => show("login", { email: form.email.value }) }, "Torna all'accesso"));
      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        const bad = !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.value.trim());
        markInvalid(form, bad ? ["email"] : []);
        if (bad) return say("Inserisci un indirizzo email valido.");
        busy(form, true, "Invio in corso…");
        try {
          await auth.recover({ email: form.email.value.trim(), redirectTo: redirectTo() });
          say("Se l'indirizzo è registrato, riceverai a breve un'email con il link.", "good");
        } catch (err) {
          say(err.message);
        }
        busy(form, false);
      });
      body = form;
    } else {
      // newPassword: dopo il link «password dimenticata»
      const form = h("form", { class: "stack", novalidate: true }, field("Nuova password", pwd("new-password"), `Almeno ${MIN_PASSWORD} caratteri, con lettere e numeri.`),
        h("button", { class: "btn primary", type: "submit" }, "Salva la password"));
      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        const p = form.password.value;
        const bad = p.length < MIN_PASSWORD || !/[a-zA-Z]/.test(p) || !/\d/.test(p);
        markInvalid(form, bad ? ["password"] : []);
        if (bad) return say(`Almeno ${MIN_PASSWORD} caratteri, con lettere e numeri.`);
        busy(form, true, "Salvataggio…");
        try {
          await auth.updatePassword(p);
          toast("Password aggiornata.", "ok");
          await signedIn();
        } catch (err) {
          say(err.message);
          busy(form, false);
        }
      });
      body = form;
    }

    const tabs = mode === "login" || mode === "signup"
      ? h("div", { class: "tabs auth-tabs", role: "tablist" },
        h("a", { href: "#", role: "tab", "aria-current": mode === "login" ? "page" : null, "aria-selected": String(mode === "login"), onclick: (e) => (e.preventDefault(), show("login")) }, "Accedi"),
        h("a", { href: "#", role: "tab", "aria-current": mode === "signup" ? "page" : null, "aria-selected": String(mode === "signup"), onclick: (e) => (e.preventDefault(), show("signup")) }, "Registrati"))
      : null;
    const title = { login: "Bentornato", signup: "Crea il tuo account", consent: "Ancora un passo", recover: "Password dimenticata", newPassword: "Scegli una nuova password" }[mode];

    overlay = h("div", { class: "auth-gate", role: "dialog", "aria-modal": "true", "aria-labelledby": "auth-title" },
      h("div", { class: "auth-wrap" },
        h("section", { class: "auth-pitch on-hero" },
          h("a", { class: "logo auth-logo", href: "/", "aria-label": "Studify: torna al sito" }, "Studify"),
          h("h1", {}, "Prepara gli esami con i tuoi materiali."),
          h("p", {}, "Appunti, dispense, slide, esami passati e quiz del docente diventano argomenti, flashcard, quiz e un piano di studio giorno per giorno fino all'appello."),
          h("ul", { class: "auth-points" },
            h("li", {}, "Le frasi del docente e le soluzioni ufficiali restano come sono."),
            h("li", {}, "Ripasso distribuito e richiamo attivo, ogni giorno."),
            h("li", {}, "I tuoi esami sincronizzati su tutti i dispositivi."))),
        h("section", { class: "auth-card card" },
          h("a", { class: "next-link small auth-back", href: "/" }, "← Torna al sito"), // anche dall'app installata, che non ha il tasto «indietro»
          h("h2", { id: "auth-title" }, title),
          tabs,
          notice ? h("div", { class: "callout good" }, notice) : null,
          status,
          body,
          h("p", { class: "small muted auth-legal" }, h("a", { href: "termini.html", target: "_blank", rel: "noopener" }, "Termini e condizioni"), " · ", h("a", { href: "privacy.html", target: "_blank", rel: "noopener" }, "Privacy")))));
    document.body.append(overlay);
    setInert(true);
    overlay.querySelector("input")?.focus();
  }

  async function signedIn() {
    if (needsGoogleConsent(auth.user)) return show("consent");
    const id = auth.user?.id;
    await recordConsent().catch(() => {}); // il consenso è già nei metadati dell'account: la tabella è una copia
    if (userId && id !== userId) {
      // un altro account sullo stesso browser: si ricarica, così non restano dati del precedente in memoria
      await clearLocalFiles();
      location.reload();
      return;
    }
    userId = id;
    try {
      localStorage.setItem("studify-returning", "1"); // dopo l'uscita si propone «Accedi», non «Registrati»
    } catch {
      /* archivio del browser non disponibile */
    }
    close();
    resolveReady();
    if (privacyOutdated(auth.user?.user_metadata)) privacyNotice();
  }

  /** Avviso dell'informativa aggiornata: una volta, finché non si preme «Ho capito». */
  function privacyNotice() {
    const previous = document.activeElement;
    const done = async () => {
      dlg.remove();
      document.removeEventListener("keydown", onKey);
      previous?.focus?.();
      // «visto», non «accettato»: la base giuridica resta il contratto, il consenso della registrazione non cambia
      await auth.updateMetadata({ privacy_seen: PRIVACY_VERSION, privacy_seen_at: new Date().toISOString() }).catch(() => {});
    };
    const onKey = (e) => e.key === "Escape" && done();
    document.addEventListener("keydown", onKey);
    const dlg = h("div", { class: "modal-backdrop", role: "presentation" },
      h("div", { class: "modal card stack", role: "dialog", "aria-modal": "true", "aria-labelledby": "privacy-news" },
        h("h2", { id: "privacy-news", style: { margin: 0 } }, "Abbiamo aggiornato l'informativa privacy"),
        h("p", { style: { margin: 0 } }, PRIVACY_CHANGES),
        h("p", { class: "small muted", style: { margin: 0 } }, "Non cambia nient'altro: stessi fornitori, stessi scopi."),
        h("div", { class: "row" },
          h("button", { class: "btn primary", onclick: done }, "Ho capito"),
          h("a", { class: "btn", href: "privacy.html", target: "_blank", rel: "noopener" }, "Leggi l'informativa"))));
    document.body.append(dlg);
    dlg.querySelector("button")?.focus();
  }

  async function recordConsent() {
    const m = auth.user?.user_metadata ?? {};
    if (!m.terms_version) return;
    const token = await auth.accessToken();
    await fetch(`${url}/rest/v1/consents?on_conflict=user_id`, {
      method: "POST",
      headers: { apikey: key, Authorization: `Bearer ${token}`, "Content-Type": "application/json", Prefer: "resolution=ignore-duplicates,return=minimal" },
      body: JSON.stringify({ user_id: auth.user.id, terms_version: m.terms_version, privacy_version: m.privacy_version ?? "", adult: !!m.adult, accepted_at: m.accepted_at ?? new Date().toISOString() }),
    });
  }

  /** Avvio: link dall'email (conferma o recupero), sessione salvata, oppure accesso. */
  async function start(initialHash) {
    auth.onChange((s) => {
      if (!s && !overlay) show("login", { notice: "Sessione scaduta: accedi di nuovo." });
    });
    if (initialHash) {
      try {
        const r = await auth.fromHash(initialHash);
        if (r?.type === "recovery") return show("newPassword");
        if (r) {
          toast(r.type === "signup" ? "Email confermata: benvenuto in Studify!" : "Accesso effettuato.", "ok");
          return signedIn();
        }
      } catch (err) {
        return show("login", { notice: "" }), toast(err.message, "error");
      }
    }
    if (auth.session) {
      try {
        if (await auth.accessToken()) return signedIn();
      } catch (e) {
        // senza rete il token non si rinnova, ma la sessione resta: si entra con la copia dei dati in questo browser
        if (e?.code === "network") return signedIn();
        /* rinnovo rifiutato: accesso */
      }
    }
    let returning = !!auth.session;
    try {
      returning ||= !!localStorage.getItem("studify-returning");
    } catch {
      /* come sopra */
    }
    show(initialMode({ search: location.search, returning }));
  }

  async function signOut() {
    await beforeLeave({ save: true });
    await clearLocalFiles();
    await auth.signOut();
    location.replace("/"); // fuori dall'account si torna al sito, non alla schermata d'accesso
  }

  /** Sezione «Abbonamento» dell'account (solo con gli abbonamenti attivi sul server). */
  function subscriptionBlock(info) {
    const box = h("section", { class: "stack plans-box", "aria-labelledby": "plan-title" }, h("h3", { id: "plan-title", style: { margin: 0 } }, "Abbonamento"));
    const plan = activePlan(info.subscription);
    box.append(h("p", { style: { margin: 0 } }, planLine(info.subscription)));
    const go = async (btn, body) => {
      btn.disabled = true;
      try {
        location.assign(await billingUrl({ auth }, body)); // pagina di Stripe: i dati della carta non passano da Studify
      } catch (err) {
        btn.disabled = false;
        toast(err.message, "error");
      }
    };
    if (plan !== "free") {
      if (info.subscription?.manageable) {
        const b = h("button", { class: "btn", onclick: () => go(b, { action: "portal" }) }, "Gestisci abbonamento");
        box.append(h("p", { class: "small muted", style: { margin: 0 } }, "Cambia piano o carta, scarica le ricevute o disdici: la disdetta vale dalla fine del periodo già pagato."), h("div", {}, b));
      }
      return box;
    }
    let interval = "month"; // il periodo più breve: l'annuale (impegno più lungo e più caro) lo sceglie chi lo vuole, non lo si preseleziona
    const cards = h("div", { class: "plans" });
    const consent = h("input", { type: "checkbox", name: "start-now", onchange: () => (need.hidden = true) });
    const need = h("p", { class: "small consent-need", role: "alert", hidden: true }, "Spunta questa conferma per continuare al pagamento.");
    const drawCards = () => cards.replaceChildren(...PAID.map((id) => {
      const p = PLANS[id];
      const btn = h("button", { class: `btn${id === "pro" ? " primary" : ""}`, onclick: () => {
        if (!consent.checked) return (need.hidden = false, consent.focus()); // messaggio accanto alla casella, non un avviso che la copre
        go(btn, { action: "checkout", plan: id, interval, startNow: true });
      } }, `Scegli ${p.name}`);
      return h("div", { class: "card flat plan" },
        h("b", {}, p.name),
        h("p", { class: "plan-price" }, euro(p[interval]), h("small", {}, ` ${INTERVALS[interval]}`)),
        h("p", { class: "small muted" }, `${p.pitch} Credito di Claude ${p.credit / PLANS.free.credit} volte quello del piano Gratis, ${filesSpace(id)} online per PDF e foto.`),
        btn);
    }));
    const pick = (v, label) => {
      const r = h("input", { type: "radio", name: "plan-interval", value: v, checked: v === interval, onchange: () => { interval = v; drawCards(); } });
      return h("label", { class: "choice" }, r, h("span", {}, label));
    };
    drawCards();
    box.append(
      h("fieldset", { class: "plan-interval" }, h("legend", { class: "visually-hidden" }, "Periodo"), h("div", { class: "choices" }, pick("month", "Mensile"), pick("year", `Annuale · ${yearSaving("base")} mesi gratis`))),
      cards,
      h("label", { class: "check-row small" }, consent, h("span", {}, "Chiedo che l'abbonamento inizi subito. Se recedo entro 14 giorni pago solo la parte già usata.")),
      need,
      h("p", { class: "small muted", style: { margin: 0 } }, "Prezzi IVA inclusa. Rinnovo automatico, disdici quando vuoi. Il pagamento avviene su Stripe."));
    return box;
  }

  async function account() {
    const previous = document.activeElement;
    let limit = null;
    let spent = null;
    let paidActive = false; // abbonamento che si rinnova: l'account non si elimina finché non è disdetto
    const planSlot = h("div", { hidden: true });
    const usage = h("p", { class: "muted" }, "Consumo di Claude: …");
    const space = h("p", { class: "muted stack", style: { gap: "4px" }, hidden: true });
    const onKey = (e) => e.key === "Escape" && done();
    const done = () => (dlg.remove(), document.removeEventListener("keydown", onKey), previous?.focus?.());
    document.addEventListener("keydown", onKey); // anche se il fuoco è uscito dalla finestra
    const passForm = h("form", { class: "row inline-form", hidden: true },
      h("input", { type: "password", name: "password", autocomplete: "new-password", placeholder: "Nuova password", "aria-label": "Nuova password" }),
      h("button", { class: "btn small primary", type: "submit" }, "Salva"));
    passForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const p = passForm.password.value;
      if (p.length < MIN_PASSWORD || !/[a-zA-Z]/.test(p) || !/\d/.test(p)) return toast(`Almeno ${MIN_PASSWORD} caratteri, con lettere e numeri.`, "error");
      try {
        await auth.updatePassword(p);
        passForm.hidden = true;
        passToggle.focus();
        toast("Password aggiornata.", "ok");
      } catch (err) {
        toast(err.message, "error");
      }
    });
    const passToggle = h("button", { class: "btn small", onclick: () => ((passForm.hidden = !passForm.hidden), passForm.hidden || passForm.password.focus()) }, "Cambia password");
    const del = h("div", { class: "stack" },
      h("div", { class: "callout bad" }, "L'eliminazione è definitiva: cancella l'account e tutti gli esami, i moduli e i progressi salvati online. Se vuoi tenerne una copia, prima esporta un backup da «Dati»."),
      h("label", {}, "Scrivi ELIMINA per confermare", h("input", { name: "confirm", autocomplete: "off" })),
      h("button", { class: "btn danger", type: "button", onclick: async () => {
        if (del.querySelector("input").value.trim().toUpperCase() !== "ELIMINA") return toast("Scrivi ELIMINA per confermare.", "error");
        if (paidActive) return toast("Prima disdici l'abbonamento da «Gestisci abbonamento»: eliminando l'account il pagamento non si fermerebbe da solo.", "error");
        try {
          await (await window.claude?.use?.("files"))?.removeAll(); // PDF e foto online: il database non li cancella da solo
        } catch {
          return toast("Non riesco a cancellare i PDF e le foto salvati online: controlla la connessione e riprova. L'account non è stato eliminato.", "error");
        }
        try {
          await beforeLeave({ save: false });
          await rpc({ url, key, auth }, "delete_my_account");
          await clearLocalFiles();
          await auth.signOut().catch(() => {});
          location.replace(`${location.pathname}?eliminato=1`);
        } catch (err) {
          await beforeLeave({ undo: true });
          toast(err.status === 404 ? "L'eliminazione automatica non è ancora attiva: scrivi al gestore (vedi l'Informativa privacy) e l'account sarà eliminato." : "Eliminazione non riuscita. Riprova.", "error");
        }
      } }, "Elimina definitivamente"));
    const dlg = h("div", { class: "modal-backdrop", role: "presentation", onclick: (e) => e.target === dlg && done() },
      h("div", { class: "modal card stack", role: "dialog", "aria-modal": "true", "aria-labelledby": "acct-title" },
        h("div", { class: "row between" }, h("h2", { id: "acct-title", style: { margin: 0 } }, "Account"), h("button", { class: "btn ghost small", onclick: done, "aria-label": "Chiudi" }, "✕")),
        h("p", { style: { margin: 0 } }, h("b", {}, auth.user?.email ?? "")),
        usage,
        space,
        planSlot,
        h("div", { class: "row" },
          passToggle,
          h("a", { class: "btn small", href: "#/settings", onclick: done }, "Esporta i dati"),
          h("button", { class: "btn small", onclick: signOut }, "Esci")),
        passForm,
        h("p", { class: "small muted", style: { margin: 0 } }, h("a", { href: "termini.html", target: "_blank", rel: "noopener" }, "Termini e condizioni"), " · ", h("a", { href: "privacy.html", target: "_blank", rel: "noopener" }, "Informativa privacy")),
        h("details", {}, h("summary", { class: "small" }, "Elimina l'account"), del)));
    document.body.append(dlg);
    dlg.querySelector("button")?.focus();
    backend.files.usage().then((u) => {
      if (!u || (!u.quota && !u.used)) return;
      space.replaceChildren(u.quota
        ? `Spazio online per PDF e foto: ${bytesLabel(u.used)} di ${bytesLabel(u.quota)}.`
        : `PDF e foto online: ${bytesLabel(u.used)}. Con il piano Gratis restano leggibili, ma i file nuovi restano solo su questo dispositivo.`,
      ...(u.quota ? backend.filesStatus() : []).map((line) => h("span", { class: "small file-status" }, line)));
      space.hidden = false;
    }).catch(() => {});
    try {
      const info = await creditUsage({ url, key, auth });
      ({ spent, limit } = info);
      paidActive = activePlan(info.subscription) !== "free" && !info.subscription?.cancel_at_period_end;
      if (info.billing || paidActive) {
        planSlot.replaceChildren(subscriptionBlock(info));
        planSlot.hidden = false;
      }
      usage.textContent = limit ? `Credito di Claude usato questo mese: ${Math.min(100, Math.round((spent / limit) * 100))}%. Si rinnova il primo del mese.` : `Consumo di Claude questo mese: ${spent.toFixed(2)} $.`;
    } catch {
      usage.textContent = "Consumo di Claude: non disponibile.";
    }
  }

  return { ready, start, show, signOut, account };
}
