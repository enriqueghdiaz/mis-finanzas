/* Conexión con Supabase (inicio de sesión y datos), sin librerías. */
(function () {
  const C = window.NUBE_CONFIG, STORE = "fin_nube_sesion", PAGE = 1000;
  const load = () => { try { return JSON.parse(localStorage.getItem(STORE)); } catch (e) { return null; } };
  let session = load(), refreshing = null, onSignedOut = () => {};

  function save(j) {
    session = j ? { access: j.access_token, refresh: j.refresh_token, exp: Date.now() + (j.expires_in || 3600) * 1000, email: (j.user || {}).email || (session || {}).email } : null;
    try { session ? localStorage.setItem(STORE, JSON.stringify(session)) : localStorage.removeItem(STORE); } catch (e) {}
  }
  async function send(path, opts) {
    try { return await fetch(C.URL + path, opts); }
    catch (e) {
      // El navegador no dice si falla la red o si el servidor no admite la llamada (por ejemplo, una función que no existe)
      const f = path.match(/^\/functions\/v1\/([\w-]+)/);
      if (f && navigator.onLine) throw new Error(`No se puede llamar a la función «${f[1]}» de Supabase. Comprueba que existe con ese nombre exacto y que el proyecto no está pausado.`);
      throw new Error(navigator.onLine ? "La base de datos no responde. Puede que Supabase haya pausado el proyecto: entra en supabase.com y mira si pone «Paused»." : "No tienes conexión a internet.");
    }
  }
  async function auth(grant, body) {
    const r = await send("/auth/v1/token?grant_type=" + grant, { method: "POST", headers: { apikey: C.KEY, "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (r.ok) return save(j);
    const err = new Error(j.error_code === "invalid_credentials" ? "El correo o la contraseña no son correctos." : j.msg || j.error_description || "Error " + r.status);
    err.status = r.status; throw err;
  }
  function refresh() {
    if (!refreshing) refreshing = auth("refresh_token", { refresh_token: session.refresh }).catch(e => {
      // Solo se cierra la sesión si el servidor la rechaza, no por estar sin conexión
      if (e.status >= 400 && e.status < 500 && e.status !== 429) { save(null); onSignedOut(); throw new Error("La sesión ha caducado. Vuelve a entrar."); }
      throw e;
    }).finally(() => refreshing = null);
    return refreshing;
  }
  async function rest(method, path, body, prefer) {
    if (!session) throw new Error("No has iniciado sesión.");
    if (session.exp - Date.now() < 60000) await refresh();
    const r = await send("/rest/v1/" + path, {
      method, headers: Object.assign({ apikey: C.KEY, Authorization: "Bearer " + session.access, "Content-Type": "application/json" }, prefer ? { Prefer: prefer } : {}),
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    const text = await r.text(); let j = null;
    try { j = text ? JSON.parse(text) : null; } catch (e) {}
    if (!r.ok) throw new Error((j && j.message) || "Error " + r.status);
    return j;
  }

  window.Nube = {
    signedIn: () => !!session, email: () => (session || {}).email || "",
    onSignedOut: f => onSignedOut = f,
    login: (email, password) => auth("password", { email, password }),
    async logout() {
      const s = session; save(null);
      if (s) await send("/auth/v1/logout?scope=local", { method: "POST", headers: { apikey: C.KEY, Authorization: "Bearer " + s.access } }).catch(() => {});
    },
    async all(table, order, cols = "*") {
      const out = [];
      for (let off = 0; ; off += PAGE) {
        const part = await rest("GET", `${table}?select=${cols}&order=${order}&limit=${PAGE}&offset=${off}`);
        out.push(...part);
        if (part.length < PAGE) return out;
      }
    },
    // conflict: columnas únicas; lo que ya existe se deja como está
    async insert(table, rows, conflict) {
      const out = [];
      for (let i = 0; i < rows.length; i += 500)
        out.push(...await rest("POST", table + (conflict ? "?on_conflict=" + conflict : ""), rows.slice(i, i + 500), "return=representation" + (conflict ? ",resolution=ignore-duplicates" : "")));
      return out;
    },
    upsert: (table, rows, conflict) => rest("POST", `${table}?on_conflict=${conflict}`, [].concat(rows), "return=minimal,resolution=merge-duplicates"),
    async update(table, ids, patch) { for (let i = 0; i < ids.length; i += 100) await rest("PATCH", `${table}?id=in.(${ids.slice(i, i + 100).join(",")})`, patch, "return=minimal"); },
    async remove(table, ids) { for (let i = 0; i < ids.length; i += 100) await rest("DELETE", `${table}?id=in.(${ids.slice(i, i + 100).join(",")})`, undefined, "return=minimal"); },
    async fn(name, body) {
      if (!session) throw new Error("No has iniciado sesión.");
      if (session.exp - Date.now() < 60000) await refresh();
      const r = await send("/functions/v1/" + name, { method: "POST", headers: { apikey: C.KEY, Authorization: "Bearer " + session.access, "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(r.status === 404 ? "Falta crear la función «" + name + "» en Supabase." : j.message || "Error " + r.status);
      return j;
    },
    rpc: name => rest("POST", "rpc/" + name, {})
  };
})();
