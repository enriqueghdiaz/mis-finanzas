const test = require("node:test"), assert = require("node:assert/strict"), P = require("../js/presupuesto.js");
test("cálculo de importes con sumas y restas", () => {
  assert.equal(P.calc("90+12,50-3"), 99.5); assert.equal(P.calc("1.234,50"), 1234.5); assert.equal(P.calc("1.200"), 1200);
  assert.equal(P.calc("21.78"), 21.78); assert.equal(P.calc("0"), 0); assert.equal(P.calc("0,1+0,2"), 0.3);
  for (const x of ["", "abc", "5+", "1,2,3", "2*3", "--1"]) assert.ok(Number.isNaN(P.calc(x)), x);
});
test("un mes hereda el último presupuesto anterior", () => {
  const rows = [{ mes: "2027-01-01", v: 1 }, { mes: "2027-03-01", v: 3 }];
  assert.equal(P.vigente(rows, "2026-12").de, null); assert.equal(P.vigente(rows, "2027-02").de, "2027-01"); assert.deepEqual(P.vigente(rows, "2027-05").filas, [rows[1]]);
});
test("ahorro previsto: pasarse en una categoría lo reduce y no gastar no lo aumenta", () => {
  const base = { ingresos: 1800, devuelto: 0, plan: { a: 1000, b: 200 }, objetivo: 600, minimo: 450 };
  assert.deepEqual(P.estado({ ...base, gasto: { a: 100 } }), { total: 1200, gastado: 100, queda: 1100, ahorro: 600, usado: 0, nivel: "bien" });
  const m = P.estado({ ...base, gasto: { b: 300 } }); assert.equal(m.ahorro, 500); assert.equal(m.usado, 100); assert.equal(m.nivel, "margen");
  assert.equal(P.estado({ ...base, gasto: { c: 200 } }).nivel, "bajo");
  assert.equal(P.estado({ ...base, gasto: { b: 300 }, devuelto: 100 }).nivel, "bien");
});
