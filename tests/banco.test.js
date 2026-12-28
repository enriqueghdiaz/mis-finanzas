// Datos inventados. Ejecutar con: node --test tests/
const test = require("node:test"), assert = require("node:assert");
const B = require("../js/banco.js");
const HEAD = [["Titular:", "PEREZ GARCIA LOPEZ ANA"], ["Fecha Operación", "Fecha Valor", "Concepto", "Importe", "Saldo"]];
const st = rows => B.parseStatement(HEAD.concat(rows));
const card = "4111111111111111";

test("lee compra, fecha real y oculta la tarjeta", () => {
  const m = st([[46000, 46000, `Google pay: COMPRA EN MERCADONA CENTRO, CON LA TARJETA : ${card} EL 2025-12-05 `, -7.37, 100]]).movimientos[0];
  assert.equal(m.quien, "MERCADONA CENTRO"); assert.equal(m.fechaCompra, "2025-12-05"); assert.equal(m.fecha, "2025-12-09");
  assert.ok(!JSON.stringify(m).includes(card));
  assert.equal(B.classify(m).categoria, "Supermercado");
});
test("oculta tarjetas con espacios", () => assert.ok(!/1111/.test(B.maskCards("x 4111 1111 1111 1111 y"))));
test("compras idénticas no se pierden y reimportar no duplica", () => {
  const r = [46000, 46000, "COMPRA EN ONCE, CON LA TARJETA : X EL 2025-12-05", -3, 0], a = st([r, r]).movimientos;
  assert.equal(new Set(a.map(m => m.id)).size, 2);
  assert.equal(B.merge(a, st([r, r]).movimientos).length, 2);
});
test("traspaso propio es interno aunque falten acentos; otra persona no", () => {
  const c = (t, i) => B.classify({ banco: "Openbank", importe: i, ...(d => ({ op: d.op, quien: d.who, nota: d.note }))(B.describe(t)) }, { titular: "PEREZ GARCIA LOPEZ ANA" });
  assert.equal(c("TRANSFERENCIA INMEDIATA A FAVOR DE Ana Pérez-García López CONCEPTO Traspaso", -50).categoria, "Interno");
  assert.equal(c("TRANSFERENCIA INMEDIATA DE ANA P REZ GARC A LOPEZ CONCEPTO Traspaso", 50).categoria, "Interno");
  assert.equal(c("TRANSFERENCIA INMEDIATA A FAVOR DE Luis López CONCEPTO Boda", -50).confianza, "revisar");
  assert.equal(c("TRANSFERENCIA DE EMPRESA SL, CONCEPTO Salario Abril", 1500).categoria, "Nómina");
});
test("empareja las dos caras de un traspaso una sola vez", () => {
  const x = (id, banco, fecha, importe) => ({ id, banco, fecha, importe, categoria: "Interno" });
  const l = B.pairTransfers([x("a", "Openbank", "2026-01-01", -100), x("b", "MyInvestor", "2026-01-02", 100), x("c", "Openbank", "2026-01-02", -100)]);
  assert.equal(l.filter(m => m.pareja).length, 2);
});
test("cuadre de saldos e importes en texto español", () => {
  const l = st([["02/01/2026", "02/01/2026", "OTRO", "-1.000,50", 10], ["01/01/2026", "01/01/2026", "OTRO", 5, 1010.5]]).movimientos;
  assert.equal(l[0].importe, -1000.5); assert.deepEqual(B.balanceBreaks(l), []);
  l[1].saldo = 9; assert.equal(B.balanceBreaks(l).length, 1);
});
test("las reglas propias mandan", () => assert.equal(B.classify({ op: "compra", quien: "LIDL", importe: -1 }, { rules: [{ quien: "^LIDL", categoria: "Ocio" }] }).categoria, "Ocio"));
test("rechaza archivos desconocidos", () => assert.throws(() => B.parseStatement([["a"]]), /formato/));
test("reglas con importe mínimo y correcciones de un solo movimiento", () => {
  const o = { rules: [{ quien: "^LUIS P$", op: "bizum-enviado", min: 100, categoria: "Casa" }], fixes: { x: "Salud" } }, b = i => ({ op: "bizum-enviado", quien: "Luis P", importe: i });
  assert.equal(B.classify(b(-100), o).categoria, "Casa"); assert.equal(B.classify(b(-40), o).confianza, "revisar");
  assert.equal(B.classify({ ...b(-100), id: "x" }, o).categoria, "Salud");
});
test("cada cuenta cambia de mes con su propio cobro", () => {
  const p = (fecha, banco, categoria) => ({ fecha, banco, categoria, importe: 100 }), g = (fecha, banco) => ({ fecha, banco, importe: -1, categoria: "Otros" });
  const l = B.periods([p("2026-10-24", "Edenred", "Dietas"), p("2026-10-28", "Openbank", "Nómina"), p("2026-11-24", "Edenred", "Dietas"), p("2026-11-28", "Openbank", "Nómina")], "2026-11-29");
  assert.equal(B.periodOf(g("2026-11-25", "Edenred"), l), "2026-12");
  assert.equal(B.periodOf(g("2026-11-25", "Openbank"), l), "2026-11");
  assert.equal(B.periodOf(g("2026-11-28", "Openbank"), l), "2026-12");
  assert.equal(B.periodOf(g("2026-11-27", "MyInvestor"), l), "2026-11");
  assert.equal(B.periodOf({ ...g("2026-11-29", "Openbank"), fechaCompra: "2026-11-27" }, l), "2026-11");
});
test("nómina con retraso, doble cobro y mes sin nómina", () => {
  const n = fecha => ({ fecha, banco: "Openbank", categoria: "Nómina", importe: 1 }), d = (l, t) => B.periods(l, t).nomina.map(x => x.desde);
  assert.deepEqual(d([n("2026-03-30")], "2026-05-02"), ["2026-03-01", "2026-03-30"]); // sin cobrar aún, sigue siendo abril
  assert.deepEqual(d([n("2026-02-25"), n("2026-02-27")], "2026-03-02"), ["2026-02-01", "2026-02-25"]);
  assert.deepEqual(d([n("2026-01-28"), n("2026-03-28")], "2026-04-02"), ["2026-01-01", "2026-01-28", "2026-03-01", "2026-03-28"]);
});
test("extracto de Edenred: recarga, consumo y saldo", () => {
  const e = B.parseStatement([["Saldo:", "29,48"], ["Fecha", "Detalle movimiento", "Tipo", "Importe"], ["2026-12-20 20:53:57", "BAR UNO - C. MAYOR 1, SEVILLA", "Consumo", -28.45], ["2026-12-18 00:04:27", "RECARGA", "Recarga", 55]]);
  assert.equal(e.banco, "Edenred"); assert.equal(e.saldoFinal, 29.48);
  const [a, b] = e.movimientos;
  assert.equal(a.quien, "BAR UNO"); assert.equal(a.fecha, "2026-12-20");
  assert.equal(B.classify(a).categoria, "Restaurantes"); assert.equal(B.classify(b).categoria, "Dietas");
});
test("movimientos del banco: enlaza lo importado, añade lo nuevo y no repite", () => {
  const api = (ref, fecha, importe, texto) => ({ ref, fecha, importe, texto, otro: "", saldo: null });
  const ya = st([[46000, 46000, "COMPRA EN BAR, CON LA TARJETA : X EL 2025-12-08", -5, 0], [46000, 46000, "COMPRA EN CINE, CON LA TARJETA : X EL 2025-12-08", -5, 0]]).movimientos;
  const inc = B.fromApi([api("r1", "2025-12-09", -5, "COMPRA EN CINE"), api("r2", "2025-12-09", -5, "COMPRA EN BAR"), api("r3", "2025-12-10", -5, "COMPRA EN BAR"), api("r4", "2025-12-10", -9, `COMPRA EN X TARJETA ${card}`)], "Openbank");
  const r = B.reconcile(ya, inc);
  assert.deepEqual(r.enlazados.map(e => [e.mov.quien, e.ref]).sort(), [["BAR", "r2"], ["CINE", "r1"]]);
  assert.deepEqual(r.nuevos.map(m => m.ref), ["r3", "r4"]);
  assert.ok(!JSON.stringify(inc).includes(card));
  r.enlazados.forEach(e => e.mov.ref = e.ref);
  const todo = ya.concat(r.nuevos);
  assert.deepEqual(B.reconcile(todo, inc), { nuevos: [], enlazados: [] });
  // el banco cambia una referencia: se vuelve a enlazar, no se duplica
  const otra = B.fromApi([api("zz", "2025-12-10", -9, "COMPRA EN X")], "Openbank"), q = B.reconcile(todo, otra);
  assert.equal(q.nuevos.length, 0); assert.equal(q.enlazados[0].mov.ref, "r4");
});
test("dos movimientos del banco idénticos y sin referencia son dos", () => {
  const t = { ref: null, fecha: "2025-12-09", importe: -3, texto: "ONCE", otro: "" };
  assert.equal(new Set(B.fromApi([t, t], "Openbank").map(m => m.id)).size, 2);
});
test("saldo de la cuenta sin saber el orden dentro del día", () => {
  const m = (fecha, importe, saldo, origen = "extracto") => ({ fecha, importe, saldo, origen });
  const l = [m("2026-01-02", -40, 60), m("2026-01-02", 40, 100), m("2026-01-02", -10, 50), m("2026-01-01", 100, 60)];
  assert.deepEqual(B.saldoCuenta(l), { v: 50, fecha: "2026-01-02" });
  assert.deepEqual(B.saldoCuenta(l.slice().reverse()), { v: 50, fecha: "2026-01-02" });
  // Lo del banco sin saldo se suma; lo apuntado a mano y lo anterior, no
  assert.deepEqual(B.saldoCuenta(l.concat(m("2026-01-03", -5.5, null, "banco"), m("2026-01-03", -7, null, "manual"), m("2026-01-01", -9, null, "banco"))), { v: 44.5, fecha: "2026-01-03" });
  // El día acaba como empezó
  assert.equal(B.saldoCuenta([m("2026-01-02", -40, 60), m("2026-01-02", 40, 100), m("2026-01-01", 1, 100)]).v, 100);
  assert.equal(B.saldoCuenta([m("2026-01-02", -40, null)]), null);
});
test("csv: separadores, comillas, codificación y mismo movimiento que en el Excel", async () => {
  const buf = (t, e = "utf8") => { const b = Buffer.from(t, e); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
  const x = B.parseStatement([["Saldo:", "26,55"], ["Fecha", "Detalle movimiento", "Tipo", "Importe"], ["2026-01-20 20:53:57", 'CAFÉ "EL SOL"; CENTRO', "Consumo", -28.45], ["2026-01-18 00:04:27", "RECARGA", "Recarga", 1055]]);
  const a = 'Saldo:;"26,55"\r\nFecha;Detalle movimiento;Tipo;Importe\r\n20/01/2026 20:53;"CAFÉ ""EL SOL""; CENTRO";Consumo;-28,45 €\r\n\r\n18/01/2026;RECARGA;Recarga;1.055,00\r\n';
  const b = '"Fecha","Detalle movimiento","Tipo","Importe"\n"2026-01-20 20:53:57","CAFÉ ""EL SOL""; CENTRO","Consumo","-28.45"\n"2026-01-18","RECARGA","Recarga","1,055.00"';
  for (const [t, e] of [[a, "utf8"], [a.replace(/€/g, ""), "latin1"], ["\ufeff" + b, "utf8"]]) assert.deepEqual(B.parseStatement(await B.readFile(buf(t, e))).movimientos, x.movimientos);
  assert.equal(B.parseStatement(await B.readFile(buf(a))).saldoFinal, 26.55);
  assert.equal(B.parseStatement(await B.readFile(buf(b))).saldoFinal, null);
  assert.equal(B.parseStatement(await B.readFile(buf(b.replace(/,"(Tipo|Consumo|Recarga)"/g, "")))).banco, "Edenred");
});
