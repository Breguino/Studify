// Accesso con Google (versione web): indirizzo verso Supabase, fornitori attivi, ritorno con la sessione, consenso dopo.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createAuth, parseAuthHash } from "../web/auth.js";
import { consentProblems, needsGoogleConsent } from "../web/gate.js";

const memStorage = () => {
  const m = new Map();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
};

test("Google: si va su Supabase con il ritorno all'app", () => {
  const auth = createAuth({ url: "https://sb.test", key: "pk", fetchFn: async () => new Response("{}"), storage: memStorage() });
  const u = new URL(auth.oauthUrl("google", { redirectTo: "https://studify.test/app" }));
  assert.equal(u.origin + u.pathname, "https://sb.test/auth/v1/authorize");
  assert.equal(u.searchParams.get("provider"), "google");
  assert.equal(u.searchParams.get("redirect_to"), "https://studify.test/app");
});

test("Google: il pulsante compare solo se il fornitore è attivo nel progetto", async () => {
  const calls = [];
  const on = createAuth({ url: "https://sb.test", key: "pk", storage: memStorage(), fetchFn: async (url, init) => {
    calls.push({ url, apikey: init.headers.apikey });
    return new Response(JSON.stringify({ external: { google: true, github: false, email: true } }));
  } });
  assert.equal((await on.providers()).google, true);
  assert.deepEqual(calls, [{ url: "https://sb.test/auth/v1/settings", apikey: "pk" }]);
  const off = createAuth({ url: "https://sb.test", key: "pk", storage: memStorage(), fetchFn: async () => new Response(JSON.stringify({ external: { google: false } })) });
  assert.equal((await off.providers()).google, false);
  const down = createAuth({ url: "https://sb.test", key: "pk", storage: memStorage(), fetchFn: async () => { throw new TypeError("rete"); } });
  assert.deepEqual(await down.providers(), {}, "senza rete il pulsante resta nascosto, senza errori");
  const bad = createAuth({ url: "https://sb.test", key: "pk", storage: memStorage(), fetchFn: async () => new Response("no", { status: 500 }) });
  assert.deepEqual(await bad.providers(), {});
});

test("Google: al ritorno la sessione arriva nel frammento, senza «type»", async () => {
  const r = parseAuthHash("#access_token=AT&expires_at=2000000000&expires_in=3600&provider_token=GT&refresh_token=RT&token_type=bearer");
  assert.equal(r.session.access_token, "AT");
  assert.equal(r.session.refresh_token, "RT");
  assert.equal(r.type, "", "senza type: l'app dice «Accesso effettuato»");
  const user = { id: "u1", email: "a@b.it", app_metadata: { provider: "google", providers: ["google"] }, user_metadata: { full_name: "A" } };
  const auth = createAuth({ url: "https://sb.test", key: "pk", storage: memStorage(), fetchFn: async () => new Response(JSON.stringify(user)) });
  assert.deepEqual(await auth.fromHash("#access_token=AT&refresh_token=RT&expires_in=3600&token_type=bearer"), { type: "" });
  assert.equal(auth.user.id, "u1");
  assert.equal(parseAuthHash("#error=access_denied&error_description=Annullato").error.message, "Annullato", "accesso annullato su Google");
});

test("consenso: chiesto a chi entra con Google la prima volta, mai agli account con la password", () => {
  const google = (meta = {}, app = { provider: "google", providers: ["google"] }) => ({ id: "u", app_metadata: app, user_metadata: meta });
  assert.equal(needsGoogleConsent(google()), true);
  assert.equal(needsGoogleConsent(google({ terms_version: "2026-11-01" })), false, "già accettato");
  assert.equal(needsGoogleConsent(google({}, { provider: "email", providers: ["email", "google"] })), true, "Google collegato a un account senza consenso salvato");
  assert.equal(needsGoogleConsent(google({ terms_version: "2026-11-01" }, { provider: "email", providers: ["email", "google"] })), false, "registrato con la password e poi entrato con Google");
  assert.equal(needsGoogleConsent(google({}, { provider: "email", providers: ["email"] })), false, "vecchi account con la password: come prima");
  assert.equal(needsGoogleConsent(null), false);
  assert.deepEqual(consentProblems({ terms: true, privacy: true, adult: true }), []);
  assert.deepEqual(consentProblems({ terms: true, privacy: false, adult: false }), [
    "Per registrarti devi dichiarare di aver letto l'Informativa privacy.",
    "Studify è riservato a chi ha almeno 18 anni.",
  ]);
});
