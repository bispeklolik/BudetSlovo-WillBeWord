import { useEffect, useRef, useState } from 'react'
import { api } from '../api'
import { checkHotkey, mouseButtonToCode } from '../../../shared/hotkeys'
import { DICT_KEYS, hotkeyLabel } from '../dictKeys'

// Выбор кнопки диктовки: быстрый список + «Назначить…» (нажать любую клавишу или
// кнопку мыши). Основа — прежний <select> в Настройках → «Диктовка».
// Левую и правую кнопку мыши и Esc назначить нельзя; печатающие клавиши — только
// после подтверждения (shared/hotkeys.ts → checkHotkey).

export default function HotkeyPicker({
  value,
  onChange
}: {
  value: string
  onChange: (code: string) => void
}): React.JSX.Element {
  const [capturing, setCapturing] = useState(false)
  const [error, setError] = useState('')
  const [pending, setPending] = useState<{ code: string; warn: string } | null>(null)
  const root = useRef<HTMLDivElement>(null)

  const take = (code: string): void => {
    const r = checkHotkey(code)
    if (!r.ok) {
      setError(r.reason)
      return
    }
    setError('')
    setCapturing(false)
    if (r.warn) setPending({ code, warn: r.warn })
    else onChange(code)
  }
  const takeRef = useRef(take)
  takeRef.current = take

  useEffect(() => {
    if (!capturing) return
    api.setDictCapture(true)
    const stop = (e: Event): void => {
      e.preventDefault()
      e.stopPropagation()
    }
    const onKey = (e: KeyboardEvent): void => {
      stop(e)
      if (e.repeat) return
      if (e.code === 'Escape') {
        setError('')
        setCapturing(false)
        return
      }
      takeRef.current(e.code)
    }
    const onDown = (e: MouseEvent): void => {
      // Левая кнопка внутри блока — это «Отмена»; пусть работает.
      if (e.button === 0 && root.current?.contains(e.target as Node)) return
      stop(e)
      const code = mouseButtonToCode(e.button)
      takeRef.current(code ?? (e.button === 2 ? 'Mouse2' : 'Mouse0'))
    }
    // Боковые кнопки Chromium по умолчанию листает историю окна — гасим.
    const onOther = (e: MouseEvent): void => {
      if (e.button === 1 || e.button >= 3) stop(e)
    }
    const onMenu = (e: Event): void => e.preventDefault()
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('keyup', stop, true)
    window.addEventListener('mousedown', onDown, true)
    window.addEventListener('mouseup', onOther, true)
    window.addEventListener('auxclick', onOther, true)
    window.addEventListener('contextmenu', onMenu, true)
    return () => {
      api.setDictCapture(false)
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('keyup', stop, true)
      window.removeEventListener('mousedown', onDown, true)
      window.removeEventListener('mouseup', onOther, true)
      window.removeEventListener('auxclick', onOther, true)
      window.removeEventListener('contextmenu', onMenu, true)
    }
  }, [capturing])

  const inList = DICT_KEYS.some((k) => k.id === value)
  return (
    <div ref={root} className="hotkey-picker" data-testid="hotkey-picker">
      <div className="hotkey-picker-row">
        <select
          className="rate"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          disabled={capturing}
          data-testid="hotkey-select"
        >
          {!inList && <option value={value}>{hotkeyLabel(value)}</option>}
          {DICT_KEYS.map((k) => (
            <option key={k.id} value={k.id}>
              {k.label}
            </option>
          ))}
        </select>
        {capturing ? (
          <button
            className="btn"
            onClick={() => {
              setError('')
              setCapturing(false)
            }}
            data-testid="hotkey-cancel"
          >
            Отмена
          </button>
        ) : (
          <button
            className="btn"
            onClick={() => {
              setPending(null)
              setError('')
              setCapturing(true)
            }}
            data-testid="hotkey-assign"
          >
            Назначить…
          </button>
        )}
      </div>
      {capturing && (
        <div className="st-hint" role="status" data-testid="hotkey-capture">
          Нажмите клавишу или кнопку мыши. Esc — отмена.
        </div>
      )}
      {error && (
        <div className="st-hint" role="alert" data-testid="hotkey-error">
          {error}
        </div>
      )}
      {pending && (
        <div role="alert" data-testid="hotkey-confirm">
          <div className="st-hint">{pending.warn}</div>
          <div className="hotkey-picker-row">
            <button
              className="btn"
              onClick={() => {
                onChange(pending.code)
                setPending(null)
              }}
              data-testid="hotkey-confirm-yes"
            >
              Да, назначить
            </button>
            <button className="btn" onClick={() => setPending(null)} data-testid="hotkey-confirm-no">
              Отмена
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
