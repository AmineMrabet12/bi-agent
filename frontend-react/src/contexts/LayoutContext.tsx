import { createContext, useContext } from 'react';

interface LayoutContextType {
  panelMode: boolean;
}

export const LayoutContext = createContext<LayoutContextType>({ panelMode: false });
export const useLayoutContext = () => useContext(LayoutContext);
