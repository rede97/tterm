// Native window foreground ownership, shared by every IME freeze in this
// document. WebView DOM focus can stay stale in a background process, so the
// cached state comes from Tauri's native window-focus events. An isFocused()
// query is not authoritative here: automation can report a visibly foreground
// Tauri window as unfocused and permanently block its first composition.

type FocusListener = (focused: boolean) => void;

let nativeFocused = true;
const listeners = new Set<FocusListener>();

export function setNativeWindowFocus(focused: boolean): void {
  if (nativeFocused === focused) return;
  nativeFocused = focused;
  for (const listener of listeners) listener(focused);
}

export function nativeWindowFocused(): boolean {
  return nativeFocused;
}

export function subscribeNativeWindowFocus(listener: FocusListener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
