# Studify — regole per il design (e per integrare i disegni Figma)

App di studio per esami universitari, interfaccia **in italiano**. JavaScript puro (ES modules), **nessun framework UI**,
un solo foglio di stile globale. Lo stesso codice dell'interfaccia (`public/js/`) produce **tre versioni**: server Node,
pagina Claude (artifact) e sito web (Vercel + Supabase). Ogni modifica all'interfaccia va provata in tutte e tre.

## 1. Token di design

**Dove:** variabili CSS in `:root` all'inizio di `public/styles.css`, ripetute **due volte** per il tema scuro
(`@media (prefers-color-scheme: dark)` dentro `:root:not([data-theme="light"])`, e `:root[data-theme="dark"]`).
Non c'è un sistema di trasformazione (niente Style Dictionary, JSON di token o Tailwind): i token sono CSS scritto a mano.

```css
:root {
  --bg: #f4f5f9; --surface: #ffffff; --surface-2: #eef0f5; --text: #171a23; --muted: #5b6275;
  --line: #e2e5ee; --line-strong: #d5d9e4; --brand: #4338ca; --brand-ink: #ffffff; --brand-soft: #eef0ff;
  --good: #13733a; --good-soft: #e8f6ee; --warn: #92400e; --warn-soft: #fef3e2; --bad: #b42318; --bad-soft: #fdecea;
  --radius: 18px; --shadow: 0 1px 2px rgba(20, 24, 40, .05), 0 6px 20px rgba(20, 24, 40, .05);
  --font: "Figtree Variable", "Figtree", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
}
```

**Corrispondenza con i colori del design** (canvas Claude Design «Studify», stile indaco + Figtree):

| Colore nel design | Token | Uso |
|---|---|---|
| `#F4F5F9` | `--bg` | sfondo pagina |
| `#FFFFFF` | `--surface` | schede, barra in alto, campi |
| `#EEF0F5` / `#E8EAF2` | `--surface-2` | sfondo tab, barre di avanzamento vuote, pillole neutre |
| `#171A23` | `--text` | testo |
| `#5B6275` | `--muted` | testo secondario |
| `#E2E5EE` | `--line` | bordi delle schede |
| `#D5D9E4` / `#C9CEDB` | `--line-strong` | bordi di pulsanti e campi, bordi tratteggiati |
| `#4338CA` | `--brand` | accento: pulsanti primari, link, tab attiva |
| `#EEF0FF` | `--brand-soft` | sfondo dell'elemento attivo |
| `#15803D` → `#13733A` / `#E8F6EE` | `--good` / `--good-soft` | corretto, superato, materiale ufficiale (scurito per il contrasto: 5,3:1 sul fondo verde) |
| `#92400E` / `#FEF3E2` | `--warn` / `--warn-soft` | scadenze vicine, avvisi |
| `#B42318` / `#FDECEA` | `--bad` / `--bad-soft` | errori, «il docente ne parla per l'esame» |
| `#1E1B4B` (+ `#D9DBF5`, `#B9BCE6`) | `--hero`, `--hero-ink`, `--hero-muted`, `--hero-faint` | fascia indaco scuro, **uguale nei due temi**; fasi su quel fondo: `--hero-learn`, `--hero-warn`, `--hero-good` |

**Regole**
- Nel CSS usa sempre `var(--token)`, mai esadecimali sparsi. Eccezioni già presenti: `mark.uncertain` e i colori di stampa.
- Un token nuovo va aggiunto nei **tre** blocchi (chiaro più i due scuri), altrimenti il tema scuro si rompe.
- **Tipografia**: Figtree variabile (300–900).
  - Titoli: `h1` `clamp(1.8rem, 4.2vw, 2.5rem)` peso 800, `letter-spacing: -.03em`; `h2` 1.3rem/800; `h3` 1.08rem/700;
    tutti con `text-wrap: balance`.
  - Corpo: 16px, `line-height: 1.55`. Testo piccolo: `.small` (.88rem).
- **Spaziatura**: non ci sono token di spaziatura. I valori ricorrenti sono 4/6/8/10/14/16/20/24 px (`gap`, `padding`).
  Il contenuto è largo al massimo 1120px (`main`), con 24px di margine (16px sul telefono).
- **Raggi**: schede `--radius` (18px); pulsanti e campi 12px; callout e righe 14px; pillole e badge 999px.
- **Controlli**: alti almeno **44px** (`.btn`, `input`, `select`); la versione compatta `.btn.small` è alta 34px.

## 2. Componenti

Non c'è una libreria di componenti né uno Storybook. I «componenti» sono **classi CSS** in `public/styles.css`
più **funzioni** che costruiscono il DOM con l'helper `h()` (`public/js/ui.js`).

```js
// public/js/ui.js — il testo è SEMPRE un text node: nessun innerHTML con contenuti dell'utente o dell'AI
h("a", { class: "card", href: `#/exam/${e.id}` }, h("h3", {}, e.name), badge("tra 21 g", "warn"));
h("button", { class: "btn primary", onclick: () => save() }, "Salva");
```

Altri helper di `ui.js` (anche `icon(nome)`, icone SVG a tratto, e `stepper(n)`):
- `toast(msg, "ok"|"error"|"info")`: «info» è neutro, per avvisi che non sono errori (es. senza connessione)
- `bar(valore, { label, tone })`
- `badge(testo, tone)`
- `emptyState(titolo, testo, ...azioni)`
- `link(href, testo, cls)`
- `confirmDialog(msg, { danger })`
- `creditLine()` e `checkCredit(percorso)` in `views/credit.js`: riga del credito di Claude accanto ai pulsanti che lo usano
  (solo web, `core.credit`); il controllo prima delle richieste lunghe è già in `artifact/api.js` (`runJob`)
- `saveFile(nome, dati, tipo)`: scarica un file (nella pagina Claude passa da `core.downloads`), es. il calendario `.ics`
- `paras(testo)`, `pct(x)`, `capital(s)`
- `releaseOnLeave(root, onKey)`: toglie l'ascoltatore di tastiera di una sessione (quiz, flashcard) al primo cambio di pagina
  (usa `core.onRender`, le funzioni che il router chiama dopo ogni pagina)

**Catalogo delle classi** (riusale invece di crearne di nuove):

| Classe | Varianti | Note |
|---|---|---|
| `.card` | `.flat`, `a.card` (cliccabile, si solleva al passaggio) | scheda bianca, raggio 18, ombra |
| `.btn` | `.primary`, `.ghost`, `.danger`, `.small` | `[disabled]` gestito |
| `.badge` | `.brand`, `.good`, `.warn`, `.bad` | etichetta a pillola |
| `.pill` | `.on` | stato (es. «Claude» nella barra) |
| `.callout` | `.warn`, `.bad`, `.good`, `.hints`, `.follow-up` | riquadro informativo |
| `.tabs` | link con `aria-current="page"` | tab a pillola (segmented control); se non stanno (telefono) la riga scorre, la scheda aperta va in vista e `.more-left`/`.more-right` sfumano il bordo (`tabsNav` in `views/hub.js`) |
| `.bar` | `.good`, `.warn`, `.bad` | barra di avanzamento (`bar()`) |
| `.task`, `.day` | `.done`, `.today` | piano di studio |
| `.option` | `.correct`, `.wrong` | risposte del quiz |
| `.flashcard`, `.grades` | | ripasso |
| `.modal-backdrop` + `.modal` | | finestre di dialogo |
| `.empty`, `.file-drop` | `.file-drop.big` | stati vuoti, caricamento file |
| `.next-exam`, `.plan-preview` | | fascia indaco (`--hero`): prossimo appello in home, anteprima del piano, modulo pronto |
| `.stepper` (`stepper(n)` in `ui.js`) | `li.done`, `li.current` | i tre passi del primo esame |
| `.choices` + `.choice` | `.levels` | scelte a pulsante (radio vere) |
| `.gen-bar` | | barra fissa in basso con l'azione principale (passo 2 del primo esame: «Genera il modulo») |
| `details.more-settings`, `details.mat-more` | | campi secondari chiusi (passo 1, dettagli di un materiale): in vista solo l'essenziale |
| `.side-card`, `.quote-card` | | colonna laterale («Oggi», materiali) |
| layout | `.row`, `.row.between`, `.stack`, `.grid`, `.cols`, `.spacer`, `.form` | flex/grid |
| testo | `.muted`, `.small`, `.kbd` | |

**Viste:** `public/js/views/*.js`, una funzione per schermata che restituisce un nodo DOM
(`homeView`, `hubView(exam, tab)`, `quizView`, `careerView`, …).
Il router a hash sta in `public/js/app.js` (`#/`, `#/exam/:id/:tab`, `#/libretto`, `#/settings`, …).
Per ridisegnare, una vista tiene il nodo radice e lo rimpiazza:
`root.replaceChildren(...content().filter(Boolean))`. Filtra i `null`: `replaceChildren(null)` scrive la parola «null».
Una vista non cambia i dati mentre si disegna (niente `store.save()` nel render), salvo quando mostrarla è l'evento stesso:
la schermata «pronto» del primo esame chiude l'onboarding perché si vede una volta sola.

**Anteprima senza dati reali:** `npm run demo` (server con AI simulata ed esame demo), oppure `npm run build:harness`,
che crea `dist/harness.html`: la pagina Claude con un `window.claude` finto.

## 3. Framework, librerie, build

- **UI**: JavaScript puro in ES modules, senza React, Vue o JSX. La versione server serve `public/` così com'è, senza build.
  Unica eccezione, fuori dall'app: `demo/`, la demo guidata pubblicata come Artifact (React + Tailwind, con il suo
  `package.json`). Non importarne nulla nell'app e non portare React in `public/`.
- **Stile**: CSS puro, senza Tailwind, CSS Modules o styled-components.
- **Librerie**:
  - KaTeX (formule);
  - pdf.js (`pdfjs-dist`) e `pdf-lib` (PDF);
  - `@fontsource-variable/figtree` (carattere);
  - `@anthropic-ai/sdk`, solo lato server e nella funzione Vercel.
- **Build**: `scripts/build-artifact.mjs` (esbuild) in tre modi:
  - `npm run build:artifact` → `dist/studify.html`: un solo file con CSS, JS e font incorporati;
  - `npm run build:harness` → `dist/harness.html`;
  - `npm run build:web` → `dist-web/` (Vercel).
- **Sostituzione di moduli**: il plugin `swap-platform-modules` rimpiazza `public/js/{api,backend,pdf-text,pdf-pages,math-lib}.js`
  con quelli di `artifact/`; nella versione web `backend.js` viene da `web/`. Un componente che ha bisogno di
  qualcosa di specifico della piattaforma passa da `core` (`public/js/core.js`), non da import condizionali.
- **Prove**: `npm test` (`node --test`), che gira anche su GitHub Actions insieme alla build (`.github/workflows/test.yml`).

## 4. Asset

- **Niente immagini nel repository**. L'unico asset di contenuto è `public/demo/module.json`, l'esame demo.
- **Font**:
  - server: serviti da `node_modules` su `/vendor/figtree/*.woff2` e `/vendor/katex/` (`server/index.js`);
  - pagina Claude e web: **incorporati in base64** nel CSS al momento della build.
- **Niente CDN né risorse esterne**, per due motivi:
  - la pagina Claude non può caricarle;
  - Google Fonts o i CDN riceverebbero l'IP di chi visita, un problema di GDPR.
  La versione web ha anche una CSP restrittiva in `vercel.json`, con `connect-src` limitato all'origine e a Supabase
  e `script-src` senza `'unsafe-inline'`: nelle pagine del sito niente `<script>` in linea né `onclick="…"` (la build
  mette il codice in `/js/<nome>-<hash>.js`, `scriptFile` in `scripts/build-artifact.mjs`).
- **Favicon**: SVG in data URI in `public/index.html` e `web/template.html`.
- **File dell'utente** (PDF, foto): IndexedDB nel browser. Solo nella versione web con un piano a pagamento anche online,
  nel bucket privato `files` di Supabase (`web/files.js`; spazio per piano in `plans.js` e `files_quota` nello schema, da tenere uguali).
  Le pagine di PDF diventano immagini JPEG (canvas → Blob).
  Possono mancare (esame aperto da un altro dispositivo): una vista che legge un file usa `store.requireFile(id, titolo)`,
  che dà un `MissingFileError` con il messaggio giusto, e non `getFile` seguito da un errore generico.
  Per cancellare un file usa `store.delFile(id, materialeOEsame)`: lo cancella solo se nessun altro materiale lo usa
  (due copie dello stesso esame, dopo un'unione tra dispositivi, condividono i file).
- **Accesso con Google (solo web)**: `auth.oauthUrl` / `auth.providers` in `web/auth.js`; il pulsante in `web/gate.js` compare solo se
  Google è attivo su Supabase. La sessione torna nel frammento come dopo il link di un'email (`fromHash`). Chi entra con Google senza
  consenso salvato passa da «Ancora un passo» (`needsGoogleConsent`): mai aprire l'app senza termini, informativa e maggiore età.
- **Registro degli errori (solo web)**: `web/report.js` manda a `/api/segnala` gli errori non gestiti e le pagine che non si
  disegnano (`core.reportError`, chiamato dal router); le funzioni Vercel scrivono i loro errori con `serverLogger`/`withErrorLog`
  (`api/_errors.js`). Tabella `error_log` di Supabase, 30 giorni. Il testo passa sempre da `cleanText` (`shared/errors.js`):
  mai contenuti dell'utente o dell'AI nel registro, mai l'id dell'utente. Per vedere gli errori: `select * from public.error_log order by last_at desc`.
- **Offline (solo web)**: il service worker (`web/sw.js`) mette in cache soltanto `/app` e i moduli `/js/*`, mai le risposte
  di Supabase o di `/api/claude`; i dati offline sono la copia in IndexedDB di `web/offline.js`.
- **Abbonamenti (solo web)**: spenti finché su Vercel non c'è `BILLING=on` (guida in `docs/abbonamenti.md`). Piani e prezzi mostrati
  in `public/js/plans.js`, gli stessi per l'account (`web/gate.js`) e la landing. Nelle pagine statiche (landing, termini, privacy)
  le parti `<!--BILLING-->…<!--/BILLING-->` compaiono solo con gli abbonamenti accesi, `<!--NOBILLING-->…` solo con quelli spenti:
  le toglie la build. La pagina `/prezzi` esiste solo con gli abbonamenti accesi. Il pagamento avviene sempre sulle pagine di Stripe: la carta non passa mai da Studify.
- **Asset da Figma**:
  - piccoli (illustrazioni, loghi): SVG in linea o data URI nel CSS, mai URL esterni;
  - grandi: chiedere prima, perché la pagina Claude è un unico file (oggi circa 2,8 MB).

## 5. Icone

**Niente icon font, sprite o librerie**: pochi caratteri Unicode e un piccolo insieme di icone SVG a tratto (`icon()` in `ui.js`).

| Glifo o tecnica | Uso |
|---|---|
| Carattere Unicode `→` | fine dei link d'azione: «Apri il libretto →» |
| Carattere Unicode `←` | «← Esci», «← Indietro» |
| Carattere Unicode `✓` | esame superato: `badge("✓ 28", "good")` |
| Carattere Unicode `✕` | pulsante di chiusura, sempre con `aria-label="Chiudi"` |
| CSS `.logo::before` | marchio: quadrato 26px, raggio 8, `--brand`, con il triangolo del token `--logo-glyph` (SVG in data URI); su fondo indaco scuro (`.on-hero`, `web/web.css`) diventa bianco con il triangolo scuro |
| CSS `li::before` | pallini degli elenchi nella schermata d'accesso |

Le icone vere sono SVG in linea con `stroke="currentColor"`, così seguono il colore del testo e il tema scuro: `icon(nome, misura)`
in `ui.js` (upload, check, plus, file, image, mic, web), costruite con `document.createElementNS` perché `h()` crea solo elementi HTML.
Un'icona nuova è un tracciato in più nell'elenco `ICONS`.
I pulsanti con solo l'icona hanno sempre un `aria-label` in italiano.

## 6. Stile

- **Un foglio globale**: `public/styles.css`, valido per le tre versioni, più `web/web.css` (accesso e piè di pagina, solo web).
  Le classi sono semantiche e senza BEM (`.card`, `.task`, `.sim-head`), con alcune utility (`.row`, `.stack`, `.muted`).
- **Stili in linea** solo per ritocchi locali, tramite l'oggetto `style` di `h()`: `h("div", { style: { maxWidth: "860px" } })`.
  Se un valore si ripete, diventa una classe.
- **Responsive**: mobile-first leggero, con griglie `auto-fill` (`.grid` con minimo 300px) e `flex-wrap`.
  - Punti di rottura: `520px` (barra in alto, margini), `560px` (`.cols` su una colonna), `820px` (accesso, solo web).
  - Nessuno scorrimento orizzontale a 390px (larghezza di un telefono).
  - Telefono e touch: testo dei campi a 16px fino a 820px e con `pointer: coarse` (sotto, Safari ingrandisce la pagina al tocco);
    bersagli da toccare alti almeno 44px se stanno da soli (`.next-link`, `summary.small`, link del piè di pagina), 24px al minimo
    (WCAG 2.5.8), salvo i link dentro una frase; caselle a 20px, quelle delle attività dentro `.t-check` (area di 44px);
    una casella con la sua scritta su una riga è `label.check-row`. Testo mai sotto i 12px (`.75rem`).
- **Tema scuro** automatico (`prefers-color-scheme`), forzabile con `data-theme`.
- **Movimento ridotto** rispettato (`prefers-reduced-motion`). Le entrate allo scorrimento della landing (`[data-reveal]`) partono solo con JavaScript
  e senza movimento ridotto, e non nascondono mai ciò che è già in vista. Lo stesso vale per le animazioni della landing
  (`.countdown.intro` all'apertura, i passi di «Come funziona» che avanzano da soli mentre sono in vista, `.tour.auto` e `.tour-panel.play`, in `web/landing.css`): mostrano come funziona l'app, non decorano.
  Nell'app («Movimento nello studio» in `public/styles.css`) le viste ridisegnano da capo, quindi un'animazione va su una classe
  messa solo nel momento giusto: `.flashcard:not(.revealed)` (carta nuova), `.options.revealed` (correzione del quiz),
  `.task.just-done` (attività appena spuntata, `justDone` in `views/tasks.js`). Nella home si muove ciò che è cambiato:
  `bar(valore, { from })` mette `.bar.grow` e va dal valore visto prima (`lastShown` in `views/home.js`, memoria della sessione),
  `.home.intro` solo alla prima apertura, `.callout.just-finished` quando si chiude la giornata. Sotto il mezzo secondo, sempre con movimento ridotto rispettato.
- **Stampa**: `@media print`, per la dispensa e le prove d'esame.
- **Accessibilità**:
  - focus visibile (`:focus-visible` con l'anello `--brand`);
  - `aria-current` sulla tab attiva;
  - `aria-live` per i toast;
  - i dialoghi chiudono con Esc;
  - le schermate in sovrimpressione rendono `inert` il resto della pagina.

## 7. Struttura del progetto

```
public/            index.html, styles.css (token e componenti), demo/
public/js/         logica pura e testata (dates, srs, planner, career, merge: unione tra dispositivi, …) + store, ui, nav, core, app (router)
public/js/views/   una vista per schermata (home, hub, quiz, flash, materials, career, …)
artifact/          versione pagina Claude: template.html, entry, generate (Claude via `sample`), backend (`db`), fake-claude (prove)
web/               versione web: template.html, web.css, entry, auth, gate (accesso/account), claude.js, backend, termini/privacy,
                   landing (landing-plan.js: la scheda del piano in cima, con buildPlan dell'app),
                   funzionalita.html e prezzi.html (pagine del sito; menu e piè di pagina li genera la build), site.js (script comuni),
                   offline.js (copia locale dello stato, testata), files.js (PDF e foto online con i piani a pagamento, testato)
                   e sw.js (service worker: installabile e offline)
api/               funzioni Vercel /api/claude (_lib.js), /api/billing e /api/stripe-webhook (_billing.js, abbonamenti con Stripe),
                   /api/segnala (_errors.js, registro degli errori): testate
server/            server Node senza dipendenze (versione locale con chiave API)
shared/            prompts.js, normalize.js, errors.js (server e browser)
supabase/          schema.sql
scripts/           build-artifact.mjs
test/              node --test (+ fixtures/)
demo/              demo guidata (Artifact a parte, React + Tailwind): non fa parte delle tre versioni
promo/             video promo verticali per Instagram e TikTok: capture.mjs fotografa l'app vera; promo.html + render.mjs fanno la
                   versione grafica (`npm run promo`), cinema.mjs monta quelle con riprese di archivio (`npm run promo:cinema`; livelli grafici in cinema.html e countdown.html);
                   story.mjs + story.html il racconto da un minuto con voce narrante sintetica (`npm run promo:story`, serve Piper).
                   Schermate, riprese, voce e video (promo/img/, promo/stock/, promo/voice/, promo/out/) restano fuori dal repository
```

Le funzionalità seguono lo schema «logica pura in `public/js/<tema>.js` (testata in `test/<tema>.test.js`) più vista in `public/js/views/`».

## Come applicare un disegno Figma

1. Leggi il disegno (`get_design_context`, `get_screenshot`). L'output è pensato per React/Tailwind: **traducilo**,
   non copiarlo. Qui si scrive `h()` più classi esistenti, mai JSX, className Tailwind o componenti React.
2. Ogni colore, raggio e ombra va riportato a un token della tabella del punto 1. Se non c'è una corrispondenza,
   aggiungi un token nei tre blocchi del tema, oppure chiedi se è una deviazione voluta.
3. Riusa le classi del catalogo (punto 2). Una classe nuova va in `public/styles.css`, nella sezione del suo tema,
   e funziona anche in tema scuro e su telefono.
4. Testi: in italiano e brevi. Contenuti dell'utente o dell'AI sempre come testo (`h`), mai `innerHTML`.
5. Prova le tre versioni: `npm test`, `npm run demo` (server), `npm run build:harness` (pagina Claude) e
   `npm run build:web`. Poi controlla desktop e telefono (390px), il tema scuro e l'assenza di scorrimento orizzontale.
