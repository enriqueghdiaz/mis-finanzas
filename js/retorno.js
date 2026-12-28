/* Al volver del banco, Enable Banking abre esta página. Se pasa a la app nueva, que termina la conexión. */
(function () { if (/^eb-/.test(new URLSearchParams(location.search).get("state") || "")) location.replace("nueva.html" + location.search); })();
