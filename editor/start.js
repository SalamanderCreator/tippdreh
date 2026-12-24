"use strict";
// Anmeldung mit E-Mail-Code (dasselbe Konto wie Tippdreh), danach zeigt „app“ die Oberfläche vom Laptop.
const $ = (id) => document.getElementById(id);
const zeig = (t, fehler) => { $("text").textContent = t; $("text").className = fehler ? "fehler" : ""; };
const auth = async (pfad, d) => {
  const r = await fetch(`${FERN.url}/auth/v1/${pfad}`, { method: "POST", headers: { apikey: FERN.key, "Content-Type": "application/json" }, body: JSON.stringify(d) });
  const a = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(a.msg || a.error_description || a.message || `Fehler ${r.status}`);
  return a;
};
const form = (knopf, opt, tun) => {
  $("f").hidden = false; $("ok").textContent = knopf; $("feld").value = "";
  Object.assign($("feld"), { type: "text", inputMode: "text", placeholder: "" }, opt); $("feld").focus();
  $("f").onsubmit = async (ev) => {
    ev.preventDefault(); $("ok").disabled = true;
    try { await tun($("feld").value.trim()); } catch (e) { zeig(e.message, true); }
    $("ok").disabled = false;
  };
};
function anmelden() {
  zeig("Melde dich mit derselben E-Mail an wie bei Tippdreh. Du bekommst einen Code.");
  form("Code schicken", { type: "email", inputMode: "email", placeholder: "E-Mail" }, async (email) => {
    await auth("otp", { email, create_user: false });
    zeig(`Code aus der E-Mail an ${email} eingeben:`);
    form("Anmelden", { inputMode: "numeric", placeholder: "Code" }, async (token) => {
      const d = await auth("verify", { type: "email", email, token });
      await fernDb.schreiben("sitzung", { access: d.access_token, refresh: d.refresh_token, bis: Date.now() + (d.expires_in - 120) * 1000, nutzer: d.user.id });
      $("f").hidden = true; los();
    });
  });
}
async function los() {
  zeig("Oberfläche wird vom Laptop geholt …");
  $("nochmal").hidden = $("abmelden").hidden = true;
  const r = await fetch("app?laden=1");
  const a = await r.json().catch(() => ({ fehler: "Keine Antwort. Lade die Seite bitte neu." }));
  if (r.ok) { location.replace("app"); return; }
  if (r.status === 401) { await fernDb.loeschen("sitzung"); anmelden(); return; }
  zeig(a.fehler, true); $("nochmal").hidden = $("abmelden").hidden = false;
}
$("nochmal").onclick = los;
$("abmelden").onclick = async () => { await fernDb.loeschen("sitzung"); $("nochmal").hidden = $("abmelden").hidden = true; anmelden(); };
(async () => {
  if (!("serviceWorker" in navigator)) { zeig("Bitte in Chrome öffnen (nicht im privaten Modus).", true); return; }
  await navigator.serviceWorker.register("sw.js", { updateViaCache: "none" });
  await navigator.serviceWorker.ready;
  if (!navigator.serviceWorker.controller || !navigator.serviceWorker.controller.scriptURL.endsWith(new URL("sw.js", location.href).pathname))
    await new Promise(ok => { navigator.serviceWorker.addEventListener("controllerchange", ok, { once: true }); setTimeout(ok, 3000); });
  if (new URLSearchParams(location.search).has("abmelden")) { await fernDb.loeschen("sitzung"); history.replaceState(null, "", "./"); }
  if (await fernDb.lesen("sitzung")) los(); else anmelden();
})().catch(e => zeig(e.message, true));
