// Registro degli errori della versione web: testo ripulito, /api/segnala, log delle funzioni Vercel.
import { test } from "node:test";
import assert from "node:assert/strict";
import { browserFamily, cleanText, isNoise, routeShape, stackFrames } from "../shared/errors.js";
import { clientReport, createReportHandler, recordError, serverLogger, serverReport, withErrorLog } from "../api/_errors.js";
import { installErrorReports } from "../web/report.js";

const ENV = { SUPABASE_URL: "https://sb.test", SUPABASE_SERVICE_ROLE_KEY: "service-key" };
const UA_IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";

function fakeRes() {
  const res = { statusCode: 0, headers: {}, ended: 0 };
  res.setHeader = (k, v) => (res.headers[k.toLowerCase()] = v);
  res.end = () => { res.ended++; return res; };
  return res;
}
function fakeNet(ok = true) {
  const calls = [];
  return { calls, fetchFn: async (url, init) => { calls.push({ url, body: JSON.parse(init.body), headers: init.headers }); return new Response(null, { status: ok ? 204 : 500 }); } };
}

test("testo ripulito: niente email, token, id, titoli o pezzi di testo", () => {
  assert.equal(cleanText("Utente mario.rossi@uni.it non trovato"), "Utente <email> non trovato");
  assert.equal(cleanText("GET https://sb.test/rest/v1/docs?user_id=eq.123&x=1 failed"), "GET https://sb.test/rest/v1/docs failed");
  assert.equal(cleanText("riga 3f2a1b4c-1234-4abc-9def-0123456789ab"), "riga <id>");
  assert.equal(cleanText("Bearer eyJhbGciOi.eyJzdWIiOi.c2lnbmF0dXJl"), "Bearer <token>");
  assert.equal(cleanText("cliente cus_ABCdef12345 e sk_live_abcdefgh"), "cliente <id> e <id>");
  assert.equal(cleanText("File mancante: «Appunti di Mario Rossi»"), "File mancante: «…»");
  assert.equal(cleanText(`Unexpected token 'C', "Ciao, questo è il mio riassunto" is not valid JSON`), `Unexpected token 'C', "…" is not valid JSON`, "le virgolette corte (un carattere) restano");
  assert.equal(cleanText("matricola 1234567"), "matricola #");
  assert.equal(cleanText("x".repeat(400)).length, 300);
  assert.equal(cleanText(null), "");
});

test("pagina senza identificativi", () => {
  assert.equal(routeShape("#/exam/3f2a1b4c-1234-4abc-9def-0123456789ab/quiz?topic=Mario"), "#/exam/:id/quiz");
  assert.equal(routeShape("#/exam/abc/explain/7"), "#/exam/:id/explain/:x");
  assert.equal(routeShape("#/exam/abc"), "#/exam/:id");
  assert.equal(routeShape("#/libretto"), "#/libretto");
  assert.equal(routeShape("#/Mario Rossi"), "#/:x");
  assert.equal(routeShape(""), "#/");
});

test("browser, pila di chiamate e rumore", () => {
  assert.equal(browserFamily(UA_IPHONE), "Safari · iOS");
  assert.equal(browserFamily("Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/140.0 Safari/537.36 Edg/140.0"), "Edge · Windows");
  assert.equal(browserFamily("Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36"), "Chrome · Android");
  assert.equal(stackFrames("TypeError: x\n    at f (https://studify.test/js/app-AB12.js:1:2345)\n    at g (https://studify.test/js/c-XY.js:3:4)"), "/js/app-AB12.js:1:2345 /js/c-XY.js:3:4");
  assert.equal(stackFrames("at chrome-extension://abc/content.js:1:1"), "");
  assert.ok(isNoise("Script error."));
  assert.ok(isNoise("ResizeObserver loop completed with undelivered notifications."));
  assert.ok(isNoise("TypeError: x", "at chrome-extension://abc/content.js:1:1"));
  assert.ok(!isNoise("TypeError: x", "at https://s/js/app.js:1:1"));
});

test("segnalazione dal browser → riga del registro", () => {
  const row = clientReport({ kind: "render", message: "TypeError: Cannot read properties of undefined (reading 'topics')", stack: "at https://s/js/app-AB.js:1:99", where: "#/exam/123e4567-e89b-12d3-a456-426614174000/today", release: "app-AB" }, UA_IPHONE);
  assert.deepEqual({ ...row, fingerprint: undefined }, {
    source: "browser", kind: "render", message: "TypeError: Cannot read properties of undefined (reading 'topics')", stack: "/js/app-AB.js:1:99",
    place: "#/exam/:id/today", release: "app-AB", browser: "Safari · iOS", fingerprint: undefined,
  });
  assert.match(row.fingerprint, /^[0-9a-f]{16}$/);
  const again = clientReport({ kind: "render", message: "TypeError: Cannot read properties of undefined (reading 'topics')", stack: "at https://s/js/app-AB.js:1:99", where: "#/libretto" }, "");
  assert.equal(again.fingerprint, row.fingerprint, "lo stesso errore su un'altra pagina o browser è la stessa riga (col contatore)");
  assert.equal(clientReport({ kind: "boh", message: "x" }).kind, "error");
  assert.equal(clientReport(JSON.stringify({ message: "Errore" })).message, "Errore", "anche col corpo non ancora letto");
  assert.equal(clientReport({ message: "" }), null);
  assert.equal(clientReport({ message: "Script error." }), null);
  assert.equal(clientReport("non json"), null);
  assert.equal(clientReport({ message: "x".repeat(5000) }), null, "corpo troppo grande");
});

test("/api/segnala: solo POST dallo stesso sito, risposta sempre vuota", async () => {
  const net = fakeNet();
  const handler = createReportHandler({ env: ENV, fetchFn: net.fetchFn });
  const req = (headers, body = { message: "TypeError: boom" }) => ({ method: "POST", headers: { host: "studify.test", "user-agent": UA_IPHONE, ...headers }, body });

  let res = fakeRes();
  await handler(req({ origin: "https://studify.test" }), res);
  assert.equal(res.statusCode, 204);
  assert.equal(net.calls.length, 1);
  assert.equal(net.calls[0].url, "https://sb.test/rest/v1/rpc/log_error");
  assert.equal(net.calls[0].headers.Authorization, "Bearer service-key");
  assert.equal(net.calls[0].body.p_message, "TypeError: boom");
  assert.equal(net.calls[0].body.p_browser, "Safari · iOS");

  res = fakeRes();
  await handler(req({ origin: "https://altro.sito" }), res);
  assert.equal(res.statusCode, 403, "un altro sito non può scrivere nel registro");
  res = fakeRes();
  await handler(req({}), res);
  assert.equal(res.statusCode, 403, "senza Origin no");
  res = fakeRes();
  await handler({ method: "GET", headers: {} }, res);
  assert.equal(res.statusCode, 405);
  res = fakeRes();
  await handler(req({ origin: "https://studify.test" }, { message: "Script error." }), res);
  assert.equal(res.statusCode, 204);
  assert.equal(net.calls.length, 1, "il rumore non si scrive");

  const down = createReportHandler({ env: ENV, fetchFn: async () => { throw new Error("rete"); } });
  res = fakeRes();
  await down(req({ origin: "https://studify.test" }), res);
  assert.equal(res.statusCode, 204, "se il registro non risponde, il browser non lo sa");
  assert.equal(await recordError({}, { message: "x" }), false, "senza chiave di servizio non scrive");
});

test("errori delle funzioni: nei log di Vercel e nel registro, prima di chiudere la risposta", async () => {
  const net = fakeNet();
  const seen = [];
  const log = serverLogger(ENV, "claude", { fetchFn: net.fetchFn, base: (e) => seen.push(e) });
  const order = [];
  const handler = withErrorLog(async (req, res) => {
    log("claude: billing (400) Your credit balance is too low, utente mario@uni.it");
    log(new Error("boom"));
    res.statusCode = 200;
    res.end("fine");
    order.push("handler finito");
  }, log);
  const res = fakeRes();
  const end = res.end;
  res.end = (...a) => { order.push(`end dopo ${net.calls.length} scritture`); return end(...a); };
  await handler({}, res);
  assert.equal(seen.length, 2, "i log di Vercel restano");
  assert.deepEqual(order, ["handler finito", "end dopo 2 scritture"]);
  assert.equal(net.calls[0].body.p_source, "claude");
  assert.equal(net.calls[0].body.p_kind, "server");
  assert.equal(net.calls[0].body.p_message, "claude: billing (400) Your credit balance is too low, utente <email>");
  assert.equal(net.calls[1].body.p_message, "Error: boom");
  assert.equal(serverReport("x", "a 1").fingerprint, serverReport("x", "a 2").fingerprint, "i numeri non cambiano l'impronta");

  const failing = serverLogger(ENV, "billing", { fetchFn: async () => { throw new Error("giù"); }, base: () => {} });
  failing("errore");
  await failing.flush(); // un registro che non risponde non blocca la funzione
});

test("browser: errori non gestiti, uno per messaggio, al massimo dieci, mai senza rete", () => {
  const listeners = {};
  const win = { location: { hash: "#/exam/123e4567-e89b-12d3-a456-426614174000/quiz" }, addEventListener: (t, f) => (listeners[t] = f) };
  const sent = [];
  let online = true;
  const report = installErrorReports({ send: (r) => sent.push(r), win, online: () => online });
  listeners.error({ error: Object.assign(new TypeError("x is undefined"), { stack: "TypeError: x\n at f (https://s/js/app-AB.js:1:2)" }) });
  listeners.error({ error: new TypeError("x is undefined") });
  listeners.unhandledrejection({ reason: new Error("Materiale «Appunti di Mario» mancante") });
  listeners.unhandledrejection({ reason: Object.assign(new Error("annullato"), { name: "AbortError" }) });
  online = false;
  listeners.unhandledrejection({ reason: new TypeError("Failed to fetch") });
  online = true;
  assert.equal(sent.length, 2);
  assert.deepEqual({ ...sent[0], release: undefined }, { kind: "error", message: "TypeError: x is undefined", stack: "/js/app-AB.js:1:2", where: "#/exam/:id/quiz", release: undefined });
  assert.equal(sent[1].message, "Error: Materiale «…» mancante", "ripulito già nel browser");
  for (let i = 0; i < 20; i++) report(new Error(`errore ${i}`), "render");
  assert.equal(sent.length, 10);
});
