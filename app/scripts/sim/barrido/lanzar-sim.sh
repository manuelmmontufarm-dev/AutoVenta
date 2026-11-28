#!/bin/bash
# uso: lanzar-sim.sh <tag> <n> <modelo_vendedor> <esfuerzo>
# Un simulador por brazo/repetición: puertos 3700+n·10 (UI), 3695+n·10 (bot), 5710+n·10 (+1, +2).
TAG=$1; N=$2; MV=$3; EF=$4
cd /Users/manue/AutoVenta-wt-27-modelos/app
UI=$((3700+N*10)); BOT=$((3695+N*10)); G=$((5710+N*10))
export AI_CLAUDE_EFFORT_VENDEDOR=$EF
# Variables de Depot_Tire/AutoVenta (la carpeta del worktree no está enlazada a Railway).
# 27-nov: railway variables. 28-nov: lo que entró a producción el 27-nov 14:41 (main 59a2fd1):
# Guardián en esfuerzo medium, visión y clasificador en Haiku (caché de 1 h del vendedor = código).
export AI_COMPACT_PROMPT_ENABLED=true AI_EXACT_TOOL_ROLLOUT=10 AI_HISTORY_LIMIT=10 AI_MAX_TOOL_ITERATIONS=3
export AI_CLAUDE_EFFORT_GUARDIAN=medium
export OPENAI_CLASSIFIER_MODEL=claude-haiku-5-5 OPENAI_ESCALATION_MODEL=gpt-5.5 OPENAI_EXACT_TOOL_MODEL=gpt-5.4-mini
export OPENAI_MODEL=gpt-5.5 OPENAI_RESEARCH_MODEL=gpt-5.5 OPENAI_ROUTINE_MODEL=gpt-5.4-mini OPENAI_VISION_MODEL=claude-haiku-5-5
# --sin-alinear: sin Railway, el simulador «deduce» modelos de ai_runs de las últimas 48 h y pisaba
# el clasificador con gpt-5.4-mini (la mayoría antes del cambio). La configuración va completa aquí.
export OPENAI_CANARY_MODEL=claude-haiku-5-5 OPENAI_CANARY_MODEL_VENDEDOR=$MV OPENAI_CANARY_MODEL_GUARDIAN=claude-haiku-5-5
export AI_CANARY_DIGITS=0,1,2,3,4,5,6,7,8,9 AI_CANARY_SCOPE=vendedor,guardian
unset ANTHROPIC_BASE_URL
exec node scripts/sim/sim.mjs --sin-build --sin-alinear --debounce 1500 \
  --puerto $UI --puerto-bot $BOT --puerto-graph $G --puerto-contifico $((G+1)) --puerto-stub $((G+2)) \
  --db autoventa_sim_bm_$TAG > "${LOGS:-/tmp}/sim-$TAG.log" 2>&1
