import { describe, it, expect } from 'vitest'
import { claudeModelName, currentClaudeModel, DEFAULT_CLAUDE_MODEL } from './claudeModels'

describe('модели Claude', () => {
  it('пусто — Sonnet 5.5, старые — их замена 5.5, новые как есть', () => {
    expect(currentClaudeModel(undefined)).toBe(DEFAULT_CLAUDE_MODEL)
    expect(currentClaudeModel('claude-sonnet-4-6')).toBe('claude-sonnet-5-5')
    expect(currentClaudeModel('claude-opus-4-8')).toBe('claude-opus-5-5')
    expect(currentClaudeModel('claude-opus-5-5')).toBe('claude-opus-5-5')
    expect(currentClaudeModel('claude-haiku-4-5')).toBe('claude-haiku-5-5')
  })
})

describe('имя модели для человека', () => {
  it('показывает «Claude Sonnet 5.5», старые модели — под именем замены, чужое — как есть', () => {
    expect(claudeModelName(undefined)).toBe('Claude Sonnet 5.5')
    expect(claudeModelName('claude-opus-4-8')).toBe('Claude Opus 5.5')
    expect(claudeModelName('моя-модель')).toBe('моя-модель')
  })
})
