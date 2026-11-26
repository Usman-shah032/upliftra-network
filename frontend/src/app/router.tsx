import { createBrowserRouter } from 'react-router-dom'

import RootLayout from '../layouts/RootLayout'
import PublicLayout from '../layouts/PublicLayout'
import AuthLayout from '../layouts/AuthLayout'
import PortalLayout from '../layouts/PortalLayout'
import ErrorLayout from '../layouts/ErrorLayout'

import HomePage from '../pages/public/HomePage'
import OpportunitiesPage from '../pages/public/OpportunitiesPage'
import MentorsPage from '../pages/public/MentorsPage'
import LearningPage from '../pages/public/LearningPage'
import EventsPage from '../pages/public/EventsPage'
import AboutPage from '../pages/public/AboutPage'
import NotFoundPage from '../pages/public/NotFoundPage'

import LoginPage from '../pages/auth/LoginPage'
import RegisterPage from '../pages/auth/RegisterPage'
import ForgotPasswordPage from '../pages/auth/ForgotPasswordPage'
import ResetPasswordPage from '../pages/auth/ResetPasswordPage'
import VerifyEmailPage from '../pages/auth/VerifyEmailPage'

import PortalHomePage from '../pages/portal/PortalHomePage'

export const router = createBrowserRouter([
  {
    element: <RootLayout />,
    children: [
      {
        element: <PublicLayout />,
        errorElement: <ErrorLayout />,
        children: [
          { path: '/', element: <HomePage /> },
          { path: '/opportunities', element: <OpportunitiesPage /> },
          { path: '/mentors', element: <MentorsPage /> },
          { path: '/learning', element: <LearningPage /> },
          { path: '/events', element: <EventsPage /> },
          { path: '/about', element: <AboutPage /> },
          { path: '*', element: <NotFoundPage /> },
        ],
      },
      {
        element: <AuthLayout />,
        children: [
          { path: '/login', element: <LoginPage /> },
          { path: '/register', element: <RegisterPage /> },
          { path: '/forgot-password', element: <ForgotPasswordPage /> },
          { path: '/reset-password', element: <ResetPasswordPage /> },
          { path: '/verify-email', element: <VerifyEmailPage /> },
        ],
      },
      {
        element: <PortalLayout />,
        children: [{ path: '/portal', element: <PortalHomePage /> }],
      },
    ],
  },
])
