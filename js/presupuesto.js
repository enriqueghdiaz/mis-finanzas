/* Mis Finanzas 2 — cálculos del presupuesto (sin pantalla, para poder probarlos) */
(function (root) {
  const r2 = v => Math.round((v + Number.EPSILON) * 100) / 100;

  // «90+12,50-3» → 99.5. Si no se entiende, NaN
  function calc(text) {
    const s = String(text == null ? "" : text).replace(/[\s€]/g, "").replace(/−/g, "-");
    if (!/^[+-]?\d[\d.,]*([+-]\d[\d.,]*)*$/.test(s)) return NaN;
    return r2(s.match(/[+-]?[\d.,]+/g).reduce((a, p) => {
      // Con coma, los puntos son de millares; sin coma, «1.200» también
      const n = p.includes(",") || /^[+-]?\d{1,3}(\.\d{3})+$/.test(p) ? p.replace(/\./g, "").replace(",", ".") : p;
      return a + Number(n);
    }, 0));
  }

  // Un mes sin presupuesto propio usa el último anterior que lo tenga
  function vigente(rows, mes) {
    const de = rows.map(r => r.mes.slice(0, 7)).filter(k => k <= mes).sort().pop() || null;
    return { de, filas: rows.filter(r => r.mes.slice(0, 7) === de) };
  }

  // Cada categoría gastará al menos lo previsto; si ya se ha pasado, cuenta lo gastado
  function estado({ ingresos, devuelto, gasto, plan, objetivo, minimo }) {
    const ids = Array.from(new Set(Object.keys(gasto).concat(Object.keys(plan))));
    const total = ids.reduce((a, id) => a + (plan[id] || 0), 0), gastado = ids.reduce((a, id) => a + (gasto[id] || 0), 0);
    const ahorro = r2(ingresos + devuelto - ids.reduce((a, id) => a + Math.max(plan[id] || 0, gasto[id] || 0), 0));
    return {
      total: r2(total), gastado: r2(gastado), queda: r2(total - gastado + devuelto), ahorro,
      usado: r2(Math.max(0, objetivo - ahorro)), nivel: ahorro >= objetivo - 0.005 ? "bien" : ahorro >= minimo - 0.005 ? "margen" : "bajo"
    };
  }

  const mesMas = (k, n) => { const t = +k.slice(0, 4) * 12 + +k.slice(5, 7) - 1 + n; return `${Math.floor(t / 12)}-${String(t % 12 + 1).padStart(2, "0")}`; };

  // Reparte el ahorro del mes: primero los aportes fijos, por orden, y lo que queda a la hucha «resto».
  // Una hucha con objetivo no recibe más de lo que le falta. Los recibos van aparte, no salen del ahorro.
  function reparto(huchas, ahorro) {
    let left = ahorro; const out = {};
    const falta = h => h.objetivo > 0 ? Math.max(0, h.objetivo - h.saldo) : Infinity;
    const act = huchas.filter(h => h.estado === "activa");
    act.filter(h => h.tipo === "recibos").forEach(h => out[h.id] = r2(h.aporte));
    act.filter(h => h.tipo !== "recibos" && !h.resto).forEach(h => { const v = r2(Math.min(h.aporte, falta(h), left)); out[h.id] = v; left = r2(left - v); });
    const r = act.find(h => h.tipo !== "recibos" && h.resto);
    if (r) { const v = r2(Math.min(left, falta(r))); out[r.id] = v; left = r2(left - v); }
    return { out, sobra: left };
  }

  // Mes en que cada hucha llega a su objetivo si se cumple el plan. La subida se aplica cada enero, abril, julio y octubre
  function simular(huchas, { ahorro, subida = 0, desde, meses = 240 }) {
    const hs = huchas.map(h => Object.assign({}, h)), fin = {};
    let a = ahorro;
    hs.forEach(h => { if (h.objetivo > 0 && h.saldo >= h.objetivo - 0.005) fin[h.id] = "ya"; });
    for (let i = 0, k = desde; i < meses; i++, k = mesMas(k, 1)) {
      if (i && (+k.slice(5) - 1) % 3 === 0) a += subida;
      const { out } = reparto(hs, a);
      hs.forEach(h => { h.saldo = r2(h.saldo + (out[h.id] || 0)); if (h.tipo !== "recibos" && h.objetivo > 0 && !fin[h.id] && h.saldo >= h.objetivo - 0.005) fin[h.id] = k; });
    }
    return fin;
  }

  // Próximos recibos en orden, y el primero que la hucha no podría pagar con su aporte mensual
  function recibos(h, desde, aportado) {
    const list = [];
    for (let i = 0, saldo = h.saldo; i < 12; i++) {
      const k = mesMas(desde, i);
      if (i || !aportado) saldo += h.aporte;
      (h.desglose || []).filter(d => +d.mes === +k.slice(5) && d.pagado !== k).forEach(d => { saldo -= d.v; list.push(Object.assign({}, d, { k, falta: r2(Math.max(0, -saldo)) })); });
    }
    return { list, falta: list.find(x => x.falta > 0) || null };
  }

  // Reparte lo que sobra al cerrar el mes: a una hucha hasta un tope y el resto a otra
  function cierre(sobra, saldo, hasta) {
    if (!(sobra > 0)) return [0, 0];
    const a = r2(Math.min(sobra, Math.max(0, hasta - saldo)));
    return [a, r2(sobra - a)];
  }

  const api = { cierre, calc, vigente, estado, mesMas, reparto, simular, recibos };
  root.Presupuesto = api;
  if (typeof module !== "undefined") module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
