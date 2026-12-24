import DOMPurify from "dompurify";

/** Every piece of saved HTML goes through here before it touches the page. */
export function cleanHtml(html: string): string {
  return DOMPurify.sanitize(html, {
    ALLOWED_URI_REGEXP: /^(?:https?:|mailto:|blob:|data:image\/|#|epub:)/i,
    FORBID_TAGS: ["style", "link", "form", "input", "button", "select", "textarea", "iframe", "video", "audio", "dialog"],
    FORBID_ATTR: ["style", "class", "width", "height", "align", "bgcolor", "color", "face", "srcset", "autofocus", "popover", "hidden", "tabindex"],
  });
}
export function textOf(html: string): string {
  // Block ends become spaces, so that "end.</p><p>Start" counts as two words.
  const doc = new DOMParser().parseFromString(html.replace(/<\/(p|div|h\d|li|td|blockquote)>/gi, " $&"), "text/html");
  return doc.body.textContent ?? "";
}
export function plainToHtml(text: string): string {
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  return text.replace(/\r\n?/g, "\n").split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean)
    .map((p) => `<p>${esc(p).replace(/\n/g, " ")}</p>`).join("\n");
}
