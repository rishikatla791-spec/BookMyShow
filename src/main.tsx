import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter, RouterProvider } from 'react-router'
import { AuthProvider } from './auth/AuthProvider'
import { AppShell } from './components/AppShell'
import { RequireAuth } from './components/RequireAuth'
import { RequireRole } from './components/RequireRole'
import './index.css'
import { AdminPage } from './pages/admin/AdminPage'
import { EventPage } from './pages/EventPage'
import { Home } from './pages/Home'
import { Login } from './pages/Login'
import { NotFound } from './pages/NotFound'
import { EventEditor } from './pages/organizer/EventEditor'
import { OrganizerHome } from './pages/organizer/OrganizerHome'
import { RequestAccess } from './pages/organizer/RequestAccess'
import { SalesDashboard } from './pages/organizer/SalesDashboard'
import { Scanner } from './pages/organizer/Scanner'
import { SeatMapEditor } from './pages/organizer/SeatMapEditor'
import { Profile } from './pages/Profile'
import { Signup } from './pages/Signup'
import { Tickets } from './pages/Tickets'

const router = createBrowserRouter([
  {
    element: <AppShell />,
    children: [
      { path: '/', element: <Home /> },
      { path: '/events/:id', element: <EventPage /> },
      { path: '/login', element: <Login /> },
      { path: '/signup', element: <Signup /> },
      {
        element: <RequireAuth />,
        children: [
          { path: '/profile', element: <Profile /> },
          { path: '/organizer/request', element: <RequestAccess /> },
          { path: '/tickets', element: <Tickets /> },
        ],
      },
      {
        element: <RequireRole roles={['organizer', 'admin']} fallback="/organizer/request" />,
        children: [
          { path: '/organizer', element: <OrganizerHome /> },
          { path: '/organizer/events/new', element: <EventEditor /> },
          { path: '/organizer/events/:id', element: <EventEditor /> },
          { path: '/organizer/events/:id/seats', element: <SeatMapEditor /> },
          { path: '/organizer/events/:id/sales', element: <SalesDashboard /> },
          { path: '/organizer/events/:id/scan', element: <Scanner /> },
        ],
      },
      {
        element: <RequireRole roles={['admin']} fallback="/" />,
        children: [
          { path: '/admin', element: <AdminPage /> },
          { path: '/admin/:tab', element: <AdminPage /> },
        ],
      },
      { path: '*', element: <NotFound /> },
    ],
  },
])

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AuthProvider>
      <RouterProvider router={router} />
    </AuthProvider>
  </StrictMode>,
)
