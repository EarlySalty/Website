import { Outlet } from 'react-router-dom'
import '@/styles/ddl.css'

export default function DdlPage() {
  return (
    <div className="ddl-page">
      <div className="ddl-main">
        <Outlet />
      </div>
    </div>
  )
}
