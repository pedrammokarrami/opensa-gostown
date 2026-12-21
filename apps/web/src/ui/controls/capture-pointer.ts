/** Capture a pointer on an element, ignoring synthetic pointer ids (no active pointer ⇒ NotFoundError). */
export function capturePointer(element: Element, pointerId: number): void {
  try {
    element.setPointerCapture?.(pointerId);
  } catch {
    // Synthetic or already-released pointers throw; movement still reaches the element's own pointermove.
  }
}
