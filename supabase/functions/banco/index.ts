// Mis Finanzas · función «banco» (Supabase Edge Functions)
// Guarda la clave de Enable Banking y habla con el banco. Solo lectura: no hay ninguna llamada de pagos.
// Secretos necesarios: EB_APP_ID (id de la aplicación) y EB_PRIVATE_KEY (contenido del archivo .pem).
const env = (k) => Deno.env.get(k) || "";
const EB = env("EB_API") || "https://api.enablebanking.com";
const WEB = "https://enriqueghdiaz.github.io";
const REDIRECT = WEB + "/mis-finanzas/";
const BANCOS = { Openbank: /^openbank/i };
const CORS = { "Access-Control-Allow-Origin": WEB, "Access-Control-Allow-Headers": "authorization, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS", Vary: "Origin" };
class Aviso extends Error {}
const reply = (status, body) => new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

// ── Firma de Enable Banking (JWT RS256) ─────────────────────
const b64u = (b) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const len = (n) => n < 128 ? [n] : n < 256 ? [0x81, n] : [0x82, n >> 8, n & 255];
let key = null;
async function privateKey() {
  if (key) return key;
  // Admite la clave con saltos de línea, sin ellos o con «\n» escritos
  const pem = env("EB_PRIVATE_KEY").replace(/\\n/g, "\n"), body = pem.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  if (!body || !env("EB_APP_ID")) throw new Aviso("Faltan los secretos EB_APP_ID o EB_PRIVATE_KEY en Supabase.");
  try {
    let der = Uint8Array.from(atob(body), (c) => c.charCodeAt(0));
    if (/BEGIN RSA PRIVATE KEY/.test(pem)) { // PKCS#1 → PKCS#8
      const inner = [2, 1, 0, 48, 13, 6, 9, 42, 134, 72, 134, 247, 13, 1, 1, 1, 5, 0, 4, ...len(der.length), ...der];
      der = Uint8Array.from([48, ...len(inner.length), ...inner]);
    }
    return key = await crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  } catch (_) { throw new Aviso("La clave EB_PRIVATE_KEY no es válida. Pega el archivo .pem completo."); }
}
async function token() {
  const enc = (o) => b64u(new TextEncoder().encode(JSON.stringify(o))), now = Math.floor(Date.now() / 1000);
  const head = enc({ typ: "JWT", alg: "RS256", kid: env("EB_APP_ID").trim() }) + "." + enc({ iss: "enablebanking.com", aud: "api.enablebanking.com", iat: now, exp: now + 600 });
  return head + "." + b64u(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", await privateKey(), new TextEncoder().encode(head)));
}
async function eb(method, path, body, extra) {
  const r = await fetch(EB + path, { method, headers: { Authorization: "Bearer " + await token(), "Content-Type": "application/json", ...extra }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (r.ok) return j;
  const code = String(j.error || j.code || r.status);
  console.error("enablebanking", method, path.split("?")[0].replace(/[0-9a-f-]{30,}/g, "…"), r.status, code);
  if (/EXPIRED_SESSION|CLOSED_SESSION|REVOKED_SESSION/.test(code)) throw new Aviso("El permiso del banco ha caducado. Vuelve a conectarlo.");
  if (r.status === 429) throw new Aviso("El banco no admite más consultas por ahora. Prueba dentro de unas horas.");
  if (r.status === 401 || r.status === 403) throw new Aviso("Enable Banking no acepta la aplicación. Revisa EB_APP_ID y EB_PRIVATE_KEY.");
  throw new Aviso(`Enable Banking ha respondido con un error (${code}).`);
}

// ── Base de datos y usuario ─────────────────────────────────
async function user(req) {
  const auth = req.headers.get("authorization") || "";
  const r = await fetch(env("SUPABASE_URL") + "/auth/v1/user", { headers: { Authorization: auth, apikey: req.headers.get("apikey") || "" } });
  const u = r.ok ? await r.json() : null;
  return u && u.id ? u.id : null;
}
function adminHeaders() {
  let k = ""; try { k = JSON.parse(env("SUPABASE_SECRET_KEYS")).default || ""; } catch (_) { /* proyecto con claves antiguas */ }
  k = k || env("SUPABASE_SERVICE_ROLE_KEY");
  return k.startsWith("sb_") ? { apikey: k } : { apikey: k, Authorization: "Bearer " + k };
}
async function rest(method, path, body, prefer) {
  const r = await fetch(env("SUPABASE_URL") + "/rest/v1/" + path, { method, headers: { ...adminHeaders(), "Content-Type": "application/json", Prefer: "return=representation" + (prefer ? "," + prefer : "") }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => null);
  if (!r.ok) { console.error("db", method, path.split("?")[0], r.status, j && j.message); throw new Aviso("La base de datos no ha aceptado la operación. ¿Has ejecutado todos los archivos .sql?"); }
  return j;
}
const db = (method, query, body) => rest(method, "conexiones" + query, body);
const active = async (uid, banco) => {
  const c = (await db("GET", `?user_id=eq.${uid}&banco=eq.${banco}&estado=eq.activa&order=creado_en.desc&limit=1`))[0];
  if (!c) throw new Aviso("Este banco no está conectado.");
  return c;
};
const publicView = (c) => ({ banco: c.banco, valida_hasta: c.valida_hasta, cuenta: c.cuenta_uid ? true : false, cuentas: c.cuenta_uid ? [] : c.cuentas.map((x, i) => ({ i, nombre: x.nombre, fin: x.fin })) });

// Con el usuario delante, el banco pide sus cabeceras completas; si falta alguna, no se manda ninguna
function psu(req, need) {
  const have = {
    "psu-ip-address": (req.headers.get("x-forwarded-for") || "").split(",")[0].trim(), "psu-user-agent": req.headers.get("user-agent"), "psu-referer": WEB + "/",
    "psu-accept": req.headers.get("accept"), "psu-accept-encoding": req.headers.get("accept-encoding"), "psu-accept-language": req.headers.get("accept-language"), "psu-accept-charset": "utf-8"
  }, out = {};
  const list = need.length ? need : ["Psu-Ip-Address", "Psu-User-Agent"];
  for (const h of list) { const v = have[h.toLowerCase()]; if (!v) return {}; out[h] = v; }
  return out;
}

// ── Leer movimientos ────────────────────────────────────────
async function leer(c, desde, h) {
  const base = `/accounts/${encodeURIComponent(c.cuenta_uid)}`, list = [];
  let next = "";
  for (let p = 0; p < 50; p++) {
    const r = await eb("GET", `${base}/transactions?date_from=${desde}${next ? "&continuation_key=" + encodeURIComponent(next) : ""}`, null, h);
    list.push(...(r.transactions || [])); next = r.continuation_key;
    if (!next) break;
  }
  if (next) throw new Aviso("Hay demasiados movimientos para una sola consulta.");
  const movimientos = list.filter((t) => t.status === "BOOK" && t.transaction_amount.currency === "EUR").map((t) => {
    const out = t.credit_debit_indicator === "DBIT", other = (out ? t.creditor : t.debtor) || {};
    return {
      ref: t.entry_reference || null, fecha: t.booking_date || t.value_date || t.transaction_date, fechaCompra: t.transaction_date || null,
      importe: (out ? -1 : 1) * Math.abs(+t.transaction_amount.amount), texto: (t.remittance_information || []).join(" "), otro: other.name || "",
      saldo: t.balance_after_transaction ? +t.balance_after_transaction.amount : null
    };
  });
  return { movimientos, pendientes: list.filter((t) => t.status === "PDNG").length };
}

// ── Consulta diaria, con la app cerrada ─────────────────────
// La lanza la base de datos (004_diario.sql) con una clave que solo conocen ella y esta función.
// Clasifica igual que la app: js/banco.js va pegado al final de este archivo al publicarlo.
const dias = (n) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
async function guardarNuevos(c) {
  const B = globalThis.Banco, own = `user_id=eq.${c.user_id}`;
  const [cuentas, cats, reglas, ajustes, filas] = await Promise.all([
    rest("GET", `cuentas?${own}&order=nombre`), rest("GET", `categorias?${own}&order=orden`), rest("GET", `reglas?${own}&order=orden,id`), rest("GET", `ajustes?${own}&order=user_id`),
    rest("GET", `movimientos?${own}&fecha=gte.${dias(100)}&order=fecha.desc`)
  ]);
  const nombre = (id) => (cats.find((x) => x.id === id) || {}).nombre, banco = (id) => (cuentas.find((x) => x.id === id) || {}).banco;
  const movs = filas.map((r) => ({ rid: r.id, id: r.clave_origen, banco: banco(r.cuenta_id), fecha: r.fecha, concepto: r.concepto, importe: +r.importe, categoria: nombre(r.categoria_id), pareja: r.pareja_clave, ref: r.ref_banco }));
  const last = (movs.find((m) => m.banco === c.banco) || {}).fecha, hoy = dias(0);
  const desde = last ? new Date(Date.parse(last < hoy ? last : hoy) - 10 * 864e5).toISOString().slice(0, 10) : dias(89);
  const r = await leer(c, desde, {});
  const { nuevos, enlazados } = B.reconcile(movs, B.fromApi(r.movimientos, c.banco)), titular = ((ajustes[0] || {}).datos || {}).titular;
  for (const e of enlazados) await rest("PATCH", `movimientos?id=eq.${e.mov.rid}`, { ref_banco: e.ref });
  nuevos.forEach((m) => B.assign(m, { reglas, cats, titular }));
  const antes = new Map(movs.map((m) => [m.id, m.pareja]));
  B.pairTransfers(movs.concat(nuevos));
  if (nuevos.length) await rest("POST", "movimientos?on_conflict=user_id,clave_origen", nuevos.map((m) => ({ user_id: c.user_id, ...B.toRow(m, cuentas, cats) })), "resolution=ignore-duplicates");
  for (const m of movs) if (m.pareja !== antes.get(m.id)) await rest("PATCH", `movimientos?id=eq.${m.rid}`, { pareja_clave: m.pareja });
  await db("PATCH", `?id=eq.${c.id}`, { ultima_sync: new Date().toISOString() });
  return nuevos.length;
}
async function diaria(clave) {
  const t = (await rest("GET", "tareas?nombre=eq.diaria&order=nombre"))[0];
  if (!t || clave !== t.clave) return reply(401, { message: "Clave no válida." });
  const list = (await db("GET", "?estado=eq.activa")).filter((c) => c.cuenta_uid && Date.parse(c.valida_hasta) > Date.now());
  const out = { conexiones: list.length, nuevos: 0, errores: [] };
  for (const c of list) {
    try { out.nuevos += await guardarNuevos(c); }
    catch (e) { console.error("diaria", e); out.errores.push(e instanceof Aviso ? e.message : "Error inesperado."); }
  }
  return reply(out.errores.length ? 500 : 200, out);
}

// ── Acciones ────────────────────────────────────────────────
const actions = {
  async conectar(uid, { banco }) {
    const { aspsps } = await eb("GET", "/aspsps?country=ES");
    const a = aspsps.find((x) => BANCOS[banco].test(x.name) && (!x.psu_types || x.psu_types.includes("personal")));
    if (!a) throw new Aviso(`Enable Banking no ofrece ${banco} ahora mismo.`);
    const secs = Math.min(a.maximum_consent_validity || 180 * 86400, 180 * 86400) - 600;
    const hasta = new Date(Date.now() + secs * 1000).toISOString();
    // El prefijo «eb-» distingue esta vuelta de la del inicio de sesión de Microsoft
    const state = "eb-" + b64u(crypto.getRandomValues(new Uint8Array(24)));
    await db("DELETE", `?user_id=eq.${uid}&banco=eq.${banco}&estado=eq.pendiente`);
    await db("POST", "", { user_id: uid, banco, state, cabeceras: a.required_psu_headers || [], valida_hasta: hasta });
    const r = await eb("POST", "/auth", { access: { valid_until: hasta, balances: true, transactions: true }, aspsp: { name: a.name, country: "ES" }, state, redirect_url: REDIRECT, psu_type: "personal", language: "es" });
    return { url: r.url };
  },
  async terminar(uid, { code, state }) {
    if (typeof code !== "string" || !/^eb-[\w-]{20,}$/.test(state || "")) throw new Aviso("La respuesta del banco no es válida.");
    const c = (await db("GET", `?user_id=eq.${uid}&state=eq.${state}&estado=eq.pendiente`))[0];
    if (!c || Date.now() - Date.parse(c.creado_en) > 3600e3) throw new Aviso("Este intento de conexión ha caducado. Empieza de nuevo.");
    const s = await eb("POST", "/sessions", { code });
    const cuentas = (s.accounts || []).filter((x) => x.uid).map((x) => ({ uid: x.uid, nombre: x.name || x.product || x.details || "Cuenta", fin: String((x.account_id || {}).iban || "").slice(-4) }));
    if (!cuentas.length) throw new Aviso("El banco no ha devuelto ninguna cuenta. Comprueba que la has vinculado en Enable Banking («Link accounts»).");
    const old = await db("GET", `?user_id=eq.${uid}&banco=eq.${c.banco}&estado=eq.activa`);
    const [n] = await db("PATCH", `?id=eq.${c.id}`, { estado: "activa", session_id: s.session_id, cuentas, cuenta_uid: cuentas.length === 1 ? cuentas[0].uid : null, valida_hasta: (s.access || {}).valid_until || c.valida_hasta });
    for (const o of old) { await db("DELETE", `?id=eq.${o.id}`); await eb("DELETE", "/sessions/" + o.session_id).catch(() => {}); }
    return publicView(n);
  },
  async estado(uid, { banco }) { return publicView(await active(uid, banco)); },
  async elegir(uid, { banco, i }) {
    const c = await active(uid, banco), a = c.cuentas[i];
    if (!a) throw new Aviso("Elige una de las cuentas.");
    return publicView((await db("PATCH", `?id=eq.${c.id}`, { cuenta_uid: a.uid }))[0]);
  },
  async movimientos(uid, { banco, desde }, req) {
    const c = await active(uid, banco);
    if (!c.cuenta_uid) throw new Aviso("Elige primero qué cuenta quieres usar.");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(desde || "")) throw new Aviso("Falta la fecha de inicio.");
    const r = await leer(c, desde, psu(req, c.cabeceras));
    await db("PATCH", `?id=eq.${c.id}`, { ultima_sync: new Date().toISOString() });
    return r;
  },
  async desconectar(uid, { banco }) {
    const c = await active(uid, banco);
    await eb("DELETE", "/sessions/" + c.session_id).catch(() => {});
    await db("DELETE", `?id=eq.${c.id}`);
    return {};
  }
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  try {
    const tarea = req.headers.get("x-tarea");
    if (tarea) return await diaria(tarea);
    const uid = await user(req);
    if (!uid) return reply(401, { message: "La sesión no es válida. Vuelve a entrar." });
    const b = await req.json().catch(() => ({}));
    if (!Object.hasOwn(actions, b.accion)) return reply(400, { message: "Acción desconocida." });
    if (b.accion !== "terminar" && !Object.hasOwn(BANCOS, b.banco)) return reply(400, { message: "Banco desconocido." });
    return reply(200, await actions[b.accion](uid, b, req));
  } catch (e) {
    if (e instanceof Aviso) return reply(400, { message: e.message });
    console.error(e); return reply(500, { message: "Error inesperado en el servidor." });
  }
});
