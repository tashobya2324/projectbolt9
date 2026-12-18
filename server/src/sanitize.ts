// "Sanitise all user text before display" (Section 12). Strips anything
// that could be interpreted as markup, so stored feedback text can never
// inject HTML into a page that renders it directly.

export function sanitizeText(text: string): string {
  return text
    .replace(/<[^>]*>/g, "")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "")
    .trim();
}
