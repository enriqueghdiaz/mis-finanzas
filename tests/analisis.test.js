// Datos inventados. Ejecutar con: node --test tests/*.test.js
const test = require("node:test"), assert = require("node:assert/strict"), A = require("../js/analisis.js");
const m = (fecha, importe, quien, categoria = "Suscripciones y cuotas", op = "compra") => ({ fecha, importe, quien, categoria, op });
test("reconoce el comercio aunque cambie el texto", () => {
  assert.equal(A.comercio("GOOGLE*GOOGLE ONE"), A.comercio("GOOGLE*G1SK002M")); assert.notEqual(A.comercio("SumUp *BAR UNO"), A.comercio("SumUp *BAR DOS"));
});
test("pagos recurrentes: importe parecido cada mes, subidas y bajas", () => {
  const L = [m("2026-09-05", -10, "TELE"), m("2026-10-05", -10, "TELE"), m("2026-11-06", -10, "TELE"), m("2026-12-05", -12, "TELE"),
    m("2026-10-09", -8, "MUTUA", "Seguros"), m("2026-10-10", -140, "MUTUA", "Seguros"), m("2026-11-09", -8, "MUTUA", "Seguros"), m("2026-12-09", -8, "MUTUA", "Seguros"),
    m("2026-01-05", -9, "VIEJA"), m("2026-02-05", -9, "VIEJA"), m("2026-03-05", -9, "VIEJA"), m("2026-10-01", -10, "BAR", "Restaurantes"), m("2026-11-01", -10, "BAR", "Restaurantes"), m("2026-12-01", -10, "BAR", "Restaurantes")];
  assert.deepEqual(A.recurrentes(L, "2026-12-20").map(x => [x.quien, x.v, x.veces, x.sube]), [["TELE", 12, 4, 2], ["MUTUA", 8, 3, 0]]);
});
test("cobros repetidos el mismo día", () => {
  const r = A.repetidos([m("2026-12-01", -20, "x.com", "Salud"), m("2026-12-01", -30, "x.com", "Salud"), m("2026-12-01", -1, "PARKING", "Transporte"), m("2026-12-01", -1, "PARKING", "Transporte")], "2026-12-20");
  assert.deepEqual(r, [{ quien: "x.com", fecha: "2026-12-01", veces: 2, total: 50 }]);
});
test("ritmo del mes", () => {
  assert.equal(A.finDeMes("2027-01", ["2026-10-26", "2026-11-26", "2026-12-21", "2026-09-01"]), "2027-01-26");
  const r = A.ritmo([{ nombre: "a", plan: 100, gasto: 90 }, { nombre: "b", plan: 100, gasto: 30 }, { nombre: "c", plan: 10, gasto: 15 }], "2027-01-01", "2027-01-31", "2027-01-11");
  assert.equal(r.quedan, 20); assert.equal(r.libre, 80); assert.equal(r.alDia, 4); assert.deepEqual(r.deprisa.map(x => x.nombre), ["c", "a"]);
});
test("cuota y efecto de una compra en las huchas", () => {
  assert.equal(A.cuota(1000, 0, 10), 100); assert.equal(A.cuota(10000, 6, 12), 860.66); assert.equal(A.cuota(0, 5, 12), 0);
  const h = (id, saldo, objetivo, o) => ({ id, saldo, objetivo, aporte: 0, resto: false, tipo: "meta", estado: "activa", ...o }), hs = [h("moto", 500, 500), h("viaje", 0, 1000, { resto: true })], p = { ahorro: 100, desde: "2027-01" };
  const r = A.compra(hs, p, { precio: 1500, ventas: 500, hucha: "moto", usar: 500, tin: 0, meses: 10, nuevo: 0, quitado: 0 });
  assert.equal(r.financiar, 500); assert.equal(r.cuota, 50); assert.equal(r.ahorro, 50); assert.equal(r.antes.viaje, "2027-10"); assert.equal(r.despues.viaje, "2028-03");
  const s = A.compra(hs, p, { precio: 400, ventas: 100, hucha: "moto", usar: 500, tin: 8, meses: 10, nuevo: 10, quitado: 30 });
  assert.equal(s.sobra, 200); assert.equal(s.cuota, 0); assert.equal(s.ahorro, 120); assert.equal(s.despues.viaje, "2027-07");
});
