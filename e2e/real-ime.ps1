param(
    [Parameter(Mandatory = $true)][ValidateSet("Type", "Omp", "Commit", "Resize", "ResizeBurst", "DragResize", "Click", "Interrupt", "Focus", "Pid", "Move", "Cancel", "State")][string]$Action,
    [string]$Application = (Join-Path $PSScriptRoot "../src-tauri/target/debug/tterm.exe"),
    [int]$ProcessId = 0,
    [string]$Text = "nihao",
    [string]$OriginalHKL = "",
    [int]$X = 0,
    [int]$Y = 0,
    [switch]$ToggleBack,
    [switch]$PreserveForeground,
    [switch]$Shift
)

$ErrorActionPreference = "Stop"
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

public static class RealIME {
    const uint INPUT_KEYBOARD = 1;
    const uint KEYEVENTF_KEYUP = 2;
    const uint WM_INPUTLANGCHANGEREQUEST = 0x50;
    const uint MOUSEEVENTF_MOVE = 1;
    const uint MOUSEEVENTF_LEFTDOWN = 2;
    const uint MOUSEEVENTF_LEFTUP = 4;

    [StructLayout(LayoutKind.Sequential)]
    struct KEYBDINPUT {
        public ushort wVk, wScan;
        public uint dwFlags, time;
        public UIntPtr dwExtraInfo;
    }
    [StructLayout(LayoutKind.Sequential)]
    struct MOUSEINPUT {
        public int dx, dy;
        public uint mouseData, dwFlags, time;
        public UIntPtr dwExtraInfo;
    }
    [StructLayout(LayoutKind.Sequential)]
    struct HARDWAREINPUT {
        public uint uMsg;
        public ushort wParamL, wParamH;
    }
    [StructLayout(LayoutKind.Explicit)]
    struct UNION {
        [FieldOffset(0)] public MOUSEINPUT mi;
        [FieldOffset(0)] public KEYBDINPUT ki;
        [FieldOffset(0)] public HARDWAREINPUT hi;
    }
    [StructLayout(LayoutKind.Sequential)]
    struct INPUT {
        public uint type;
        public UNION data;
    }
    [StructLayout(LayoutKind.Sequential)]
    public struct POINT { public int x, y; }
    [StructLayout(LayoutKind.Sequential)]
    public struct RECT { public int left, top, right, bottom; }
    [StructLayout(LayoutKind.Sequential)]
    public struct COMPOSITIONFORM {
        public uint style;
        public POINT point;
        public RECT area;
    }
    [StructLayout(LayoutKind.Sequential)]
    public struct CANDIDATEFORM {
        public uint index, style;
        public POINT point;
        public RECT area;
    }
    [StructLayout(LayoutKind.Sequential)]
    struct GUITHREADINFO {
        public uint cbSize, flags;
        public IntPtr active, focus, capture, menuOwner, moveSize, caret;
        public RECT caretRect;
    }

    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr hwnd);
    [DllImport("user32.dll")] static extern void SwitchToThisWindow(IntPtr hwnd, bool altTab);
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr hwnd, int command);
    [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
    [DllImport("user32.dll")] static extern IntPtr GetKeyboardLayout(uint threadId);
    [DllImport("user32.dll", SetLastError = true)] static extern uint SendInput(uint count, INPUT[] inputs, int size);
    [DllImport("user32.dll")] static extern bool PostMessage(IntPtr hwnd, uint msg, IntPtr wParam, IntPtr lParam);
    [DllImport("user32.dll")] static extern bool GetGUIThreadInfo(uint thread, ref GUITHREADINFO info);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr hwnd, out RECT rect);
    [DllImport("user32.dll")] static extern bool MoveWindow(IntPtr hwnd, int x, int y, int width, int height, bool repaint);
    [DllImport("user32.dll")] static extern bool ClientToScreen(IntPtr hwnd, ref POINT point);
    delegate bool EnumWindowsProc(IntPtr hwnd, IntPtr param);
    [DllImport("user32.dll")] static extern bool EnumWindows(EnumWindowsProc callback, IntPtr param);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport("user32.dll")] static extern int GetWindowText(IntPtr hwnd, StringBuilder text, int max);
    [DllImport("user32.dll")] static extern int GetClassName(IntPtr hwnd, StringBuilder text, int max);
    [DllImport("imm32.dll")] static extern IntPtr ImmGetContext(IntPtr hwnd);
    [DllImport("imm32.dll")] static extern bool ImmReleaseContext(IntPtr hwnd, IntPtr himc);
    [DllImport("imm32.dll")] static extern bool ImmGetOpenStatus(IntPtr himc);
    [DllImport("imm32.dll")] static extern bool ImmSetOpenStatus(IntPtr himc, bool open);
    [DllImport("imm32.dll")] static extern bool ImmGetCompositionWindow(IntPtr himc, ref COMPOSITIONFORM form);
    [DllImport("imm32.dll")] static extern bool ImmGetCandidateWindow(IntPtr himc, uint index, ref CANDIDATEFORM form);

    [ComImport, Guid("71c6e74c-0f28-11d8-a82a-00065b84435c"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface ITfInputProcessorProfileMgr {
        [PreserveSig]
        int ActivateProfile(uint profileType, ushort langId, ref Guid clsid, ref Guid profile, IntPtr hkl, uint flags);
    }
    [ComImport, Guid("33C53A50-F456-4884-B049-85FD643ECFED")]
    class InputProcessorProfiles { }

    static void Send(ushort vk, bool up) {
        var input = new INPUT { type = INPUT_KEYBOARD };
        input.data.ki.wVk = vk;
        input.data.ki.dwFlags = up ? KEYEVENTF_KEYUP : 0;
        var inputs = new[] { input };
        if (SendInput(1, inputs, Marshal.SizeOf(typeof(INPUT))) != 1)
            throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());
    }
    static void Tap(ushort vk) { Send(vk, false); Send(vk, true); }
    static uint ThreadOf(IntPtr hwnd) { uint pid; return GetWindowThreadProcessId(hwnd, out pid); }
    static IntPtr FocusOf(IntPtr hwnd) {
        var info = new GUITHREADINFO { cbSize = (uint)Marshal.SizeOf(typeof(GUITHREADINFO)) };
        return GetGUIThreadInfo(ThreadOf(hwnd), ref info) && info.focus != IntPtr.Zero ? info.focus : hwnd;
    }
    static long LanguageOf(IntPtr hwnd) { return GetKeyboardLayout(ThreadOf(hwnd)).ToInt64(); }

    public static string Prepare(IntPtr hwnd, string text, string clsidText, string profileText, bool shift, bool preserveForeground) {
        if (!preserveForeground) {
            ShowWindow(hwnd, 9);
            if (!SetForegroundWindow(hwnd)) SwitchToThisWindow(hwnd, true);
            Thread.Sleep(150);
        }
        long original = LanguageOf(hwnd);
        var clsid = new Guid(clsidText);
        var profile = new Guid(profileText);
        var manager = (ITfInputProcessorProfileMgr)new InputProcessorProfiles();
        int hr = manager.ActivateProfile(1, 0x0804, ref clsid, ref profile, IntPtr.Zero, 4);
        if (hr < 0) throw new Exception("ActivateProfile failed: 0x" + hr.ToString("X8"));
        Thread.Sleep(400);
        var focus = FocusOf(hwnd);
        var himc = ImmGetContext(focus);
        bool? open = null;
        if (himc != IntPtr.Zero) {
            open = ImmGetOpenStatus(himc);
            ImmReleaseContext(focus, himc);
        }
        if (shift) { Tap(0x10); Thread.Sleep(200); }
        foreach (char c in text.ToUpperInvariant()) {
            if (c < 'A' || c > 'Z') throw new ArgumentException("Only A-Z is supported");
            Tap(c);
            Thread.Sleep(45);
        }
        return "{\"originalHKL\":\"" + original.ToString() + "\",\"languageHKL\":\"" + LanguageOf(hwnd).ToString() + "\",\"imeOpen\":" + (open.HasValue ? (open.Value ? "true" : "false") : "null") + ",\"toggled\":" + (shift ? "true" : "false") + ",\"activationHR\":" + hr + "}";
    }

    public static void ResizeWindow(IntPtr hwnd) {
        RECT rect;
        if (!GetWindowRect(hwnd, out rect)) throw new Exception("GetWindowRect failed");
        int width = Math.Max(820, rect.right - rect.left - 41);
        int height = Math.Max(620, rect.bottom - rect.top - 37);
        if (!MoveWindow(hwnd, rect.left, rect.top, width, height, true))
            throw new Exception("MoveWindow failed");
    }

    public static void ResizeBurst(IntPtr hwnd) {
        RECT rect;
        if (!GetWindowRect(hwnd, out rect)) throw new Exception("GetWindowRect failed");
        int width = rect.right - rect.left, height = rect.bottom - rect.top;
        for (int i = 0; i < 8; i++) {
            int w = Math.Max(820, width - (i % 2 == 0 ? 41 + i * 7 : 5 + i * 3));
            int h = Math.Max(620, height - (i % 2 == 0 ? 37 + i * 5 : 3 + i * 2));
            if (!MoveWindow(hwnd, rect.left, rect.top, w, h, true)) throw new Exception("MoveWindow failed");
            Thread.Sleep(120);
        }
    }

    public static void Interrupt() {
        Send(0x11, false);
        Tap(0x43);
        Send(0x11, true);
    }

    public static void Click(IntPtr hwnd, int x, int y) {
        RECT rect;
        if (!GetWindowRect(hwnd, out rect)) throw new Exception("GetWindowRect failed");
        SetCursorPos(rect.left + x, rect.top + y);
        SendMouse(MOUSEEVENTF_LEFTDOWN);
        SendMouse(MOUSEEVENTF_LEFTUP);
    }

    public static void Focus(IntPtr hwnd) {
        SetForegroundWindow(hwnd);
        SwitchToThisWindow(hwnd, true);
    }

    public static string Pid(IntPtr hwnd) {
        uint pid;
        GetWindowThreadProcessId(hwnd, out pid);
        return pid.ToString();
    }

    public static void Move(IntPtr hwnd, int x, int y) {
        RECT rect;
        if (!GetWindowRect(hwnd, out rect)) throw new Exception("GetWindowRect failed");
        if (!MoveWindow(hwnd, x, y, rect.right - rect.left, rect.bottom - rect.top, true))
            throw new Exception("MoveWindow failed");
    }

    static void SendMouse(uint flags) {
        var input = new INPUT { type = 0 };
        input.data.mi.dwFlags = flags;
        var inputs = new[] { input };
        if (SendInput(1, inputs, Marshal.SizeOf(typeof(INPUT))) != 1)
            throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());
    }

    public static void DragResize(IntPtr hwnd) {
        RECT rect;
        if (!GetWindowRect(hwnd, out rect)) throw new Exception("GetWindowRect failed");
        SetCursorPos(rect.right - 3, rect.bottom - 3);
        SendMouse(MOUSEEVENTF_LEFTDOWN);
        for (int i = 1; i <= 14; i++) {
            SetCursorPos(rect.right - i * 20, rect.bottom - i * 12);
            Thread.Sleep(45);
        }
        SendMouse(MOUSEEVENTF_LEFTUP);
    }

    public static void StartOmp() { Tap(0x4F); Tap(0x4D); Tap(0x50); Tap(0x0D); }

    public static void Commit() { Tap(0x31); }

    public static void Cancel(IntPtr hwnd, string original, bool toggleBack) {
        Tap(0x1B);
        Thread.Sleep(100);
        if (toggleBack) Tap(0x10);
        long value;
        if (long.TryParse(original, out value) && value != 0 && (value & 0xffff) != 0x0804)
            PostMessage(hwnd, WM_INPUTLANGCHANGEREQUEST, IntPtr.Zero, new IntPtr(value));
    }

    public static string State(IntPtr hwnd) {
        RECT window;
        GetWindowRect(hwnd, out window);
        var focus = FocusOf(hwnd);
        var himc = ImmGetContext(focus);
        bool open = false, hasComposition = false, hasCandidate = false;
        var composition = new COMPOSITIONFORM();
        var candidate = new CANDIDATEFORM();
        if (himc != IntPtr.Zero) {
            open = ImmGetOpenStatus(himc);
            hasComposition = ImmGetCompositionWindow(himc, ref composition);
            hasCandidate = ImmGetCandidateWindow(himc, 0, ref candidate);
            if (hasComposition) ClientToScreen(focus, ref composition.point);
            if (hasCandidate) ClientToScreen(focus, ref candidate.point);
            ImmReleaseContext(focus, himc);
        }
        var windows = new List<string>();
        EnumWindows((w, p) => {
            if (!IsWindowVisible(w)) return true;
            RECT r; GetWindowRect(w, out r);
            if (r.right <= r.left || r.bottom <= r.top) return true;
            var title = new StringBuilder(512); GetWindowText(w, title, title.Capacity);
            var cls = new StringBuilder(256); GetClassName(w, cls, cls.Capacity);
            uint pid; GetWindowThreadProcessId(w, out pid);
            string text = title.ToString().Replace("\\", "\\\\").Replace("\"", "\\\"");
            string kind = cls.ToString().Replace("\\", "\\\\").Replace("\"", "\\\"");
            windows.Add("{\"class\":\"" + kind + "\",\"title\":\"" + text + "\",\"pid\":" + pid + ",\"rect\":[" + r.left + "," + r.top + "," + r.right + "," + r.bottom + "]}");
            return true;
        }, IntPtr.Zero);
        return "{\"window\":[" + window.left + "," + window.top + "," + window.right + "," + window.bottom + "],\"imeOpen\":" + (open ? "true" : "false") + ",\"composition\":{\"available\":" + (hasComposition ? "true" : "false") + ",\"style\":" + composition.style + ",\"point\":[" + composition.point.x + "," + composition.point.y + "]},\"candidate\":{\"available\":" + (hasCandidate ? "true" : "false") + ",\"style\":" + candidate.style + ",\"point\":[" + candidate.point.x + "," + candidate.point.y + "]},\"windows\":[" + string.Join(",", windows.ToArray()) + "]}";
    }
}
'@ -ReferencedAssemblies System.ComponentModel

$exe = [System.IO.Path]::GetFullPath($Application)
$process = if ($ProcessId -ne 0) {
    Get-Process -Id $ProcessId -ErrorAction Stop | Where-Object { $_.MainWindowHandle -ne 0 }
} else {
    Get-Process tterm -ErrorAction Stop | Where-Object { $_.Path -eq $exe -and $_.MainWindowHandle -ne 0 } | Select-Object -First 1
}
if (-not $process) { throw "No visible TTerm window for $exe (pid $ProcessId)" }
$hwnd = $process.MainWindowHandle
$language = Get-WinUserLanguageList | Where-Object { $_.InputMethodTips[0] -like "0804:*" } | Select-Object -First 1
$tip = $language.InputMethodTips[0]
$profileMatch = [regex]::Match($tip, '^0804:\{([^}]+)\}\{([^}]+)\}$')
if ($Action -eq "Type" -and -not $profileMatch.Success) {
    throw "No TSF Chinese input processor profile is installed"
}
switch ($Action) {
    "Type" { [RealIME]::Prepare($hwnd, $Text, $profileMatch.Groups[1].Value, $profileMatch.Groups[2].Value, $Shift.IsPresent, $PreserveForeground.IsPresent) }
    "Omp" { [RealIME]::StartOmp() }
    "Commit" { [RealIME]::Commit() }
    "Resize" { [RealIME]::ResizeWindow($hwnd) }
    "ResizeBurst" { [RealIME]::ResizeBurst($hwnd) }
    "DragResize" { [RealIME]::DragResize($hwnd) }
    "Focus" { [RealIME]::Focus($hwnd) }
    "Click" { [RealIME]::Click($hwnd, $X, $Y) }
    "Interrupt" { [RealIME]::Interrupt() }
    "Pid" { [RealIME]::Pid($hwnd) }
    "Move" { [RealIME]::Move($hwnd, $X, $Y) }
    "Cancel" { [RealIME]::Cancel($hwnd, $OriginalHKL, $ToggleBack.IsPresent) }
    "State" { [RealIME]::State($hwnd) }
}
