'use client';

import { createContext, useContext, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

const ToolbarContext = createContext<{ target: HTMLDivElement | null } | null>(null);

export function OwnerRequestToolbar({
  tabs,
  children,
}: {
  tabs: ReactNode;
  children: ReactNode;
}) {
  const [target, setTarget] = useState<HTMLDivElement | null>(null);
  return (
    <ToolbarContext.Provider value={{ target }}>
      <div className="owner-request-toolbar">
        {tabs}
        <div className="owner-request-toolbar__filters" ref={setTarget} />
      </div>
      {children}
    </ToolbarContext.Provider>
  );
}

export function OwnerRequestFilters({ children }: { children: ReactNode }) {
  const toolbar = useContext(ToolbarContext);
  if (!toolbar) return <>{children}</>;
  return toolbar.target ? createPortal(children, toolbar.target) : null;
}
