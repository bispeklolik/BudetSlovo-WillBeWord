// Кнопка диктовки: любая клавиша клавиатуры или кнопка мыши.
// Формат — строка: e.code клавиши ('F9', 'KeyQ', 'ControlRight') или кнопка мыши
// 'Mouse3' (колёсико), 'Mouse4' (боковая «назад»), 'Mouse5' (боковая «вперёд»).
// Таблица e.code → Windows virtual-key код нужна главному процессу (перехват) и
// окну настроек (проверка, подпись, предупреждение). Без Electron — для тестов.

export interface HotkeySpec {
  /** Windows virtual-key код (для мыши — VK_MBUTTON 4, VK_XBUTTON1 5, VK_XBUTTON2 6). */
  vk: number
  mouse: boolean
  /** Только для клавиатуры: 0 — любая; 1 — нужна «расширенная» (Enter на цифровом блоке); 2 — нужна обычная. */
  ext: 0 | 1 | 2
}

const KEY_VK: Record<string, number> = {
  Space: 0x20,
  Enter: 0x0d,
  Tab: 0x09,
  Backspace: 0x08,
  Pause: 0x13,
  CapsLock: 0x14,
  ScrollLock: 0x91,
  NumLock: 0x90,
  PrintScreen: 0x2c,
  Insert: 0x2d,
  Delete: 0x2e,
  Home: 0x24,
  End: 0x23,
  PageUp: 0x21,
  PageDown: 0x22,
  ArrowLeft: 0x25,
  ArrowUp: 0x26,
  ArrowRight: 0x27,
  ArrowDown: 0x28,
  ControlRight: 0xa3,
  AltRight: 0xa5,
  ShiftRight: 0xa1,
  MetaRight: 0x5c,
  ContextMenu: 0x5d,
  NumpadMultiply: 0x6a,
  NumpadAdd: 0x6b,
  NumpadSubtract: 0x6d,
  NumpadDecimal: 0x6e,
  NumpadDivide: 0x6f,
  NumpadEnter: 0x0d,
  Minus: 0xbd,
  Equal: 0xbb,
  BracketLeft: 0xdb,
  BracketRight: 0xdd,
  Backslash: 0xdc,
  Semicolon: 0xba,
  Quote: 0xde,
  Backquote: 0xc0,
  Comma: 0xbc,
  Period: 0xbe,
  Slash: 0xbf,
  IntlBackslash: 0xe2,
  MediaPlayPause: 0xb3,
  MediaTrackNext: 0xb0,
  MediaTrackPrevious: 0xb1,
  MediaStop: 0xb2,
  AudioVolumeMute: 0xad,
  AudioVolumeUp: 0xaf,
  AudioVolumeDown: 0xae
}
for (let i = 0; i < 26; i++) KEY_VK['Key' + String.fromCharCode(65 + i)] = 0x41 + i
for (let i = 0; i < 10; i++) {
  KEY_VK['Digit' + i] = 0x30 + i
  KEY_VK['Numpad' + i] = 0x60 + i
}
for (let i = 1; i <= 24; i++) KEY_VK['F' + i] = 0x6f + i

const MOUSE_VK: Record<string, number> = { Mouse3: 0x04, Mouse4: 0x05, Mouse5: 0x06 }

/** Нельзя: Esc отменяет диктовку; левые Ctrl/Alt/Shift/Win ломают вставку Ctrl+V и жест Shift. */
const FORBIDDEN: Record<string, string> = {
  Escape: 'Esc отменяет диктовку, поэтому его назначить нельзя.',
  ControlLeft: 'Левый Ctrl нужен для вставки текста. Выберите правый Ctrl или другую кнопку.',
  AltLeft: 'Левый Alt нельзя назначить: он нужен программам. Выберите правый Alt или другую кнопку.',
  ShiftLeft: 'Левый Shift нужен для правки голосом. Выберите правый Shift или другую кнопку.',
  MetaLeft: 'Левую клавишу Windows назначить нельзя. Выберите правую или другую кнопку.',
  Mouse0: 'Левую кнопку мыши назначить нельзя: ею работают во всех программах.',
  Mouse2: 'Правую кнопку мыши назначить нельзя: ею открывают меню во всех программах.'
}

export function isMouseHotkey(code: string): boolean {
  return code in MOUSE_VK
}

/** Данные для перехвата. null — кнопку назначить нельзя (неизвестная или запрещённая). */
export function hotkeySpec(code: string): HotkeySpec | null {
  if (!Object.prototype.hasOwnProperty.call(MOUSE_VK, code) && !Object.prototype.hasOwnProperty.call(KEY_VK, code)) return null
  if (code in FORBIDDEN) return null
  if (code in MOUSE_VK) return { vk: MOUSE_VK[code], mouse: true, ext: 0 }
  return { vk: KEY_VK[code], mouse: false, ext: code === 'NumpadEnter' ? 1 : code === 'Enter' ? 2 : 0 }
}

/** Все коды клавиатуры, которые знает таблица (кроме запрещённых). */
export function knownKeyCodes(): string[] {
  return Object.keys(KEY_VK).filter((c) => !(c in FORBIDDEN))
}

export type HotkeyCheck = { ok: true; warn?: string } | { ok: false; reason: string }

const PUNCT = new Set([
  'Minus', 'Equal', 'BracketLeft', 'BracketRight', 'Backslash', 'Semicolon',
  'Quote', 'Backquote', 'Comma', 'Period', 'Slash', 'IntlBackslash'
])
const EDITING = new Set([
  'Space', 'Enter', 'NumpadEnter', 'Tab', 'Backspace', 'Delete',
  'ArrowLeft', 'ArrowUp', 'ArrowRight', 'ArrowDown', 'PageUp', 'PageDown',
  'NumpadDecimal'
])

/** Клавиша, без которой человек перестанет печатать (буквы, цифры, знаки, пробел, Enter, стрелки…). */
export function isTypingKey(code: string): boolean {
  return /^Key[A-Z]$/.test(code) || /^(Digit|Numpad)\d$/.test(code) || PUNCT.has(code) || EDITING.has(code)
}

/** Проверка выбранной кнопки: можно ли, и нужно ли предупредить. */
export function checkHotkey(code: string): HotkeyCheck {
  if (code in FORBIDDEN) return { ok: false, reason: FORBIDDEN[code] }
  if (!hotkeySpec(code)) return { ok: false, reason: 'Эту кнопку назначить нельзя.' }
  if (isTypingKey(code)) {
    return {
      ok: true,
      warn: `Клавиша «${hotkeyLabel(code)}» перестанет работать во всех программах: ею нельзя будет печатать или двигаться по тексту. Назначить её?`
    }
  }
  return { ok: true }
}

/** Кнопка мыши из события mousedown (button 1 — колёсико, 3 и 4 — боковые) → код. */
export function mouseButtonToCode(button: number): string | null {
  if (button === 1) return 'Mouse3'
  if (button === 3) return 'Mouse4'
  if (button === 4) return 'Mouse5'
  return null
}

const LABELS: Record<string, string> = {
  Mouse3: 'Колёсико мыши (нажатие)',
  Mouse4: 'Боковая кнопка мыши — назад',
  Mouse5: 'Боковая кнопка мыши — вперёд',
  Space: 'Пробел',
  Enter: 'Enter',
  NumpadEnter: 'Num Enter',
  Tab: 'Tab',
  Backspace: 'Backspace',
  Delete: 'Delete',
  Insert: 'Insert',
  Home: 'Home',
  End: 'End',
  PageUp: 'Page Up',
  PageDown: 'Page Down',
  ArrowLeft: 'Стрелка влево',
  ArrowUp: 'Стрелка вверх',
  ArrowRight: 'Стрелка вправо',
  ArrowDown: 'Стрелка вниз',
  ControlRight: 'Правый Ctrl',
  AltRight: 'Правый Alt',
  ShiftRight: 'Правый Shift',
  MetaRight: 'Правый Win',
  ContextMenu: 'Клавиша меню',
  CapsLock: 'CapsLock',
  ScrollLock: 'ScrollLock',
  NumLock: 'NumLock',
  PrintScreen: 'PrintScreen',
  Pause: 'Pause',
  NumpadAdd: 'Num +',
  NumpadSubtract: 'Num −',
  NumpadMultiply: 'Num *',
  NumpadDivide: 'Num /',
  NumpadDecimal: 'Num .',
  Minus: '-',
  Equal: '=',
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
  Semicolon: ';',
  Quote: "'",
  Backquote: '`',
  Comma: ',',
  Period: '.',
  Slash: '/',
  IntlBackslash: '\\ (доп.)',
  MediaPlayPause: 'Плей/пауза',
  MediaTrackNext: 'Следующий трек',
  MediaTrackPrevious: 'Прошлый трек',
  MediaStop: 'Стоп (медиа)',
  AudioVolumeMute: 'Без звука',
  AudioVolumeUp: 'Громче',
  AudioVolumeDown: 'Тише'
}

/** Подпись кнопки по-русски. Незнакомый код возвращается как есть. */
export function hotkeyLabel(code: string): string {
  if (LABELS[code]) return LABELS[code]
  let m = /^Key([A-Z])$/.exec(code)
  if (m) return m[1]
  m = /^Digit(\d)$/.exec(code)
  if (m) return m[1]
  m = /^Numpad(\d)$/.exec(code)
  if (m) return 'Num ' + m[1]
  return code
}
