import ContentPageView from '@/components/coaching/ContentPageView'
import { RequireCoach } from '@/components/coaching/Guards'
import { coachHilfe } from '@/content/coachHilfe'

export default function CoachHilfePage() {
  return (
    <RequireCoach title={coachHilfe.title} purpose={coachHilfe.intro}>
      <ContentPageView page={coachHilfe} />
    </RequireCoach>
  )
}
