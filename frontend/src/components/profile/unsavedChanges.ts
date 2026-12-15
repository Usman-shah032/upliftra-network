import { createContext, useContext, useEffect } from 'react'

/**
 * A registry of forms with unsaved changes, kept by the profile page so
 * that leaving the page, the tab or the browser warns first. Each form
 * reports its own dirtiness; unmounting a form clears its entry.
 */
export type UnsavedChangesValue = {
  setDirty(id: string, dirty: boolean): void
}

export const UnsavedChangesContext = createContext<UnsavedChangesValue | null>(null)

export function useReportUnsavedChanges(id: string, dirty: boolean): void {
  const registry = useContext(UnsavedChangesContext)
  useEffect(() => {
    registry?.setDirty(id, dirty)
    return () => registry?.setDirty(id, false)
  }, [registry, id, dirty])
}
