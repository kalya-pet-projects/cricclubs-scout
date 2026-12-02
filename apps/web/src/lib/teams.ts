import type { TeamSummary } from '../api/types'

export function initialTeamId(teams: TeamSummary[], preferred?: string | null): string | null {
  if (preferred && teams.some(team => team.id === preferred)) return preferred
  return teams.find(team => team.next_opponent)?.id
    ?? teams.find(team => team.group === 'mine')?.id
    ?? teams[0]?.id
    ?? null
}
