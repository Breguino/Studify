// Registro degli errori della versione web (server e browser): solo testo tecnico ripulito, mai contenuti dell'utente.
// Le parole tra virgolette o «» possono essere titoli di materiali o pezzi di testo dell'AI (es. JSON.parse): si tolgono.

export const MAX_TEXT = 300;

/** Toglie dal messaggio di un errore ciò che potrebbe identificare qualcuno o contenere i suoi dati. */
export function cleanText(s, max = MAX_TEXT) {
  return String(s ?? "")
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, "<email>")
    .replace(/\b(https?:\/\/[^\s?#"'<>()]+)[?#][^\s"'<>()]*/g, "$1") // indirizzi senza query né frammento (token, ricerche)
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, "<id>")
    .replace(/\beyJ[\w-]+\.[\w-]+\.[\w-]+/g, "<token>")
    .replace(/\b(?:sk|pk|rk|whsec|sb|cus|sub|evt|price|pi|in|cs|seti)_[A-Za-z0-9_]{6,}/g, "<id>")
    .replace(/«[^»]*»/g, "«…»")
    .replace(/"[^"\n]{13,}"/g, '"…"')
    .replace(/'[^'\n]{13,}'/g, "'…'")
    .replace(/\d{5,}/g, "#")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

const WORD = /^[a-z][a-z-]{0,19}$/;

/** La pagina dell'app senza identificativi: «#/exam/<uuid>/quiz?x=1» → «#/exam/:id/quiz». */
export function routeShape(hash = "") {
  const seg = String(hash).replace(/^#\/?/, "").split("?")[0].split("/").filter(Boolean);
  const word = (s) => (WORD.test(s) ? s : ":x");
  if (!seg.length) return "#/";
  if (seg[0] === "exam") return ["#/exam", ":id", ...(seg[2] ? [word(seg[2])] : []), ...(seg[3] ? [":x"] : [])].join("/");
  return `#/${word(seg[0])}`;
}

/** Famiglia del browser e del sistema, per capire se un errore è di un solo browser (niente versione completa). */
export function browserFamily(ua = "") {
  const b = /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /Firefox\//.test(ua) ? "Firefox"
    : /SamsungBrowser\//.test(ua) ? "Samsung" : /Chrome\/|CriOS\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "altro";
  const os = /iPhone|iPad|iPod/.test(ua) ? "iOS" : /Android/.test(ua) ? "Android" : /Windows/.test(ua) ? "Windows"
    : /Mac OS X|Macintosh/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "altro";
  return `${b} · ${os}`;
}

/** Le prime righe della pila di chiamate, solo file nostri (/js/…) con riga e colonna. */
export function stackFrames(stack = "", max = 4) {
  const out = [];
  for (const m of String(stack).matchAll(/(\/js\/[\w.-]+\.js):(\d+):(\d+)/g)) {
    out.push(`${m[1]}:${m[2]}:${m[3]}`);
    if (out.length >= max) break;
  }
  return out.join(" ");
}

/** Errori che non dicono niente su Studify (estensioni, avvisi del browser): non si registrano. */
export function isNoise(message = "", stack = "") {
  if (/^(Script error\.?|ResizeObserver loop)/i.test(message)) return true;
  if (/(chrome|moz|safari(-web)?)-extension:\/\//.test(stack) && !/\/js\//.test(stack)) return true;
  return false;
}
