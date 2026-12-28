/* Mis Finanzas 2 — interfaz conectada a la base de datos */
(function () {
  const B = window.Banco, N = window.Nube, P = window.Presupuesto, A = window.Analisis;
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
  const fromRow = r => ({ rid: r.id, id: r.clave_origen, banco: (S.cuentas.find(c => c.id === r.cuenta_id) || {}).banco, fecha: r.fecha, fechaCompra: r.fecha_compra, concepto: r.concepto, propio: r.concepto_propio, quien: r.quien, nota: r.nota, op: r.operacion, importe: +r.importe, saldo: r.saldo, catId: r.categoria_id, categoria: (cat(r.categoria_id) || {}).nombre || "Otros", sub: r.subcategoria, confianza: r.confianza, corregido: r.corregido, pareja: r.pareja_clave, ref: r.ref_banco, origen: r.origen, de: r.reembolso_de, partes: [] });
  const toRow = m => B.toRow(m, S.cuentas, S.cats);

  async function loadAll() {
    S.cats = await N.all("categorias", "orden");
    if (!S.cats.length) { await N.rpc("crear_datos_iniciales"); S.cats = await N.all("categorias", "orden"); }
    const [cu, mo, re, rp, aj, pr, cx, hu, hm] = await Promise.all([N.all("cuentas", "nombre"), N.all("movimientos", "fecha.desc,id"), N.all("reglas", "orden,id"), N.all("repartos", "id"), N.all("ajustes", "user_id"), N.all("presupuestos", "mes,id"), N.all("conexiones", "banco", "banco,estado,valida_hasta,ultima_sync").catch(() => []),
      N.all("huchas", "orden,nombre").catch(() => null), N.all("hucha_movs", "fecha,id").catch(() => null)]);
    S.sinHuchas = !hu || !hm; S.huchas = hu || []; S.hmovs = hm || [];
    S.cuentas = cu; S.conex = cx.filter(c => c.estado === "activa"); S.reglas = re; S.presu = pr; S.ajustes = (aj[0] || {}).datos || {};
    if (mo.length && !("corregido" in mo[0])) throw new Error("Falta ejecutar el archivo 002_editar.sql en Supabase.");
    S.sinDevol = !!mo.length && !("reembolso_de" in mo[0]);
    S.movs = mo.map(fromRow);
    const by = new Map(S.movs.map(m => [m.rid, m]));
    rp.forEach(p => { const m = by.get(p.movimiento_id); if (m) m.partes.push({ id: p.id, catId: p.categoria_id, importe: +p.importe, nota: p.nota }); });
    index();
  }
  function index() {
    S.per = B.periods(S.movs, today());
    S.movs.forEach(m => m.mes = m.cuenta = B.periodOf(m, S.per));
    // Una devolución unida resta de su gasto: cuenta en la categoría y el mes de ese gasto
    const by = new Map(S.movs.map(m => [m.rid, m]));
    S.movs.forEach(m => { m.gasto = m.de && by.get(m.de) || null; m.devuelto = 0; });
    S.movs.forEach(m => { if (m.gasto) { m.cuenta = m.gasto.mes; m.gasto.devuelto = r2(m.gasto.devuelto + m.importe); } });
    S.meses = Array.from(new Set(S.per.nomina.concat(S.per.edenred).map(p => p.mes))).sort();
    if (!S.meses.includes(S.mes) && !(S.view === "presupuesto" && mesesPresu().includes(S.mes))) S.mes = S.per.nomina[S.per.nomina.length - 1].mes;
  }
  // Un movimiento repartido cuenta en varias categorías; lo no repartido queda en la suya
  function lines(m) {
    if (m.gasto) return [{ catId: m.gasto.catId, importe: m.importe }];
    if (!m.partes.length) return [{ catId: m.catId, importe: m.importe }];
    const rest = r2(m.importe - m.partes.reduce((a, p) => a + p.importe, 0));
    return m.partes.concat(rest ? [{ catId: m.catId, importe: rest }] : []);
  }
  function totals(k) {
    const t = {};
    S.movs.filter(m => m.cuenta === k).forEach(m => lines(m).forEach(l => t[l.catId] = (t[l.catId] || 0) + l.importe));
    const sum = f => S.cats.filter(f).reduce((a, c) => a + (t[c.id] || 0), 0);
    return { t, ing: sum(c => c.grupo === "Ingresos"), gas: sum(c => GASTO.includes(c.grupo)), dev: sum(c => c.nombre === "Reembolso") };
  }

  // ── Pantallas ─────────────────────────────────────────────
  function go(view) { S.view = view; if (view !== "presupuesto" && !S.meses.includes(S.mes)) S.mes = mesActual(); render(); window.scrollTo(0, 0); }
  function render() {
    const v = $("#main");
    $("#tabs").hidden = false;
    $$("#tabs .tab").forEach(b => { const on = b.dataset.view === (S.view === "analisis" ? "resumen" : S.view); b.classList.toggle("active", on); on ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current"); });
    $("#title").textContent = { resumen: "Resumen", analisis: "Análisis", presupuesto: "Presupuesto", huchas: "Huchas", movimientos: "Movimientos", datos: "Importar" }[S.view];
    v.innerHTML = '<div class="view"></div>';
    ({ resumen, analisis, presupuesto, huchas, movimientos, datos })[S.view](v.firstChild);
  }

  function login(msg) {
    $("#tabs").hidden = true; $("#title").textContent = "Mis Finanzas"; inicio();
    $("#main").innerHTML = `<div class="view"><div class="login-hero"><img class="logo" src="icons/icon-192.png" alt=""><h2>Entra en tu cuenta</h2><p class="muted">Usa el correo y la contraseña del usuario que creaste en Supabase.</p></div>
      <form class="card" id="lf"><div class="field"><label for="em">Correo</label><input id="em" type="email" autocomplete="username" required></div>
      <div class="field"><label for="pw">Contraseña</label><input id="pw" type="password" autocomplete="current-password" required></div>
      ${msg ? `<div class="alert err" style="margin-bottom:12px"><span class="i">!</span><div>${esc(msg)}</div></div>` : ""}
      <button class="btn">Entrar</button></form></div>`;
    $("#lf").onsubmit = e => { e.preventDefault(); busy($("#lf .btn"), async () => { await N.login($("#em").value.trim(), $("#pw").value); $("#toast").hidden = true; await start(); }); };
  }

  function monthSwitch() {
    // El presupuesto también se puede preparar para los meses que quedan de año
    const L = S.view === "presupuesto" ? mesesPresu() : S.meses, i = L.indexOf(S.mes), futuro = !S.meses.includes(S.mes), d = document.createElement("div"); d.className = "month-switch";
    const st = c => (S.per[c].find(p => p.mes === S.mes) || {}).desde, a = st("nomina"), e = S.movs.some(m => m.banco === "Edenred") && st("edenred");
    d.innerHTML = `<button type="button" aria-label="Mes anterior" ${i <= 0 ? "disabled" : ""}>‹</button><div class="m">${mLabel(S.mes)}<small>${a ? "Openbank desde el " + dLabel(a) : futuro ? "Todavía no ha empezado" : "Aún sin nómina"}${e ? " · Edenred desde el " + dLabel(e) : ""}</small></div><button type="button" aria-label="Mes siguiente" ${i >= L.length - 1 ? "disabled" : ""}>›</button>`;
    const [p, n] = $$("button", d);
    p.onclick = () => { S.mes = L[i - 1]; render(); }; n.onclick = () => { S.mes = L[i + 1]; render(); };
    return d;
  }

  function resumen(v) {
    if (!S.movs.length) { v.innerHTML = `<div class="card empty"><p>Todavía no hay movimientos.</p><button class="btn" type="button">Importar extractos</button></div>`; $(".btn", v).onclick = () => go("datos"); return; }
    tarjetaCierre(v, "beforeend");
    v.insertAdjacentHTML("beforeend", '<button class="btn" type="button" id="nuevo">Añadir a mano</button>');
    const nAv = avisos().length;
    v.insertAdjacentHTML("beforeend", `<button class="counter-pill" id="ana" type="button"><span>Análisis, avisos y simulador</span><b>${nAv ? (nAv === 1 ? "1 aviso" : nAv + " avisos") : ""} ›</b></button>`);
    $("#ana").onclick = () => enter("analisis");
    v.appendChild(monthSwitch());
    const T = totals(S.mes), prev = S.meses.slice(0, S.meses.indexOf(S.mes)).slice(-3).map(totals), neto = T.ing + T.gas + T.dev;
    const rev = S.movs.filter(m => m.confianza === "revisar").length, act = S.mes === mesActual(), sal = act && cuadre(BANCO), ede = act && cuadre("Edenred"), nm = mLabel(S.mes).replace(/ .*/, "").toLowerCase();
    const spend = S.cats.filter(c => GASTO.includes(c.grupo)).map(c => ({ c, v: -(T.t[c.id] || 0), avg: prev.length ? -prev.reduce((a, p) => a + (p.t[c.id] || 0), 0) / prev.length : null })).filter(x => Math.abs(x.v) >= 0.005 || (x.avg || 0) >= 1).sort((a, b) => b.v - a.v);
    const max = Math.max(1, ...spend.map(x => Math.max(x.v, x.avg || 0)));
    v.insertAdjacentHTML("beforeend", `<div class="card hero" id="saldo">${sal ? `<div class="label">Saldo en ${BANCO}</div><div class="big num">${eur(sal.saldo)}</div><div class="small">Según tu banco, a ${dLabel(sal.fecha)}</div>${ede ? `<div class="hero-row" style="margin-top:14px"><div><span>Saldo en Edenred, a ${dLabel(ede.fecha)}</span><b class="num">${eur(ede.saldo)}</b></div></div>` : ""}</div>${tablaCuadre([sal, ede])}`
        : `<div class="label">${act ? "Ingresos menos gastos" : neto < 0 ? "Gastaste más de lo que ingresaste" : "Te sobró de lo que ingresaste"}</div><div class="big num">${eur(act ? neto : Math.abs(neto))}</div>
      <div class="hero-row"><div><span>Ingresos de ${nm}</span><b class="num">${eur(T.ing)}</b></div><div><span>Gastos de ${nm}</span><b class="num">${eur(-T.gas)}</b></div></div>
      ${T.dev ? `<div class="small" style="margin-top:8px">Te han devuelto ${eur(T.dev)}</div>` : ""}</div>`}
      ${rev ? `<button class="counter-pill" id="rev" type="button"><span>Movimientos por revisar</span><b>${rev} ›</b></button>` : ""}
      <div class="card"><div class="card-head"><h3>En qué se ha ido</h3>${prev.length ? '<span class="xsmall muted">media de los meses anteriores</span>' : ""}</div>${spend.map(x => `<button class="catbar" type="button" data-c="${x.c.id}"><div class="brow-top"><span class="name">${ICON[x.c.nombre] || "•"} ${esc(x.c.nombre)}</span><span class="vals num"><b>${eur(x.v)}</b>${x.avg != null ? ` · ${eur(x.avg)}` : ""}</span></div><div class="prog"><div style="width:${Math.max(0, x.v / max * 100)}%"></div></div></button>`).join("") || '<div class="empty">Sin gastos este mes.</div>'}</div>
      <p class="xsmall muted">Los traspasos entre tus cuentas no cuentan como ingreso ni como gasto.</p>`);
    const nd = S.movs.filter(sinUnir).length;
    if (nd) { $(".hero", v).insertAdjacentHTML("afterend", `<button class="counter-pill" id="dev" type="button"><span>Devoluciones sin unir a su gasto</span><b>${nd} ›</b></button>`); $("#dev").onclick = () => { enter("movimientos", { f: { dev: true } }); }; }
    $("#nuevo").onclick = () => nuevoMov();
    // Se recuerda en este dispositivo si lo has dejado abierto o cerrado
    if ($("#cuadre")) $("#cuadre").ontoggle = e => guardaLocal({ cuadre: e.target.open });
    if (rev) $("#rev").onclick = () => { enter("movimientos", { f: { rev: true } }); };
    $$(".catbar", v).forEach(b => b.onclick = () => { enter("movimientos", { f: { cat: b.dataset.c } }); });
  }

  // ── Presupuesto ───────────────────────────────────────────
  const metas = () => Object.assign({ objetivo: 0, minimo: 0 }, S.ajustes.ahorro);
  const inp = v => String(r2(v)).replace(".", ",");
  function plan(k) {
    const { de, filas } = P.vigente(S.presu, k), by = {};
    filas.forEach(f => by[f.categoria_id] = { importe: +f.importe, nota: f.nota, partes: f.desglose || [] });
    return { de, by };
  }
  // Los meses con movimientos y los que faltan hasta diciembre (en el último trimestre, hasta el del año siguiente)
  function mesesPresu() {
    const k = mesActual(), fin = (+k.slice(0, 4) + (+k.slice(5) > 9 ? 1 : 0)) + "-12", out = S.meses.slice();
    for (let q = P.mesMas(out[out.length - 1], 1); q <= fin; q = P.mesMas(q, 1)) out.push(q);
    return out;
  }
  // Sin nómina todavía, se cuenta con los ingresos del mes anterior
  function ingresosDe(k) {
    if (!S.meses.includes(k)) return { v: ingresosDe(mesActual()).v, previsto: true };
    const T = totals(k), i = S.meses.indexOf(k), nom = catByName("Nómina");
    return T.t[nom && nom.id] || i < 1 ? { v: T.ing } : { v: totals(S.meses[i - 1]).ing, previsto: true };
  }
  // Lo que queda por repartir entre partidas después de cobrar y apartar el ahorro. Negativo: se ha presupuestado de más
  function porPresupuestar(k) {
    const { de, by } = plan(k); if (!de || k < mesActual()) return null;
    const ing = ingresosDe(k), objetivo = objetivoDe(k), total = r2(S.cats.filter(c => GASTO.includes(c.grupo)).reduce((a, c) => a + ((by[c.id] || {}).importe || 0), 0));
    return { ing: ing.v, previsto: !!ing.previsto, objetivo, total, libre: r2(ing.v - objetivo - total) };
  }
  const libreTxt = n => n > 0.005 ? "Te queda por presupuestar" : n < -0.005 ? "Has presupuestado de más" : "Todo presupuestado";
  function libreCard(L) {
    if (!L) return "";
    const n = L.libre, on = Math.abs(n) > 0.005;
    return `<div class="card libre ${n < -0.005 ? "over" : ""}" id="libre"><div class="brow-top"><span class="name">${libreTxt(n)}</span><b class="num ${n < -0.005 ? "neg" : ""}">${on ? eur(Math.abs(n)) : "✓"}</b></div>
      <p class="xsmall muted">Ingresos${L.previsto ? " previstos" : ""} ${eur(L.ing)}, menos ${eur(L.objetivo)} de ahorro y ${eur(L.total)} de presupuesto.${n < -0.005 ? " Baja alguna partida para llegar a tu ahorro." : n > 0.005 ? " Si no lo repartes, irá a tu ahorro." : ""}</p></div>`;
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
    v.insertAdjacentHTML("beforeend", `<button class="counter-pill" id="anio" type="button"><span>Ver el año entero</span><b>${S.mes.slice(0, 4)} ›</b></button>`);
    $("#anio").onclick = () => anual(S.mes.slice(0, 4));
    const llegan = recibosDe(S.mes);
    if (llegan.length) v.insertAdjacentHTML("beforeend", `<p class="small recs">🧾 Este mes llega: ${esc(recTxt(llegan))}. Se paga con su hucha.</p>`);
    const T = totals(S.mes), M = Object.assign(metas(), { objetivo: objetivoDe(S.mes) }), ing = ingresosDe(S.mes), cats = S.cats.filter(c => GASTO.includes(c.grupo)), gasto = {}, pl = {}, cub = cubierto(S.mes);
    cats.forEach(c => { gasto[c.id] = r2(-(T.t[c.id] || 0) - (cub[c.id] || 0)); pl[c.id] = (by[c.id] || {}).importe || 0; });
    const E = P.estado({ ingresos: ing.v, devuelto: T.dev, gasto, plan: pl, objetivo: M.objetivo, minimo: Math.min(M.minimo, M.objetivo) });
    if (ahorroMes(S.mes) != null) M.minimo = Math.min(M.minimo, M.objetivo);
    const margen = M.objetivo - M.minimo, guardar = Object.values(by).flatMap(b => b.partes).filter(p => p.anual).reduce((a, p) => a + p.v, 0);
    const efe = catByName("Efectivo"), suelto = efe ? gasto[efe.id] - pl[efe.id] : 0;
    const msg = !M.objetivo ? "Toca para fijar cuánto quieres ahorrar."
      : E.nivel === "bien" ? `Vas bien para tu objetivo de ${eur(M.objetivo)}${ahorroMes(S.mes) != null ? ", solo para este mes" : ""}.`
      : E.nivel === "margen" ? `Has usado ${eur(E.usado)} de los ${eur(margen)} de margen. El mínimo es ${eur(M.minimo)}.`
      : `Estás ${eur(M.minimo - E.ahorro)} por debajo de tu mínimo de ${eur(M.minimo)}.`;
    const row = c => {
      const g = gasto[c.id], p = pl[c.id], left = r2(p - g);
      return `<button class="catbar" type="button" data-c="${c.id}"><div class="brow-top"><span class="name">${ICON[c.nombre] || "•"} ${esc(c.nombre)}</span><span class="vals num"><b>${eur(g)}</b> de ${eur(p)}</span></div>
        <div class="prog ${left < 0 ? "over" : p && g / p >= 0.85 ? "near" : ""}"><div style="width:${p ? Math.min(100, Math.max(0, g / p * 100)) : g > 0 ? 100 : 0}%"></div></div>
        <div class="bfoot"><span class="xsmall num ${left < 0 ? "neg" : "muted"}">${left < 0 ? "Te has pasado " + eur(-left) : "Quedan " + eur(left)}</span></div></button>`;
    };
    v.insertAdjacentHTML("beforeend", `<div class="card hero"><div class="label">Te queda para gastar</div><div class="big num">${eur(E.queda - guardar)}</div>
      <div class="hero-row"><div><span>Presupuesto</span><b class="num">${eur(E.total)}</b></div><div><span>Gastado${T.dev ? ", sin lo devuelto" : ""}</span><b class="num">${eur(E.gastado - T.dev)}</b></div></div></div>
      <button class="card meta" id="aho" type="button"><span class="brow-top"><span class="name">Ahorro si cumples el presupuesto</span><b class="num ${E.nivel === "bajo" ? "neg" : ""}">${eur(E.ahorro)}</b></span>
        <span class="prog ${E.nivel === "bajo" ? "over" : E.nivel === "margen" ? "near" : ""}"><span style="width:${M.objetivo ? Math.min(100, Math.max(0, E.ahorro / M.objetivo * 100)) : 0}%"></span></span><span class="xsmall muted">${msg}${ing.previsto ? " Calculado con los ingresos del último mes, hasta que cobres." : ""}</span></button>
      ${libreCard(porPresupuestar(S.mes))}
      ${suelto > 0.005 ? `<button class="counter-pill" id="efe" type="button"><span>Efectivo sin repartir</span><b>${eur(suelto)} ›</b></button>` : ""}
      ${GASTO.map(g => { const L = cats.filter(c => c.grupo === g && (pl[c.id] || Math.abs(gasto[c.id]) >= 0.005)); return L.length ? `<div class="card"><div class="card-head"><h3>${g}</h3><span class="xsmall muted num">${eur(L.reduce((a, c) => a + gasto[c.id], 0))} de ${eur(L.reduce((a, c) => a + pl[c.id], 0))}</span></div>${L.map(row).join("")}</div>` : ""; }).join("")}
      <button class="btn secondary" type="button" id="otra">Añadir otra categoría</button>
      <p class="xsmall muted">${guardar ? `De tu presupuesto, ${eur(guardar)} van a la hucha de recibos y ya no cuentan en lo que te queda. ` : ""}${Object.keys(cub).length ? "Lo que han pagado tus huchas no resta. " : ""}${de === S.mes ? "" : `Usa el presupuesto de ${mLabel(de)}. `}Al cambiar una partida eliges si vale solo para este mes o también para los siguientes.</p>`);
    $("#aho").onclick = editGoal;
    if ($("#efe")) $("#efe").onclick = () => { enter("movimientos", { f: { cat: efe.id } }); };
    $$(".catbar", v).forEach(b => b.onclick = () => editBudget(b.dataset.c));
    $("#otra").onclick = () => {
      const L = cats.filter(c => !$(`.catbar[data-c="${c.id}"]`, v));
      openSheet("Añadir categoría", L.map(c => `<button class="btn secondary" style="margin-bottom:8px" type="button" data-c="${c.id}">${ICON[c.nombre] || "•"} ${esc(c.nombre)}</button>`).join("") || '<p class="muted">Ya están todas.</p>');
      $$("#sheetBody [data-c]").forEach(b => b.onclick = () => editBudget(b.dataset.c));
    };
  }
  // Un mes concreto puede tener su propio ahorro, sin cambiar el del resto del año
  const ahorroMes = k => (S.ajustes.ahorroMes || {})[k];
  const objetivoDe = k => ahorroMes(k) != null ? ahorroMes(k) : P.ahorroDe(k, { ahorro: metas().objetivo, subida: metas().subida || 0, desde: mesActual() });
  // Recibos que tocan en un mes, según las huchas de recibos
  const recibosDe = k => S.huchas.filter(h => h.tipo === "recibos" && h.estado !== "archivada").flatMap(h => h.desglose.filter(d => +d.mes === +k.slice(5)));
  const recTxt = L => L.map(d => `${d.n}, ${eur(d.v)}`).join(" · ");
  function anual(y) {
    const act = mesActual(), pr = ingresosDe(act).v, cats = S.cats.filter(c => GASTO.includes(c.grupo));
    const R = mesesPresu().filter(k => k.startsWith(y)).map(k => {
      const { de, by } = plan(k), pas = k < act, T = totals(k), ing = S.meses.includes(k) ? ingresosDe(k).v : pr, tot = r2(cats.reduce((a, c) => a + ((by[c.id] || {}).importe || 0), 0));
      return { k, de, by, T, pas, rec: recibosDe(k), ing, tot, aho: pas ? null : objetivoDe(k), libre: pas ? r2(T.ing + T.gas + T.dev) : r2(ing - tot - objetivoDe(k)) };
    }), P12 = R.filter(m => m.de), sum = f => P12.reduce((a, m) => a + f(m), 0), corto = P12.filter(m => !m.pas && m.libre < -0.5);
    openSheet("Presupuesto de " + y, `${P12.length ? `<div class="counter-lines"><div><span>Ingresos</span><b class="num">${eur(sum(m => m.ing))}</b></div><div><span>Gastos presupuestados</span><b class="num">${eur(sum(m => m.tot))}</b></div><div><span>Ahorro previsto</span><b class="num">${eur(sum(m => m.aho || 0))}</b></div><div><span>Recibos que no llegan cada mes, ya incluidos</span><b class="num">${eur(sum(m => m.rec.reduce((a, d) => a + d.v, 0)))}</b></div></div>` : ""}
      ${corto.length ? `<div class="alert" style="margin:12px 0"><span class="i">!</span><div>Desde ${mLabel(corto[0].k)} no cuadra${metas().subida ? ", porque el ahorro sube cada trimestre y el presupuesto no baja" : ""}. En ${mLabel(corto[corto.length - 1].k)} faltarían ${eur(-corto[corto.length - 1].libre)}.</div></div>` : ""}
      <p class="xsmall muted">Los meses que faltan cuentan con los ingresos de ahora. Los recibos 🧾 se pagan con su hucha. Toca un mes para abrirlo.</p>
      ${R.map(m => `<button class="catbar" type="button" data-m="${m.k}"><div class="brow-top"><span class="name">${mLabel(m.k).replace(/ .*/, "").replace(/^./, c => c.toUpperCase())}</span><span class="vals num">${m.de ? `Gastos <b>${eur(m.tot)}</b>` : "Sin presupuesto"}</span></div>${m.de ? `<div class="bfoot"><span class="xsmall muted">${m.pas ? `Gastado ${eur(-m.T.gas - m.T.dev)}` : `Ahorro ${eur(m.aho)}`}</span><span class="xsmall num ${m.libre < -0.5 ? "neg" : "muted"}">${m.pas ? `Diferencia ${eur(m.libre)}` : m.libre < -0.5 ? "Faltan " + eur(-m.libre) : m.libre > 0.5 ? "Sobran " + eur(m.libre) : "Cuadra"}</span></div>` : ""}${m.rec.length ? `<div class="xsmall recs">🧾 ${esc(recTxt(m.rec))}</div>` : ""}</button>`).join("")}
      ${P12.length ? `<h3 class="small" style="margin-top:16px">Por categoría</h3><div class="scrollx"><table class="table"><thead><tr><th>Categoría</th><th>Año</th>${P12.map(m => `<th>${MES[+m.k.slice(5) - 1].slice(0, 3)}</th>`).join("")}</tr></thead><tbody>${cats.filter(c => P12.some(m => (m.by[c.id] || {}).importe)).map(c => `<tr><td>${esc(c.nombre)}</td><td class="num"><b>${eur(sum(m => (m.by[c.id] || {}).importe || 0))}</b></td>${P12.map(m => `<td class="num">${eur((m.by[c.id] || {}).importe || 0)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>` : ""}`);
    $$("#sheetBody [data-m]").forEach(b => b.onclick = () => { enter("presupuesto", { mes: b.dataset.m }, () => anual(y)); });
  }
  function editGoal() {
    const M = metas(), k = S.mes > mesActual() ? S.mes : mesActual(), nm = mLabel(k).toLowerCase(), propio = ahorroMes(k);
    openSheet("Tu ahorro", `<div class="field"><label for="gE">Solo en ${nm}</label><input id="gE" inputmode="decimal" placeholder="Como siempre" value="${propio != null ? inp(propio) : ""}"><span class="xsmall muted">Para un mes en que no llegues, o puedas ahorrar más. Déjalo vacío para usar tu objetivo de siempre.</span></div><h3 class="small">Todos los meses</h3>
      <div class="field"><label for="gO">Objetivo al mes</label><input id="gO" inputmode="decimal" value="${inp(M.objetivo)}"></div>
      <div class="field"><label for="gM">Mínimo, si el mes se complica</label><input id="gM" inputmode="decimal" value="${inp(M.minimo)}"></div><div class="field"><label for="gS">Subida cada trimestre</label><input id="gS" inputmode="decimal" value="${inp(M.subida || 0)}"></div><button class="btn" id="save" type="button">Guardar</button>`);
    $("#save").onclick = () => busy($("#save"), async () => {
      const objetivo = P.calc($("#gO").value), minimo = P.calc($("#gM").value), subida = P.calc($("#gS").value || "0");
      if (!(objetivo >= 0 && minimo >= 0 && subida >= 0)) throw new Error("Escribe los importes con números, por ejemplo 600 y 450.");
      if (minimo > objetivo) throw new Error("El mínimo no puede ser mayor que el objetivo.");
      const e = $("#gE").value.trim(), v = e ? P.calc(e) : null, porMes = Object.assign({}, S.ajustes.ahorroMes);
      if (e && !(v >= 0)) throw new Error(`Escribe con números el ahorro de ${nm}, o déjalo vacío.`);
      if (v == null) delete porMes[k]; else porMes[k] = v;
      await N.upsert("ajustes", { datos: Object.assign({}, S.ajustes, { ahorro: { objetivo, minimo, subida }, ahorroMes: porMes }) }, "user_id");
      await loadAll(); closeSheet(); render(); toast("Guardado");
    });
  }
  function editBudget(id) {
    const c = cat(id), mes = S.mes, { by } = plan(mes), b = by[id] || { importe: 0, nota: "", partes: [] };
    const L = b.partes.length ? b.partes.map(p => ({ n: p.n, e: p.e, anual: !!p.anual })) : [{ n: "", e: b.importe ? inp(b.importe) : "", anual: false }];
    openSheet(c.nombre, `<p class="small muted">Puedes escribir sumas y restas, como 60+30.</p><div id="lines"></div><button class="link" id="add" type="button">+ Añadir concepto</button>
      <p class="mov-sum"><span>Total de ${mLabel(mes)}</span><b class="num" id="tot"></b></p><p class="small" id="lib" aria-live="polite"></p>
      <div class="field"><label for="bN">Comentario</label><textarea id="bN" rows="2" maxlength="300">${esc(b.nota)}</textarea></div>
      <fieldset style="border:0;padding:0;margin:0 0 14px"><legend class="small muted">¿Para cuándo?</legend><label class="radio"><input type="radio" name="per" value="mas" checked><span>${mLabel(mes)} y los meses siguientes</span></label><label class="radio"><input type="radio" name="per" value="uno"><span>Solo ${mLabel(mes)}</span></label></fieldset>
      <button class="btn" id="save" type="button">Guardar</button><button class="btn secondary" style="margin-top:10px" id="ver" type="button">Ver sus movimientos</button>`);
    const val = l => l.e.trim() ? P.calc(l.e) : 0, lib = porPresupuestar(mes);
    const total = () => {
      const t = L.reduce((a, l) => a + val(l), 0), n = lib && r2(lib.libre + b.importe - t); $("#tot").textContent = isNaN(t) ? "Hay un importe que no se entiende" : eur(t);
      $("#lib").textContent = !lib || isNaN(t) ? "" : libreTxt(n) + (Math.abs(n) > 0.005 ? `: ${eur(Math.abs(n))}` : "") + "."; $("#lib").className = "small " + (n < -0.005 ? "neg" : "muted");
      return r2(t);
    };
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
    $("#ver").onclick = () => enter("movimientos", { f: { cat: id } }, () => editBudget(id));
    $("#save").onclick = () => busy($("#save"), async () => {
      const t = total();
      if (!(t >= 0)) throw new Error("Revisa los importes: usa números, sumas o restas.");
      const partes = L.filter(l => l.n.trim() || l.e.trim()).map(l => Object.assign({ n: l.n.trim(), e: l.e.trim(), v: val(l) }, l.anual ? { anual: true } : {}));
      const rows = P.cambiar(S.presu, mes, id, { importe: t, nota: $("#bN").value.trim(), desglose: partes }, $("input[name=per]:checked").value === "uno");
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
  // Huchas que este mes se han dejado a 0 a propósito: no se vuelven a pedir
  const sinAporte = k => (S.ajustes.sinAporte || {})[k] || [];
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
    const HS = conSaldo(), act = HS.filter(h => h.estado !== "archivada"), arch = HS.filter(h => h.estado === "archivada"), k = mesActual(), M = Object.assign(metas(), { objetivo: objetivoDe(k) });
    const total = r2(HS.reduce((a, h) => a + h.saldo, 0)), real = S.ajustes.saldoHuchas, dif = real ? r2(real.v - total) : 0;
    if (!act.length) v.innerHTML = '<div class="card empty"><p>Todavía no tienes huchas.</p></div>';
    else {
      const pend = act.filter(h => h.estado === "activa" && !aportado(h.id, k) && !sinAporte(k).includes(h.id)), rep = P.reparto(act, M.objetivo), toca = r2(pend.reduce((a, h) => a + (rep.out[h.id] || 0), 0));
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
    const k = mesActual(), HS = conSaldo().filter(h => h.estado === "activa"), rep = P.reparto(HS, objetivoDe(k)).out, L = HS.filter(h => !aportado(h.id, k) && !sinAporte(k).includes(h.id) && rep[h.id] > 0);
    openSheet(`Aportación de ${mLabel(k)}`, `<p class="small muted">Cambia lo que haga falta y deja a 0 lo que no quieras aportar.</p>${L.map((h, i) => `<div class="aline"><label for="a${i}">${esc(h.icono)} ${esc(h.nombre)}</label><input id="a${i}" value="${inp(rep[h.id])}"></div>`).join("")}
      <p class="mov-sum"><span>Total que tienes que pasar</span><b class="num" id="tot"></b></p><button class="btn" id="save" type="button">Ya lo he pasado</button>`);
    const vals = () => L.map((h, i) => P.calc($("#a" + i).value || "0")), sum = () => { const t = vals().reduce((a, b) => a + b, 0); $("#tot").textContent = isNaN(t) ? "Hay un importe que no se entiende" : eur(t); };
    $$("#sheetBody input").forEach(i => i.oninput = sum); sum();
    $("#save").onclick = () => busy($("#save"), async () => {
      const x = vals(); if (x.some(n => !(n >= 0))) throw new Error("Revisa los importes.");
      const cero = L.filter((h, i) => !x[i]).map(h => h.id);
      if (cero.length) await N.upsert("ajustes", { datos: Object.assign({}, S.ajustes, { sinAporte: { [k]: sinAporte(k).concat(cero) } }) }, "user_id");
      await nonZero("hucha_movs", L.map((h, i) => ({ hucha_id: h.id, fecha: today(), mes: k + "-01", tipo: "aporte", importe: x[i], nota: "" })));
      await saved(x.some(n => n > 0) ? "Aportación apuntada" : "Hecho, este mes no se aporta");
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

  // ── Cuadre del saldo ──────────────────────────────────────
  // Saldo de hoy = lo que quedaba del mes anterior + lo de este mes. «antes» sale por diferencia, así que siempre cuadra
  // con el banco e incluye lo del mes anterior que llegó tarde (devoluciones, compras) y los préstamos ya devueltos.
  function cuadre(banco) {
    const k = mesActual(), per = S.per[banco === "Edenred" ? "edenred" : "nomina"], p = per.find(x => x.mes === k);
    const mov = S.movs.filter(m => m.banco === banco && (banco === "Edenred" || m.origen !== "manual"));
    const sal = banco === "Edenred" ? (mov.length ? { v: r2(mov.reduce((a, m) => a + m.importe, 0)), fecha: mov[0].fecha } : null) : B.saldoCuenta(mov);
    if (!sal || !p || !p.cobro) return sal && { banco, k, saldo: sal.v, fecha: sal.fecha };
    const t = { ing: 0, gas: 0, dev: 0, tras: 0 }, prestamo = m => /pr[eé]stamo|ptmo/i.test(m.concepto + " " + m.nota);
    mov.forEach(m => {
      // El día del cobro, lo que entra de otra cuenta tuya es de antes y lo que sale es de después
      if (m.categoria === "Interno") { if ((m.fecha > p.desde || (m.fecha === p.desde && m.importe < 0)) && !prestamo(m)) t.tras += m.importe; return; }
      if (m.cuenta !== k) return;
      lines(m).forEach(l => { const c = cat(l.catId) || {}; t[c.grupo === "Ingresos" ? "ing" : c.nombre === "Reembolso" ? "dev" : "gas"] += l.importe; });
    });
    Object.keys(t).forEach(x => t[x] = r2(t[x]));
    const cobro = mov.find(m => m.fecha === p.desde && m.categoria === "Nómina" && m.importe > 0);
    return Object.assign(t, { banco, k, saldo: sal.v, fecha: sal.fecha, antes: r2(sal.v - t.ing - t.gas - t.dev - t.tras), dia: cobro && cobro.saldo != null ? r2(cobro.saldo - cobro.importe) : null });
  }
  function tablaCuadre(C) {
    const L = C.filter(c => c && c.antes != null); if (!L.length) return "";
    const ant = mLabel(P.mesMas(L[0].k, -1)).replace(/ .*/, "").toLowerCase(), nm = mLabel(L[0].k).replace(/ .*/, "").toLowerCase(), o = L.find(c => c.banco === BANCO);
    const fila = (n, f, siempre) => siempre || L.some(c => Math.abs(c[f]) > 0.005) ? `<tr><td>${n}</td>${L.map(c => `<td class="num">${Math.abs(c[f]) > 0.005 ? eur(c[f]) : "–"}</td>`).join("")}</tr>` : "";
    return `<details class="card desp" id="cuadre" ${local().cuadre ? "open" : ""}><summary><h3>De dónde sale</h3></summary><table class="table"><thead><tr><th></th>${L.map(c => `<th>${c.banco}</th>`).join("")}</tr></thead><tbody>${fila("Quedaba de " + ant, "antes", 1)}${fila("Ingresos de " + nm, "ing", 1)}${fila("Gastos de " + nm, "gas", 1)}${fila("Te han devuelto", "dev")}${fila("Traspasos a otras cuentas", "tras")}</tbody><tfoot><tr><td>Saldo de hoy</td>${L.map(c => `<td class="num">${eur(c.saldo)}</td>`).join("")}</tr></tfoot></table>
      ${o && o.dia != null && Math.abs(o.dia - o.antes) > 0.005 ? `<p class="xsmall muted">Justo antes de cobrar tenías ${eur(o.dia)} en ${BANCO}. La diferencia es lo de ${ant} que llegó después: préstamos devueltos, devoluciones y compras.</p>` : ""}</details>`;
  }

  // ── Cierre de mes ─────────────────────────────────────────
  // Lo que sobra es lo que quedaba en Openbank del mes anterior. Edenred no cuenta: ese dinero no se puede pasar a otra cuenta.
  function cierrePendiente() {
    const c = cuadre(BANCO), k = P.mesMas(mesActual(), -1);
    if (S.sinHuchas || !S.huchas.length || k in (S.ajustes.cierres || {}) || !c || c.antes == null) return null;
    return { k, sobra: c.antes, dia: c.dia };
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
    openSheet(`Cierre de ${mLabel(c.k)}`, `<div class="counter-lines">${c.dia != null ? `<div><span>Tenías justo antes de cobrar</span><b class="num">${eur(c.dia)}</b></div><div><span>De ese mes, pero llegó después</span><b class="num">${eur(r2(c.sobra - c.dia))}</b></div>` : ""}<div><span>${c.sobra >= 0 ? "Te ha sobrado" : "Te ha faltado"}</span><b class="num">${eur(Math.abs(c.sobra))}</b></div></div>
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

  // ── Análisis ──────────────────────────────────────────────
  // Partidas que decides en el día a día; las fijas llegan de golpe y no tienen ritmo
  const variable = c => c.grupo === "Día a día" || c.grupo === "Estilo de vida" || c.nombre === "Transporte";
  const pct = v => Math.round(v * 100) + " %";
  function estadoMes() {
    const k = mesActual(), { de, by } = plan(k), T = totals(k), cub = cubierto(k), ini = S.per.nomina[S.per.nomina.length - 1].desde;
    const fin = A.finDeMes(k, S.per.nomina.map(p => p.desde).filter(Boolean));
    const partidas = S.cats.filter(c => variable(c) && c.nombre !== "Efectivo").map(c => ({ id: c.id, nombre: c.nombre, plan: r2(((by[c.id] || {}).importe || 0) - ((by[c.id] || {}).partes || []).filter(p => p.anual).reduce((a, p) => a + p.v, 0)), gasto: r2(Math.max(0, -(T.t[c.id] || 0) - (cub[c.id] || 0))) }));
    return { k, de, by, T, fin, r: A.ritmo(partidas.filter(p => p.plan > 0 || p.gasto > 0), ini, fin, today()) };
  }
  // Cada aviso: gravedad (mal, ojo), texto y, si se puede, adónde ir
  function todosAvisos() {
    if (!S.movs.length) return [];
    const out = [], E = estadoMes(), ver = id => () => enter("movimientos", { mes: E.k, f: { cat: id } }), busca = m => () => enter("movimientos", { mes: B.periodOf({ banco: BANCO, fecha: m.fecha }, S.per), f: { q: m.quien } });
    if (E.de) E.r.deprisa.forEach(p => out.push(p.pasado ? { k: `pasado|${E.k}|${p.id}`, mal: true, t: `${p.nombre}: te has pasado ${eur(p.pasado)}.`, ir: ver(p.id) } : { k: `ritmo|${E.k}|${p.id}`, t: `${p.nombre}: has usado el ${pct(p.usado)} y queda el ${pct(1 - E.r.avance)} del mes.`, ir: ver(p.id) }));
    A.repetidos(S.movs, today()).forEach(x => out.push({ k: `repetido|${A.comercio(x.quien)}|${x.fecha}`, mal: true, t: `${x.quien}: ${x.veces} cobros el ${dLabel(x.fecha)}, ${eur(x.total)} en total. Comprueba que son correctos.`, ir: busca(x) }));
    A.recurrentes(S.movs, today()).filter(x => x.sube).forEach(x => out.push({ k: `sube|${A.comercio(x.quien)}|${x.ultimo}`, t: `${x.quien} ha subido ${eur(x.sube)}: ahora pagas ${eur(x.v)}.`, ir: busca({ quien: x.quien, fecha: x.ultimo }) }));
    const efe = catByName("Efectivo"), suelto = efe ? r2(-(E.T.t[efe.id] || 0) - ((E.by[efe.id] || {}).importe || 0)) : 0;
    if (E.de && suelto > 0.005) out.push({ k: `efectivo|${E.k}`, t: `Tienes ${eur(suelto)} de efectivo sin repartir.`, ir: ver(efe.id) });
    const c = conn(), left = c && Math.floor((Date.parse(c.valida_hasta) - Date.now()) / 864e5);
    const L = porPresupuestar(E.k), irP = () => enter("presupuesto", { mes: E.k });
    if (L && L.libre < -0.5) out.push({ k: `demas|${E.k}|${L.libre}`, mal: true, t: `Has presupuestado ${eur(-L.libre)} de más para llegar a tu ahorro de ${eur(L.objetivo)}.`, ir: irP });
    else if (L && L.libre > 0.5) out.push({ k: `libre|${E.k}|${L.libre}`, t: `Te quedan ${eur(L.libre)} por presupuestar este mes.`, ir: irP });
    if (c && left < 15) out.push({ k: `permiso|${c.valida_hasta}|${left < 0}`, mal: left < 0, t: left < 0 ? `El permiso de ${BANCO} ha caducado.` : `El permiso de ${BANCO} caduca en ${left} días.`, ir: () => enter("datos") });
    if (!S.sinHuchas) conSaldo().filter(h => h.tipo === "recibos" && h.estado === "activa").forEach(h => { const n = P.recibos(h, E.k, aportado(h.id, E.k)).list.find(r => r.k === E.k); if (n) out.push({ k: `recibo|${E.k}|${n.n}`, t: `Este mes llega «${n.n}», de ${eur(n.v)}. Sácalo de su hucha.`, ir: () => { enter("huchas"); verHucha(h.id); } }); });
    return out;
  }

  const quitados = () => S.ajustes.avisosQuitados || [], avisos = () => { const q = quitados(); return todosAvisos().filter(a => !q.includes(a.k)); };
  // Se guarda qué avisos se han quitado. Si la situación cambia (otro mes, otro cobro, pasarse del todo), el aviso es nuevo y vuelve a salir
  async function quitarAvisos(claves) {
    const vivos = todosAvisos().map(a => a.k);
    await N.upsert("ajustes", { datos: Object.assign({}, S.ajustes, { avisosQuitados: claves.length ? Array.from(new Set(quitados().filter(k => vivos.includes(k)).concat(claves))) : [] }) }, "user_id");
    await saved(claves.length ? (claves.length === 1 ? "Aviso quitado" : "Avisos quitados") : "Avisos recuperados");
  }

  function analisis(v) {
    const E = estadoMes(), AV = avisos(), meses = S.meses.filter(k => k < E.k).slice(-8).concat(E.k), H = meses.map(k => { const T = totals(k); return { k, ing: T.ing, gas: Math.max(0, r2(-T.gas - T.dev)) }; });
    const cerr = H.filter(h => h.k !== E.k).slice(-6), media = cerr.length ? cerr.reduce((a, h) => a + h.gas, 0) / cerr.length : 0, max = Math.max(1, ...H.map(h => h.gas)), rec = A.recurrentes(S.movs, today());
    // Dónde se aleja más el presupuesto de lo que gastas normalmente
    const prev = cerr.map(h => totals(h.k)), cons = !E.de || !prev.length ? [] : S.cats.filter(c => variable(c) && c.nombre !== "Efectivo").map(c => ({ n: c.nombre, m: -prev.reduce((a, p) => a + (p.t[c.id] || 0), 0) / prev.length, p: (E.by[c.id] || {}).importe || 0 })).filter(x => x.p > 0 && x.m - x.p > 15 && x.m > x.p * 1.15).sort((a, b) => (b.m - b.p) - (a.m - a.p)).slice(0, 3);
    const ocultos = todosAvisos().length - AV.length;
    v.innerHTML = `${E.de ? `<div class="card hero"><div class="label">Puedes gastar al día</div><div class="big num">${eur(E.r.alDia)}</div><div class="small">Quedan ${eur(E.r.libre)} en tus gastos variables y ${E.r.quedan} días hasta el ${dLabel(E.fin)}, cuando sueles cobrar.</div></div>` : ""}
      <div class="card"><div class="card-head"><h3>Avisos</h3>${AV.length ? '<button class="link" type="button" id="limpiar">Limpiar avisos</button>' : ""}</div>${AV.map((a, i) => `<div class="avisof"><button class="aviso" type="button" data-a="${i}"><span class="i ${a.mal ? "neg" : ""}" aria-hidden="true">${a.mal ? "!" : "•"}</span><span>${esc(a.t)}</span><span aria-hidden="true">›</span></button><button class="icon-btn" type="button" data-x="${i}" aria-label="Quitar este aviso">✕</button></div>`).join("") || '<p class="small muted">Nada que revisar.</p>'}${ocultos > 0 ? `<button class="link" type="button" id="ocultos">Volver a mostrar ${ocultos === 1 ? "el aviso quitado" : `los ${ocultos} quitados`}</button>` : ""}</div>
      ${cons.length ? `<div class="card"><h3>Dónde te costará más cumplir</h3>${cons.map(x => `<p class="small"><b>${esc(x.n)}:</b> gastas ${eur(x.m)} de media y has puesto ${eur(x.p)}. Tendrías que bajar un ${pct(1 - x.p / x.m)}.</p>`).join("")}</div>` : ""}
      <div class="card"><h3>Gasto de cada mes</h3><p class="small muted" id="cSel" aria-live="polite"></p>
        <div class="cols" role="group" aria-label="Gasto de cada mes">${H.map((h, i) => `<button type="button" data-i="${i}" aria-label="${mLabel(h.k)}: ${eur(h.gas)}"><span class="col"><span style="height:${h.gas / max * 100}%"></span></span><span class="xsmall">${MES[+h.k.slice(5) - 1].slice(0, 3)}</span></button>`).join("")}</div>
        <details class="small"><summary class="muted">Ver en una tabla</summary><table class="table"><thead><tr><th>Mes</th><th>Ingresos</th><th>Gastos</th><th>Diferencia</th></tr></thead><tbody>${H.map(h => `<tr><td>${mLabel(h.k)}</td><td class="num">${eur(h.ing)}</td><td class="num">${eur(h.gas)}</td><td class="num">${eur(h.ing - h.gas)}</td></tr>`).join("")}</tbody></table></details>
        ${media ? `<p class="xsmall muted">Media de los últimos ${cerr.length} meses cerrados: ${eur(media)}. Descuenta lo que te han devuelto.</p>` : ""}</div>
      <div class="card"><div class="card-head"><h3>Pagos que se repiten</h3><span class="xsmall muted num">${eur(rec.reduce((a, x) => a + x.v, 0))} al mes</span></div>${rec.map(x => `<div class="rline"><span>${esc(x.quien)}<small class="muted">Último: ${dLabel(x.ultimo)}${x.sube ? ` · ha subido ${eur(x.sube)}` : ""}</small></span><b class="num">${eur(x.v)}</b></div>`).join("") || '<p class="small muted">No se ha encontrado ninguno.</p>'}<p class="xsmall muted">Solo los que se cargan en ${BANCO}. Lo que pagas en efectivo no aparece.</p></div>
      <div class="card"><h3>¿Y si compro…?</h3><p class="small muted">Prueba una compra grande y mira cómo cambian tu ahorro y las fechas de tus huchas. No se guarda nada.</p><button class="btn" type="button" id="sim">Abrir el simulador</button></div>`;
    if ($("#limpiar")) $("#limpiar").onclick = () => busy($("#limpiar"), () => quitarAvisos(AV.map(a => a.k)));
    if ($("#ocultos")) $("#ocultos").onclick = () => busy($("#ocultos"), () => quitarAvisos([]));
    $$("[data-x]", v).forEach(b => b.onclick = () => busy(b, () => quitarAvisos([AV[b.dataset.x].k])));
    $$("[data-a]", v).forEach(b => b.onclick = AV[b.dataset.a].ir);
    const pick = i => { $$(".cols button", v).forEach((b, j) => b.setAttribute("aria-pressed", j === i)); const h = H[i]; $("#cSel").innerHTML = `<b class="num" style="color:var(--text)">${eur(h.gas)}</b> en ${mLabel(h.k)}${h.k === E.k ? ", hasta hoy" : ""}`; };
    $$(".cols button", v).forEach((b, i) => { b.onclick = () => pick(i); b.onmouseenter = () => pick(i); b.onfocus = () => pick(i); }); pick(H.length - 1);
    $("#sim").onclick = simulador;
  }

  function simulador() {
    const HS = conSaldo().filter(h => h.estado !== "archivada"), M = metas(), k = mesActual(), usables = HS.filter(h => h.tipo === "meta" && h.saldo > 0);
    const hecho = S.hmovs.some(m => m.tipo === "aporte" && m.mes.slice(0, 7) === k), pl = { ahorro: M.objetivo, subida: M.subida || 0, desde: hecho ? P.mesMas(k, 1) : k };
    const F = (id, t, val, h) => `<div class="field"><label for="${id}">${t}</label><input id="${id}" value="${val}" placeholder="0">${h ? `<span class="xsmall muted">${h}</span>` : ""}</div>`;
    openSheet("¿Y si compro…?", `${F("sP", "Precio, con los gastos de compra", "")}${F("sV", "Lo que sacarías vendiendo cosas", "")}
      <div class="field"><label for="sH">Usar el dinero de una hucha</label><select id="sH"><option value="">Ninguna</option>${usables.map(h => `<option value="${h.id}">${esc(h.nombre)} (${eur(h.saldo)})</option>`).join("")}</select></div>
      <div class="two2">${F("sT", "Interés (TIN %)", "8")}${F("sM", "Meses para pagarlo", "36")}</div>
      <div class="two2">${F("sN", "Gasto nuevo al mes", "", "Seguro, revisión…")}${F("sQ", "Gasto que quitas al mes", "", "Lo que ya no pagarías")}</div><div id="sR" aria-live="polite"></div>`);
    const run = () => {
      const g = id => { const t = $(id).value.trim(); return t ? P.calc(t) : 0; }, h = usables.find(x => x.id === $("#sH").value);
      const c = { precio: g("#sP"), ventas: g("#sV"), hucha: h && h.id, usar: h ? h.saldo : 0, tin: g("#sT"), meses: Math.round(g("#sM")), nuevo: g("#sN"), quitado: g("#sQ") }, R = $("#sR");
      if ([c.precio, c.ventas, c.tin, c.meses, c.nuevo, c.quitado].some(n => !(n >= 0)) || c.meses < 1 || c.meses > 240) { R.innerHTML = '<p class="small neg">Revisa los datos: usa solo números y entre 1 y 240 meses.</p>'; return; }
      if (!c.precio) { R.innerHTML = '<p class="small muted">Escribe un precio para ver el resultado.</p>'; return; }
      const r = A.compra(HS, pl, c), nivel = r.ahorro < M.minimo ? "neg" : "", f = x => x === "ya" ? "conseguida" : x ? mLabel(x) : "sin fecha";
      const cambian = HS.filter(x => x.id !== c.hucha && x.tipo === "meta" && x.objetivo && x.estado === "activa" && (r.antes[x.id] || r.despues[x.id]) && r.antes[x.id] !== r.despues[x.id]);
      R.innerHTML = `<div class="card" style="background:var(--surface-2)"><div class="counter-lines"><div><span>Tendrías que financiar</span><b class="num">${eur(r.financiar)}</b></div>${r.sobra ? `<div><span>Te sobraría</span><b class="num">${eur(r.sobra)}</b></div>` : ""}
        ${r.cuota ? `<div><span>Cuota, ${c.meses} meses</span><b class="num">${eur(r.cuota)}</b></div><div><span>Intereses en total</span><b class="num">${eur(r.intereses)}</b></div>` : ""}<div><span>Cambio en tu dinero al mes</span><b class="num">${r.cambio > 0 ? "+" : ""}${eur(r.cambio)}</b></div><div><span>Ahorro al mes, si sale de ahí</span><b class="num ${nivel}">${eur(r.ahorro)}</b></div></div>
        ${nivel ? `<p class="small neg">Bajarías de tu mínimo de ${eur(M.minimo)}.</p>` : ""}
        <p class="small">${cambian.length ? cambian.map(x => `<b>${esc(x.nombre)}:</b> de ${f(r.antes[x.id])} a ${f(r.despues[x.id])}`).join("<br>") : "Las fechas de tus huchas no cambian."}</p></div>`;
    };
    $$("#sheetBody input, #sheetBody select").forEach(e => e.oninput = run); run();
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
    v.insertAdjacentHTML("beforeend", '<button class="btn" type="button" id="nuevo">Añadir a mano</button>');
    $("#nuevo").onclick = () => nuevoMov();
    if (!F.rev && !F.dev) v.appendChild(monthSwitch());
    v.insertAdjacentHTML("beforeend", `<input class="search" type="search" placeholder="Buscar concepto o importe" aria-label="Buscar" value="${esc(F.q)}">
      <div class="filters"><select id="fc" aria-label="Categoría"><option value="">Todas las categorías</option>${S.cats.map(c => `<option value="${c.id}" ${c.id === F.cat ? "selected" : ""}>${esc(c.nombre)}</option>`).join("")}</select>
      <select id="fb" aria-label="Cuenta"><option value="">Todas las cuentas</option>${S.cuentas.map(c => `<option ${c.banco === F.banco ? "selected" : ""}>${esc(c.banco)}</option>`).join("")}</select></div>
      <div class="chips"><button type="button" class="chip ${F.rev ? "on" : ""}" id="fr" aria-pressed="${F.rev}">Por revisar, de todos los meses</button><button type="button" class="chip ${F.dev ? "on" : ""}" id="fd" aria-pressed="${!!F.dev}">Devoluciones sin unir</button></div><div id="out"></div>`);
    $("#fc").onchange = e => { F.cat = e.target.value; list(); }; $("#fb").onchange = e => { F.banco = e.target.value; list(); };
    $("#fr").onclick = () => { F.rev = !F.rev; F.dev = false; render(); };
    $("#fd").onclick = () => { F.dev = !F.dev; F.rev = false; render(); };
    $(".search", v).oninput = e => { F.q = e.target.value; F.limit = 80; list(); };
    list();
  }
  function list() {
    const F = S.f, q = B.plain(F.q.trim()), qn = q.replace(",", ".");
    const L = S.movs.filter(m => (F.rev ? m.confianza === "revisar" : F.dev ? sinUnir(m) : (F.cat ? m.cuenta : m.mes) === S.mes) && (!F.banco || m.banco === F.banco) && (!F.cat || lines(m).some(l => l.catId === F.cat)) &&
      (!q || B.plain(m.propio + " " + m.concepto + " " + m.partes.map(p => p.nota || "").join(" ")).includes(q) || Math.abs(m.importe).toFixed(2).includes(qn)));
    const amount = m => F.cat ? lines(m).filter(l => l.catId === F.cat).reduce((a, l) => a + l.importe, 0) : m.importe;
    let day = "", h = `<div class="mov-sum"><span>${L.length} movimientos</span><b class="num">${eur(L.reduce((a, m) => a + amount(m), 0))}</b></div>`;
    L.slice(0, F.limit).forEach(m => {
      if (m.fecha !== day) { day = m.fecha; h += `<div class="group-h"><span>${dLabel(day)} ${day.slice(0, 4)}</span></div>`; }
      h += `<button type="button" class="row" data-id="${m.rid}"><span class="ico" aria-hidden="true">${ICON[m.categoria] || "•"}</span><span class="mid"><div class="t">${esc(title(m))}</div><div class="s">${esc(m.categoria)}${m.partes.length ? " (repartido)" : ""}${m.devuelto ? " · te devolvieron " + eur(m.devuelto) : ""}${m.gasto ? " · devolución de " + esc(title(m.gasto)) : ""}${m.origen === "manual" ? " · a mano" : ""} · ${esc(m.banco)}${m.nota ? " · " + esc(m.nota) : ""}</div></span><span class="amt num ${m.importe > 0 ? "pos" : ""}">${eur(m.importe)}</span></button>`;
    });
    if (!L.length) h += '<div class="empty">No hay movimientos con estos filtros.</div>';
    if (L.length > F.limit) h += '<button class="btn secondary" id="more" type="button">Ver más</button>';
    $("#out").innerHTML = h;
    $$("#out .row").forEach(b => b.onclick = () => edit(S.movs.find(m => m.rid === b.dataset.id)));
    if ($("#more")) $("#more").onclick = () => { F.limit += 200; list(); };
  }

  // Devoluciones de los dos últimos meses que aún no se han unido a un gasto ni se han dado por buenas
  const SUELTA = "Sin gasto concreto";
  const sinUnir = m => !S.sinDevol && m.importe > 0 && m.categoria === "Reembolso" && !m.gasto && m.sub !== SUELTA && m.mes >= P.mesMas(mesActual(), -1);
  // Gastos que esta devolución podría cubrir: de los 60 días anteriores, por lo menos del mismo importe
  const candidatos = m => S.movs.filter(g => g.importe < 0 && g.categoria !== "Interno" && (g.rid === m.de || (g.fecha <= m.fecha && (Date.parse(m.fecha) - Date.parse(g.fechaCompra || g.fecha)) / 864e5 <= 60 && r2(-g.importe - g.devuelto) >= m.importe - 0.005))).slice(0, 80);

  // ── Añadir a mano ─────────────────────────────────────────
  function nuevoMov() {
    const gastos = S.cats.filter(c => GASTO.includes(c.grupo) && c.nombre !== "Efectivo"), ingresos = S.cats.filter(c => c.grupo === "Ingresos");
    openSheet("Añadir a mano", `<div class="field"><label for="nT">Qué es</label><select id="nT"><option value="efectivo">Gasto en efectivo</option><option value="edenred">Gasto con Edenred</option><option value="ingreso">Ingreso en efectivo</option></select></div>
      <div class="field"><label for="nV">Importe</label><input id="nV" placeholder="0,00"></div><div class="field"><label for="nC">Concepto</label><input id="nC" maxlength="200" placeholder="Desayuno"></div>
      <div class="field" id="fCat"><label for="nK">Categoría</label><select id="nK"></select></div><div class="field"><label for="nF">Fecha</label><input id="nF" type="date" value="${today()}" max="${today()}"></div>
      <p class="xsmall muted" id="nI"></p><button class="btn" id="save" type="button">Guardar</button><p class="xsmall muted">Lo que pagas con la tarjeta de ${BANCO} llega solo: no hace falta apuntarlo.</p>`);
    const libres = () => S.movs.filter(m => m.op === "cajero" && m.importe < 0 && m.categoria === "Efectivo").map(m => ({ rid: m.rid, fecha: m.fecha, mes: m.mes, libre: r2(-m.importe + m.partes.reduce((a, p) => a + p.importe, 0)) }));
    const calcula = () => { const f = $("#nF").value || today(); return P.desdeCajero(libres(), B.periodOf({ banco: BANCO, fecha: f }, S.per), f, P.calc($("#nV").value) || 0); };
    // El efectivo cuenta en el mes en que se sacó: si es otro, se dice
    const otroMes = x => { const k = B.periodOf({ banco: BANCO, fecha: $("#nF").value || today() }, S.per), o = Array.from(new Set(x.partes.map(q => S.movs.find(m => m.rid === q.rid).mes))).filter(q => q !== k); return o.length ? ` Contará en ${o.map(mLabel).join(" y ")}, cuando sacaste el dinero.` : ""; };
    const info = () => {
      const t = $("#nT").value, L = t === "ingreso" ? ingresos : gastos, x = t === "efectivo" ? calcula() : null, sel = $("#nK").value;
      $("#nK").innerHTML = L.map(c => `<option value="${c.id}">${esc(c.nombre)}</option>`).join(""); if (L.some(c => c.id === sel)) $("#nK").value = sel;
      $("#fCat").hidden = t === "edenred";
      $("#nI").textContent = t === "efectivo" ? (x.falta > 0.005 ? `${x.partes.length ? "Una parte sale" : "No sale"} de lo que has sacado del cajero. ${eur(x.falta)} contarán como un gasto nuevo.` : "Sale de lo que ya has sacado del cajero, así que no se cuenta dos veces.") + otroMes(x)
        : t === "edenred" ? "Cuenta en Restaurantes. Cuando importes el extracto de Edenred, no se duplicará." : "Se suma a los ingresos de ese mes.";
    };
    ["#nT", "#nV", "#nF"].forEach(i => $(i).oninput = info); info();
    $("#save").onclick = () => busy($("#save"), async () => {
      const t = $("#nT").value, v = P.calc($("#nV").value), f = $("#nF").value, txt = $("#nC").value.trim();
      if (!(v > 0)) throw new Error("Escribe un importe mayor que cero."); if (!f || f > today()) throw new Error("Elige una fecha que no sea futura.");
      if (!txt) throw new Error("Escribe un concepto, para reconocerlo después.");
      if (/\d{15,}/.test(txt)) throw new Error("No escribas números de tarjeta.");
      const c = t === "edenred" ? catByName("Restaurantes").id : $("#nK").value;
      const mov = async (banco, importe) => {
        let cu = S.cuentas.find(x => x.banco === banco);
        if (!cu) { [cu] = await N.insert("cuentas", [{ nombre: banco, banco, calendario: "nomina" }]); S.cuentas.push(cu); }
        await N.insert("movimientos", [{ cuenta_id: cu.id, categoria_id: c, clave_origen: `MANUAL|${Date.now()}|${Math.random().toString(36).slice(2, 10)}`, origen: "manual", fecha: f, fecha_compra: f, concepto: txt, quien: txt, operacion: "manual", importe: r2(importe), confianza: "alta", corregido: true }]);
      };
      if (t === "efectivo") {
        const x = calcula();
        if (x.partes.length) await N.insert("repartos", x.partes.map(p => ({ movimiento_id: p.rid, categoria_id: c, importe: -p.v, nota: txt })));
        if (x.falta > 0.005) await mov("Efectivo", -x.falta);
      } else await mov(t === "edenred" ? "Edenred" : "Efectivo", t === "ingreso" ? v : -v);
      await saved("Apuntado");
    });
  }

  // ── Editar un movimiento ──────────────────────────────────
  const strip = s => String(s).replace(/\\/g, "");
  const patternOf = m => "^" + B.plain(m.quien).replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$";
  function edit(m) {
    const opts = sel => S.cats.map(c => `<option value="${c.id}" ${c.id === sel ? "selected" : ""}>${esc(c.nombre)}</option>`).join("");
    const devs = S.movs.filter(x => x.gasto === m), puede = !S.sinDevol && m.importe > 0 && !["Ingresos"].includes((cat(m.catId) || {}).grupo) && m.categoria !== "Interno", cand = puede ? candidatos(m) : [];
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
      ${devs.length ? `<p class="small">Te han devuelto ${eur(m.devuelto)}: ${devs.map(x => esc(title(x))).join(", ")}.</p>` : ""}
      ${puede ? `<div class="field"><label for="eD">¿Qué gasto te están devolviendo?</label><select id="eD"><option value="">Ninguno en concreto</option>${cand.map(g => `<option value="${g.rid}" ${g.rid === m.de ? "selected" : ""}>${dLabel(g.fechaCompra || g.fecha)} · ${esc(title(g).slice(0, 34))} · ${eur(-g.importe)}</option>`).join("")}</select><span class="xsmall muted">La devolución restará en la categoría de ese gasto.</span></div>` : ""}
      <div class="card-head"><h3 class="small">Repartir entre categorías</h3><button class="link" id="add" type="button">+ Añadir parte</button></div>
      ${sug.length ? `<p class="xsmall muted">Toca lo que pagaste con este dinero:</p><div class="dchips" id="sug">${sug.map((s, i) => `<button class="dchip" type="button" data-i="${i}">${esc(s.n)} ${eur(s.v)}</button>`).join("")}</div>` : ""}
      <div id="parts"></div><p class="xsmall muted" id="rest"></p>
      <button class="btn" id="save" type="button">Guardar</button>${m.origen === "manual" ? '<button class="btn danger" style="margin-top:10px" id="del" type="button">Borrar</button>' : ""}`);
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
    if ($("#del")) $("#del").onclick = () => { const b = $("#del"); if (!b.dataset.ok) { b.dataset.ok = 1; b.textContent = "Pulsa otra vez para borrarlo"; return; } busy(b, async () => { await N.remove("movimientos", [m.rid]); await saved("Borrado"); }); };
    $("#save").onclick = () => busy($("#save"), async () => {
      const c = $("#eC").value, sc = $("#scope").hidden ? "uno" : $("input[name=sc]:checked").value;
      const parts = D.map(p => ({ catId: p.catId, nota: p.nota || "", v: r2(val(p)) }));
      if (parts.some(p => !(p.v > 0))) throw new Error("Pon un importe mayor que cero en cada parte.");
      if (r2(parts.reduce((a, p) => a + p.v, 0)) > r2(Math.abs(m.importe))) throw new Error("Las partes suman más que el movimiento.");
      const propio = $("#eP").value.trim(), moved = c !== m.catId;
      await N.update("movimientos", [m.rid], Object.assign({ concepto_propio: propio, categoria_id: c, confianza: "alta", corregido: true }, moved ? { subcategoria: "" } : {}, puede ? { reembolso_de: $("#eD").value || null, subcategoria: $("#eD").value ? "" : SUELTA } : {}));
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
  // El aspecto se guarda en el dispositivo, en el mismo sitio que la versión antigua
  const local = () => { try { return JSON.parse(localStorage.getItem("fin_settings")) || {}; } catch (e) { return {}; } };
  const tema = () => local().theme || "auto";
  function aplicaTema(t) { t === "auto" ? document.documentElement.removeAttribute("data-theme") : document.documentElement.setAttribute("data-theme", t); }
  function guardaLocal(x) { try { localStorage.setItem("fin_settings", JSON.stringify(Object.assign(local(), x))); } catch (e) {} }
  function ponTema(t) { aplicaTema(t); guardaLocal({ theme: t }); }

  function datos(v) {
    const last = b => { const l = S.movs.filter(m => m.banco === b); return l.length ? `${l.length} movimientos, hasta el ${dLabel(l[0].fecha)}` : "Sin movimientos"; };
    v.innerHTML = `<div class="card"><h3>Importar extractos</h3><label class="drop"><input type="file" id="files" multiple accept=".xlsx,.csv,.json"><b>Elegir archivos</b><br><span class="small muted">Openbank, MyInvestor y Edenred (.xlsx o .csv), o tus reglas, presupuesto y huchas (.json). Puedes elegir varios a la vez.</span></label>
      <div id="res" style="margin-top:12px" aria-live="polite"></div><p class="xsmall muted">Puedes repetir un extracto: solo se añade lo nuevo y no se cambia lo que hayas corregido.</p></div>
      <div class="card" id="bk"></div><div class="card"><h3>Tus cuentas</h3><div class="counter-lines">${S.cuentas.map(c => `<div><span>${esc(c.nombre)}</span><b>${last(c.banco)}</b></div>`).join("")}<div><span>Reglas aprendidas</span><b>${S.reglas.length}</b></div></div></div>
      <div class="card"><h3>Aspecto</h3><div class="seg" id="tema" role="group" aria-label="Aspecto">${[["light", "Claro"], ["dark", "Oscuro"], ["auto", "Automático"]].map(([k, n]) => `<button type="button" data-t="${k}">${n}</button>`).join("")}</div><p class="xsmall muted">Automático usa el modo de tu móvil u ordenador. Se guarda en cada dispositivo por separado.</p></div>
      <div class="card"><h3>Copia de seguridad</h3><p class="small muted">Descarga todos tus movimientos en un archivo que se abre con Excel. Guárdalo en tu OneDrive.</p><button class="btn secondary" id="csv" type="button" ${S.movs.length ? "" : "disabled"}>Descargar copia</button></div>
      <div class="card"><h3>Sesión</h3><p class="small muted">${esc(N.email())}</p><button class="btn secondary" id="out2" type="button">Cerrar sesión</button><p class="small" style="margin-top:14px"><a href="antigua.html">Abrir la versión antigua, la del Excel</a></p></div>`;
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
    const marca = () => $$("#tema button").forEach(b => { const on = b.dataset.t === tema(); b.classList.toggle("on", on); b.setAttribute("aria-pressed", on); });
    $$("#tema button").forEach(b => b.onclick = () => { ponTema(b.dataset.t); marca(); });
    marca();
    $("#out2").onclick = async () => { await N.logout(); Object.assign(S, { movs: [], presu: [], huchas: [], hmovs: [], reglas: [], cats: [], cuentas: [] }); login(); };
  }

  // ── Conexión con Openbank ─────────────────────────────────
  const BANCO = "Openbank", conn = () => S.conex.find(c => c.banco === BANCO);
  function bankCard(el) {
    const c = conn(), left = c && Math.floor((Date.parse(c.valida_hasta) - Date.now()) / 864e5);
    if (!c) el.innerHTML = `<h3>Conectar Openbank</h3><p class="small muted">Tus movimientos llegarán solos. Escribirás tu contraseña en la página de Openbank; la app nunca la ve y solo puede leer.</p><button class="btn" type="button" id="bGo">Conectar Openbank</button>`;
    else el.innerHTML = `<h3>Openbank conectado</h3><p class="small muted">${c.ultima_sync ? "Última actualización: " + new Date(c.ultima_sync).toLocaleString("es-ES", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "Todavía sin actualizar"}. ${left < 0 ? "El permiso ha caducado." : `El permiso dura ${left} días más.`}</p>
      ${S.envio ? `<div class="alert" style="margin-bottom:12px" id="envio"><span class="i">i</span><div>${BANCO} acaba de enviar ${S.envio.n} movimientos ya hechos${S.envio.dia ? `. Los del último día, el ${dLabel(S.envio.dia)}: ${S.envio.ult.map(eur).join("; ")}` : ""}. Pendientes: ${S.envio.pend}.</div></div>` : ""}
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
    // Lo que ha mandado el banco esta vez, para poder ver si falta algo por su parte o por la nuestra
    const orden = r.movimientos.slice().sort((a, b) => a.fecha < b.fecha ? 1 : -1), dia = orden.length ? orden[0].fecha : null;
    S.envio = { n: orden.length, dia, ult: orden.filter(m => m.fecha === dia).map(m => m.importe), pend: r.pendientes || 0 };
    const { nuevos, enlazados } = B.reconcile(S.movs, B.fromApi(r.movimientos, BANCO));
    for (const e of enlazados) await N.update("movimientos", [e.mov.rid], { ref_banco: e.ref });
    nuevos.forEach(m => sort(m, S.ajustes.titular, {}));
    await store(nuevos); await loadAll();
    const rev = nuevos.filter(m => m.confianza === "revisar").length;
    return nuevos.length ? `${nuevos.length === 1 ? "1 movimiento nuevo" : nuevos.length + " movimientos nuevos"}${rev ? `, ${rev} por revisar` : ""}.` : S.envio.pend ? `Nada nuevo. ${BANCO} tiene ${S.envio.pend === 1 ? "1 movimiento pendiente" : S.envio.pend + " movimientos pendientes"}.` : "Todo al día.";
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
        else { const st = B.parseStatement(await B.readFile(await f.arrayBuffer())); titular = titular || st.titular; stmts.push([f.name, st]); }
      } catch (e) { msgs.push({ err: true, t: `${f.name}: ${e.message}` }); }
    }
    if (titular && titular !== S.ajustes.titular) await N.upsert("ajustes", { datos: Object.assign({}, S.ajustes, { titular }) }, "user_id");
    const have = new Set(S.movs.map(m => m.id)), fresh = [];
    for (const [name, st] of stmts) {
      const sinClave = st.movimientos.filter(m => !have.has(m.id)), delBanco = B.matchUp(sinClave, S.movs.filter(m => m.origen === "banco" || m.origen === "manual"), 3);
      const nuevos = sinClave.filter(m => !delBanco.has(m));
      nuevos.forEach(m => { have.add(m.id); sort(m, titular, fixes); });
      fresh.push(...nuevos);
      const gaps = B.balanceBreaks(st.movimientos).length;
      msgs.push({ err: !!(gaps || st.omitidas), t: `${st.banco}: ${nuevos.length} nuevos, ${st.movimientos.length - nuevos.length} que ya estaban.` + (gaps ? ` El saldo no cuadra en ${gaps} puntos.` : "") + (st.omitidas ? ` ${st.omitidas} filas no se han podido leer.` : "") });
    }
    await store(fresh);
    for (const [name, st] of stmts.filter(([, st]) => st.saldoFinal != null)) {
      const v = r2(S.movs.concat(fresh).filter(m => m.banco === st.banco).reduce((a, m) => a + m.importe, 0));
      if (Math.abs(v - st.saldoFinal) > 0.005) msgs.push({ err: true, t: `${st.banco}: el extracto dice que tienes ${eur(st.saldoFinal)} y en la app salen ${eur(v)}. Descarga el extracto con todos los movimientos.` });
    }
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

  // ── Ventanas y volver atrás ───────────────────────────────
  // Cada pantalla o ventana que se abre es una capa. Volver (botón de la app o del móvil) quita la última.
  const capas = []; let foco = null, enHistorial = 0, moviendo = false;
  // El historial del navegador lleva una entrada por capa, para que el botón atrás del móvil haga lo mismo
  function cuadrar() {
    if (moviendo) return;
    while (enHistorial < capas.length) history.pushState({ capa: ++enHistorial }, "");
    if (enHistorial > capas.length) { moviendo = true; history.go(capas.length - enHistorial); }
  }
  window.addEventListener("popstate", e => {
    enHistorial = Math.min((e.state && e.state.capa) || 0, Math.max(enHistorial, capas.length));
    if (moviendo) moviendo = false; else while (capas.length > enHistorial) capas.pop().deshacer();
    cuadrar(); botones();
  });
  function atras() { if (!capas.length) return; capas.pop().deshacer(); cuadrar(); botones(); }
  function botones() {
    $("#atras").hidden = !capas.some(c => c.tipo === "vista") || $("#tabs").hidden;
    $("#atrasV").hidden = capas.filter(c => c.tipo === "ventana").length < 2;
  }
  // Abre una pantalla de detalle. «reabrir» vuelve a mostrar la ventana desde la que se entró
  function enter(view, { mes, f } = {}, reabrir) {
    quitarVentanas();
    const antes = { view: S.view, mes: S.mes, f: Object.assign({}, S.f), y: window.scrollY };
    capas.push({ tipo: "vista", deshacer() { hideSheet(); S.view = antes.view; S.mes = antes.mes; S.f = antes.f; render(); window.scrollTo(0, antes.y); if (reabrir) reabrir(); } });
    if (mes) S.mes = mes;
    S.f = Object.assign({ q: "", cat: "", banco: "", rev: false, limit: 80 }, f);
    go(view); cuadrar(); botones();
  }
  function openSheet(t, html) {
    const body = $("#sheetBody"), was = !$("#sheet").hidden;
    if (was) { // una ventana puede abrir otra: se guarda la de debajo tal como estaba
      const titulo = $("#sheetTitle").textContent, nodos = Array.from(body.childNodes), y = $(".sheet-panel").scrollTop;
      capas.push({ tipo: "ventana", deshacer() { $("#sheetTitle").textContent = titulo; body.replaceChildren(...nodos); $(".sheet-panel").scrollTop = y; } });
      body.replaceChildren();
    } else { foco = document.activeElement; capas.push({ tipo: "ventana", deshacer: hideSheet }); }
    $("#sheetTitle").textContent = t; body.innerHTML = html; $("#sheet").hidden = false; $(".sheet-panel").scrollTop = 0;
    document.body.classList.add("sheet-open"); cuadrar(); botones(); $("#sheet .icon-btn[data-close]").focus();
  }
  function hideSheet() { if ($("#sheet").hidden) return; $("#sheet").hidden = true; document.body.classList.remove("sheet-open"); if (foco && foco.isConnected) foco.focus(); }
  function quitarVentanas() { while (capas.length && capas[capas.length - 1].tipo === "ventana") capas.pop(); hideSheet(); }
  function closeSheet() { quitarVentanas(); cuadrar(); botones(); }
  function inicio() { capas.length = 0; hideSheet(); cuadrar(); botones(); }
  $$("[data-close]").forEach(b => b.onclick = closeSheet);
  $("#atras").onclick = atras; $("#atrasV").onclick = atras;
  document.addEventListener("keydown", e => { if (e.key === "Escape" && !$("#sheet").hidden) atras(); });
  $$("#tabs .tab").forEach(b => b.onclick = () => { inicio(); S.f = { q: "", cat: "", banco: "", rev: false, limit: 80 }; go(b.dataset.view); });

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
  aplicaTema(tema());
  if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});
  N.signedIn() ? start() : login();
})();
