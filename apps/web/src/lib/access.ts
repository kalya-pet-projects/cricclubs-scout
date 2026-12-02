export function canAccessAdmin(me: { role: string; status: string } | null | undefined): boolean {
  return !!me && me.role === 'admin' && me.status === 'approved'
}
