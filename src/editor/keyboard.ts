export function isEditableKeyTarget(event: KeyboardEvent): boolean {
  const target = event.composedPath()[0]
  return target instanceof Element
    && target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])') !== null
}
