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

  const api = { calc, vigente, estado };
  root.Presupuesto = api;
  if (typeof module !== "undefined") module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
