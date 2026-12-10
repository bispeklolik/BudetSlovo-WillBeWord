import { describe, it, expect } from 'vitest'
import { hotkeySpec, checkHotkey, hotkeyLabel, mouseButtonToCode, knownKeyCodes, isMouseHotkey, isTypingKey } from './hotkeys'
import { buildHookScript, shiftVk } from '../main/dictation/hotkeyHook'
import { DICT_KEYS } from '../renderer/src/dictKeys'

describe('таблица кнопок', () => {
  it('старые клавиши работают как раньше', () => {
    const old: Record<string, number> = {
      F6: 0x75, F7: 0x76, F8: 0x77, F9: 0x78, F10: 0x79, F12: 0x7b, Pause: 0x13, ScrollLock: 0x91,
      Insert: 0x2d, Home: 0x24, End: 0x23, ControlRight: 0xa3, AltRight: 0xa5, ShiftRight: 0xa1,
      MetaRight: 0x5c, CapsLock: 0x14, NumpadAdd: 0x6b, NumpadSubtract: 0x6d
    }
    for (const [k, vk] of Object.entries(old)) expect(hotkeySpec(k)?.vk).toBe(vk)
  })
  it('каждая клавиша из быстрого списка проходит проверку', () => {
    for (const k of DICT_KEYS) expect(checkHotkey(k.id).ok).toBe(true)
  })
  it('буквы, цифры, F1–F24, цифровой блок', () => {
    expect(hotkeySpec('KeyA')?.vk).toBe(0x41)
    expect(hotkeySpec('KeyZ')?.vk).toBe(0x5a)
    expect(hotkeySpec('Digit0')?.vk).toBe(0x30)
    expect(hotkeySpec('Digit9')?.vk).toBe(0x39)
    expect(hotkeySpec('F1')?.vk).toBe(0x70)
    expect(hotkeySpec('F24')?.vk).toBe(0x87)
    expect(hotkeySpec('Numpad0')?.vk).toBe(0x60)
    expect(hotkeySpec('Numpad9')?.vk).toBe(0x69)
    expect(hotkeySpec('ArrowLeft')?.vk).toBe(0x25)
    expect(hotkeySpec('PageDown')?.vk).toBe(0x22)
  })
  it('Enter и Enter цифрового блока различаются', () => {
    expect(hotkeySpec('Enter')).toEqual({ vk: 0x0d, mouse: false, ext: 2 })
    expect(hotkeySpec('NumpadEnter')).toEqual({ vk: 0x0d, mouse: false, ext: 1 })
  })
  it('кнопки мыши', () => {
    expect(hotkeySpec('Mouse3')).toEqual({ vk: 0x04, mouse: true, ext: 0 })
    expect(hotkeySpec('Mouse4')).toEqual({ vk: 0x05, mouse: true, ext: 0 })
    expect(hotkeySpec('Mouse5')).toEqual({ vk: 0x06, mouse: true, ext: 0 })
    expect(isMouseHotkey('Mouse4')).toBe(true)
    expect(isMouseHotkey('F9')).toBe(false)
  })
  it('коды клавиш не повторяются без причины', () => {
    const seen = new Map<string, string>()
    for (const c of knownKeyCodes()) {
      const s = hotkeySpec(c)!
      const key = `${s.vk}/${s.ext}`
      if (seen.has(key) && !(s.vk === 0x0d)) throw new Error(`${c} совпал с ${seen.get(key)}`)
      seen.set(key, c)
    }
  })
  it('неизвестное и прототипное — отказ', () => {
    expect(hotkeySpec('Foo')).toBeNull()
    expect(hotkeySpec('toString')).toBeNull()
    expect(hotkeySpec('')).toBeNull()
  })
})

describe('запреты и предупреждения', () => {
  it('запрещены Esc, левые модификаторы, левая и правая кнопка мыши', () => {
    for (const c of ['Escape', 'ControlLeft', 'AltLeft', 'ShiftLeft', 'MetaLeft', 'Mouse0', 'Mouse2']) {
      expect(hotkeySpec(c)).toBeNull()
      const r = checkHotkey(c)
      expect(r.ok).toBe(false)
      if (!r.ok) expect(r.reason.length).toBeGreaterThan(10)
    }
  })
  it('печатающие клавиши — с предупреждением', () => {
    for (const c of ['KeyA', 'Digit5', 'Space', 'Enter', 'Tab', 'Backspace', 'Comma', 'Numpad3', 'ArrowUp']) {
      const r = checkHotkey(c)
      expect(r.ok).toBe(true)
      if (r.ok) expect(r.warn).toContain('перестанет работать')
    }
  })
  it('F-клавиши, правые модификаторы и мышь — без предупреждения', () => {
    for (const c of ['F9', 'F24', 'ControlRight', 'Pause', 'Mouse3', 'Mouse4', 'Mouse5']) {
      expect(checkHotkey(c)).toEqual({ ok: true })
    }
    expect(isTypingKey('F9')).toBe(false)
  })
})

describe('подписи и кнопки мыши', () => {
  it('подписи по-русски', () => {
    expect(hotkeyLabel('Mouse4')).toBe('Боковая кнопка мыши — назад')
    expect(hotkeyLabel('Mouse5')).toBe('Боковая кнопка мыши — вперёд')
    expect(hotkeyLabel('Mouse3')).toBe('Колёсико мыши (нажатие)')
    expect(hotkeyLabel('Space')).toBe('Пробел')
    expect(hotkeyLabel('KeyQ')).toBe('Q')
    expect(hotkeyLabel('Digit7')).toBe('7')
    expect(hotkeyLabel('Numpad2')).toBe('Num 2')
    expect(hotkeyLabel('ControlRight')).toBe('Правый Ctrl')
    expect(hotkeyLabel('F9')).toBe('F9')
    expect(hotkeyLabel('Unknown1')).toBe('Unknown1')
  })
  it('button события → код', () => {
    expect(mouseButtonToCode(1)).toBe('Mouse3')
    expect(mouseButtonToCode(3)).toBe('Mouse4')
    expect(mouseButtonToCode(4)).toBe('Mouse5')
    expect(mouseButtonToCode(0)).toBeNull()
    expect(mouseButtonToCode(2)).toBeNull()
  })
})

describe('скрипт помощника', () => {
  it('клавиатура: WH_KEYBOARD_LL (13), клавиша подставлена', () => {
    const s = buildHookScript(hotkeySpec('F24')!)
    expect(s).toContain('tmouse ? 14 : 13')
    expect(s).toContain('Install(135, $false, 0, 16)')
    expect(s).toContain('Held 135')
    expect(s).toContain('0x100')
    expect(s).toContain('0x104')
  })
  it('мышь: WH_MOUSE_LL (14), колёсико и боковые', () => {
    const s = buildHookScript(hotkeySpec('Mouse4')!)
    expect(s).toContain('Install(5, $true, 0, 16)')
    expect(s).toContain('0x207')
    expect(s).toContain('0x20B')
    expect(s).toContain('0x20C')
  })
  it('глотает только назначенную: чужое отдаёт дальше, наши Ctrl+C/V — мимо', () => {
    const s = buildHookScript(hotkeySpec('F9')!)
    expect(s).toContain('CallNextHookEx(hook, code, w, l)')
    expect(s).toContain('ex != MARK')
    expect(s).toContain('Ke(0x11, 0)')
    expect(s).toContain('(System.IntPtr)1')
  })
  it('откат на опрос и выход при закрытом stdin', () => {
    const s = buildHookScript(hotkeySpec('F9')!)
    expect(s).toContain("'HOOK 0 '")
    expect(s).toContain('GetAsyncKeyState')
    expect(s).toContain('if ($cmd -eq $null) { exit }')
  })
  it('перехватчик глотает только после успеха Install; таймаут отменяет его', () => {
    const s = buildHookScript(hotkeySpec('F9')!)
    expect(s).toContain('static volatile bool active, cancel;')
    expect(s).toContain('if (active && k == tvk')
    expect(s).toContain('if (active && btn != 0')
    expect(s).toContain('if (r) active = true; else cancel = true;')
    expect(s).toContain('if (ok && cancel) { UnhookWindowsHookEx(hook); ok = false; }')
  })
  it('Shift: для правого Shift смотрим левый', () => {
    expect(shiftVk(0xa1)).toBe(0xa0)
    expect(shiftVk(0x78)).toBe(0x10)
    expect(buildHookScript(hotkeySpec('ShiftRight')!)).toContain('Install(161, $false, 0, 160)')
  })
  it('скрипт без кириллицы и не длиннее лимита командной строки', () => {
    for (const c of ['F9', 'Mouse5', 'NumpadEnter']) {
      const s = buildHookScript(hotkeySpec(c)!)
      expect(/[^\x00-\x7f]/.test(s)).toBe(false)
      expect(s.length).toBeLessThan(12000)
    }
  })
})
