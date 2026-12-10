// Write text to the clipboard, resolving whether it took: false where the
// clipboard API is missing or the write is refused, so a control confirms a
// copy only once it happened.
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard === undefined) return false;
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
