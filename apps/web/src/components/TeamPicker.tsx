import { useEffect, useRef, useState, type FocusEvent, type KeyboardEvent, type MouseEvent as ReactMouseEvent } from 'react'
import type { TeamSummary } from '../api/types'
import { TeamBadge } from './ui'

type Section = 'My Team' | 'Opponents'

interface ListedTeam extends TeamSummary {
  section: Section
}

export function TeamPicker({
  teams,
  value,
  onChange,
}: {
  teams: TeamSummary[]
  value: string | null
  onChange: (id: string) => void
}) {
  const rosterKey = teams.map(team => `${team.id}\u0000${team.name}\u0000${team.group}`).join('\n')
  const selectionKey = `${value ?? ''}\u0000${rosterKey}`
  const selected = teams.find(team => team.id === value) ?? null
  const rootRef = useRef<HTMLDivElement>(null)
  const openRef = useRef(false)
  const teamsRef = useRef(teams)
  const valueRef = useRef(value)
  teamsRef.current = teams
  valueRef.current = value

  const [syncedKey, setSyncedKey] = useState(selectionKey)
  const [query, setQuery] = useState(selected?.name ?? '')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)

  if (syncedKey !== selectionKey) {
    setSyncedKey(selectionKey)
    setQuery(selected?.name ?? '')
    setOpen(false)
    setActive(-1)
    openRef.current = false
  }

  const options = listTeams(open ? teams : [], query)
  const activeIndex = options.length === 0 ? -1 : Math.min(Math.max(active, 0), options.length - 1)
  const selectedName = selected?.name ?? ''

  useEffect(() => {
    if (!open || activeIndex < 0) return
    const node = document.getElementById(`team-opt-${activeIndex}`)
    if (!node || typeof node.scrollIntoView !== 'function') return
    try {
      node.scrollIntoView({ block: 'nearest' })
    } catch {
      // jsdom does not scroll.
    }
  }, [open, activeIndex])

  useEffect(() => {
    if (!open) return
    const onPointer = (event: MouseEvent) => {
      if (!openRef.current) return
      const target = event.target
      if (target instanceof Node && rootRef.current?.contains(target)) return
      closeTo(teamsRef.current.find(team => team.id === valueRef.current)?.name ?? '')
    }
    document.addEventListener('mousedown', onPointer)
    return () => document.removeEventListener('mousedown', onPointer)
  }, [open])

  function closeTo(name: string) {
    openRef.current = false
    setOpen(false)
    setActive(-1)
    setQuery(name)
  }

  function showAll() {
    const list = listTeams(teams, '')
    const index = list.findIndex(team => team.id === value)
    openRef.current = true
    setQuery('')
    setOpen(true)
    setActive(index >= 0 ? index : 0)
  }

  function choose(team: ListedTeam) {
    openRef.current = false
    setQuery(team.name)
    setOpen(false)
    setActive(-1)
    onChange(team.id)
  }

  function onQuery(next: string) {
    openRef.current = true
    setQuery(next)
    setOpen(true)
    setActive(0)
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const list = listTeams(teams, openRef.current ? query : '')
      if (!list.length) return
      if (!openRef.current) {
        const selectedIndex = Math.max(0, list.findIndex(team => team.id === value))
        const next = event.key === 'ArrowDown'
          ? Math.min(list.length - 1, selectedIndex + 1)
          : Math.max(0, selectedIndex - 1)
        openRef.current = true
        setQuery('')
        setOpen(true)
        setActive(next)
        return
      }
      const delta = event.key === 'ArrowDown' ? 1 : -1
      setActive(Math.min(list.length - 1, Math.max(0, activeIndex + delta)))
      return
    }
    if (event.key === 'Enter') {
      if (!openRef.current) return
      const team = options[activeIndex]
      if (!team) return
      event.preventDefault()
      choose(team)
      return
    }
    if (event.key === 'Escape' && (openRef.current || query !== selectedName)) {
      event.preventDefault()
      event.stopPropagation()
      closeTo(selectedName)
    }
  }

  function onBlur(event: FocusEvent<HTMLInputElement>) {
    const next = event.relatedTarget
    if (next instanceof Node && rootRef.current?.contains(next)) return
    if (!openRef.current) return
    closeTo(selectedName)
  }

  function onOptionDown(event: ReactMouseEvent<HTMLDivElement>, team: ListedTeam) {
    event.preventDefault()
    choose(team)
  }

  let cursor = -1
  const sections: Array<{ label: Section; teams: Array<ListedTeam & { index: number }> }> = []
  for (const team of options) {
    cursor += 1
    const row = { ...team, index: cursor }
    const last = sections[sections.length - 1]
    if (!last || last.label !== team.section) sections.push({ label: team.section, teams: [row] })
    else last.teams.push(row)
  }

  return (
    <div className="pick-field team-pick" ref={rootRef}>
      <label className="pick-k" htmlFor="team">Team</label>
      <div className="team-field">
        <input
          id="team"
          type="text"
          role="combobox"
          placeholder="Team name"
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls="team-list"
          aria-activedescendant={open && activeIndex >= 0 ? `team-opt-${activeIndex}` : undefined}
          title={selectedName}
          value={query}
          onFocus={showAll}
          onClick={showAll}
          onChange={event => onQuery(event.target.value)}
          onKeyDown={onKeyDown}
          onBlur={onBlur}
        />
      </div>
      <div id="team-list" className="menu" role="listbox" aria-label="Teams" hidden={!open}>
        {open && sections.length === 0 ? <div className="team-none" role="status">No teams match</div> : null}
        {open ? sections.map(section => (
          <div role="group" aria-label={section.label} key={section.label}>
            <div className="team-grp">{section.label}</div>
            {section.teams.map(team => (
              <div
                key={team.id}
                id={`team-opt-${team.index}`}
                role="option"
                aria-selected={team.index === activeIndex}
                aria-label={team.name}
                className={team.index === activeIndex ? 'team-opt on' : 'team-opt'}
                onMouseEnter={() => setActive(team.index)}
                onMouseDown={event => onOptionDown(event, team)}
              >
                <TeamBadge name={team.name} logo={team.logo} compact />
                <span className="tn"><b>{team.name}</b></span>
                <span className="grp">{section.label}</span>
              </div>
            ))}
          </div>
        )) : null}
      </div>
    </div>
  )
}

function listTeams(teams: TeamSummary[], query: string): ListedTeam[] {
  const mine = teams.filter(team => team.group === 'mine' && teamMatchesQuery(team.name, query))
  const opponents = teams.filter(team => team.group === 'opponent' && teamMatchesQuery(team.name, query))
  return [
    ...mine.map(team => ({ ...team, section: 'My Team' as const })),
    ...opponents.map(team => ({ ...team, section: 'Opponents' as const })),
  ]
}

function teamMatchesQuery(name: string, query: string): boolean {
  const needle = query.toLowerCase().trim()
  if (!needle) return true
  const lower = name.toLowerCase()
  if (lower.includes(needle)) return true
  const words = lower.split(/[^a-z0-9]+/).filter(Boolean)
  const initials = words.map(word => word[0] ?? '').join('')
  const compact = needle.replace(/[^a-z0-9]/g, '')
  if (compact && initials.startsWith(compact)) return true
  const parts = needle.split(/\s+/).filter(Boolean)
  return parts.length > 1 && parts.every(part => words.some(word => word.startsWith(part)))
}
