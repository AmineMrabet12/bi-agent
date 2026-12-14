import { ReactNode } from 'react';
import { createPortal } from 'react-dom';

/**
 * Renders children at the end of <body>. Dialogs must go through this: a parent with
 * a transform, filter or backdrop-filter (e.g. the blurred top bar) otherwise traps
 * `position: fixed` and clips the dialog to that parent's box.
 */
export const Portal = ({ children }: { children: ReactNode }) => createPortal(children, document.body);
