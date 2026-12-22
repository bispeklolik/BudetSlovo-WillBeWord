// Модели Claude (волна 7, 09.11.2026): умная — Sonnet 5.5 по умолчанию, Opus 5.5 — «максимум»;
// быстрая (диктовка, правка голосом) — Haiku 5.5. Общий файл для main и окна настроек.

export const DEFAULT_CLAUDE_MODEL = 'claude-sonnet-5-5'
export const FAST_CLAUDE_MODEL = 'claude-haiku-5-5'

// Старые модели из прежних настроек → текущие (качество важнее, решение 22.10.2026).
const MIGRATE: Record<string, string> = {
  'claude-sonnet-4-5': DEFAULT_CLAUDE_MODEL,
  'claude-sonnet-4-6': DEFAULT_CLAUDE_MODEL,
  'claude-sonnet-5': DEFAULT_CLAUDE_MODEL,
  'claude-opus-4-6': 'claude-opus-5-5',
  'claude-opus-4-7': 'claude-opus-5-5',
  'claude-opus-4-8': 'claude-opus-5-5',
  'claude-opus-5': 'claude-opus-5-5',
  // Haiku 4.5 не знает effort — с ним умные задачи падали бы с 400 (ревью волны 7).
  'claude-haiku-4-5': FAST_CLAUDE_MODEL,
  'claude-haiku-4-5-20251001': FAST_CLAUDE_MODEL
}

/** Название модели для человека: «Claude Sonnet 5.5», а не «claude-sonnet-5-5». */
export function claudeModelName(mdl: string | undefined): string {
  const id = currentClaudeModel(mdl)
  const m = /^claude-([a-z]+)-(\d+)(?:-(\d+))?$/.exec(id)
  return m ? `Claude ${m[1][0].toUpperCase()}${m[1].slice(1)} ${m[2]}${m[3] ? '.' + m[3] : ''}` : id
}

/** Модель для умных задач: пусто — Sonnet 5.5, старая — её замена 5.5, остальное как есть. */
export function currentClaudeModel(mdl: string | undefined): string {
  const m = (mdl ?? '').trim()
  if (!m) return DEFAULT_CLAUDE_MODEL
  return MIGRATE[m] ?? m
}
