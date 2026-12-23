import { Routes, Route } from 'react-router-dom'
import Layout from './components/Layout'
import { CoacheeRedirect, OverviewRedirect, RedirectTo } from './components/coaching/Guards'
import CoachesPage from './pages/CoachesPage'
import CoachDetailPage from './pages/CoachDetailPage'
import CoachingRequestPage from './pages/CoachingRequestPage'
import SoLaeuftsPage from './pages/SoLaeuftsPage'
import MyCoachingPage from './pages/MyCoachingPage'
import CoachHomePage from './pages/coach/CoachHomePage'
import CoachCoachingsPage from './pages/coach/CoachCoachingsPage'
import CoachCoachingDetailPage from './pages/coach/CoachCoachingDetailPage'
import CoachAnfragenPage from './pages/coach/CoachAnfragenPage'
import CoachTerminePage from './pages/coach/CoachTerminePage'
import CoachProfilPage from './pages/coach/CoachProfilPage'
import CoachHilfePage from './pages/coach/CoachHilfePage'
import LeitungPage from './pages/LeitungPage'
import MyScrimPage from './pages/MyScrimPage'
import ScrimPoolPage from './pages/ScrimPoolPage'
import ScrimBoardPage from './pages/ScrimBoardPage'
import ScrimSignupPage from './pages/ScrimSignupPage'
import ScrimCommandCenterPage from './pages/ScrimCommandCenterPage'
import NotFoundPage from './pages/NotFoundPage'

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Layout />}>
        <Route index element={<CoachesPage />} />
        <Route path="coaches" element={<CoachesPage />} />
        <Route path="coaches/:id" element={<CoachDetailPage />} />
        <Route path="anfrage" element={<CoachingRequestPage />} />
        <Route path="so-laeufts" element={<SoLaeuftsPage />} />
        <Route path="mein-coaching" element={<MyCoachingPage />} />
        <Route path="coach" element={<CoachHomePage />} />
        <Route path="coach/coachings" element={<CoachCoachingsPage />} />
        <Route path="coach/coachings/:sessionId" element={<CoachCoachingDetailPage />} />
        <Route path="coach/anfragen" element={<CoachAnfragenPage />} />
        <Route path="coach/termine" element={<CoachTerminePage />} />
        <Route path="coach/profil" element={<CoachProfilPage />} />
        <Route path="coach/hilfe" element={<CoachHilfePage />} />
        <Route path="leitung" element={<LeitungPage />} />
        <Route path="me" element={<RedirectTo to="/mein-coaching" />} />
        <Route path="dashboard" element={<RedirectTo to="/coach" />} />
        <Route path="overview" element={<OverviewRedirect />} />
        <Route path="coachees/:id" element={<CoacheeRedirect />} />
        <Route path="me/scrims" element={<MyScrimPage />} />
        <Route path="scrims" element={<ScrimPoolPage />} />
        <Route path="scrims/teams/:id" element={<ScrimBoardPage />} />
        <Route path="scrims/signup" element={<ScrimSignupPage />} />
        <Route path="scrims/lage" element={<ScrimCommandCenterPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  )
}
