import { createContext, useContext } from 'react';

interface LayoutContextType {
  /** Step dialogs render as the body of the side panel instead of a centred dialog. */
  panelMode: boolean;
  /** Small label above the panel title, e.g. "Step 3 of 7". */
  eyebrow?: string;
  /** Title used when a step dialog has none of its own. */
  fallbackTitle?: string;
}

export const LayoutContext = createContext<LayoutContextType>({ panelMode: false });
export const useLayoutContext = () => useContext(LayoutContext);
