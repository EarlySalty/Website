import type { Appointment } from '@/api/client'

export function sortAppointments(appointments: Appointment[]) {
  const upcoming = appointments.filter((a) => a.status === 'scheduled').sort((a, b) => (a.scheduled_at > b.scheduled_at ? 1 : -1))
  const past = appointments.filter((a) => a.status !== 'scheduled').sort((a, b) => (a.scheduled_at < b.scheduled_at ? 1 : -1))
  return { upcoming, past }
}
