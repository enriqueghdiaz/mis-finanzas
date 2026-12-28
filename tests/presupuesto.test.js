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
const H = (id, o) => ({ id, tipo: "meta", objetivo: 0, aporte: 0, resto: false, estado: "activa", saldo: 0, desglose: [], ...o });
test("reparte el ahorro: fijos, resto y recibos aparte", () => {
  const hs = [H("coche", { aporte: 200, objetivo: 1000, saldo: 900 }), H("vac", { aporte: 100 }), H("boda", { resto: true, objetivo: 9000 }), H("rec", { tipo: "recibos", aporte: 72 }), H("p", { aporte: 50, estado: "pausada" })];
  assert.deepEqual(P.reparto(hs, 600), { out: { rec: 72, coche: 100, vac: 100, boda: 400 }, sobra: 0 });
  assert.deepEqual(P.reparto(hs, 150).out, { rec: 72, coche: 100, vac: 50, boda: 0 });
  assert.equal(P.reparto(hs.filter(h => h.id !== "boda"), 600).sobra, 400);
});
test("calcula cuándo se llega a cada objetivo", () => {
  const hs = [H("a", { aporte: 100, objetivo: 300 }), H("b", { resto: true, objetivo: 1000 }), H("c", { objetivo: 5, saldo: 5 }), H("d", { objetivo: 9 })];
  assert.deepEqual(P.simular(hs, { ahorro: 200, desde: "2026-11", meses: 60 }), { a: "2027-01", b: "2027-05", c: "ya" });
  assert.equal(P.simular(hs, { ahorro: 200, subida: 100, desde: "2026-11" }).b, "2027-03");
});
test("avisa del primer recibo que la hucha no cubriría", () => {
  const h = H("r", { tipo: "recibos", aporte: 10, desglose: [{ n: "x", v: 25, mes: 3 }, { n: "y", v: 40, mes: 6 }] });
  const r = P.recibos(h, "2027-01", false); assert.equal(r.list[0].k, "2027-03"); assert.equal(r.list[0].falta, 0); assert.equal(r.falta.n, "y"); assert.equal(r.falta.falta, 5);
  assert.equal(P.recibos({ ...h, desglose: [{ n: "x", v: 25, mes: 1, pagado: "2027-01" }] }, "2027-01", true).list.length, 0);
});
test("cierre de mes: primero hasta el tope y después a la otra hucha", () => {
  assert.deepEqual(P.cierre(150, 1800, 2400), [150, 0]); assert.deepEqual(P.cierre(150, 2350, 2400), [50, 100]);
  assert.deepEqual(P.cierre(150, 3000, 2400), [0, 150]); assert.deepEqual(P.cierre(-20, 0, 2400), [0, 0]);
});
test("cambiar un presupuesto solo un mes o en adelante", () => {
  const f = (mes, id, importe) => ({ mes: mes + "-01", categoria_id: id, importe, nota: "", desglose: [] }), base = [f("2027-01", "a", 10), f("2027-01", "b", 20)], n = importe => ({ importe, nota: "", desglose: [] });
  const guarda = (rows, out) => rows.filter(r => !out.some(o => o.mes === r.mes && o.categoria_id === r.categoria_id)).concat(out), v = (rows, k, id) => P.vigente(rows, k).filas.find(r => r.categoria_id === id).importe;
  const uno = guarda(base, P.cambiar(base, "2027-06", "a", n(99), true));
  assert.deepEqual(["2027-05", "2027-06", "2027-07"].map(k => v(uno, k, "a")), [10, 99, 10]); assert.equal(v(uno, "2027-06", "b"), 20);
  const dos = guarda(uno, P.cambiar(uno, "2027-03", "a", n(15), false));
  assert.deepEqual(["2027-02", "2027-03", "2027-05", "2027-06", "2027-07"].map(k => v(dos, k, "a")), [10, 15, 15, 99, 15]);
  const tres = guarda(dos, P.cambiar(dos, "2027-01", "c", n(5), false)); assert.equal(v(tres, "2027-08", "c"), 5);
});
test("ahorro con subida trimestral", () => {
  const o = { ahorro: 600, subida: 50, desde: "2027-01" }; assert.deepEqual(["2027-01", "2027-03", "2027-04", "2027-12", "2028-01"].map(k => P.ahorroDe(k, o)), [600, 600, 650, 750, 800]);
});
test("un gasto en efectivo sale de las retiradas del cajero", () => {
  const R = [{ rid: "a", fecha: "2026-12-05", mes: "2026-12", libre: 50 }, { rid: "b", fecha: "2026-12-10", mes: "2026-12", libre: 20 }, { rid: "c", fecha: "2026-11-25", mes: "2026-11", libre: 30 }, { rid: "d", fecha: "2026-06-01", mes: "2026-06", libre: 99 }];
  assert.deepEqual(P.desdeCajero(R, "2026-12", "2026-12-12", 10), { partes: [{ rid: "b", v: 10 }], falta: 0 });
  assert.deepEqual(P.desdeCajero(R, "2026-12", "2026-12-12", 120), { partes: [{ rid: "b", v: 20 }, { rid: "a", v: 50 }, { rid: "c", v: 30 }], falta: 20 });
  assert.deepEqual(P.desdeCajero([], "2026-12", "2026-12-12", 5), { partes: [], falta: 5 });
});
