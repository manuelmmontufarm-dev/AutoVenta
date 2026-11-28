#!/bin/bash
# A/B Sonnet contra Haiku (28-nov-2026). Corre un lote caso por caso contra UN
# simulador ya levantado, con tope global en Anthropic y freno si sale «problema técnico».
# uso: correr-nf.sh <etiqueta-lote> <db-tag> <n-sim> <datos> <rango "1-50">
LOTE=$1; DB=$2; N=$3; DATOS=$4; RANGO=$5; TOPE=${TOPE:-14.5}
cd /Users/manue/AutoVenta-wt-27-modelos/app
export SIM_UI_URL=http://127.0.0.1:$((3700+N*10))
export SIM_APP_URL=http://127.0.0.1:$((3695+N*10))
export SIM_DATABASE_URL=postgresql://manue@localhost/autoventa_sim_bm_$DB
export PREFIJO=nf
unset ANTHROPIC_BASE_URL OPENAI_BASE_URL
a=${RANGO%-*}; b=${RANGO#*-}
for n in $(seq "$a" "$b"); do
  g=$(node scripts/sim/barrido/gasto.mjs --total)
  if awk "BEGIN{exit !($g >= $TOPE)}"; then echo "TOPE alcanzado: $g"; exit 3; fi
  perl -e 'alarm shift; exec @ARGV' 600 node scripts/sim/lote-canary.mjs --etiqueta "$LOTE" --datos "$DATOS" --rango "$n-$n" --continuar --sin-juez \
    | grep -E "^▶|💥|sin juez"
  if node -e 'const d=require(process.argv[1]);const c=d.casos.find(x=>x.n==process.argv[2]);process.exit(c&&JSON.stringify(c.turnos||[]).includes("problema técnico")?0:1)' \
      "$PWD/scripts/sim/mediciones/canary-$LOTE.json" "$n"; then
    echo "PROBLEMA TÉCNICO en $LOTE caso $n: me detengo"; exit 4; fi
done
echo "FIN $LOTE gasto anthropic $(node scripts/sim/barrido/gasto.mjs --total)"
