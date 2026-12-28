/* Mis Finanzas 2 — análisis y simulador (sin pantalla, para poder probarlos) */
(function (root) {
  const P = root.Presupuesto || require("./presupuesto.js");
  const r2 = v => Math.round((v + Number.EPSILON) * 100) / 100, dias = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
  const plain = s => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();

  // «GOOGLE*GOOGLE ONE» y «GOOGLE*G1SK» son el mismo comercio; en SumUp y similares, el comercio va detrás del asterisco
  function comercio(quien) {
    const s = plain(quien), i = s.indexOf("*");
    const t = i < 0 ? s : /^(SUMUP|SQ|PAYPAL|ZETTLE|IZ)\b/.test(s) ? s.slice(i) : s.slice(0, i);
    return t.replace(/[^A-Z.]+/g, " ").trim() || s;
  }
  const cobros = movs => movs.filter(m => m.importe < 0 && !/^(cajero|bizum)/.test(m.op) && m.categoria !== "Interno").sort((a, b) => a.fecha < b.fecha ? -1 : 1);

  // Pagos que se repiten cada mes por un importe parecido (al menos tres y aún activos)
  function recurrentes(movs, hoy) {
    const series = [];
    for (const m of cobros(movs)) {
      if (/^(Restaurantes|Supermercado|Ocio)$/.test(m.categoria)) continue;
      const k = comercio(m.quien), v = -m.importe;
      const s = series.find(s => { const u = s.pagos[s.pagos.length - 1], d = dias(u.fecha, m.fecha); return s.k === k && d >= 25 && d <= 37 && Math.abs(u.v - v) <= u.v * 0.25; });
      if (s) s.pagos.push({ fecha: m.fecha, v }); else series.push({ k, quien: m.quien, categoria: m.categoria, pagos: [{ fecha: m.fecha, v }] });
    }
    return series.filter(s => s.pagos.length >= 3 && dias(s.pagos[s.pagos.length - 1].fecha, hoy) <= 40).map(s => {
      const n = s.pagos.length, v = s.pagos[n - 1].v, antes = s.pagos[n - 2].v;
      return { quien: s.quien, categoria: s.categoria, v, veces: n, ultimo: s.pagos[n - 1].fecha, sube: v > antes * 1.01 + 0.05 ? r2(v - antes) : 0 };
    }).sort((a, b) => b.v - a.v);
  }

  // Varios cobros el mismo día de una web o una suscripción
  function repetidos(movs, hoy, desde = 45) {
    const by = {};
    cobros(movs).filter(m => dias(m.fecha, hoy) <= desde && (/\.(COM|ES|NET|APP|IO)\b/.test(plain(m.quien)) || m.categoria === "Suscripciones y cuotas")).forEach(m => { const k = comercio(m.quien) + "|" + m.fecha; (by[k] = by[k] || []).push(m); });
    return Object.values(by).filter(l => l.length > 1).map(l => ({ quien: l[0].quien, fecha: l[0].fecha, veces: l.length, total: r2(-l.reduce((a, m) => a + m.importe, 0)) }));
  }

  // Día en que sueles cobrar → fecha en que terminará este mes
  function finDeMes(mes, inicios) {
    const d = inicios.map(f => +f.slice(8)).filter(x => x > 15).sort((a, b) => a - b);
    return `${mes}-${String(d.length ? d[Math.floor(d.length / 2)] : 28).padStart(2, "0")}`;
  }

  // Partidas que van más deprisa que el mes
  function ritmo(partidas, inicio, fin, hoy) {
    const total = Math.max(1, dias(inicio, fin)), van = Math.min(total, Math.max(0, dias(inicio, hoy))), t = van / total, quedan = Math.max(1, total - van);
    const libre = r2(partidas.reduce((a, p) => a + Math.max(0, p.plan - p.gasto), 0));
    const deprisa = partidas.filter(p => p.gasto > p.plan || (p.plan > 0 && p.gasto / p.plan >= 0.5 && p.gasto / p.plan > t + 0.2)).map(p => ({ ...p, usado: p.plan ? p.gasto / p.plan : null, pasado: r2(Math.max(0, p.gasto - p.plan)) })).sort((a, b) => b.pasado - a.pasado || b.usado - a.usado);
    return { avance: t, quedan, libre, alDia: r2(libre / quedan), deprisa };
  }

  // Cuota mensual de un préstamo (sistema francés)
  function cuota(capital, tin, meses) {
    if (!(capital > 0)) return 0;
    const i = tin / 1200; return r2(i ? capital * i / (1 - Math.pow(1 + i, -meses)) : capital / meses);
  }
  // Compara el plan de huchas con y sin una compra
  function compra(huchas, plan, c) {
    const usar = Math.min(c.usar, (huchas.find(h => h.id === c.hucha) || { saldo: 0 }).saldo);
    const financiar = r2(Math.max(0, c.precio - c.ventas - usar)), sobra = r2(Math.max(0, c.ventas + usar - c.precio)), q = cuota(financiar, c.tin, c.meses), fijo = r2(c.nuevo - c.quitado);
    const resto = huchas.find(h => h.resto && h.estado === "activa");
    const hs = huchas.map(h => Object.assign({}, h, { saldo: r2(h.saldo - (h.id === c.hucha ? usar : 0) + (h === resto ? sobra : 0)), objetivo: h.id === c.hucha ? 0 : h.objetivo }));
    return {
      financiar, sobra, cuota: q, intereses: r2(Math.max(0, q * c.meses - financiar)), cambio: r2(-q - fijo), ahorro: r2(plan.ahorro - q - fijo),
      antes: P.simular(huchas, plan), despues: P.simular(hs, Object.assign({}, plan, { cambio: i => -(i < c.meses ? q : 0) - fijo }))
    };
  }

  const api = { comercio, recurrentes, repetidos, finDeMes, ritmo, cuota, compra };
  root.Analisis = api;
  if (typeof module !== "undefined") module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
