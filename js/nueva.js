/* Mis Finanzas 2 — interfaz conectada a la base de datos */
(function () {
  const B = window.Banco, N = window.Nube;
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const r2 = v => Math.round(v * 100) / 100;
  const eur = v => { const [i, d] = Math.abs(r2(v)).toFixed(2).split("."); return (r2(v) < 0 ? "−" : "") + i.replace(/\B(?=(\d{3})+(?!\d))/g, ".") + "," + d + " €"; };
  const MES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
  const mLabel = k => `${MES[+k.slice(5) - 1]} ${k.slice(0, 4)}`;
  const dLabel = f => `${+f.slice(8)} ${MES[+f.slice(5, 7) - 1].slice(0, 3)}`;
  const today = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
  const GASTO = ["Fijos", "Día a día", "Estilo de vida"];
  const ICON = { "Nómina": "💼", "Dietas": "🎫", "Otros ingresos": "➕", "Casa": "🏠", "Transporte": "⛽", "Seguros": "🛡️", "Suscripciones y cuotas": "🔁", "Préstamos y deudas": "🏦", "Supermercado": "🛒", "Salud": "🩺", "Formación": "📚", "Restaurantes": "🍽️", "Ocio": "🎬", "Viajes": "✈️", "Compras": "🛍️", "Regalos y donaciones": "🎁", "Efectivo": "💶", "Otros": "📦", "Reembolso": "↩️", "Interno": "🔄" };

  const S = { view: "resumen", mes: null, f: { q: "", cat: "", banco: "", rev: false, limit: 80 }, cuentas: [], cats: [], movs: [], reglas: [], ajustes: {}, conex: [], meses: [], per: null };
  const cat = id => S.cats.find(c => c.id === id), catByName = n => S.cats.find(c => c.nombre === n);

  function toast(msg, ms = 3200) { const t = $("#toast"); t.textContent = msg; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => t.hidden = true, ms); }
  // Bloquea el botón mientras trabaja y enseña el error si lo hay
  async function busy(btn, fn) {
    if (btn.disabled) return; btn.disabled = true;
    try { await fn(); } catch (e) { toast(e.message, 6000); } finally { btn.disabled = false; }
  }

  // ── Datos ─────────────────────────────────────────────────
  const fromRow = r => ({ rid: r.id, id: r.clave_origen, banco: (S.cuentas.find(c => c.id === r.cuenta_id) || {}).banco, fecha: r.fecha, fechaCompra: r.fecha_compra, concepto: r.concepto, propio: r.concepto_propio, quien: r.quien, nota: r.nota, op: r.operacion, importe: +r.importe, saldo: r.saldo, catId: r.categoria_id, categoria: (cat(r.categoria_id) || {}).nombre || "Otros", sub: r.subcategoria, confianza: r.confianza, corregido: r.corregido, pareja: r.pareja_clave, ref: r.ref_banco, origen: r.origen, partes: [] });
  const toRow = m => Object.assign(m.ref ? { ref_banco: m.ref } : {}, { cuenta_id: S.cuentas.find(c => c.banco === m.banco).id, categoria_id: catByName(m.categoria).id, clave_origen: m.id, origen: m.origen || "extracto", fecha: m.fecha, fecha_compra: m.fechaCompra || null, concepto: m.concepto, quien: m.quien, nota: m.nota, operacion: m.op, importe: r2(m.importe), saldo: m.saldo, subcategoria: m.sub, confianza: m.confianza, corregido: !!m.corregido, pareja_clave: m.pareja || null });

  async function loadAll() {
    S.cats = await N.all("categorias", "orden");
    if (!S.cats.length) { await N.rpc("crear_datos_iniciales"); S.cats = await N.all("categorias", "orden"); }
    const [cu, mo, re, rp, aj, cx] = await Promise.all([N.all("cuentas", "nombre"), N.all("movimientos", "fecha.desc,id"), N.all("reglas", "orden,id"), N.all("repartos", "id"), N.all("ajustes", "user_id"), N.all("conexiones", "banco", "banco,estado,valida_hasta,ultima_sync").catch(() => [])]);
    S.cuentas = cu; S.conex = cx.filter(c => c.estado === "activa"); S.reglas = re; S.ajustes = (aj[0] || {}).datos || {};
    if (mo.length && !("corregido" in mo[0])) throw new Error("Falta ejecutar el archivo 002_editar.sql en Supabase.");
    S.movs = mo.map(fromRow);
    const by = new Map(S.movs.map(m => [m.rid, m]));
    rp.forEach(p => { const m = by.get(p.movimiento_id); if (m) m.partes.push({ id: p.id, catId: p.categoria_id, importe: +p.importe }); });
    index();
  }
  function index() {
    S.per = B.periods(S.movs, today());
    S.movs.forEach(m => m.mes = B.periodOf(m, S.per));
    S.meses = Array.from(new Set(S.per.nomina.concat(S.per.edenred).map(p => p.mes))).sort();
    if (!S.meses.includes(S.mes)) S.mes = S.per.nomina[S.per.nomina.length - 1].mes;
  }
  // Un movimiento repartido cuenta en varias categorías; lo no repartido queda en la suya
  function lines(m) {
    if (!m.partes.length) return [{ catId: m.catId, importe: m.importe }];
    const rest = r2(m.importe - m.partes.reduce((a, p) => a + p.importe, 0));
    return m.partes.concat(rest ? [{ catId: m.catId, importe: rest }] : []);
  }
  function totals(k) {
    const t = {};
    S.movs.filter(m => m.mes === k).forEach(m => lines(m).forEach(l => t[l.catId] = (t[l.catId] || 0) + l.importe));
    const sum = f => S.cats.filter(f).reduce((a, c) => a + (t[c.id] || 0), 0);
    return { t, ing: sum(c => c.grupo === "Ingresos"), gas: sum(c => GASTO.includes(c.grupo)), dev: sum(c => c.nombre === "Reembolso") };
  }

  // ── Pantallas ─────────────────────────────────────────────
  function go(view) { S.view = view; render(); window.scrollTo(0, 0); }
  function render() {
    const v = $("#main");
    $("#tabs").hidden = false;
    $$("#tabs .tab").forEach(b => { const on = b.dataset.view === S.view; b.classList.toggle("active", on); on ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current"); });
    $("#title").textContent = { resumen: "Resumen", movimientos: "Movimientos", datos: "Importar" }[S.view];
    v.innerHTML = '<div class="view"></div>';
    ({ resumen, movimientos, datos })[S.view](v.firstChild);
  }

  function login(msg) {
    $("#tabs").hidden = true; $("#title").textContent = "Mis Finanzas"; closeSheet();
    $("#main").innerHTML = `<div class="view"><div class="login-hero"><img class="logo" src="icons/icon-192.png" alt=""><h2>Entra en tu cuenta</h2><p class="muted">Usa el correo y la contraseña del usuario que creaste en Supabase.</p></div>
      <form class="card" id="lf"><div class="field"><label for="em">Correo</label><input id="em" type="email" autocomplete="username" required></div>
      <div class="field"><label for="pw">Contraseña</label><input id="pw" type="password" autocomplete="current-password" required></div>
      ${msg ? `<div class="alert err" style="margin-bottom:12px"><span class="i">!</span><div>${esc(msg)}</div></div>` : ""}
      <button class="btn">Entrar</button></form></div>`;
    $("#lf").onsubmit = e => { e.preventDefault(); busy($("#lf .btn"), async () => { await N.login($("#em").value.trim(), $("#pw").value); $("#toast").hidden = true; await start(); }); };
  }

  function monthSwitch() {
    const i = S.meses.indexOf(S.mes), d = document.createElement("div"); d.className = "month-switch";
    const st = c => (S.per[c].find(p => p.mes === S.mes) || {}).desde, a = st("nomina"), e = S.movs.some(m => m.banco === "Edenred") && st("edenred");
    d.innerHTML = `<button type="button" aria-label="Mes anterior" ${i <= 0 ? "disabled" : ""}>‹</button><div class="m">${mLabel(S.mes)}<small>${a ? "Openbank desde el " + dLabel(a) : "Aún sin nómina"}${e ? " · Edenred desde el " + dLabel(e) : ""}</small></div><button type="button" aria-label="Mes siguiente" ${i >= S.meses.length - 1 ? "disabled" : ""}>›</button>`;
    const [p, n] = $$("button", d);
    p.onclick = () => { S.mes = S.meses[i - 1]; render(); }; n.onclick = () => { S.mes = S.meses[i + 1]; render(); };
    return d;
  }

  function resumen(v) {
    if (!S.movs.length) { v.innerHTML = `<div class="card empty"><p>Todavía no hay movimientos.</p><button class="btn" type="button">Importar extractos</button></div>`; $(".btn", v).onclick = () => go("datos"); return; }
    v.appendChild(monthSwitch());
    const T = totals(S.mes), prev = S.meses.slice(0, S.meses.indexOf(S.mes)).slice(-3).map(totals), neto = T.ing + T.gas + T.dev;
    const rev = S.movs.filter(m => m.confianza === "revisar").length;
    const spend = S.cats.filter(c => GASTO.includes(c.grupo)).map(c => ({ c, v: -(T.t[c.id] || 0), avg: prev.length ? -prev.reduce((a, p) => a + (p.t[c.id] || 0), 0) / prev.length : null })).filter(x => Math.abs(x.v) >= 0.005 || (x.avg || 0) >= 1).sort((a, b) => b.v - a.v);
    const max = Math.max(1, ...spend.map(x => Math.max(x.v, x.avg || 0)));
    v.insertAdjacentHTML("beforeend", `<div class="card hero"><div class="label">Ingresos menos gastos</div><div class="big num">${eur(neto)}</div>
      <div class="hero-row"><div><span>Ingresos</span><b class="num">${eur(T.ing)}</b></div><div><span>Gastos</span><b class="num">${eur(-T.gas)}</b></div></div>
      ${T.dev ? `<div class="small" style="margin-top:8px">Te han devuelto ${eur(T.dev)}</div>` : ""}</div>
      ${rev ? `<button class="counter-pill" id="rev" type="button"><span>Movimientos por revisar</span><b>${rev} ›</b></button>` : ""}
      <div class="card"><div class="card-head"><h3>En qué se ha ido</h3>${prev.length ? '<span class="xsmall muted">media de los meses anteriores</span>' : ""}</div>${spend.map(x => `<button class="catbar" type="button" data-c="${x.c.id}"><div class="brow-top"><span class="name">${ICON[x.c.nombre] || "•"} ${esc(x.c.nombre)}</span><span class="vals num"><b>${eur(x.v)}</b>${x.avg != null ? ` · ${eur(x.avg)}` : ""}</span></div><div class="prog"><div style="width:${Math.max(0, x.v / max * 100)}%"></div></div></button>`).join("") || '<div class="empty">Sin gastos este mes.</div>'}</div>
      <p class="xsmall muted">Los traspasos entre tus cuentas no cuentan como ingreso ni como gasto.</p>`);
    if (rev) $("#rev").onclick = () => { S.f = { q: "", cat: "", banco: "", rev: true, limit: 80 }; go("movimientos"); };
    $$(".catbar", v).forEach(b => b.onclick = () => { S.f = { q: "", cat: b.dataset.c, banco: "", rev: false, limit: 80 }; go("movimientos"); });
  }

  const title = m => m.propio || m.quien || m.concepto;
  function movimientos(v) {
    const F = S.f;
    if (!F.rev) v.appendChild(monthSwitch());
    v.insertAdjacentHTML("beforeend", `<input class="search" type="search" placeholder="Buscar concepto o importe" aria-label="Buscar" value="${esc(F.q)}">
      <div class="filters"><select id="fc" aria-label="Categoría"><option value="">Todas las categorías</option>${S.cats.map(c => `<option value="${c.id}" ${c.id === F.cat ? "selected" : ""}>${esc(c.nombre)}</option>`).join("")}</select>
      <select id="fb" aria-label="Cuenta"><option value="">Todas las cuentas</option>${S.cuentas.map(c => `<option ${c.banco === F.banco ? "selected" : ""}>${esc(c.banco)}</option>`).join("")}</select></div>
      <div class="chips"><button type="button" class="chip ${F.rev ? "on" : ""}" id="fr" aria-pressed="${F.rev}">Por revisar, de todos los meses</button></div><div id="out"></div>`);
    $("#fc").onchange = e => { F.cat = e.target.value; list(); }; $("#fb").onchange = e => { F.banco = e.target.value; list(); };
    $("#fr").onclick = () => { F.rev = !F.rev; render(); };
    $(".search", v).oninput = e => { F.q = e.target.value; F.limit = 80; list(); };
    list();
  }
  function list() {
    const F = S.f, q = B.plain(F.q.trim()), qn = q.replace(",", ".");
    const L = S.movs.filter(m => (F.rev ? m.confianza === "revisar" : m.mes === S.mes) && (!F.banco || m.banco === F.banco) && (!F.cat || lines(m).some(l => l.catId === F.cat)) &&
      (!q || B.plain(m.propio + " " + m.concepto).includes(q) || Math.abs(m.importe).toFixed(2).includes(qn)));
    const amount = m => F.cat ? lines(m).filter(l => l.catId === F.cat).reduce((a, l) => a + l.importe, 0) : m.importe;
    let day = "", h = `<div class="mov-sum"><span>${L.length} movimientos</span><b class="num">${eur(L.reduce((a, m) => a + amount(m), 0))}</b></div>`;
    L.slice(0, F.limit).forEach(m => {
      if (m.fecha !== day) { day = m.fecha; h += `<div class="group-h"><span>${dLabel(day)} ${day.slice(0, 4)}</span></div>`; }
      h += `<button type="button" class="row" data-id="${m.rid}"><span class="ico" aria-hidden="true">${ICON[m.categoria] || "•"}</span><span class="mid"><div class="t">${esc(title(m))}</div><div class="s">${esc(m.categoria)}${m.partes.length ? " (repartido)" : ""} · ${esc(m.banco)}${m.nota ? " · " + esc(m.nota) : ""}</div></span><span class="amt num ${m.importe > 0 ? "pos" : ""}">${eur(m.importe)}</span></button>`;
    });
    if (!L.length) h += '<div class="empty">No hay movimientos con estos filtros.</div>';
    if (L.length > F.limit) h += '<button class="btn secondary" id="more" type="button">Ver más</button>';
    $("#out").innerHTML = h;
    $$("#out .row").forEach(b => b.onclick = () => edit(S.movs.find(m => m.rid === b.dataset.id)));
    if ($("#more")) $("#more").onclick = () => { F.limit += 200; list(); };
  }

  // ── Editar un movimiento ──────────────────────────────────
  const strip = s => String(s).replace(/\\/g, "");
  const patternOf = m => "^" + B.plain(m.quien).replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$";
  function edit(m) {
    const opts = sel => S.cats.map(c => `<option value="${c.id}" ${c.id === sel ? "selected" : ""}>${esc(c.nombre)}</option>`).join("");
    const same = S.movs.filter(x => x !== m && x.op === m.op && B.plain(x.quien) === B.plain(m.quien) && !x.corregido);
    openSheet("Editar movimiento", `<div class="orig"><b class="num">${eur(m.importe)}</b>${dLabel(m.fechaCompra || m.fecha)} · ${esc(m.banco)}<br>${esc(m.concepto)}</div>
      <div class="field"><label for="eP">Concepto</label><input id="eP" maxlength="200" value="${esc(m.propio)}" placeholder="${esc(m.quien)}"></div>
      <div class="field"><label for="eC">Categoría</label><select id="eC">${opts(m.catId)}</select></div>
      <fieldset id="scope" style="border:0;padding:0;margin:0 0 14px" hidden><legend class="small muted">¿A qué movimientos se aplica?</legend>
        <label class="radio"><input type="radio" name="sc" value="uno" checked><span>Solo a este</span></label>
        <label class="radio"><input type="radio" name="sc" value="prox"><span>A este y a los próximos de «${esc(m.quien)}»</span></label>
        ${same.length ? `<label class="radio"><input type="radio" name="sc" value="todos"><span>A este, a los próximos y ${same.length === 1 ? "al otro que ya hay" : `a los ${same.length} que ya hay`}</span></label>` : ""}</fieldset>
      <div class="card-head"><h3 class="small">Repartir entre categorías</h3><button class="link" id="add" type="button">+ Añadir parte</button></div>
      <div id="parts"></div><p class="xsmall muted" id="rest"></p>
      <button class="btn" id="save" type="button">Guardar</button>`);
    const sign = m.importe < 0 ? -1 : 1, P = m.partes.map(p => ({ catId: p.catId, v: String(r2(p.importe * sign)).replace(".", ",") }));
    const val = p => { const s = p.v.trim(); return s ? +(s.includes(",") ? s.replace(/\./g, "").replace(",", ".") : s) : NaN; };
    const rest = () => { $("#rest").textContent = P.length ? `Quedan ${eur(Math.abs(m.importe) - P.reduce((a, p) => a + (val(p) || 0), 0))} en ${cat($("#eC").value).nombre}.` : ""; };
    const draw = () => {
      $("#parts").innerHTML = P.map((p, i) => `<div class="split"><select aria-label="Categoría de la parte ${i + 1}">${opts(p.catId)}</select><input inputmode="decimal" placeholder="0,00" aria-label="Importe de la parte ${i + 1}" value="${esc(p.v)}"><button class="icon-btn" type="button" aria-label="Quitar parte ${i + 1}">✕</button></div>`).join("");
      $$("#parts .split").forEach((d, i) => { $("select", d).onchange = e => P[i].catId = e.target.value; $("input", d).oninput = e => { P[i].v = e.target.value; rest(); }; $("button", d).onclick = () => { P.splice(i, 1); draw(); }; });
      rest();
    };
    draw();
    $("#add").onclick = () => { P.push({ catId: (catByName("Otros") || S.cats[0]).id, v: "" }); draw(); };
    const scope = () => { $("#scope").hidden = $("#eC").value === m.catId && m.confianza !== "revisar"; };
    $("#eC").onchange = () => { scope(); rest(); }; scope();
    $("#save").onclick = () => busy($("#save"), async () => {
      const c = $("#eC").value, sc = $("#scope").hidden ? "uno" : $("input[name=sc]:checked").value;
      const parts = P.map(p => ({ catId: p.catId, v: r2(val(p)) }));
      if (parts.some(p => !(p.v > 0))) throw new Error("Pon un importe mayor que cero en cada parte.");
      if (r2(parts.reduce((a, p) => a + p.v, 0)) > r2(Math.abs(m.importe))) throw new Error("Las partes suman más que el movimiento.");
      const propio = $("#eP").value.trim(), moved = c !== m.catId;
      await N.update("movimientos", [m.rid], Object.assign({ concepto_propio: propio, categoria_id: c, confianza: "alta", corregido: true }, moved ? { subcategoria: "" } : {}));
      if (JSON.stringify(parts.map(p => [p.catId, p.v])) !== JSON.stringify(m.partes.map(p => [p.catId, r2(p.importe * sign)]))) {
        const old = m.partes.map(p => p.id);
        if (parts.length) await N.insert("repartos", parts.map(p => ({ movimiento_id: m.rid, categoria_id: p.catId, importe: p.v * sign })));
        if (old.length) await N.remove("repartos", old);
      }
      if (sc !== "uno") {
        const pat = patternOf(m), old = S.reglas.filter(r => strip(r.patron) === strip(pat) && (!r.operacion || r.operacion === m.op));
        await N.insert("reglas", [{ patron: pat, operacion: m.op, categoria_id: c, orden: 100 }]);
        if (old.length) await N.remove("reglas", old.map(r => r.id));
      }
      if (sc === "todos") await N.update("movimientos", same.map(x => x.rid), { categoria_id: c, subcategoria: "", confianza: "alta" });
      await loadAll(); closeSheet();
      const y = window.scrollY; render(); window.scrollTo(0, y);
      toast(sc === "uno" ? "Guardado" : "Guardado. La app lo recordará.");
    });
  }

  // ── Importar y copia ──────────────────────────────────────
  function datos(v) {
    const last = b => { const l = S.movs.filter(m => m.banco === b); return l.length ? `${l.length} movimientos, hasta el ${dLabel(l[0].fecha)}` : "Sin movimientos"; };
    v.innerHTML = `<div class="card"><h3>Importar extractos</h3><label class="drop"><input type="file" id="files" multiple accept=".xlsx,.json"><b>Elegir archivos</b><br><span class="small muted">Openbank, MyInvestor y Edenred (.xlsx) o tus reglas (.json). Puedes elegir varios a la vez.</span></label>
      <div id="res" style="margin-top:12px" aria-live="polite"></div><p class="xsmall muted">Puedes repetir un extracto: solo se añade lo nuevo y no se cambia lo que hayas corregido.</p></div>
      <div class="card" id="bk"></div><div class="card"><h3>Tus cuentas</h3><div class="counter-lines">${S.cuentas.map(c => `<div><span>${esc(c.nombre)}</span><b>${last(c.banco)}</b></div>`).join("")}<div><span>Reglas aprendidas</span><b>${S.reglas.length}</b></div></div></div>
      <div class="card"><h3>Copia de seguridad</h3><p class="small muted">Descarga todos tus movimientos en un archivo que se abre con Excel. Guárdalo en tu OneDrive.</p><button class="btn secondary" id="csv" type="button" ${S.movs.length ? "" : "disabled"}>Descargar copia</button></div>
      <div class="card"><h3>Sesión</h3><p class="small muted">${esc(N.email())}</p><button class="btn secondary" id="out2" type="button">Cerrar sesión</button></div>`;
    $("#files").onchange = async e => {
      const files = Array.from(e.target.files); e.target.disabled = true;
      $("#res").innerHTML = '<div class="spinner"></div>';
      let msgs; try { msgs = await importFiles(files); } catch (x) { msgs = [{ err: true, t: x.message }]; }
      S.mes = null; // tras importar, abrir por el mes más reciente
      try { await loadAll(); } catch (x) { msgs.push({ err: true, t: x.message }); }
      render();
      $("#res").innerHTML = msgs.map(m => `<div class="alert ${m.err ? "err" : ""}" style="margin-bottom:8px"><span class="i">${m.err ? "!" : "✓"}</span><div>${esc(m.t)}</div></div>`).join("");
    };
    bankCard($("#bk"));
    $("#csv").onclick = csv;
    $("#out2").onclick = async () => { await N.logout(); Object.assign(S, { movs: [], reglas: [], cats: [], cuentas: [] }); login(); };
  }

  // ── Conexión con Openbank ─────────────────────────────────
  const BANCO = "Openbank", conn = () => S.conex.find(c => c.banco === BANCO);
  function bankCard(el) {
    const c = conn(), left = c && Math.floor((Date.parse(c.valida_hasta) - Date.now()) / 864e5);
    if (!c) el.innerHTML = `<h3>Conectar Openbank</h3><p class="small muted">Tus movimientos llegarán solos. Escribirás tu contraseña en la página de Openbank; la app nunca la ve y solo puede leer.</p><button class="btn" type="button" id="bGo">Conectar Openbank</button>`;
    else el.innerHTML = `<h3>Openbank conectado</h3><p class="small muted">${c.ultima_sync ? "Última actualización: " + new Date(c.ultima_sync).toLocaleString("es-ES", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "Todavía sin actualizar"}. ${left < 0 ? "El permiso ha caducado." : `El permiso dura ${left} días más.`}</p>
      <button class="btn" type="button" id="bSync">Actualizar ahora</button><div class="btn-row" style="margin-top:10px"><button class="btn secondary" type="button" id="bGo">Renovar permiso</button><button class="btn danger" type="button" id="bOff">Desconectar</button></div>`;
    $("#bGo").onclick = () => busy($("#bGo"), async () => { const r = await N.fn("banco", { accion: "conectar", banco: BANCO }); if (!/^https:\/\//.test(r.url || "")) throw new Error("Enable Banking no ha devuelto una dirección válida."); location.assign(r.url); });
    if (c) {
      $("#bSync").onclick = () => busy($("#bSync"), async () => { const t = await sync(); render(); toast(t, 5000); });
      $("#bOff").onclick = () => busy($("#bOff"), async () => { await N.fn("banco", { accion: "desconectar", banco: BANCO }); await loadAll(); render(); toast("Openbank desconectado. Tus movimientos siguen aquí."); });
    }
  }
  async function sync() {
    const st = await N.fn("banco", { accion: "estado", banco: BANCO });
    if (!st.cuenta) { chooseAccount(st.cuentas); return "Elige qué cuenta quieres usar."; }
    // Se piden 10 días de más por si el banco apunta algo con retraso
    const last = S.movs.filter(m => m.banco === BANCO).map(m => m.fecha).sort().pop() || today();
    const desde = new Date(Date.parse(last < today() ? last : today()) - (S.movs.some(m => m.banco === BANCO) ? 10 : 89) * 864e5).toISOString().slice(0, 10);
    const r = await N.fn("banco", { accion: "movimientos", banco: BANCO, desde });
    const { nuevos, enlazados } = B.reconcile(S.movs, B.fromApi(r.movimientos, BANCO));
    for (const e of enlazados) await N.update("movimientos", [e.mov.rid], { ref_banco: e.ref });
    nuevos.forEach(m => sort(m, S.ajustes.titular, {}));
    await store(nuevos); await loadAll();
    const rev = nuevos.filter(m => m.confianza === "revisar").length;
    return nuevos.length ? `${nuevos.length === 1 ? "1 movimiento nuevo" : nuevos.length + " movimientos nuevos"}${rev ? `, ${rev} por revisar` : ""}.` : "Todo al día.";
  }
  function chooseAccount(list) {
    openSheet("Elige tu cuenta", `<p class="small muted">¿Qué cuenta de ${BANCO} quieres usar?</p>` + list.map(a => `<button class="btn secondary" style="margin-bottom:8px" type="button" data-i="${a.i}">${esc(a.nombre)}${a.fin ? " · termina en " + esc(a.fin) : ""}</button>`).join(""));
    $$("#sheetBody [data-i]").forEach(b => b.onclick = () => busy(b, async () => { await N.fn("banco", { accion: "elegir", banco: BANCO, i: +b.dataset.i }); closeSheet(); const t = await sync(); render(); toast(t, 5000); }));
  }

  // Asigna categoría con las reglas aprendidas
  function sort(m, titular, fixes) {
    const rules = S.reglas.map(r => ({ quien: r.patron, op: r.operacion, min: r.importe_min && +r.importe_min, categoria: (cat(r.categoria_id) || {}).nombre, sub: r.subcategoria }));
    Object.assign(m, B.classify(m, { titular, rules, fixes }), { corregido: !!fixes[m.id] });
    if (!catByName(m.categoria)) Object.assign(m, { categoria: "Otros", sub: "", confianza: "revisar" });
  }
  async function store(fresh) {
    const before = new Map(S.movs.map(m => [m.id, m.pareja]));
    B.pairTransfers(S.movs.concat(fresh));
    if (fresh.length) await N.insert("movimientos", fresh.map(toRow), "user_id,clave_origen");
    for (const m of S.movs) if (m.pareja !== before.get(m.id)) await N.update("movimientos", [m.rid], { pareja_clave: m.pareja });
  }

  async function importFiles(files) {
    const msgs = [], stmts = []; let fixes = {}, titular = S.ajustes.titular || "";
    for (const f of files) {
      try {
        if (/\.json$/i.test(f.name)) { const j = JSON.parse(await f.text()); Object.assign(fixes, j.fixes || {}); msgs.push({ t: `${f.name}: ${await importRules(j.rules || [])} reglas nuevas.` }); }
        else { const st = B.parseStatement(await B.readXlsx(await f.arrayBuffer())); titular = titular || st.titular; stmts.push([f.name, st]); }
      } catch (e) { msgs.push({ err: true, t: `${f.name}: ${e.message}` }); }
    }
    if (titular && titular !== S.ajustes.titular) await N.upsert("ajustes", { datos: Object.assign({}, S.ajustes, { titular }) }, "user_id");
    const have = new Set(S.movs.map(m => m.id)), fresh = [];
    for (const [name, st] of stmts) {
      const sinClave = st.movimientos.filter(m => !have.has(m.id)), delBanco = B.matchUp(sinClave, S.movs.filter(m => m.origen === "banco"), 3);
      const nuevos = sinClave.filter(m => !delBanco.has(m));
      nuevos.forEach(m => { have.add(m.id); sort(m, titular, fixes); });
      fresh.push(...nuevos);
      const gaps = B.balanceBreaks(st.movimientos).length;
      msgs.push({ err: !!(gaps || st.omitidas), t: `${st.banco}: ${nuevos.length} nuevos, ${st.movimientos.length - nuevos.length} que ya estaban.` + (gaps ? ` El saldo no cuadra en ${gaps} puntos.` : "") + (st.omitidas ? ` ${st.omitidas} filas no se han podido leer.` : "") });
    }
    await store(fresh);
    return msgs;
  }
  async function importRules(list) {
    const key = r => strip(r.patron) + "|" + (r.operacion || "") + "|" + (r.importe_min ? +r.importe_min : ""), have = new Set(S.reglas.map(key)), rows = [];
    for (const r of list) {
      const c = catByName(r.categoria); if (!c) throw new Error(`No existe la categoría «${r.categoria}».`);
      new RegExp(r.quien); // si el patrón no es válido, falla aquí y no se guarda nada
      const row = { patron: r.quien, operacion: r.op || null, importe_min: r.min || null, categoria_id: c.id, subcategoria: r.sub || "", orden: r.min ? 10 : 100 };
      if (!have.has(key(row))) { have.add(key(row)); rows.push(row); }
    }
    if (rows.length) await N.insert("reglas", rows);
    S.reglas = await N.all("reglas", "orden,id");
    return rows.length;
  }
  function csv() {
    // El apóstrofo evita que Excel interprete un texto como fórmula
    const t = s => '"' + String(s == null ? "" : s).replace(/^([=+\-@\t])/, "'$1").replace(/"/g, '""') + '"', n = v => v == null ? "" : String(r2(+v)).replace(".", ",");
    const rows = S.movs.flatMap(m => lines(m).map(l => [m.fecha, m.fechaCompra || "", m.mes, t(m.banco), t(m.propio || m.quien), t(m.concepto), t((cat(l.catId) || {}).nombre), n(l.importe), n(m.saldo)].join(";")));
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["\ufeffFecha;Fecha de compra;Mes;Cuenta;Concepto;Texto del banco;Categoría;Importe;Saldo\r\n" + rows.join("\r\n")], { type: "text/csv" }));
    a.download = `mis-finanzas-${today()}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }

  // ── Ventana y botón atrás ─────────────────────────────────
  let back = null;
  function openSheet(t, html) {
    back = document.activeElement; $("#sheetTitle").textContent = t; $("#sheetBody").innerHTML = html; $("#sheet").hidden = false;
    document.body.classList.add("sheet-open"); history.pushState({ sheet: 1 }, ""); $("#sheet .icon-btn").focus();
  }
  function hideSheet() { $("#sheet").hidden = true; document.body.classList.remove("sheet-open"); if (back && back.isConnected) back.focus(); }
  function closeSheet() { if ($("#sheet").hidden) return; hideSheet(); if (history.state && history.state.sheet) history.back(); }
  window.addEventListener("popstate", () => { if (!$("#sheet").hidden) hideSheet(); });
  $$("[data-close]").forEach(b => b.onclick = closeSheet);
  document.addEventListener("keydown", e => { if (e.key === "Escape") closeSheet(); });
  $$("#tabs .tab").forEach(b => b.onclick = () => { S.f = { q: "", cat: "", banco: "", rev: false, limit: 80 }; go(b.dataset.view); });

  // Vuelta del banco: ?code=…&state=eb-… (o ?error=…). Se quita de la dirección en cuanto se lee.
  const qs = new URLSearchParams(location.search);
  let ret = /^eb-/.test(qs.get("state") || "") ? { code: qs.get("code"), state: qs.get("state"), error: qs.get("error") } : null;
  if (ret) history.replaceState(null, "", location.pathname);
  async function bankReturn() {
    const r = ret, c = conn(); ret = null;
    try {
      if (r) {
        go("datos");
        if (r.error || !r.code) throw new Error("No se ha dado el permiso en el banco. Puedes volver a intentarlo.");
        toast("Terminando la conexión con el banco…", 20000);
        await N.fn("banco", { accion: "terminar", code: r.code, state: r.state });
        await loadAll();
      } else if (!c || Date.parse(c.valida_hasta) < Date.now() || Date.now() - Date.parse(c.ultima_sync || 0) < 3600e3) return;
      const t = await sync();
      if ($("#sheet").hidden) render(); // no redibujar debajo de una edición abierta
      if (r || t !== "Todo al día.") toast(t, 5000);
    } catch (e) { if (N.signedIn()) toast(e.message, 8000); if (r && N.signedIn()) render(); }
  }

  async function start() {
    $("#main").innerHTML = '<div class="spinner"></div>';
    try { await loadAll(); if (!S.movs.length) S.view = "datos"; render(); await bankReturn(); }
    catch (e) {
      if (!N.signedIn()) return login(e.message);
      $("#main").innerHTML = `<div class="view"><div class="alert err"><span class="i">!</span><div>${esc(e.message)}</div></div><button class="btn" type="button">Reintentar</button></div>`;
      $("#main .btn").onclick = start;
    }
  }
  N.onSignedOut(() => login("La sesión ha caducado. Vuelve a entrar."));
  try { const t = (JSON.parse(localStorage.getItem("fin_settings")) || {}).theme; if (t && t !== "auto") document.documentElement.setAttribute("data-theme", t); } catch (e) {}
  if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});
  N.signedIn() ? start() : login();
})();
