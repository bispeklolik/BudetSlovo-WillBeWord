import { EventEmitter } from 'events'
import { spawn, type ChildProcess } from 'child_process'
import { hotkeySpec, type HotkeySpec } from '../../shared/hotkeys'

// Глобальная кнопка диктовки (клавиша или кнопка мыши) БЕЗ нативных модулей:
// дочерний PowerShell ставит низкоуровневый перехватчик Windows (SetWindowsHookEx)
// и печатает DOWN/UP. Назначенная кнопка проглатывается — другие программы её не
// получают. Запасной путь — опрос GetAsyncKeyState (~66 Гц, без проглатывания).
// Нативный uiohook-napi фатально падал внутри Electron (napi_define_properties) —
// поймано живым прогоном; globalShortcut не видит отпускание клавиши, поэтому
// push-to-talk без перехвата/опроса невозможен.
//
// Жесты (тайминги — из разбора OpenWhispr):
//  - зажатие ≥150 мс  → 'push-start' … отпустил → 'push-stop'
//  - короткий тап ×2 за 400 мс → 'toggle-start'; следующий тап → 'toggle-stop'
//  - Shift + зажатие (волна 6) → 'edit-start' … отпустил → 'edit-stop':
//    голосовая правка выделенного текста. Отдельная клавиша опасна: F10 при
//    отпускании открывает меню программы, и вставка ушла бы туда.

const HOLD_MS = 150
const DOUBLE_TAP_MS = 400

// Shift + клавиша как сочетание Electron — чтобы «проглотить» его для жеста
// правки. Home/End/Insert не трогаем: Shift+Home/End выделяют текст, Shift+Insert
// вставляет — занимать их во всех программах нельзя. У Pause и клавиш-
// модификаторов сочетания в Electron нет.
const EDIT_ACCEL: Record<string, string> = {
  F6: 'Shift+F6',
  F7: 'Shift+F7',
  F8: 'Shift+F8',
  F9: 'Shift+F9',
  F10: 'Shift+F10',
  F12: 'Shift+F12',
  ScrollLock: 'Shift+Scrolllock',
  NumpadAdd: 'Shift+numadd',
  NumpadSubtract: 'Shift+numsub'
}

export function editComboAccelerator(name: string): string | null {
  return EDIT_ACCEL[name] ?? null
}

// ASCII-only скрипт (PS 5.1 читает инлайн как есть; кириллицы избегаем).
// Две части. 1) Перехватчик Windows (SetWindowsHookEx WH_KEYBOARD_LL для клавиши,
// WH_MOUSE_LL для кнопки мыши) в своём потоке с циклом сообщений. Он проглатывает
// ТОЛЬКО назначенную кнопку (нажатие и отпускание) и кладёт событие в очередь;
// остальное сразу отдаёт дальше (CallNextHookEx), без работы внутри — у Windows
// на такой перехватчик короткий таймаут. Наши Ctrl+C/Ctrl+V (keybd_event) несут
// метку MARK и проходят мимо. Если поставить перехватчик не вышло — «HOOK 0»,
// и работает прежний опрос GetAsyncKeyState (без проглатывания). Проглатывание
// включается флагом active только после успеха Install; при таймауте ставится
// cancel — поздно вставший перехватчик снимается и ничего не глотает.
// 2) Главный цикл берёт события из очереди (или опрашивает) и печатает: при
// нажатии — зажат ли Shift, и программу на переднем плане: «DOWN <shift 0|1>\t
// <процесс>\t<заголовок окна>» (UTF-8 — заголовки бывают русскими). Только имя и
// заголовок — никаких снимков экрана.
// [Console]::In.ReadLineAsync в PS 5.1 на деле синхронный (ждал строку и
// вешал опрос) — читаем stdin своим StreamReader.
// По командам из stdin нажимает Ctrl+C / Ctrl+V (дождавшись, пока человек
// отпустит Shift/Ctrl/Alt). COPY отвечает «DONE COPY <буфер изменился 0|1>
// <окно>» — буфер не нужно стирать, чтобы понять, скопировалось ли (ревью
// волны 6: стирание теряло картинки и файлы). «PASTE <окно>» жмёт Ctrl+V,
// только если на переднем плане то же окно, иначе «DONE PASTE SKIP» (ревью:
// пока ИИ думал, человек переключился — вставка ушла бы в чужое окно).
// Закрылся stdin — родитель умер, выходим (без сирот); Windows снимает
// перехватчик вместе с процессом.
export function buildHookScript(spec: HotkeySpec): string {
  const vk = spec.vk
  return `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$sig = @'
[DllImport("user32.dll")] public static extern short GetAsyncKeyState(int vKey);
[DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
[DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
[DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, System.Text.StringBuilder s, int n);
[DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, System.UIntPtr extra);
[DllImport("user32.dll")] public static extern uint GetClipboardSequenceNumber();
public delegate System.IntPtr HookProc(int code, System.IntPtr w, System.IntPtr l);
[DllImport("user32.dll", SetLastError = true)] static extern System.IntPtr SetWindowsHookEx(int id, HookProc fn, System.IntPtr mod, uint tid);
[DllImport("user32.dll")] static extern bool UnhookWindowsHookEx(System.IntPtr h);
[DllImport("user32.dll")] static extern System.IntPtr CallNextHookEx(System.IntPtr h, int code, System.IntPtr w, System.IntPtr l);
[DllImport("user32.dll")] static extern int GetMessage(System.IntPtr msg, System.IntPtr hwnd, uint min, uint max);
[DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern System.IntPtr GetModuleHandle(string name);
const int MARK = 0x534C4F57;
static HookProc proc;
static System.IntPtr hook;
static int tvk, text, shiftVk, err, lastTick;
static bool tmouse, ok, isDown;
static volatile bool active, cancel;
static readonly object gate = new object();
static readonly System.Collections.Generic.Queue<int> q = new System.Collections.Generic.Queue<int>();
static readonly System.Threading.ManualResetEvent ready = new System.Threading.ManualResetEvent(false);
public static void Ke(byte vk, uint flags) { keybd_event(vk, 0, flags, (System.UIntPtr)(uint)MARK); }
public static int Err() { return err; }
public static int Take() { lock (gate) { return q.Count > 0 ? q.Dequeue() : -1; } }
static bool Shifted() { return (GetAsyncKeyState(shiftVk) & 0x8000) != 0; }
static bool Note(bool down) {
  lock (gate) {
    int now = System.Environment.TickCount;
    if (down) {
      if (isDown) {
        if (!tmouse && now - lastTick < 1200) { lastTick = now; return true; }
        q.Enqueue(0);
      }
      isDown = true; lastTick = now;
      q.Enqueue(1 | (Shifted() ? 2 : 0));
      return true;
    }
    if (!isDown) return false;
    isDown = false; q.Enqueue(0);
    return true;
  }
}
static System.IntPtr KeyCb(int code, System.IntPtr w, System.IntPtr l) {
  try {
    if (code == 0) {
      int m = w.ToInt32();
      if (m == 0x100 || m == 0x101 || m == 0x104 || m == 0x105) {
        int k = Marshal.ReadInt32(l, 0);
        int fl = Marshal.ReadInt32(l, 8);
        long ex = Marshal.ReadIntPtr(l, 16).ToInt64();
        bool e = (fl & 1) != 0;
        if (active && k == tvk && ex != MARK && (text == 0 || (text == 1) == e)) {
          if (Note(m == 0x100 || m == 0x104)) return (System.IntPtr)1;
        }
      }
    }
  } catch { }
  return CallNextHookEx(hook, code, w, l);
}
static System.IntPtr MouseCb(int code, System.IntPtr w, System.IntPtr l) {
  try {
    if (code == 0) {
      int m = w.ToInt32();
      int btn = 0;
      bool down = false;
      if (m == 0x207 || m == 0x208) { btn = 4; down = (m == 0x207); }
      else if (m == 0x20B || m == 0x20C) {
        int hi = (Marshal.ReadInt32(l, 8) >> 16) & 0xFFFF;
        btn = hi == 1 ? 5 : (hi == 2 ? 6 : 0);
        down = (m == 0x20B);
      }
      if (active && btn != 0 && btn == tvk) {
        if (Note(down)) return (System.IntPtr)1;
      }
    }
  } catch { }
  return CallNextHookEx(hook, code, w, l);
}
static void Pump() {
  try {
    proc = tmouse ? new HookProc(MouseCb) : new HookProc(KeyCb);
    hook = SetWindowsHookEx(tmouse ? 14 : 13, proc, GetModuleHandle(null), 0);
    ok = hook != System.IntPtr.Zero;
    if (!ok) err = Marshal.GetLastWin32Error();
  } catch { ok = false; err = -1; }
  if (ok && cancel) { UnhookWindowsHookEx(hook); ok = false; }
  ready.Set();
  if (!ok) return;
  System.IntPtr mem = Marshal.AllocHGlobal(64);
  while (GetMessage(mem, System.IntPtr.Zero, 0, 0) > 0) { }
  UnhookWindowsHookEx(hook);
}
public static bool Install(int vk, bool mouse, int ext, int shVk) {
  tvk = vk; tmouse = mouse; text = ext; shiftVk = shVk;
  System.Threading.Thread t = new System.Threading.Thread(Pump);
  t.IsBackground = true;
  t.Start();
  bool r = ready.WaitOne(4000) && ok;
  if (r) active = true; else cancel = true;
  return r;
}
'@
Add-Type -MemberDefinition $sig -Name KeyPoll -Namespace Win32
function Held($k) { return ([Win32.KeyPoll]::GetAsyncKeyState($k) -band 0x8000) -ne 0 }
function FgInfo {
  try {
    $h = [Win32.KeyPoll]::GetForegroundWindow()
    $procId = [uint32]0
    [void][Win32.KeyPoll]::GetWindowThreadProcessId($h, [ref]$procId)
    $sb = New-Object System.Text.StringBuilder 512
    [void][Win32.KeyPoll]::GetWindowText($h, $sb, 512)
    $name = (Get-Process -Id $procId -ErrorAction SilentlyContinue).ProcessName
    $t = ($sb.ToString() -replace '[\\t\\r\\n]', ' ')
    return "$name\`t$t"
  } catch { return "\`t" }
}
function Combo($vk) {
  $w = 0
  while (((Held 0x10) -or (Held 0x11) -or (Held 0x12)) -and $w -lt 66) { Start-Sleep -Milliseconds 15; $w++ }
  [Win32.KeyPoll]::Ke(0x11, 0)
  [Win32.KeyPoll]::Ke($vk, 0)
  [Win32.KeyPoll]::Ke($vk, 2)
  [Win32.KeyPoll]::Ke(0x11, 2)
}
function EmitDown($sh) { [Console]::Out.WriteLine("DOWN $sh\`t" + (FgInfo)); [Console]::Out.Flush() }
function EmitUp { [Console]::Out.WriteLine('UP'); [Console]::Out.Flush() }
$hooked = $false
try { $hooked = [Win32.KeyPoll]::Install(${vk}, ${spec.mouse ? '$true' : '$false'}, ${spec.ext}, ${shiftVk(vk)}) } catch { $hooked = $false }
$down = $false
$stdin = New-Object System.IO.StreamReader([Console]::OpenStandardInput())
$pending = $stdin.ReadLineAsync()
if ($hooked) { [Console]::Out.WriteLine('HOOK 1') } else { [Console]::Out.WriteLine('HOOK 0 ' + [Win32.KeyPoll]::Err()) }
[Console]::Out.WriteLine('READY')
while ($true) {
  if ($hooked) {
    while (($e = [Win32.KeyPoll]::Take()) -ge 0) {
      if ($e -ge 1) { EmitDown (($e -shr 1) -band 1) } else { EmitUp }
    }
  } else {
    $s = Held ${vk}
    if ($s -ne $down) {
      $down = $s
      if ($s) { EmitDown ([int](Held ${shiftVk(vk)})) } else { EmitUp }
    }
  }
  if ($pending.IsCompleted) {
    $cmd = $pending.Result
    if ($cmd -eq $null) { exit }
    $parts = "$cmd".Split(' ')
    if ($parts[0] -eq 'COPY') {
      $seq = [Win32.KeyPoll]::GetClipboardSequenceNumber()
      $hw = [Win32.KeyPoll]::GetForegroundWindow()
      Combo 0x43
      $w = 0
      while ([Win32.KeyPoll]::GetClipboardSequenceNumber() -eq $seq -and $w -lt 66) { Start-Sleep -Milliseconds 15; $w++ }
      $ch = [int]([Win32.KeyPoll]::GetClipboardSequenceNumber() -ne $seq)
      [Console]::Out.WriteLine("DONE COPY $ch $hw")
    } elseif ($parts[0] -eq 'PASTE') {
      $hw = "$([Win32.KeyPoll]::GetForegroundWindow())"
      if ($parts.Count -gt 1 -and $parts[1] -ne $hw) { [Console]::Out.WriteLine('DONE PASTE SKIP') }
      else { Combo 0x56; [Console]::Out.WriteLine('DONE PASTE OK') }
    } else { [Console]::Out.WriteLine("DONE $cmd") }
    [Console]::Out.Flush()
    $pending = $stdin.ReadLineAsync()
  }
  Start-Sleep -Milliseconds 15
}
`.trim()
}

/**
 * Какую клавишу смотреть для «зажат Shift» (жест правки). Если горячая клавиша
 * сама правый Shift, смотрим только левый — иначе любая диктовка правым Shift
 * считалась бы правкой (ревью волны 6).
 */
export function shiftVk(vk: number): number {
  return vk === 0xa1 ? 0xa0 : 0x10
}

export interface ComboResult {
  ok: boolean
  /** COPY: буфер обмена изменился (что-то было выделено). */
  changed?: boolean
  /** COPY: окно на переднем плане в момент копирования. */
  hwnd?: string
  /** PASTE: окно сменилось — Ctrl+V не нажимали. */
  skipped?: boolean
}

export interface ForegroundApp {
  proc: string
  title: string
}

// Невидимые символы направления текста (Telegram ставит их в заголовок).
const BIDI = /[‎‏‪-‮⁦-⁩]/g

class HotkeyHook extends EventEmitter {
  private spec: HotkeySpec | null = null
  /** 'hook' — перехватчик Windows (кнопка проглатывается); 'poll' — запасной опрос. */
  hookMode: 'hook' | 'poll' | null = null
  private proc: ChildProcess | null = null
  private downTime = 0
  private lastTap = 0
  private holdTimer: NodeJS.Timeout | null = null
  private mode: 'idle' | 'push' | 'toggle' | 'edit' = 'idle'
  private waiters: { cmd: string; resolve: (r: ComboResult) => void }[] = []
  /** Программа на переднем плане в момент последнего нажатия. */
  lastApp: ForegroundApp | null = null
  /** Когда опросчик последний раз видел нажатие (мс). */
  lastDownAt = 0

  setHotkey(name: string): boolean {
    const spec = hotkeySpec(name)
    if (!spec) return false
    this.spec = spec
    return true
  }

  private onDown(shift: boolean): void {
    this.downTime = Date.now()
    if (this.mode === 'toggle') {
      // любое нажатие во время hands-free записи = стоп
      this.mode = 'idle'
      this.emit('toggle-stop')
      return
    }
    if (this.mode !== 'idle') return
    const token = this.downTime
    this.holdTimer = setTimeout(() => {
      if (this.downTime !== token || this.mode !== 'idle') return
      // Shift + клавиша — голосовая правка выделенного текста (волна 6).
      this.mode = shift ? 'edit' : 'push'
      this.emit(shift ? 'edit-start' : 'push-start')
    }, HOLD_MS)
  }

  private onUp(): void {
    if (this.holdTimer) {
      clearTimeout(this.holdTimer)
      this.holdTimer = null
    }
    const held = Date.now() - this.downTime
    if (this.mode === 'push' || this.mode === 'edit') {
      const was = this.mode
      this.mode = 'idle'
      this.emit(was === 'edit' ? 'edit-stop' : 'push-stop')
      return
    }
    if (this.mode === 'idle' && held < HOLD_MS) {
      const now = Date.now()
      if (now - this.lastTap <= DOUBLE_TAP_MS) {
        this.lastTap = 0
        this.mode = 'toggle'
        this.emit('toggle-start')
      } else {
        this.lastTap = now
      }
    }
  }

  /**
   * Нажать Ctrl+C / Ctrl+V в активном окне через уже запущенный опросчик —
   * быстрее, чем запускать новый PowerShell. ok=false — опросчик не ответил.
   * PASTE с hwnd — вставить, только если окно то же.
   */
  sendCombo(cmd: 'COPY' | 'PASTE', hwnd?: string, timeoutMs = 3000): Promise<ComboResult> {
    const p = this.proc
    if (!p?.stdin || p.stdin.destroyed) return Promise.resolve({ ok: false })
    return new Promise((resolve) => {
      const w = { cmd, resolve }
      this.waiters.push(w)
      const t = setTimeout(() => {
        this.waiters = this.waiters.filter((x) => x !== w)
        resolve({ ok: false })
      }, timeoutMs)
      w.resolve = (r) => {
        clearTimeout(t)
        resolve(r)
      }
      p.stdin!.write((hwnd && cmd === 'PASTE' ? `PASTE ${hwnd}` : cmd) + '\n')
    })
  }

  running(): boolean {
    return !!this.proc
  }

  start(): void {
    if (this.proc || this.spec === null) return
    const p = spawn('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', buildHookScript(this.spec)], {
      windowsHide: true
    })
    this.proc = p
    this.hookMode = null
    let buf = ''
    p.stdout.setEncoding('utf8')
    p.stdout.on('data', (chunk: string) => {
      buf += chunk
      let idx: number
      while ((idx = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, idx).replace(/\r$/, '')
        buf = buf.slice(idx + 1)
        const down = /^DOWN (\d)(?:\t([^\t]*)\t?(.*))?$/.exec(line)
        if (down) {
          this.lastDownAt = Date.now()
          this.lastApp = {
            proc: (down[2] ?? '').trim().toLowerCase(),
            title: (down[3] ?? '').replace(BIDI, '').trim()
          }
          this.onDown(down[1] === '1')
        } else if (line === 'UP') this.onUp()
        else if (line.startsWith('HOOK ')) {
          this.hookMode = line.startsWith('HOOK 1') ? 'hook' : 'poll'
          if (this.hookMode === 'poll') console.warn('[dictation] перехватчик Windows не встал, работает опрос:', line)
          this.emit('hook-mode', this.hookMode)
        } else if (line === 'READY') this.emit('ready')
        else if (line.startsWith('DONE ')) {
          const [cmd, a, b] = line.slice(5).trim().split(' ')
          const i = this.waiters.findIndex((w) => w.cmd === cmd)
          if (i < 0) continue
          const w = this.waiters.splice(i, 1)[0]
          if (cmd === 'COPY') w.resolve({ ok: true, changed: a === '1', hwnd: b })
          else if (cmd === 'PASTE') w.resolve({ ok: a !== 'SKIP', skipped: a === 'SKIP' })
          else w.resolve({ ok: true })
        }
      }
    })
    p.on('close', () => {
      if (this.proc === p) this.proc = null
      for (const w of this.waiters.splice(0)) w.resolve({ ok: false })
    })
  }

  stop(): void {
    this.mode = 'idle'
    if (this.holdTimer) clearTimeout(this.holdTimer)
    this.proc?.stdin?.end()
    this.proc?.kill()
    this.proc = null
  }

  /** Принудительно вернуть в idle (после ошибки/отмены записи). */
  reset(): void {
    this.mode = 'idle'
  }
}

export const hotkeyHook = new HotkeyHook()
