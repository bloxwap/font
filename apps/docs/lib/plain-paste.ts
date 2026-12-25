'use client';

import type { ClipboardEvent } from 'react';

/** Strip rich HTML formatting when pasting into contentEditable font specimens. */
export function plainPaste(event: ClipboardEvent<HTMLElement>) {
  event.preventDefault();
  document.execCommand('insertText', false, event.clipboardData?.getData('text/plain') ?? '');
}
