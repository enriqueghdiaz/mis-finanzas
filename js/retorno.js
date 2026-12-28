/* Microsoft devuelve aquí el inicio de sesión de la app antigua (la del Excel). Se le pasa a ella. */
(function () { const q = new URLSearchParams(location.search), s = q.get("state"); if (s && !/^eb-/.test(s) && (q.get("code") || q.get("error"))) location.replace("antigua.html" + location.search); })();
