export type Kind = "article" | "epub" | "pdf";

/**
 * uploading: the file has not fully arrived, so the item is hidden from the list.
 * ready:     the item can be read.
 * failed:    the link is kept, but its text could not be extracted.
 */
export type Status = "uploading" | "ready" | "failed";

/** s = section (chapter); o = character offset in that section, or page index for a PDF. On a sideways phone,
 * a PDF page is several screens, and the part after the decimal point says which one. */
export type Position = { s: number; o: number };

/** A PDF or ebook that a saved page links to. */
export type FileLink = { title: string; url: string };

export type Item = {
  id: string;
  kind: Kind;
  status: Status;
  url: string | null;
  title: string;
  author: string | null;
  site: string | null;
  excerpt: string | null;
  lang: string | null;
  words: number;
  pages: number;
  /** How many parts the stored file has. An article has none. */
  parts: number;
  error: string | null;
  position: Position | null;
  progress: number;
  /** The one line that the reader wrote at the end. */
  kept: string | null;
  addedAt: string;
  /** When you last read in it, on any device. */
  openedAt: string | null;
  finishedAt: string | null;
  droppedAt: string | null;
  /** Only for a page whose point is its files, such as a list of reports. */
  files?: FileLink[];
  /** The stills of an article's charts and drawings are one ZIP file in `parts`. This changes with every new set. */
  stills?: string | null;
  /** Since when the server has been taking the stills. */
  collecting?: string | null;
};
/** After this time, the work has died without a word. */
export const isCollecting = (i: Pick<Item, "collecting">) => !!i.collecting && Date.now() - Date.parse(i.collecting) < 6 * 60_000;
export type Slip = { id: string; text: string; title: string | null; createdAt: string };
export type ItemWithText = Item & { html: string | null };

/** Files travel and rest in parts, because the hosting platform refuses requests over about 4.5 MB. */
export const CHUNK = 3 * 1024 * 1024;

export const WORDS_PER_MINUTE = 230;
const WORDS_PER_PDF_PAGE = 400;

export function minutes(item: Pick<Item, "words" | "pages">): number {
  const words = item.words || item.pages * WORDS_PER_PDF_PAGE;
  return Math.max(1, Math.round(words / WORDS_PER_MINUTE));
}
export function duration(min: number): string {
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60), m = min % 60;
  return m && h < 10 ? `${h} h ${m} min` : `${h} h`;
}
export const countWords = (text: string) => text.match(/\S+/g)?.length ?? 0;
