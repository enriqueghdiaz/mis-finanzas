/* Mis Finanzas 2 — interfaz conectada a la base de datos */
(function () {
  const B = window.Banco, N = window.Nube, P = window.Presupuesto;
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

  const S = { view: "resumen", mes: null, f: { q: "", cat: "", banco: "", rev: false, limit: 80 }, cuentas: [], cats: [], movs: [], reglas: [], ajustes: {}, conex: [], presu: [], huchas: [], hmovs: [], sinHuchas: false, meses: [], per: null };
  const cat = id => S.cats.find(c => c.id === id), catByName = n => S.cats.find(c => c.nombre === n);

  function toast(msg, ms = 3200) { const t = $("#toast"); t.textContent = msg; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => t.hidden = true, ms); }
  // Bloquea el botón mientras trabaja y enseña el error si lo hay
  async function busy(btn, fn) {
    if (btn.disabled) return; btn.disabled = true;
    try { await fn(); } catch (e) { toast(e.message, 6000); } finally { btn.disabled = false; }
  }

  // ── Datos ─────────────────────────────────────────────────
  const fromRow = r => ({ rid: r.id, id: r.clave_origen, banco: (S.cuentas.find(c => c.id === r.cuenta_id) || {}).banco, fecha: r.fecha, fechaCompra: r.fecha_compra, concepto: r.concepto, propio: r.concepto_propio, quien: r.quien, nota: r.nota, op: r.operacion, importe: +r.importe, saldo: r.saldo, catId: r.categoria_id, categoria: (cat(r.categoria_id) || {}).nombre || "Otros", sub: r.subcategoria, confianza: r.confianza, corregido: r.corregido, pareja: r.pareja_clave, ref: r.ref_banco, origen: r.origen, partes: [] });
  const toRow = m => B.toRow(m, S.cuentas, S.cats);

  async function loadAll() {
    S.cats = await N.all("categorias", "orden");
    if (!S.cats.length) { await N.rpc("crear_datos_iniciales"); S.cats = await N.all("categorias", "orden"); }
    const [cu, mo, re, rp, aj, pr, cx, hu, hm] = await Promise.all([N.all("cuentas", "nombre"), N.all("movimientos", "fecha.desc,id"), N.all("reglas", "orden,id"), N.all("repartos", "id"), N.all("ajustes", "user_id"), N.all("presupuestos", "mes,id"), N.all("conexiones", "banco", "banco,estado,valida_hasta,ultima_sync").catch(() => []),
      N.all("huchas", "orden,nombre").catch(() => null), N.all("hucha_movs", "fecha,id").catch(() => null)]);
    S.sinHuchas = !hu || !hm; S.huchas = hu || []; S.hmovs = hm || [];
    S.cuentas = cu; S.conex = cx.filter(c => c.estado === "activa"); S.reglas = re; S.presu = pr; S.ajustes = (aj[0] || {}).datos || {};
    if (mo.length && !("corregido" in mo[0])) throw new Error("Falta ejecutar el archivo 002_editar.sql en Supabase.");
    S.movs = mo.map(fromRow);
    const by = new Map(S.movs.map(m => [m.rid, m]));
    rp.forEach(p => { const m = by.get(p.movimiento_id); if (m) m.partes.push({ id: p.id, catId: p.categoria_id, importe: +p.importe, nota: p.nota }); });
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
    $("#title").textContent = { resumen: "Resumen", presupuesto: "Presupuesto", huchas: "Huchas", movimientos: "Movimientos", datos: "Importar" }[S.view];
    v.innerHTML = '<div class="view"></div>';
    ({ resumen, presupuesto, huchas, movimientos, datos })[S.view](v.firstChild);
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
    tarjetaCierre(v, "beforeend");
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

  // ── Presupuesto ───────────────────────────────────────────
  const metas = () => Object.assign({ objetivo: 0, minimo: 0 }, S.ajustes.ahorro);
  const inp = v => String(r2(v)).replace(".", ",");
  function plan(k) {
    const { de, filas } = P.vigente(S.presu, k), by = {};
    filas.forEach(f => by[f.categoria_id] = { importe: +f.importe, nota: f.nota, partes: f.desglose || [] });
    return { de, by };
  }
  // Sin nómina todavía, se cuenta con los ingresos del mes anterior
  function ingresosDe(k) {
    const T = totals(k), i = S.meses.indexOf(k), nom = catByName("Nómina");
    return T.t[nom && nom.id] || i < 1 ? { v: T.ing } : { v: totals(S.meses[i - 1]).ing, previsto: true };
  }
  function presupuesto(v) {
    if (!S.movs.length) { v.innerHTML = '<div class="card empty">Importa primero tus extractos.</div>'; return; }
    v.appendChild(monthSwitch());
    const { de, by } = plan(S.mes);
    if (!de) {
      v.insertAdjacentHTML("beforeend", '<div class="card empty"><p>Este mes no tiene presupuesto.</p><button class="btn" type="button" id="mk">Crearlo con mis medias</button><p class="xsmall muted">Se rellena con lo que has gastado de media en los tres meses anteriores. Después puedes cambiarlo.</p></div>');
      $("#mk").onclick = () => busy($("#mk"), async () => {
        const prev = S.meses.slice(0, S.meses.indexOf(S.mes)).slice(-3).map(totals);
        if (!prev.length) throw new Error("No hay meses anteriores para calcular la media.");
        const rows = S.cats.filter(c => GASTO.includes(c.grupo)).map(c => ({ mes: S.mes + "-01", categoria_id: c.id, importe: Math.max(0, Math.round(-prev.reduce((a, p) => a + (p.t[c.id] || 0), 0) / prev.length)), nota: "", desglose: [] }));
        await N.upsert("presupuestos", rows, "user_id,mes,categoria_id"); await loadAll(); render();
      });
      return;
    }
    const T = totals(S.mes), M = metas(), ing = ingresosDe(S.mes), cats = S.cats.filter(c => GASTO.includes(c.grupo)), gasto = {}, pl = {}, cub = cubierto(S.mes);
    cats.forEach(c => { gasto[c.id] = r2(-(T.t[c.id] || 0) - (cub[c.id] || 0)); pl[c.id] = (by[c.id] || {}).importe || 0; });
    const E = P.estado({ ingresos: ing.v, devuelto: T.dev, gasto, plan: pl, objetivo: M.objetivo, minimo: M.minimo });
    const margen = M.objetivo - M.minimo, guardar = Object.values(by).flatMap(b => b.partes).filter(p => p.anual).reduce((a, p) => a + p.v, 0);
    const efe = catByName("Efectivo"), suelto = efe ? gasto[efe.id] - pl[efe.id] : 0;
    const msg = !M.objetivo ? "Toca para fijar cuánto quieres ahorrar."
      : E.nivel === "bien" ? `Vas bien para tu objetivo de ${eur(M.objetivo)}.`
      : E.nivel === "margen" ? `Has usado ${eur(E.usado)} de los ${eur(margen)} de margen. El mínimo es ${eur(M.minimo)}.`
      : `Estás ${eur(M.minimo - E.ahorro)} por debajo de tu mínimo de ${eur(M.minimo)}.`;
    const row = c => {
      const g = gasto[c.id], p = pl[c.id], left = r2(p - g), x = by[c.id] || { partes: [] };
      const sub = x.partes.filter(q => q.n).map(q => `${q.n} ${eur(q.v)}`).join(" · ") || x.nota || "";
      return `<button class="catbar" type="button" data-c="${c.id}"><div class="brow-top"><span class="name">${ICON[c.nombre] || "•"} ${esc(c.nombre)}</span><span class="vals num"><b>${eur(g)}</b> de ${eur(p)}</span></div>
        <div class="prog ${left < 0 ? "over" : p && g / p >= 0.85 ? "near" : ""}"><div style="width:${p ? Math.min(100, Math.max(0, g / p * 100)) : g > 0 ? 100 : 0}%"></div></div>
        <div class="bfoot"><span class="xsmall muted">${esc(sub)}</span><span class="xsmall num ${left < 0 ? "neg" : "muted"}">${left < 0 ? "Te has pasado " + eur(-left) : "Quedan " + eur(left)}</span></div></button>`;
    };
    v.insertAdjacentHTML("beforeend", `<div class="card hero"><div class="label">Te queda para gastar</div><div class="big num">${eur(E.queda - guardar)}</div>
      <div class="hero-row"><div><span>Presupuesto</span><b class="num">${eur(E.total)}</b></div><div><span>Gastado${T.dev ? ", sin lo devuelto" : ""}</span><b class="num">${eur(E.gastado - T.dev)}</b></div></div></div>
      <button class="card meta" id="aho" type="button"><span class="brow-top"><span class="name">Ahorro si cumples el presupuesto</span><b class="num ${E.nivel === "bajo" ? "neg" : ""}">${eur(E.ahorro)}</b></span>
        <span class="prog ${E.nivel === "bajo" ? "over" : E.nivel === "margen" ? "near" : ""}"><span style="width:${M.objetivo ? Math.min(100, Math.max(0, E.ahorro / M.objetivo * 100)) : 0}%"></span></span><span class="xsmall muted">${msg}${ing.previsto ? " Calculado con los ingresos del mes anterior, hasta que cobres." : ""}</span></button>
      ${suelto > 0.005 ? `<button class="counter-pill" id="efe" type="button"><span>Efectivo sin repartir</span><b>${eur(suelto)} ›</b></button>` : ""}
      ${GASTO.map(g => { const L = cats.filter(c => c.grupo === g && (pl[c.id] || Math.abs(gasto[c.id]) >= 0.005)); return L.length ? `<div class="card"><div class="card-head"><h3>${g}</h3><span class="xsmall muted num">${eur(L.reduce((a, c) => a + gasto[c.id], 0))} de ${eur(L.reduce((a, c) => a + pl[c.id], 0))}</span></div>${L.map(row).join("")}</div>` : ""; }).join("")}
      <button class="btn secondary" type="button" id="otra">Añadir otra categoría</button>
      <p class="xsmall muted">${guardar ? `De tu presupuesto, ${eur(guardar)} van a la hucha de recibos y ya no cuentan en lo que te queda. ` : ""}${Object.keys(cub).length ? "Lo que han pagado tus huchas no resta. " : ""}${de === S.mes ? "Lo que cambies vale también para los meses siguientes." : `Usa el presupuesto de ${mLabel(de)}. Lo que cambies valdrá desde ${mLabel(S.mes)}.`}</p>`);
    $("#aho").onclick = editGoal;
    if ($("#efe")) $("#efe").onclick = () => { S.f = { q: "", cat: efe.id, banco: "", rev: false, limit: 80 }; go("movimientos"); };
    $$(".catbar", v).forEach(b => b.onclick = () => editBudget(b.dataset.c));
    $("#otra").onclick = () => {
      const L = cats.filter(c => !$(`.catbar[data-c="${c.id}"]`, v));
      openSheet("Añadir categoría", L.map(c => `<button class="btn secondary" style="margin-bottom:8px" type="button" data-c="${c.id}">${ICON[c.nombre] || "•"} ${esc(c.nombre)}</button>`).join("") || '<p class="muted">Ya están todas.</p>');
      $$("#sheetBody [data-c]").forEach(b => b.onclick = () => editBudget(b.dataset.c));
    };
  }
  function editGoal() {
    const M = metas();
    openSheet("Tu ahorro", `<div class="field"><label for="gO">Objetivo al mes</label><input id="gO" inputmode="decimal" value="${inp(M.objetivo)}"></div>
      <div class="field"><label for="gM">Mínimo, si el mes se complica</label><input id="gM" inputmode="decimal" value="${inp(M.minimo)}"></div><div class="field"><label for="gS">Subida cada trimestre</label><input id="gS" inputmode="decimal" value="${inp(M.subida || 0)}"></div><button class="btn" id="save" type="button">Guardar</button>`);
    $("#save").onclick = () => busy($("#save"), async () => {
      const objetivo = P.calc($("#gO").value), minimo = P.calc($("#gM").value), subida = P.calc($("#gS").value || "0");
      if (!(objetivo >= 0 && minimo >= 0 && subida >= 0)) throw new Error("Escribe los importes con números, por ejemplo 600 y 450.");
      if (minimo > objetivo) throw new Error("El mínimo no puede ser mayor que el objetivo.");
      await N.upsert("ajustes", { datos: Object.assign({}, S.ajustes, { ahorro: { objetivo, minimo, subida } }) }, "user_id");
      await loadAll(); closeSheet(); render(); toast("Guardado");
    });
  }
  function editBudget(id) {
    const c = cat(id), mes = S.mes, { de, by } = plan(mes), b = by[id] || { importe: 0, nota: "", partes: [] };
    const L = b.partes.length ? b.partes.map(p => ({ n: p.n, e: p.e, anual: !!p.anual })) : [{ n: "", e: b.importe ? inp(b.importe) : "", anual: false }];
    openSheet(c.nombre, `<p class="small muted">Puedes escribir sumas y restas, como 60+30.</p><div id="lines"></div><button class="link" id="add" type="button">+ Añadir concepto</button>
      <p class="mov-sum"><span>Total de ${mLabel(mes)}</span><b class="num" id="tot"></b></p>
      <div class="field"><label for="bN">Comentario</label><textarea id="bN" rows="2" maxlength="300">${esc(b.nota)}</textarea></div>
      <button class="btn" id="save" type="button">Guardar</button><button class="btn secondary" style="margin-top:10px" id="ver" type="button">Ver sus movimientos</button>`);
    const val = l => l.e.trim() ? P.calc(l.e) : 0;
    const total = () => { const t = L.reduce((a, l) => a + val(l), 0); $("#tot").textContent = isNaN(t) ? "Hay un importe que no se entiende" : eur(t); return r2(t); };
    const draw = () => {
      $("#lines").innerHTML = L.map((l, i) => `<div class="bline"><input placeholder="Concepto" maxlength="60" aria-label="Concepto ${i + 1}" value="${esc(l.n)}"><input inputmode="text" placeholder="0,00" aria-label="Importe ${i + 1}" value="${esc(l.e)}"><button class="icon-btn" type="button" aria-label="Quitar concepto ${i + 1}">✕</button>
        <label class="xsmall muted"><input type="checkbox" ${l.anual ? "checked" : ""}> Es la parte mensual de un recibo que no llega cada mes</label></div>`).join("");
      $$("#lines .bline").forEach((d, i) => {
        const [n, e, a] = $$("input", d);
        n.oninput = () => L[i].n = n.value; e.oninput = () => { L[i].e = e.value; total(); }; a.onchange = () => L[i].anual = a.checked;
        $("button", d).onclick = () => { L.splice(i, 1); draw(); };
      });
      total();
    };
    draw();
    $("#add").onclick = () => { L.push({ n: "", e: "", anual: false }); draw(); };
    $("#ver").onclick = () => { hideSheet(); history.replaceState(null, ""); S.f = { q: "", cat: id, banco: "", rev: false, limit: 80 }; go("movimientos"); };
    $("#save").onclick = () => busy($("#save"), async () => {
      const t = total();
      if (!(t >= 0)) throw new Error("Revisa los importes: usa números, sumas o restas.");
      const partes = L.filter(l => l.n.trim() || l.e.trim()).map(l => Object.assign({ n: l.n.trim(), e: l.e.trim(), v: val(l) }, l.anual ? { anual: true } : {}));
      const all = Object.assign({}, by, { [id]: { importe: t, nota: $("#bN").value.trim(), partes } });
      // El primer cambio de un mes copia el presupuesto que venía usando, para no tocar los meses anteriores
      const rows = Object.entries(all).filter(([k]) => de !== mes || k === id).map(([k, x]) => ({ mes: mes + "-01", categoria_id: k, importe: x.importe, nota: x.nota, desglose: x.partes }));
      await N.upsert("presupuestos", rows, "user_id,mes,categoria_id");
      await loadAll(); closeSheet(); const y = window.scrollY; render(); window.scrollTo(0, y); toast("Guardado");
    });
  }
  async function importBudget(j) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(j.mes || "")) throw new Error("El presupuesto no indica el mes.");
    const rows = Object.entries(j.categorias || {}).map(([n, partes]) => {
      const c = catByName(n); if (!c) throw new Error(`No existe la categoría «${n}».`);
      const L = partes.map(p => Object.assign({ n: String(p.n || ""), e: String(p.e), v: P.calc(p.e) }, p.anual ? { anual: true } : {}));
      const importe = r2(L.reduce((a, p) => a + p.v, 0)); if (!(importe >= 0)) throw new Error(`Hay un importe que no se entiende en «${n}».`);
      return { mes: j.mes + "-01", categoria_id: c.id, importe, nota: "", desglose: L };
    });
    if (rows.length) await N.upsert("presupuestos", rows, "user_id,mes,categoria_id");
    if (j.ahorro) { S.ajustes = Object.assign({}, S.ajustes, { ahorro: { subida: metas().subida || 0, objetivo: +j.ahorro.objetivo || 0, minimo: +j.ahorro.minimo || 0 } }); await N.upsert("ajustes", { datos: S.ajustes }, "user_id"); }
    return `presupuesto de ${mLabel(j.mes)} guardado (${eur(rows.reduce((a, r) => a + r.importe, 0))}).`;
  }

  // ── Huchas ────────────────────────────────────────────────
  const mesActual = () => S.per.nomina[S.per.nomina.length - 1].mes;
  const nonZero = async (table, rows) => { const L = rows.filter(r => r.importe); if (L.length) await N.insert(table, L); };
  const apuntes = id => S.hmovs.filter(m => m.hucha_id === id);
  const aportado = (id, k) => S.hmovs.some(m => m.hucha_id === id && m.tipo === "aporte" && m.mes.slice(0, 7) === k);
  const conSaldo = () => S.huchas.map(h => Object.assign({}, h, {
    objetivo: +h.objetivo, aporte: +h.aporte, saldo: r2(apuntes(h.id).reduce((a, m) => a + +m.importe, 0)),
    desglose: h.desglose.map(d => Object.assign({}, d, { pagado: (apuntes(h.id).find(m => m.tipo === "retirada" && m.nota === d.n && +m.mes.slice(5, 7) === +d.mes && m.mes.slice(0, 7) >= P.mesMas(mesActual(), -6)) || { mes: "" }).mes.slice(0, 7) }))
  }));
  // Lo que las huchas han pagado este mes, por categoría: no resta del presupuesto
  function cubierto(k) {
    const out = {};
    S.hmovs.filter(m => m.tipo === "retirada" && m.categoria_id && m.mes.slice(0, 7) === k).forEach(m => out[m.categoria_id] = (out[m.categoria_id] || 0) - +m.importe);
    return out;
  }
  async function saved(msg) { await loadAll(); closeSheet(); const y = window.scrollY; render(); window.scrollTo(0, y); toast(msg || "Guardado"); }

  function huchas(v) {
    if (S.sinHuchas) { v.innerHTML = '<div class="alert err"><span class="i">!</span><div>Falta ejecutar el archivo 005_huchas.sql en Supabase.</div></div>'; return; }
    const HS = conSaldo(), act = HS.filter(h => h.estado !== "archivada"), arch = HS.filter(h => h.estado === "archivada"), k = mesActual(), M = metas();
    const total = r2(HS.reduce((a, h) => a + h.saldo, 0)), real = S.ajustes.saldoHuchas, dif = real ? r2(real.v - total) : 0;
    if (!act.length) v.innerHTML = '<div class="card empty"><p>Todavía no tienes huchas.</p></div>';
    else {
      const pend = act.filter(h => h.estado === "activa" && !aportado(h.id, k)), rep = P.reparto(act, M.objetivo), toca = r2(pend.reduce((a, h) => a + (rep.out[h.id] || 0), 0));
      const hecho = S.hmovs.some(m => m.tipo === "aporte" && m.mes.slice(0, 7) === k);
      const desde = hecho ? P.mesMas(k, 1) : k, fin = P.simular(act, { ahorro: M.objetivo, subida: M.subida || 0, desde });
      const linea = h => {
        if (h.tipo === "recibos") {
          const r = P.recibos(h, k, aportado(h.id, k)), n = r.list[0];
          return [n ? `Próximo: ${n.n}, ${eur(n.v)} en ${mLabel(n.k)}` : "Sin recibos apuntados", r.falta ? `En ${mLabel(r.falta.k)} faltarían ${eur(r.falta.falta)}` : "", !!r.falta];
        }
        const meta = h.fecha ? h.fecha.slice(0, 7) : "", f = fin[h.id];
        if (h.estado === "pausada") return ["En pausa", "", false];
        if (f === "ya") return ["Objetivo conseguido", "", false];
        if (!h.objetivo) return [`Aporte de ${eur(rep.out[h.id] || 0)} al mes`, "", false];
        const tarde = meta && (!f || f > meta);
        return [f ? `Llegas en ${mLabel(f)}` : "Sin aportes previstos", meta ? (tarde ? `Querías ${mLabel(meta)}` : "A tiempo") : "", tarde];
      };
      v.innerHTML = `<div class="card hero"><div class="label">En tus huchas</div><div class="big num">${eur(total)}</div>
          <button type="button" id="real" class="herolink small">${real ? (Math.abs(dif) < 0.005 ? `Cuadra con tus cuentas de ahorro (${dLabel(real.f)})` : `En tus cuentas de ahorro hay ${eur(real.v)}: ${dif > 0 ? "sobran" : "faltan"} ${eur(Math.abs(dif))}`) : "Apuntar cuánto tienes en tus cuentas de ahorro"} ›</button></div>
        ${toca > 0 ? `<div class="card"><h3>Aportación de ${mLabel(k)}</h3><p class="small muted">Pasa ${eur(toca)} a tu cuenta de ahorro y apúntalo aquí. La app no mueve dinero.</p><button class="btn" type="button" id="apo">Revisar y apuntar</button></div>` : hecho ? `<p class="small muted">La aportación de ${mLabel(k)} ya está apuntada.</p>` : ""}
        <div class="card">${act.map(h => { const [a, b, mal] = linea(h); return `<button class="catbar" type="button" data-h="${h.id}"><div class="brow-top"><span class="name">${esc(h.icono)} ${esc(h.nombre)}</span><span class="vals num"><b>${eur(h.saldo)}</b>${h.objetivo ? " de " + eur(h.objetivo) : ""}</span></div>
          ${h.objetivo ? `<div class="prog"><div style="width:${Math.min(100, Math.max(0, h.saldo / h.objetivo * 100))}%"></div></div>` : ""}<div class="bfoot"><span class="xsmall muted">${esc(a)}</span><span class="xsmall ${mal ? "neg" : "muted"}">${esc(b)}</span></div></button>`; }).join("")}</div>
        ${rep.sobra > 0 ? `<p class="small muted">Quedan ${eur(rep.sobra)} de tu ahorro mensual sin hucha.</p>` : ""}`;
    }
    v.insertAdjacentHTML("beforeend", `${act.length ? `<button class="counter-pill" type="button" id="des"><span>Lo que sobre cada mes<small class="brow-sub" style="display:block;white-space:normal">${esc(destinoTxt(destino()))}</small></span><b>›</b></button>` : ""}<button class="btn secondary" type="button" id="nh">Crear una hucha</button>${arch.length ? `<details class="small"><summary class="muted">Archivadas (${arch.length})</summary>${arch.map(h => `<button class="catbar" type="button" data-h="${h.id}">${esc(h.icono)} ${esc(h.nombre)}</button>`).join("")}</details>` : ""}
      ${act.length ? `<p class="xsmall muted">Las fechas suponen que cumples tu ahorro de ${eur(M.objetivo)} al mes${M.subida ? ` y que lo subes ${eur(M.subida)} cada trimestre` : ""}. Puedes cambiarlo en Presupuesto.</p>` : ""}`);
    $$("[data-h]", v).forEach(b => b.onclick = () => verHucha(b.dataset.h));
    $("#nh").onclick = () => editHucha(null);
    if ($("#des")) $("#des").onclick = editDestino;
    tarjetaCierre(v, "afterbegin");
    if ($("#apo")) $("#apo").onclick = aportar;
    if ($("#real")) $("#real").onclick = () => {
      openSheet("Tus cuentas de ahorro", `<div class="field"><label for="rV">Total que tienes ahora, con los fondos</label><input id="rV" value="${real ? inp(real.v) : ""}" placeholder="1000+2500,50"></div><p class="xsmall muted">Los fondos cambian de valor cada día. Actualízalo cuando quieras y ajusta la hucha que corresponda.</p><button class="btn" id="save" type="button">Guardar</button>`);
      $("#save").onclick = () => busy($("#save"), async () => {
        const x = P.calc($("#rV").value); if (!(x >= 0)) throw new Error("Escribe el total, por ejemplo 3500,50.");
        await N.upsert("ajustes", { datos: Object.assign({}, S.ajustes, { saldoHuchas: { v: x, f: today() } }) }, "user_id"); await saved();
      });
    };
  }

  function aportar() {
    const k = mesActual(), HS = conSaldo().filter(h => h.estado === "activa"), rep = P.reparto(HS, metas().objetivo).out, L = HS.filter(h => !aportado(h.id, k) && rep[h.id] > 0);
    openSheet(`Aportación de ${mLabel(k)}`, `<p class="small muted">Cambia lo que haga falta y deja a 0 lo que no quieras aportar.</p>${L.map((h, i) => `<div class="aline"><label for="a${i}">${esc(h.icono)} ${esc(h.nombre)}</label><input id="a${i}" value="${inp(rep[h.id])}"></div>`).join("")}
      <p class="mov-sum"><span>Total que tienes que pasar</span><b class="num" id="tot"></b></p><button class="btn" id="save" type="button">Ya lo he pasado</button>`);
    const vals = () => L.map((h, i) => P.calc($("#a" + i).value || "0")), sum = () => { const t = vals().reduce((a, b) => a + b, 0); $("#tot").textContent = isNaN(t) ? "Hay un importe que no se entiende" : eur(t); };
    $$("#sheetBody input").forEach(i => i.oninput = sum); sum();
    $("#save").onclick = () => busy($("#save"), async () => {
      const x = vals(); if (x.some(n => !(n >= 0))) throw new Error("Revisa los importes.");
      if (!x.some(n => n > 0)) throw new Error("No hay nada que apuntar.");
      await nonZero("hucha_movs", L.map((h, i) => ({ hucha_id: h.id, fecha: today(), mes: k + "-01", tipo: "aporte", importe: x[i], nota: "" })));
      await saved("Aportación apuntada");
    });
  }

  function verHucha(id) {
    const h = conSaldo().find(x => x.id === id), k = mesActual(), T = { inicial: "Saldo inicial", aporte: "Aportación", extra: "Dinero añadido", retirada: "Dinero sacado" };
    const rec = h.tipo === "recibos" ? P.recibos(h, k, aportado(id, k)).list : [], hist = apuntes(id).slice().sort((a, b) => a.fecha < b.fecha || (a.fecha === b.fecha && a.creado_en < b.creado_en) ? 1 : -1);
    openSheet(h.icono + " " + h.nombre, `<div class="orig"><b class="num">${eur(h.saldo)}</b>${h.objetivo ? `Objetivo: ${eur(h.objetivo)}${h.fecha ? " en " + mLabel(h.fecha.slice(0, 7)) : ""}` : h.tipo === "recibos" ? `Aportas ${eur(h.aporte)} al mes` : "Sin objetivo"}</div>
      ${rec.length ? `<h3 class="small">Recibos de los próximos 12 meses</h3>${rec.map((r, i) => `<div class="rline"><span>${esc(r.n)}<small class="${r.falta ? "neg" : "muted"}">${mLabel(r.k)}${r.falta ? ` · faltarían ${eur(r.falta)}` : ""}</small></span><b class="num">${eur(r.v)}</b>${r.k <= P.mesMas(k, 1) ? `<button class="link" type="button" data-r="${i}">Pagar</button>` : ""}</div>`).join("")}` : ""}
      <h3 class="small" style="margin-top:14px">Añadir o sacar dinero</h3><div class="field"><label for="hV">Importe</label><input id="hV" placeholder="0,00"></div><div class="field"><label for="hN">Motivo</label><input id="hN" maxlength="200"></div>
      <div class="btn-row"><button class="btn secondary" id="mas" type="button">Añadir</button><button class="btn secondary" id="men" type="button">Sacar</button></div>
      <button class="btn secondary" id="ed" type="button" style="margin-top:10px">Editar la hucha</button>
      ${hist.length ? `<h3 class="small" style="margin-top:16px">Historial</h3>${hist.slice(0, 40).map(m => `<div class="rline"><span>${esc(m.nota || T[m.tipo])}<small class="muted">${dLabel(m.fecha)} ${m.fecha.slice(0, 4)}</small></span><b class="num">${eur(+m.importe)}</b><button class="icon-btn" type="button" data-d="${m.id}" aria-label="Borrar apunte de ${eur(+m.importe)}">✕</button></div>`).join("")}` : ""}`);
    const mov = (btn, s) => busy(btn, async () => {
      const x = P.calc($("#hV").value); if (!(x > 0)) throw new Error("Escribe un importe mayor que cero.");
      if (s < 0 && x > h.saldo + 0.005) throw new Error(`En esta hucha solo hay ${eur(h.saldo)}.`);
      await N.insert("hucha_movs", [{ hucha_id: id, fecha: today(), mes: k + "-01", tipo: s > 0 ? "extra" : "retirada", importe: s * x, nota: $("#hN").value.trim() }]); await saved();
    });
    $("#mas").onclick = () => mov($("#mas"), 1); $("#men").onclick = () => mov($("#men"), -1); $("#ed").onclick = () => editHucha(id);
    $$("#sheetBody [data-r]").forEach(b => b.onclick = () => busy(b, async () => {
      const r = rec[b.dataset.r], x = r2(Math.min(r.v, Math.max(0, h.saldo))); if (!x) throw new Error("La hucha está vacía.");
      const c = catByName(r.cat);
      await N.insert("hucha_movs", [{ hucha_id: id, fecha: today(), mes: r.k + "-01", tipo: "retirada", importe: -x, categoria_id: c ? c.id : null, nota: r.n }]);
      await saved(`Pasa ${eur(x)} a Openbank para pagar el recibo.`);
    }));
    // Borrar pide un segundo toque
    $$("#sheetBody [data-d]").forEach(b => b.onclick = () => { if (!b.dataset.ok) { b.dataset.ok = 1; b.classList.add("neg"); return toast("Pulsa otra vez para borrar este apunte."); } busy(b, async () => { await N.remove("hucha_movs", [b.dataset.d]); await saved("Apunte borrado"); }); });
  }

  function editHucha(id) {
    const h = id ? conSaldo().find(x => x.id === id) : { nombre: "", icono: "🐷", tipo: "meta", objetivo: 0, fecha: null, aporte: 0, resto: false, desglose: [], estado: "activa" };
    const L = h.desglose.map(d => ({ n: d.n, e: inp(d.v), mes: +d.mes, cat: d.cat || "" })), gastos = S.cats.filter(c => GASTO.includes(c.grupo));
    openSheet(id ? "Editar hucha" : "Nueva hucha", `<div class="hname"><div class="field"><label for="hI">Icono</label><input id="hI" maxlength="8" value="${esc(h.icono)}"></div><div class="field"><label for="hNo">Nombre</label><input id="hNo" maxlength="60" value="${esc(h.nombre)}"></div></div>
      <div class="field"><label for="hT">Tipo</label><select id="hT"><option value="meta">Ahorrar para algo</option><option value="recibos" ${h.tipo === "recibos" ? "selected" : ""}>Recibos que no llegan cada mes</option></select></div>
      <div id="tMeta"><div class="field"><label for="hO">Objetivo (0 si no tiene)</label><input id="hO" value="${inp(h.objetivo)}"></div><div class="field"><label for="hF">Para cuándo (opcional)</label><input id="hF" type="month" value="${h.fecha ? h.fecha.slice(0, 7) : ""}"></div>
        <label class="radio"><input type="checkbox" id="hR" ${h.resto ? "checked" : ""}><span>Se lleva lo que quede del ahorro después de las demás</span></label><div class="alert" id="rAviso" hidden><span class="i">!</span><div>Solo puede hacerlo una hucha. «${esc((S.huchas.find(x => x.resto && x.id !== id) || {}).nombre)}» dejará de recibirlo y se quedará sin aportación.</div></div></div>
      <div id="tRec"><div id="lines"></div><button class="link" id="add" type="button">+ Añadir recibo</button><p class="xsmall muted" id="year"></p></div>
      <div class="field" id="fA"><label for="hA">Aportación al mes</label><input id="hA" value="${inp(h.aporte)}"></div>
      <div class="field"><label for="hE">Estado</label><select id="hE">${[["activa", "Activa"], ["pausada", "En pausa, sin aportaciones"], ["archivada", "Archivada"]].map(([a, b]) => `<option value="${a}" ${a === h.estado ? "selected" : ""}>${b}</option>`).join("")}</select></div>
      <button class="btn" id="save" type="button">Guardar</button>`);
    const otraResto = S.huchas.find(x => x.resto && x.id !== id && x.estado !== "archivada");
    const show = () => { $("#rAviso").hidden = !(otraResto && $("#hR").checked); const r = $("#hT").value === "recibos"; $("#tMeta").hidden = r; $("#tRec").hidden = !r; $("#fA").hidden = !r && $("#hR").checked; };
    const year = () => { const t = L.reduce((a, l) => a + (P.calc(l.e) || 0), 0); $("#year").textContent = `Suman ${eur(t)} al año: ${eur(Math.ceil(t / 12 * 100 - 1e-6) / 100)} al mes.`; };
    const draw = () => {
      $("#lines").innerHTML = L.map((l, i) => `<div class="bline"><input placeholder="Recibo" maxlength="60" aria-label="Recibo ${i + 1}" value="${esc(l.n)}"><input placeholder="0,00" aria-label="Importe ${i + 1}" value="${esc(l.e)}"><button class="icon-btn" type="button" aria-label="Quitar recibo ${i + 1}">✕</button>
        <span class="two"><select aria-label="Mes ${i + 1}">${MES.map((m, j) => `<option value="${j + 1}" ${j + 1 === l.mes ? "selected" : ""}>${m}</option>`).join("")}</select><select aria-label="Categoría ${i + 1}">${gastos.map(c => `<option ${c.nombre === l.cat ? "selected" : ""}>${esc(c.nombre)}</option>`).join("")}</select></span></div>`).join("");
      $$("#lines .bline").forEach((d, i) => { const [n, e] = $$("input", d), [m, c] = $$("select", d); n.oninput = () => L[i].n = n.value; e.oninput = () => { L[i].e = e.value; year(); }; m.onchange = () => L[i].mes = +m.value; c.onchange = () => L[i].cat = c.value; $("button", d).onclick = () => { L.splice(i, 1); draw(); }; });
      year();
    };
    draw(); show(); $("#hT").onchange = show; $("#hR").onchange = show;
    $("#add").onclick = () => { L.push({ n: "", e: "", mes: 1, cat: gastos[0].nombre }); draw(); };
    $("#save").onclick = () => busy($("#save"), async () => {
      const tipo = $("#hT").value, rec = tipo === "recibos", resto = !rec && $("#hR").checked, nombre = $("#hNo").value.trim(), aporte = resto ? 0 : P.calc($("#hA").value || "0"), objetivo = rec ? 0 : P.calc($("#hO").value || "0");
      if (!nombre) throw new Error("Ponle un nombre.");
      if (S.huchas.some(x => x.id !== id && x.nombre === nombre)) throw new Error("Ya hay una hucha con ese nombre.");
      if (!(aporte >= 0 && objetivo >= 0)) throw new Error("Revisa los importes.");
      const desglose = rec ? L.map(l => ({ n: l.n.trim(), v: P.calc(l.e), mes: l.mes, cat: l.cat })) : [];
      if (desglose.some(d => !d.n || !(d.v > 0))) throw new Error("Cada recibo necesita un nombre y un importe.");
      const row = { nombre, icono: $("#hI").value.trim() || "🐷", tipo, objetivo, fecha: !rec && $("#hF").value ? $("#hF").value + "-01" : null, aporte, resto, desglose, estado: $("#hE").value };
      const otra = resto && S.huchas.filter(x => x.resto && x.id !== id).map(x => x.id);
      if (otra && otra.length) await N.update("huchas", otra, { resto: false });
      id ? await N.update("huchas", [id], row) : await N.insert("huchas", [Object.assign(row, { orden: 10 * (S.huchas.length + 1) })]);
      await saved();
    });
  }

  // ── Cierre de mes ─────────────────────────────────────────
  // Lo que sobra es lo que ha crecido el saldo de Openbank en el mes, con los traspasos a huchas ya restados.
  // Edenred no cuenta: ese dinero no se puede pasar a otra cuenta.
  function cierrePendiente() {
    const k = P.mesMas(mesActual(), -1), hechos = S.ajustes.cierres || {};
    if (S.sinHuchas || !S.huchas.length || k in hechos || !plan(k).de) return null;
    const mov = S.movs.filter(m => m.mes === k && m.banco === BANCO), suma = f => r2(mov.filter(f).reduce((a, m) => a + m.importe, 0));
    // El sobrante del mes anterior se traspasa ya en este mes: no es un gasto suyo
    const antes = hechos[P.mesMas(k, -1)] || 0, interno = m => m.categoria === "Interno";
    const aportes = r2(S.hmovs.filter(m => m.tipo === "aporte" && m.mes.slice(0, 7) === k).reduce((a, m) => a + +m.importe, 0)), pasado = r2(-suma(interno) - antes);
    return { k, neto: suma(m => !interno(m)), pasado, aportes, sobra: r2(suma(() => true) + antes) };
  }
  function destino() {
    const act = conSaldo().filter(h => h.estado === "activa" && h.tipo === "meta"), c = S.ajustes.cierre || {}, resto = act.find(h => h.resto);
    // Si no se ha elegido, una hucha sin aportación propia, hasta un tercio de su objetivo (4 de 12 meses, en un colchón)
    const a = act.find(h => h.id === c.hucha) || act.find(h => !h.resto && !h.aporte && h.saldo < h.objetivo) || resto;
    return { act, a, b: resto && a !== resto ? resto : null, hasta: a ? (a.id === c.hucha ? c.hasta : r2(a.objetivo / 3)) : 0 };
  }
  const destinoTxt = ({ a, b, hasta }) => !a ? "Elige una hucha" : `${a.nombre}${b ? ` hasta ${eur(hasta)}, después ${b.nombre}` : ""}`;
  function tarjetaCierre(v, donde) {
    const c = cierrePendiente(); if (!c) return;
    v.insertAdjacentHTML(donde, `<div class="card"><h3>Cierre de ${mLabel(c.k)}</h3><p class="small muted">${c.sobra > 0 ? `Te han sobrado ${eur(c.sobra)} en ${BANCO}.` : `${BANCO} ha terminado el mes con ${eur(-c.sobra)} menos.`}</p><button class="btn" type="button" id="cie">Cerrar el mes</button></div>`);
    $("#cie").onclick = () => cerrarMes(c);
  }
  function cerrarMes(c) {
    const D = destino(), [x, y] = P.cierre(c.sobra, D.a ? D.a.saldo : 0, D.b ? D.hasta : Infinity), L = [[D.a, x], [D.b, y]].filter(([h]) => h && c.sobra > 0);
    const falta = r2(c.aportes - c.pasado);
    openSheet(`Cierre de ${mLabel(c.k)}`, `<div class="counter-lines"><div><span>Ingresos menos gastos en ${BANCO}</span><b class="num">${eur(c.neto)}</b></div><div><span>Pasado a otras cuentas tuyas</span><b class="num">${eur(-c.pasado)}</b></div><div><span>${c.sobra >= 0 ? "Te ha sobrado" : "Te ha faltado"}</span><b class="num">${eur(Math.abs(c.sobra))}</b></div></div>
      ${falta > 0.005 ? `<div class="alert" style="margin-top:12px"><span class="i">!</span><div>Apuntaste ${eur(c.aportes)} en tus huchas, pero en ${BANCO} solo veo ${eur(Math.max(0, c.pasado))} traspasados. Parte de lo que sobra puede ser ese dinero.</div></div>` : ""}
      ${L.length ? `<p class="small muted" style="margin-top:14px">Pásalo a tu cuenta de ahorro. Puedes cambiar las cantidades.</p>${L.map(([h, n], i) => `<div class="aline"><label for="c${i}">${esc(h.icono)} ${esc(h.nombre)}</label><input id="c${i}" value="${inp(n)}"></div>`).join("")}` : '<p class="small muted" style="margin-top:14px">Este mes no hay nada que repartir.</p>'}
      <button class="btn" id="save" type="button">${L.length ? "Ya lo he pasado" : "Cerrar el mes"}</button>${L.length ? '<button class="btn secondary" style="margin-top:10px" id="nada" type="button">Dejarlo en la cuenta</button>' : ""}`);
    const fin = async (vals) => {
      if (vals.some(n => !(n >= 0))) throw new Error("Revisa los importes.");
      const t = r2(vals.reduce((a, b) => a + b, 0));
      // Primero se marca el mes como cerrado, para que repetirlo no apunte el dinero dos veces
      await N.upsert("ajustes", { datos: Object.assign({}, S.ajustes, { cierres: Object.assign({}, S.ajustes.cierres, { [c.k]: t }) }) }, "user_id");
      await nonZero("hucha_movs", L.map(([h], i) => ({ hucha_id: h.id, fecha: today(), mes: mesActual() + "-01", tipo: "extra", importe: vals[i] || 0, nota: `Sobrante de ${mLabel(c.k)}` })));
      await saved(`${mLabel(c.k)}, cerrado`);
    };
    $("#save").onclick = () => busy($("#save"), () => fin(L.map((_, i) => P.calc($("#c" + i).value || "0"))));
    if ($("#nada")) $("#nada").onclick = () => busy($("#nada"), () => fin([]));
  }
  function editDestino() {
    const D = destino();
    openSheet("Lo que sobre cada mes", `<p class="small muted">Al cobrar, la app te propondrá pasar lo que haya sobrado en ${BANCO} a esta hucha.</p><div class="field"><label for="dH">Hucha</label><select id="dH">${D.act.map(h => `<option value="${h.id}" ${h === D.a ? "selected" : ""}>${esc(h.nombre)}</option>`).join("")}</select></div>
      <div class="field"><label for="dT">Hasta tener</label><input id="dT" value="${inp(D.hasta)}"></div><p class="xsmall muted">Cuando llegue a esa cantidad, irá a la hucha que se lleva lo que queda del ahorro.</p><button class="btn" id="save" type="button">Guardar</button>`);
    $("#save").onclick = () => busy($("#save"), async () => {
      const hasta = P.calc($("#dT").value); if (!(hasta >= 0)) throw new Error("Escribe una cantidad, por ejemplo 2000.");
      await N.upsert("ajustes", { datos: Object.assign({}, S.ajustes, { cierre: { hucha: $("#dH").value, hasta } }) }, "user_id"); await saved();
    });
  }

  async function importHuchas(j) {
    if (S.sinHuchas) throw new Error("Falta ejecutar el archivo 005_huchas.sql en Supabase.");
    // Las que ya existen se dejan como están
    const L = (j.lista || []).filter(h => !S.huchas.some(x => x.nombre === h.nombre));
    const rows = L.map((h, i) => ({ nombre: h.nombre, icono: h.icono || "🐷", tipo: h.tipo || "meta", objetivo: h.objetivo || 0, fecha: h.fecha ? h.fecha + "-01" : null, aporte: h.aporte || 0, resto: !!h.resto, desglose: h.desglose || [], orden: 10 * (S.huchas.length + i + 1) }));
    if (rows.length) {
      const ins = await N.insert("huchas", rows);
      await nonZero("hucha_movs", L.map(h => ({ hucha_id: ins.find(x => x.nombre === h.nombre).id, fecha: today(), mes: mesActual() + "-01", tipo: "inicial", importe: h.saldo || 0, nota: "" })));
      S.ajustes = Object.assign({}, S.ajustes, j.saldoReal ? { saldoHuchas: { v: j.saldoReal, f: today() } } : {}, j.subida != null ? { ahorro: Object.assign(metas(), { subida: j.subida }) } : {});
      await N.upsert("ajustes", { datos: S.ajustes }, "user_id");
    }
    return rows.length ? `${rows.length} huchas creadas, con ${eur(L.reduce((a, h) => a + (h.saldo || 0), 0))}.` : "esas huchas ya existían; no se ha cambiado nada.";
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
    // Para el efectivo, los conceptos del presupuesto que se pagan cada mes
    const sug = m.op === "cajero" ? Object.entries(plan(m.mes).by).flatMap(([catId, b]) => b.partes.filter(p => p.n && !p.anual && p.v > 0).map(p => ({ catId, n: p.n, v: p.v }))) : [];
    const same = S.movs.filter(x => x !== m && x.op === m.op && B.plain(x.quien) === B.plain(m.quien) && !x.corregido);
    openSheet("Editar movimiento", `<div class="orig"><b class="num">${eur(m.importe)}</b>${dLabel(m.fechaCompra || m.fecha)} · ${esc(m.banco)}<br>${esc(m.concepto)}</div>
      <div class="field"><label for="eP">Concepto</label><input id="eP" maxlength="200" value="${esc(m.propio)}" placeholder="${esc(m.quien)}"></div>
      <div class="field"><label for="eC">Categoría</label><select id="eC">${opts(m.catId)}</select></div>
      <fieldset id="scope" style="border:0;padding:0;margin:0 0 14px" hidden><legend class="small muted">¿A qué movimientos se aplica?</legend>
        <label class="radio"><input type="radio" name="sc" value="uno" checked><span>Solo a este</span></label>
        <label class="radio"><input type="radio" name="sc" value="prox"><span>A este y a los próximos de «${esc(m.quien)}»</span></label>
        ${same.length ? `<label class="radio"><input type="radio" name="sc" value="todos"><span>A este, a los próximos y ${same.length === 1 ? "al otro que ya hay" : `a los ${same.length} que ya hay`}</span></label>` : ""}</fieldset>
      <div class="card-head"><h3 class="small">Repartir entre categorías</h3><button class="link" id="add" type="button">+ Añadir parte</button></div>
      ${sug.length ? `<p class="xsmall muted">Toca lo que pagaste con este dinero:</p><div class="dchips" id="sug">${sug.map((s, i) => `<button class="dchip" type="button" data-i="${i}">${esc(s.n)} ${eur(s.v)}</button>`).join("")}</div>` : ""}
      <div id="parts"></div><p class="xsmall muted" id="rest"></p>
      <button class="btn" id="save" type="button">Guardar</button>`);
    const sign = m.importe < 0 ? -1 : 1, D = m.partes.map(p => ({ catId: p.catId, nota: p.nota, v: String(r2(p.importe * sign)).replace(".", ",") }));
    const val = p => P.calc(p.v);
    const rest = () => { $("#rest").textContent = D.length ? `Quedan ${eur(Math.abs(m.importe) - D.reduce((a, p) => a + (val(p) || 0), 0))} en ${cat($("#eC").value).nombre}.` : ""; };
    const draw = () => {
      $("#parts").innerHTML = D.map((p, i) => `<div class="split"><select aria-label="Categoría de la parte ${i + 1}">${opts(p.catId)}</select><input inputmode="decimal" placeholder="0,00" aria-label="Importe de la parte ${i + 1}" value="${esc(p.v)}"><button class="icon-btn" type="button" aria-label="Quitar parte ${i + 1}">✕</button></div>`).join("");
      $$("#parts .split").forEach((d, i) => { $("select", d).onchange = e => { D[i].catId = e.target.value; D[i].nota = ""; }; $("input", d).oninput = e => { D[i].v = e.target.value; rest(); }; $("button", d).onclick = () => { D.splice(i, 1); draw(); }; });
      rest();
    };
    draw();
    $$("#sug .dchip").forEach(b => b.onclick = () => {
      const x = sug[b.dataset.i], left = r2(Math.abs(m.importe) - D.reduce((a, p) => a + (val(p) || 0), 0));
      if (left <= 0) return toast("Ya has repartido todo el dinero.");
      D.push({ catId: x.catId, nota: x.n, v: inp(Math.min(x.v, left)) }); draw();
    });
    $("#add").onclick = () => { D.push({ catId: (catByName("Otros") || S.cats[0]).id, v: "" }); draw(); };
    const scope = () => { $("#scope").hidden = $("#eC").value === m.catId && m.confianza !== "revisar"; };
    $("#eC").onchange = () => { scope(); rest(); }; scope();
    $("#save").onclick = () => busy($("#save"), async () => {
      const c = $("#eC").value, sc = $("#scope").hidden ? "uno" : $("input[name=sc]:checked").value;
      const parts = D.map(p => ({ catId: p.catId, nota: p.nota || "", v: r2(val(p)) }));
      if (parts.some(p => !(p.v > 0))) throw new Error("Pon un importe mayor que cero en cada parte.");
      if (r2(parts.reduce((a, p) => a + p.v, 0)) > r2(Math.abs(m.importe))) throw new Error("Las partes suman más que el movimiento.");
      const propio = $("#eP").value.trim(), moved = c !== m.catId;
      await N.update("movimientos", [m.rid], Object.assign({ concepto_propio: propio, categoria_id: c, confianza: "alta", corregido: true }, moved ? { subcategoria: "" } : {}));
      if (JSON.stringify(parts.map(p => [p.catId, p.v])) !== JSON.stringify(m.partes.map(p => [p.catId, r2(p.importe * sign)]))) {
        const old = m.partes.map(p => p.id);
        if (parts.length) await N.insert("repartos", parts.map(p => ({ movimiento_id: m.rid, categoria_id: p.catId, importe: p.v * sign, nota: p.nota })));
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
    v.innerHTML = `<div class="card"><h3>Importar extractos</h3><label class="drop"><input type="file" id="files" multiple accept=".xlsx,.json"><b>Elegir archivos</b><br><span class="small muted">Openbank, MyInvestor y Edenred (.xlsx), o tus reglas, presupuesto y huchas (.json). Puedes elegir varios a la vez.</span></label>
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
    $("#out2").onclick = async () => { await N.logout(); Object.assign(S, { movs: [], presu: [], huchas: [], hmovs: [], reglas: [], cats: [], cuentas: [] }); login(); };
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

  const sort = (m, titular, fixes) => B.assign(m, { reglas: S.reglas, cats: S.cats, titular, fixes });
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
        if (/\.json$/i.test(f.name)) { const j = JSON.parse(await f.text()); Object.assign(fixes, j.fixes || {});
          if (j.presupuesto) msgs.push({ t: `${f.name}: ${await importBudget(j.presupuesto)}` });
          if (j.huchas) msgs.push({ t: `${f.name}: ${await importHuchas(j.huchas)}` });
          if (j.rules) msgs.push({ t: `${f.name}: ${await importRules(j.rules)} reglas nuevas.` }); }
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
    // «aplicar» también cambia lo que ya estaba guardado, salvo lo corregido a mano
    for (const r of rows.filter(r => list.some(x => x.aplicar && x.quien === r.patron))) {
      const re = new RegExp(r.patron, "i"), ids = S.movs.filter(m => !m.corregido && (!r.operacion || r.operacion === m.op) && Math.abs(m.importe) >= (r.importe_min || 0) && re.test(B.plain(m.quien))).map(m => m.rid);
      if (ids.length) await N.update("movimientos", ids, { categoria_id: r.categoria_id, subcategoria: r.subcategoria, confianza: "alta" });
    }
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
    const was = !$("#sheet").hidden; if (!was) back = document.activeElement; // una ventana puede abrir otra
    $("#sheetTitle").textContent = t; $("#sheetBody").innerHTML = html; $("#sheet").hidden = false;
    document.body.classList.add("sheet-open"); if (!was) history.pushState({ sheet: 1 }, ""); $("#sheet .icon-btn").focus();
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
