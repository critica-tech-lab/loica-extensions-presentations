// Live slide markdown, shared between the split editor and the "Present" banner.
//
// Why this exists: the host's `document.content` passed to the banner is empty
// until the first edit — for PM docs the real content arrives over the Yjs
// WebSocket and the host never re-seeds its `content` state on sync. So the
// banner's `countSlides(document.content)` reads "" and always shows 1 slide,
// even though the editor (and its slide preview) have the full deck.
//
// The editor (`PresentationEditorImpl`) publishes its live markdown here keyed
// by docId; the banner subscribes and counts from it, falling back to
// `document.content` when nothing has been published yet. Both live in the same
// extension bundle, so a module-level store is the simplest cross-component
// channel — no host/core change required.

type Listener = () => void;

const markdownByDoc = new Map<string, string>();
const listeners = new Set<Listener>();

/** Editor → store: record the latest markdown for a doc and notify subscribers. */
export function publishSlideMarkdown(docId: string, markdown: string): void {
  if (!docId) return;
  if (markdownByDoc.get(docId) === markdown) return;
  markdownByDoc.set(docId, markdown);
  for (const l of listeners) l();
}

/** Drop a doc's entry when its editor unmounts, so the map doesn't grow forever. */
export function clearSlideMarkdown(docId: string): void {
  if (docId && markdownByDoc.delete(docId)) {
    for (const l of listeners) l();
  }
}

/** Banner → store: latest published markdown for a doc, or undefined if none. */
export function getSlideMarkdown(docId: string): string | undefined {
  return markdownByDoc.get(docId);
}

/** Subscribe to any store change (for `useSyncExternalStore`). */
export function subscribeSlides(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
