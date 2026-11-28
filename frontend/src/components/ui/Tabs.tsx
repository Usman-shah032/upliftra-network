import { useId, useRef, type KeyboardEvent, type ReactNode } from 'react'

type Tab = {
  id: string
  label: string
  content: ReactNode
  disabled?: boolean
}

type TabsProps = {
  tabs: Tab[]
  activeTab?: string
  onChange?: (tabId: string) => void
  className?: string
  /** Optional stable prefix for the generated element ids. */
  id?: string
}

/**
 * Accessible tabs following the WAI-ARIA tabs pattern: a roving tabindex on
 * the tab list, arrow / Home / End keys move and select, and each tab is
 * linked to the panel it controls.
 */
function Tabs({ tabs, activeTab, onChange, className = '', id }: TabsProps) {
  const generatedId = useId()
  const baseId = id ?? generatedId
  const tabRefs = useRef(new Map<string, HTMLButtonElement>())

  const currentTab =
    tabs.find((tab) => tab.id === activeTab && !tab.disabled) ??
    tabs.find((tab) => !tab.disabled)

  const tabElementId = (tabId: string) => `${baseId}-tab-${tabId}`
  const panelElementId = (tabId: string) => `${baseId}-panel-${tabId}`

  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>, tabId: string) {
    const enabled = tabs.filter((tab) => !tab.disabled).map((tab) => tab.id)
    const position = enabled.indexOf(tabId)
    if (position === -1) return

    let next: number
    switch (event.key) {
      case 'ArrowRight':
        next = (position + 1) % enabled.length
        break
      case 'ArrowLeft':
        next = (position - 1 + enabled.length) % enabled.length
        break
      case 'Home':
        next = 0
        break
      case 'End':
        next = enabled.length - 1
        break
      default:
        return
    }

    event.preventDefault()
    const nextId = enabled[next]
    tabRefs.current.get(nextId)?.focus()
    onChange?.(nextId)
  }

  return (
    <div className={['w-full', className].filter(Boolean).join(' ')}>
      <div role="tablist" className="flex gap-1 overflow-x-auto border-b border-line">
        {tabs.map((tab) => {
          const isActive = currentTab?.id === tab.id

          return (
            <button
              key={tab.id}
              ref={(element) => {
                if (element) tabRefs.current.set(tab.id, element)
                else tabRefs.current.delete(tab.id)
              }}
              id={tabElementId(tab.id)}
              type="button"
              role="tab"
              aria-selected={isActive}
              aria-controls={panelElementId(tab.id)}
              tabIndex={isActive ? 0 : -1}
              disabled={tab.disabled}
              onClick={() => {
                if (!tab.disabled) onChange?.(tab.id)
              }}
              onKeyDown={(event) => handleKeyDown(event, tab.id)}
              className={[
                'focus-outline-inset relative shrink-0 rounded-t-lg px-4 py-3 text-sm font-semibold',
                'transition-colors duration-150',
                'focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-inset focus-visible:ring-focus/30',
                isActive ? 'text-brand-700' : 'text-muted hover:text-ink',
                tab.disabled ? 'cursor-not-allowed text-subtle hover:text-subtle' : '',
              ]
                .filter(Boolean)
                .join(' ')}
            >
              {tab.label}

              {isActive && (
                <span
                  aria-hidden="true"
                  className="absolute inset-x-0 bottom-0 h-0.5 bg-brand-600"
                />
              )}
            </button>
          )
        })}
      </div>

      {currentTab && (
        <div
          id={panelElementId(currentTab.id)}
          role="tabpanel"
          aria-labelledby={tabElementId(currentTab.id)}
          className="pt-6"
        >
          {currentTab.content}
        </div>
      )}
    </div>
  )
}

export default Tabs
