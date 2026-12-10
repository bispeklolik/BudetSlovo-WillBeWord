import { hotkeyLabel } from '../../shared/hotkeys'

// Быстрый выбор кнопки диктовки: без левых модификаторов (они испортили бы Ctrl+V
// вставку), одиночные и правые — то, что редко занято. Любую другую кнопку
// (клавиатура или мышь) задаёт кнопка «Назначить…» в Настройках.
// Подписи и проверки — в shared/hotkeys.ts.
export { hotkeyLabel }

export const DICT_KEYS: { id: string; label: string }[] = [
  'F9', 'F8', 'F6', 'F10', 'F12', 'ControlRight', 'AltRight', 'ShiftRight', 'CapsLock',
  'ScrollLock', 'Pause', 'Insert', 'NumpadAdd', 'NumpadSubtract', 'Mouse4', 'Mouse5', 'Mouse3'
].map((id) => ({ id, label: hotkeyLabel(id) }))
