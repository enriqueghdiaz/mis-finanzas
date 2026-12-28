#!/bin/sh
# Une la función y js/banco.js en un solo archivo, que es lo que se pega en Supabase
cd "$(dirname "$0")/.." && { cat supabase/functions/banco/index.ts; printf '\n// ═══ js/banco.js ═══\n'; cat js/banco.js; } > "${1:-funcion-banco.txt}"
