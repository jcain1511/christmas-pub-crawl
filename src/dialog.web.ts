/**
 * Pop-ups on the website: React Native's Alert does nothing in a browser,
 * so this does the same job with the browser's own alert and confirm boxes.
 */
type Button = { text?: string; style?: "default" | "cancel" | "destructive"; onPress?: () => void };

function alert(title: string, message?: string, buttons?: Button[]) {
  const text = [title, message].filter(Boolean).join("\n\n");
  const list = buttons ?? [];
  if (list.length <= 1) {
    window.alert(text);
    list[0]?.onPress?.();
    return;
  }
  const cancel = list.find((b) => b.style === "cancel") ?? list[0];
  const others = list.filter((b) => b !== cancel);
  for (const b of others) {
    const ask = others.length === 1 ? text : `${text}\n\n${b.text ?? "OK"}?`;
    if (window.confirm(ask)) {
      b.onPress?.();
      return;
    }
  }
  cancel.onPress?.();
}

export const Alert = { alert };
