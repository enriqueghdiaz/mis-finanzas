/* Importación de extractos bancarios (.xlsx): lectura, limpieza y categorías.
   Todo se procesa en el dispositivo. Los números de tarjeta se eliminan al leer. */
(function (root) {
  // ── Lector mínimo de .xlsx (ZIP + XML), sin librerías ──────
  const unxml = s => s.replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");

  async function unzip(buffer) {
    const u8 = new Uint8Array(buffer), dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength), td = new TextDecoder();
    let e = u8.length - 22;
    while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) throw new Error("El archivo no es un Excel (.xlsx) válido.");
    const files = {}, n = dv.getUint16(e + 10, true);
    let p = dv.getUint32(e + 16, true);
    for (let i = 0; i < n; i++) {
      const method = dv.getUint16(p + 10, true), size = dv.getUint32(p + 20, true);
      const nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), off = dv.getUint32(p + 42, true);
      const name = td.decode(u8.subarray(p + 46, p + 46 + nl));
      const start = off + 30 + dv.getUint16(off + 26, true) + dv.getUint16(off + 28, true);
      files[name] = { method, data: u8.subarray(start, start + size) };
      p += 46 + nl + xl + cl;
    }
    return async name => {
      const f = files[name];
      if (!f) return null;
      if (f.method === 0) return td.decode(f.data);
      const st = new Blob([f.data]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
      return td.decode(await new Response(st).arrayBuffer());
    };
  }

  const texts = xml => Array.from(xml.matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?t>/g), m => unxml(m[1])).join("");

  async function readXlsx(buffer) {
    const get = await unzip(buffer);
    const ss = await get("xl/sharedStrings.xml");
    const shared = ss ? Array.from(ss.matchAll(/<(?:\w+:)?si>([\s\S]*?)<\/(?:\w+:)?si>/g), m => texts(m[1])) : [];
    const xml = await get("xl/worksheets/sheet1.xml") || await get("xl/worksheets/sheet.xml");
    if (!xml) throw new Error("No encuentro la hoja de movimientos.");
    return Array.from(xml.matchAll(/<(?:\w+:)?row\b[^>]*?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?row>)/g), r =>
      Array.from((r[1] || "").matchAll(/<(?:\w+:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g), c => {
        const type = (/\bt="(\w+)"/.exec(c[1]) || [])[1], body = c[2] || "";
        if (type === "inlineStr") return texts(body);
        const v = (/<(?:\w+:)?v[^>]*>([\s\S]*?)<\/(?:\w+:)?v>/.exec(body) || [])[1];
        if (v == null) return "";
        return type === "s" ? shared[+v] : type === "str" || type === "d" ? unxml(v) : +v;
      }).filter(v => v !== ""));
  }

  // ── Lector de .csv: separado por ; , o tabulador, en UTF-8 o en el formato antiguo de Windows ──
  function readCsv(buffer) {
    let t; try { t = new TextDecoder("utf-8", { fatal: true }).decode(buffer); } catch (e) { t = new TextDecoder("windows-1252").decode(buffer); }
    t = t.replace(/^\ufeff/, "");
    const cab = t.split(/\r?\n/).find(l => /importe/i.test(l) && /concepto|detalle/i.test(l)) || "";
    const sep = [";", "\t", ","].sort((a, b) => cab.split(b).length - cab.split(a).length)[0];
    const rows = []; let r = [], c = "", q = false;
    const celda = () => { r.push(c.trim()); c = ""; }, fila = () => { celda(); if (r.some(Boolean)) rows.push(r); r = []; };
    for (let i = 0; i < t.length; i++) {
      const x = t[i];
      if (q) { if (x !== '"') c += x; else if (t[i + 1] === '"') { c += x; i++; } else q = false; }
      else if (x === '"' && !c.trim()) { q = true; c = ""; }
      else if (x === sep) celda();
      else if (x === "\n") fila();
      else if (x !== "\r") c += x;
    }
    fila();
    return rows;
  }
  async function readFile(buffer) {
    const u = new Uint8Array(buffer);
    if (u[0] === 0x50 && u[1] === 0x4b) return readXlsx(buffer);
    if (u[0] === 0xd0 && u[1] === 0xcf) throw new Error("Es un Excel antiguo (.xls). Guárdalo como .xlsx o .csv.");
    return readCsv(buffer);
  }

  // ── Limpieza ───────────────────────────────────────────────
  const plain = s => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
  const maskCards = s => String(s).replace(/\b(?:\d[ -]?){12,18}\d\b/g, "[tarjeta]");
  function toISO(v) {
    if (typeof v === "number") return new Date(Date.UTC(1899, 11, 30) + Math.floor(v) * 864e5).toISOString().slice(0, 10);
    const s = String(v).trim(), m = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4}|\d{2})(?!\d)/.exec(s);
    if (m) return `${m[3].length < 4 ? "20" + m[3] : m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
    return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null;
  }
  function toNum(v) {
    if (typeof v === "number") return v;
    let s = String(v).replace(/\u2212/g, "-").replace(/[^\d.,-]/g, "");
    if (s.includes(",") && s.lastIndexOf(".") > s.lastIndexOf(",")) s = s.replace(/,/g, "");
    if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
    return s === "" ? NaN : +s;
  }

  // De la frase del banco saca la operación, el comercio o persona y la nota
  function describe(raw) {
    const c = maskCards(raw).replace(/\s+/g, " ").trim();
    let m;
    const adjust = /^REGULARIZACION /i.test(c), s = c.replace(/^REGULARIZACION /i, "").replace(/^Google pay: /i, "");
    if ((m = /^COMPRA EN (.+?)(?:, CON LA TARJETA.*?(?: EL (\d{4}-\d{2}-\d{2}))?)?$/i.exec(s))) return { op: adjust ? "devolucion" : "compra", who: m[1], date: m[2] };
    if (/^ABONO EN LA TARJETA/i.test(s)) return { op: "devolucion", who: "Abono en tarjeta", date: (/EL (\d{4}-\d{2}-\d{2})/.exec(s) || [])[1] };
    if (/^DISPOSICION EN CAJERO/i.test(s)) return { op: "cajero", who: "Cajero", date: (/EL (\d{4}-\d{2}-\d{2})/.exec(s) || [])[1] };
    if ((m = /^BIZUM (A FAVOR DE|DE) (.+?) CONCEPTO:? ?(.*)$/i.exec(s))) return { op: /FAVOR/i.test(m[1]) ? "bizum-enviado" : "bizum-recibido", who: m[2], note: /^sin concepto$/i.test(m[3]) ? "" : m[3] };
    if ((m = /^RECIBO (.+?) N\S? ?RECIBO/i.exec(s))) return { op: "recibo", who: m[1] };
    if (/^LIQUIDACION PERIODICA PRESTAMO/i.test(s)) return { op: "prestamo", who: "Préstamo" };
    if ((m = /^TRANSFERENCIA (?:INMEDIATA )?(A FAVOR DE|DE) (.+?),? CONCEPTO ?(.*)$/i.exec(s))) return { op: "transferencia", who: m[2], note: m[3] };
    return { op: "otro", who: s };
  }

  // ── Extracto → movimientos ─────────────────────────────────
  const TEXT_COL = /^(concepto|detalle movimiento)$/i;
  function parseStatement(rows) {
    const h = rows.findIndex(r => r.some(c => TEXT_COL.test(c)) && r.some(c => /^importe$/i.test(c)));
    if (h < 0) throw new Error("No reconozco el formato: faltan las columnas de concepto e importe.");
    const col = re => rows[h].findIndex(c => re.test(String(c)));
    // «Ã³» es una «ó» mal codificada (así exporta MyInvestor)
    const iDate = col(/^fecha( (de )?operaci.*)?$/i), iText = col(TEXT_COL), iType = col(/^tipo$/i), iAmt = col(/^importe$/i), iBal = col(/^saldo$/i);
    const bank = iType >= 0 || /detalle/i.test(rows[h][iText]) ? "Edenred" : iBal >= 0 ? "Openbank" : "MyInvestor";
    const total = bank === "Edenred" ? toNum((rows.slice(0, h).find(r => /^saldo/i.test(r[0])) || [])[1] ?? "") : NaN;
    const holder = rows.slice(0, h).map(r => { const i = r.findIndex(c => /^titular/i.test(c)); return i < 0 ? "" : r[i + 1] || ""; }).find(Boolean) || "";
    const seen = {}, list = [];
    let skipped = 0;
    for (const r of rows.slice(h + 1)) {
      if (!r.length) continue;
      const fecha = toISO(r[iDate]), importe = toNum(r[iAmt]);
      if (!fecha || !isFinite(importe)) { skipped++; continue; }
      const concepto = maskCards(r[iText]).trim(), d = bank === "Edenred" ? { op: /recarga/i.test(iType >= 0 ? r[iType] : concepto) ? "recarga" : "compra", who: concepto.split(" - ")[0] } : describe(concepto);
      const base = [bank, fecha, importe.toFixed(2), plain(concepto)].join("|");
      seen[base] = (seen[base] || 0) + 1; // dos compras idénticas el mismo día son dos movimientos
      list.push({ id: base + "|" + seen[base], banco: bank, fecha, fechaCompra: d.date || fecha, concepto, op: d.op, quien: d.who, nota: d.note || "", importe, saldo: iBal >= 0 ? toNum(r[iBal]) : null });
    }
    return { banco: bank, titular: holder, movimientos: list, omitidas: skipped, saldoFinal: isFinite(total) ? total : null };
  }

  // Comprueba que cada saldo cuadra con el siguiente (extracto del más reciente al más antiguo)
  function balanceBreaks(list) {
    const out = [];
    for (let i = 0; i + 1 < list.length; i++) if (list[i].saldo != null && Math.abs(list[i].saldo - list[i].importe - list[i + 1].saldo) > 0.005) out.push(list[i].id);
    return out;
  }

  // ── Categorías ─────────────────────────────────────────────
  // [patrón sobre el comercio, categoría, subcategoría]. Gana la primera coincidencia.
  const RULES = [
    [/REVOLUT/, "Interno", "Traspaso a Revolut"],
    [/ANTHROPIC|GOOGLE\*|TRADINGVIEW|NAME-CHEAP|MASSIVE\.COM|NETFLIX|SPOTIFY|MEDIA MARKT PROTECT/, "Suscripciones y cuotas", "Suscripciones"],
    [/^ASOCIACION/, "Suscripciones y cuotas", "Cuotas"],
    [/MUTUA MADRI|ADESLAS|SEGURO/, "Seguros", ""],
    [/WAYLET|REPSOL|MOEVE|CEPSA|CEDIPSA|GALP|\bBP\b|^EESS|^E\.S\.|GASOLIN|BENCIR|ECONOIL|GOMOIL|ISBILYA/, "Transporte", "Combustible"],
    [/PARKING|APARCAMIENTO|PARQ\.|AUTOPISTA|^AP-\d|AUDASA/, "Transporte", "Aparcamiento y peajes"],
    [/NORAUTO|MOTOCARD|MOTOR PARTS|^ITV|AIR.?SERV|DGT /, "Transporte", "Vehículo"],
    [/^METRO |TUSSAM|UBER(?! ?EATS)|CABIFY|RENFE|\bTAXI/, "Transporte", "Transporte público y taxi"],
    [/MERCADONA|^LIDL|^ALDI|^DIA RETAIL|CARREF|SUPERMERCADO|AHORRAMAS|^SUPER |BOFROST|FRUTERIA|AUTOSERVICIO|LA DESPENSA/, "Supermercado", ""],
    [/FARMACIA|VISIONLAB|OPTICA|DENTAL|CLINICA|CIGNA/, "Salud", ""],
    [/MELIA|BOOKING|AIRBNB|RYANAIR|VUELING|IBERIA|HOSTAL|CENTAURO|RENT A CAR|SIXT|HERTZ/, "Viajes", ""],
    [/CINESA|CINESUR|TEATRO|GALAXY PARK|BILLIARDS|JUEGOS ONCE|^ONCE$|TULOTERO|TECHFUN/, "Ocio", ""],
    [/COLLEGE|ACADEMIA|UNIVERSIDAD/, "Formación", ""],
    [/HERMANDAD|PARROQUIA/, "Regalos y donaciones", "Donaciones"],
    [/REGALO/, "Regalos y donaciones", "Regalos"],
    [/MONTADITOS|MCDONALD|DOMINO|GOIKO|^BK\d|STARBUCKS|RESTAURANTE|^BAR |\*BAR |CAFE|TABERNA|TAPAS|BODEGA|MESON|VENTA |VENTILLA|HELAD|CONFITERIA|HORNO|PIZZA|CHURRO|HOSTELERIA|MANOLO BAKES|COCINA/, "Restaurantes", ""],
    [/AMAZON|ALIEXPRESS|CORTE INGLES|CORTEFIEL|LEFTIES|ZARA|DECATHLON|SPRINTER|^VANS|IKEA|^LM |DRUNI|PEPCO|^TIGER|BAZAR|PAPELERIA/, "Compras", ""],
    [/HAIR|PELUQUER|BARBER/, "Compras", "Peluquería"]
  ];

  function classify(m, opts = {}) {
    const who = plain(m.quien), note = plain(m.nota), text = who + " " + note;
    const res = (categoria, sub, confianza) => ({ categoria, sub: sub || "", confianza });
    // Correcciones del usuario: primero la de un movimiento concreto, luego sus reglas
    const fix = opts.fixes && opts.fixes[m.id];
    if (fix) return res(fix, "", "alta");
    for (const r of opts.rules || []) {
      if (r.op && r.op !== m.op) continue;
      if (r.min && Math.abs(m.importe) < r.min) continue;
      if (new RegExp(r.quien, "i").test(who)) return res(r.categoria, r.sub, "alta");
    }

    // Transferencias entre cuentas del propio titular: no son gasto ni ingreso
    const own = plain(opts.titular).split(/[^A-Z]+/).filter(t => t.length > 3), padded = " " + who.replace(/[^A-Z]/g, " ") + " ";
    // El banco a veces cambia una letra con tilde por un espacio («GONZ LEZ»)
    const has = t => padded.includes(" " + t + " ") || Array.from(t).some((_, i) => padded.includes(" " + t.slice(0, i) + " " + t.slice(i + 1) + " "));
    if (m.op === "transferencia" && own.filter(has).length >= 2) return res("Interno", "Traspaso entre cuentas", "alta");
    // Edenred solo sirve para restaurantes; su recarga son las dietas
    if (m.banco === "Edenred") return m.op === "recarga" ? res("Dietas", "Edenred", "alta") : res("Restaurantes", "", "alta");
    if (m.banco === "MyInvestor") {
      if (/^PERIODO \d/.test(who)) return res("Otros ingresos", "Intereses", "alta");
      if (/ISHARES|VANGUARD|FIDELITY|AMUNDI|INDEX|FUND|FONDO/.test(who)) return res("Interno", "Inversión en fondos", "alta");
      return res("Interno", "Traspaso entre cuentas", "media");
    }
    if (m.op === "prestamo") return res("Préstamos y deudas", "", "alta");
    if (m.op === "cajero") return res("Efectivo", "Retirada de cajero", "alta");
    if (m.importe > 0 && m.op === "transferencia") {
      if (/SALARIO|NOMINA/.test(text)) return res("Nómina", "", "alta");
      if (/TRIBUTARIA|AEAT/.test(text)) return res("Otros ingresos", "Devolución de impuestos", "alta");
      if (/WALLAPOP|VINTED/.test(text)) return res("Otros ingresos", "Ventas", "alta");
    }
    if (m.op === "bizum-recibido") return res("Reembolso", "", "revisar");
    if (m.op === "bizum-enviado") return /REGALO/.test(note) ? res("Regalos y donaciones", "Regalos", "media") : res("Otros", "Bizum", "revisar");
    if (m.op !== "transferencia" || m.importe > 0) for (const [re, cat, sub] of RULES) if (re.test(who)) return res(cat, sub, "media");
    return res(m.importe > 0 ? "Reembolso" : "Otros", "", "revisar");
  }

  // Categoría de un movimiento nuevo con las filas de la base de datos (reglas y categorías)
  function assign(m, { reglas, cats, titular, fixes = {} }) {
    const name = id => (cats.find(c => c.id === id) || {}).nombre;
    const rules = reglas.map(r => ({ quien: r.patron, op: r.operacion, min: r.importe_min && +r.importe_min, categoria: name(r.categoria_id), sub: r.subcategoria }));
    Object.assign(m, classify(m, { titular, rules, fixes }), { corregido: !!fixes[m.id] });
    if (!cats.some(c => c.nombre === m.categoria)) Object.assign(m, { categoria: "Otros", sub: "", confianza: "revisar" });
    return m;
  }
  const toRow = (m, cuentas, cats) => Object.assign(m.ref ? { ref_banco: m.ref } : {}, { cuenta_id: cuentas.find(c => c.banco === m.banco).id, categoria_id: cats.find(c => c.nombre === m.categoria).id, clave_origen: m.id, origen: m.origen || "extracto", fecha: m.fecha, fecha_compra: m.fechaCompra || null, concepto: m.concepto, quien: m.quien, nota: m.nota, operacion: m.op, importe: Math.round(m.importe * 100) / 100, saldo: m.saldo, subcategoria: m.sub, confianza: m.confianza, corregido: !!m.corregido, pareja_clave: m.pareja || null });

  // Saldo de una cuenta según el banco. En un mismo día no se sabe el orden, así que se busca el saldo del que no parte
  // ningún otro movimiento. Lo que llega sin saldo se suma si es posterior (o del mismo día) al último saldo conocido.
  function saldoCuenta(movs) {
    const c = v => Math.round(v * 100), con = movs.filter(m => m.saldo != null && m.origen !== "manual").map(m => ({ fecha: m.fecha, fin: c(+m.saldo), ini: c(+m.saldo) - c(m.importe) }));
    if (!con.length) return null;
    const dia = con.reduce((a, m) => m.fecha > a ? m.fecha : a, ""), hoy = con.filter(m => m.fecha === dia), n = {};
    hoy.forEach(m => { n[m.fin] = (n[m.fin] || 0) + 1; n[m.ini] = (n[m.ini] || 0) - 1; });
    const fin = Object.keys(n).filter(k => n[k] > 0);
    // Si el día acaba con el mismo saldo con el que empezó, vale el que venía del día anterior
    let v = fin.length === 1 ? +fin[0] : null;
    if (!fin.length) { const a = saldoCuenta(movs.filter(m => m.fecha < dia)); v = a ? c(a.v) : hoy[0].fin; }
    if (v == null) return null;
    const sin = movs.filter(m => m.saldo == null && m.origen === "banco" && m.fecha >= dia);
    return { v: (v + sin.reduce((a, m) => a + c(m.importe), 0)) / 100, fecha: sin.reduce((a, m) => m.fecha > a ? m.fecha : a, dia) };
  }

  // Une las dos caras de un traspaso (sale de un banco y entra en el otro)
  function pairTransfers(all, days = 4) {
    const day = f => Date.parse(f) / 864e5, inn = all.filter(m => m.categoria === "Interno" && m.importe > 0);
    const used = new Set();
    for (const o of all.filter(m => m.categoria === "Interno" && m.importe < 0)) {
      const c = inn.filter(i => i.banco !== o.banco && !used.has(i.id) && Math.abs(i.importe + o.importe) < 0.005 && Math.abs(day(i.fecha) - day(o.fecha)) <= days)
        .sort((a, b) => Math.abs(day(a.fecha) - day(o.fecha)) - Math.abs(day(b.fecha) - day(o.fecha)))[0];
      if (c) { used.add(c.id); o.pareja = c.id; c.pareja = o.id; }
    }
    return all;
  }

  // ── Movimientos que llegan del banco ───────────────────────
  function fromApi(list, banco) {
    const seen = {};
    return list.map(t => {
      // Los números largos (tarjetas, referencias) no se guardan
      const concepto = (maskCards(t.texto || "").replace(/\d{13,}/g, "[número]").replace(/\s+/g, " ").trim() || t.otro || "Sin concepto"), d = describe(concepto);
      const base = t.ref || [t.fecha, t.importe.toFixed(2), plain(concepto)].join("|");
      seen[base] = (seen[base] || 0) + 1;
      const ref = seen[base] > 1 ? base + "#" + seen[base] : base;
      const real = d.date || (t.fechaCompra && t.fechaCompra <= t.fecha ? t.fechaCompra : t.fecha);
      return { id: "EB|" + banco + "|" + ref, ref, origen: "banco", banco, fecha: t.fecha, fechaCompra: real, concepto, op: d.op, quien: d.op === "otro" && t.otro ? t.otro : d.who.slice(0, 200), nota: d.note || "", importe: t.importe, saldo: t.saldo };
    });
  }
  const dayDiff = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) / 864e5;
  const words = m => new Set(plain(m.concepto).split(/[^A-Z0-9]+/).filter(w => w.length > 2));
  const alike = (a, b) => { const x = words(a), y = words(b); let n = 0; x.forEach(w => { if (y.has(w)) n++; }); return n; };
  // Empareja uno a uno por importe y fecha cercana; entre varios, gana la misma fecha y el texto más parecido
  function matchUp(incoming, candidates, days) {
    const pairs = [], usedI = new Set(), usedC = new Set(), out = new Map();
    incoming.forEach(i => candidates.forEach(c => {
      const d = dayDiff(i.fecha, c.fecha);
      if (i.banco === c.banco && Math.abs(i.importe - c.importe) < 0.005 && d <= days) pairs.push([d, -alike(i, c), i, c]);
    }));
    pairs.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    for (const [, , i, c] of pairs) if (!usedI.has(i) && !usedC.has(c)) { usedI.add(i); usedC.add(c); out.set(i, c); }
    return out;
  }
  // Separa lo nuevo de lo que ya estaba (por referencia o porque se importó en un extracto)
  function reconcile(existing, incoming) {
    const refs = new Set(incoming.map(m => m.ref)), known = new Set(existing.filter(m => m.ref).map(m => m.banco + "|" + m.ref));
    const rest = incoming.filter(m => !known.has(m.banco + "|" + m.ref));
    const found = matchUp(rest, existing.filter(m => !m.ref || !refs.has(m.ref)), 3);
    return { nuevos: rest.filter(m => !found.has(m)), enlazados: Array.from(found, ([i, c]) => ({ mov: c, ref: i.ref })) };
  }

  // Añade solo lo nuevo: volver a importar el mismo extracto no duplica nada
  function merge(existing, incoming) {
    const ids = new Set(existing.map(m => m.id));
    return existing.concat(incoming.filter(m => !ids.has(m.id)));
  }

  // ── Mes contable ───────────────────────────────────────────
  // Cada cuenta lleva su calendario: Edenred cambia de mes con su recarga; Openbank y
  // MyInvestor, con la nómina. Un cobro de finales de julio abre agosto. Un segundo cobro del mismo mes no abre otro.
  const nextMonth = k => { const [y, m] = k.split("-").map(Number); return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`; };
  function periods(all, today) {
    const edenred = m => m.banco === "Edenred";
    return { nomina: calendar(all.filter(m => !edenred(m)), "Nómina", today), edenred: calendar(all.filter(edenred), "Dietas", today) };
  }
  function calendar(all, cobro, today) {
    const starts = {};
    for (const m of all.filter(m => m.importe > 0 && m.categoria === cobro).sort((a, b) => a.fecha < b.fecha ? -1 : 1)) {
      const k = new Date(Date.parse(m.fecha) + 16 * 864e5).toISOString().slice(0, 7);
      if (!starts[k]) starts[k] = m.fecha;
    }
    const first = all.map(movDate).concat(today).sort()[0].slice(0, 7), lastStart = Object.keys(starts).sort().pop() || first;
    const out = [];
    for (let k = first; ; k = nextMonth(k)) {
      // Sin cobro: si ya hay uno posterior o ha pasado el día 15, el mes empieza el día 1
      const desde = starts[k] || (k <= lastStart || today >= k + "-16" || !out.length ? k + "-01" : null);
      if (!desde || desde > today) break;
      out.push({ mes: k, desde, cobro: !!starts[k] });
    }
    return out;
  }
  // En las compras cuenta el día en que pagaste, no el día en que el banco lo apunta
  const movDate = m => m.fechaCompra && m.fechaCompra < m.fecha ? m.fechaCompra : m.fecha;
  function periodOf(m, cal) {
    const f = movDate(m), list = m.banco === "Edenred" ? cal.edenred : cal.nomina;
    let k = list.length ? list[0].mes : f.slice(0, 7);
    for (const p of list) if (p.desde <= f) k = p.mes;
    return k;
  }

  async function importFile(buffer, opts = {}) {
    const st = parseStatement(await readXlsx(buffer));
    const titular = st.titular || opts.titular || "";
    st.movimientos.forEach(m => Object.assign(m, classify(m, { titular, rules: opts.rules, fixes: opts.fixes })));
    return st;
  }

  const api = { plain, readXlsx, readCsv, readFile, parseStatement, balanceBreaks, describe, classify, assign, toRow, saldoCuenta, pairTransfers, merge, fromApi, matchUp, reconcile, periods, periodOf, importFile, maskCards };
  root.Banco = api;
  if (typeof module !== "undefined") module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
