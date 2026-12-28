import type { ComponentType } from 'react'
import { createBrowserRouter } from 'react-router-dom'

import RootLayout from '../layouts/RootLayout'
import PublicLayout, { PublicLayoutFallback } from '../layouts/PublicLayout'
import AuthLayout, { AuthLayoutFallback } from '../layouts/AuthLayout'
import PortalLayout, { PortalLayoutFallback } from '../layouts/PortalLayout'
import ErrorLayout from '../layouts/ErrorLayout'
import PortalShell from '../components/portal/PortalShell'
import NotFoundPage from '../pages/public/NotFoundPage'
import { PortalProfile, RedirectIfAuthenticated, RequireAuth, RequireCapability, RequireLegalCompliance } from './guards'

/*
 * Route modules are loaded on demand through React Router's `lazy` so the
 * entry chunk holds only the shell: layouts, navigation, footer and the
 * 404 page. Each page (or small group of pages) becomes its own chunk, and
 * the bundler shares anything two chunks both need, such as the content
 * datasets and the search index used by the homepage and the listing
 * pages. Routes that do not need those modules never download them.
 */

/** Lazy route from a module with a default-exported page component. */
function lazyPage(load: () => Promise<{ default: ComponentType }>) {
  return async () => ({ Component: (await load()).default })
}

/** Lazy route from a grouped module, picking one named page component. */
function lazyFrom<M extends Record<K, ComponentType>, K extends string>(
  load: () => Promise<M>,
  key: K,
) {
  return async () => ({ Component: (await load())[key] })
}

const authPages = () => import('./routes/auth')
const infoPages = () => import('./routes/info')
const portalPages = () => import('./routes/portal')

export const router = createBrowserRouter([
  {
    element: <RootLayout />,
    children: [
      {
        element: <PublicLayout />,
        HydrateFallback: PublicLayoutFallback,
        errorElement: <ErrorLayout />,
        children: [
          { path: '/', lazy: lazyPage(() => import('../pages/public/HomePage')) },
          {
            path: '/opportunities',
            lazy: lazyPage(() => import('../pages/public/OpportunitiesPage')),
          },
          { path: '/mentors', lazy: lazyPage(() => import('../pages/public/MentorsPage')) },
          { path: '/learning', lazy: lazyPage(() => import('../pages/public/LearningPage')) },
          { path: '/events', lazy: lazyPage(() => import('../pages/public/EventsPage')) },
          { path: '/about', lazy: lazyFrom(infoPages, 'AboutPage') },
          { path: '/contact', lazy: lazyFrom(infoPages, 'ContactPage') },
          { path: '/faq', lazy: lazyFrom(infoPages, 'FaqPage') },
          // Each legal document is its own chunk: the text is downloaded only when that page is opened.
          { path: '/privacy', lazy: lazyPage(() => import('../pages/public/PrivacyPage')) },
          { path: '/terms', lazy: lazyPage(() => import('../pages/public/TermsPage')) },
          { path: '/cookies', lazy: lazyPage(() => import('../pages/public/CookiesPage')) },
          { path: '/community-guidelines', lazy: lazyPage(() => import('../pages/public/CommunityGuidelinesPage')) },
          { path: '/data-rights', lazy: lazyPage(() => import('../pages/public/DataRightsPage')) },
          // Catch-all stays last so every unknown path renders the 404 page.
          // It is part of the entry chunk so recovery never depends on a
          // further download.
          { path: '*', element: <NotFoundPage /> },
        ],
      },
      {
        element: <AuthLayout />,
        HydrateFallback: AuthLayoutFallback,
        // Without this, an error inside an auth page would fall through to
        // React Router's developer error screen. ErrorLayout shows the
        // "Something went wrong" page with links back to the site.
        errorElement: <ErrorLayout />,
        children: [
          {
            // Sign-in and registration are for visitors without a session;
            // a signed-in person is sent to the portal (or `?next=`) instead.
            element: <RedirectIfAuthenticated />,
            children: [
              { path: '/login', lazy: lazyFrom(authPages, 'LoginPage') },
              { path: '/register', lazy: lazyFrom(authPages, 'RegisterPage') },
            ],
          },
          // Recovery and e-mail links work whether or not a session exists:
          // the token in the link, not the cookie, is what they act on.
          { path: '/forgot-password', lazy: lazyFrom(authPages, 'ForgotPasswordPage') },
          { path: '/reset-password', lazy: lazyFrom(authPages, 'ResetPasswordPage') },
          { path: '/verify-email', lazy: lazyFrom(authPages, 'VerifyEmailPage') },
          {
            // Accepting the current legal documents needs a session but is
            // exactly what the restricted state allows, so it sits outside
            // the legal guard and outside the portal's profile state (whose
            // reads the backend refuses until the acceptance is recorded).
            element: <RequireAuth />,
            children: [{ path: '/legal/accept', lazy: lazyFrom(authPages, 'LegalAcceptPage') }],
          },
        ],
      },
      {
        element: <PortalLayout />,
        HydrateFallback: PortalLayoutFallback,
        // The portal pages are loaded on demand, so a failed download
        // needs the same branded recovery page as the other groups.
        errorElement: <ErrorLayout />,
        children: [
          {
            element: <RequireAuth />,
            children: [
              {
                // Every member page needs the current legal documents
                // accepted; the backend answers 403 otherwise. The guard
                // sends the person to /legal/accept and back.
                element: <RequireLegalCompliance />,
                children: [
                  {
                    // One profile state for every portal page of the session.
                    element: <PortalProfile />,
                    children: [
                      {
                        // The portal navigation above every portal page.
                        element: <PortalShell />,
                        children: [
                        { path: '/portal', lazy: lazyFrom(portalPages, 'PortalHomePage') },
                        { path: '/portal/profile', lazy: lazyFrom(portalPages, 'ProfilePage') },
                        // Student portal MVP: the site's career pathways, course
                        // outlines and sessions for a signed-in member, with honest
                        // empty states for what does not exist yet.
                        { path: '/portal/opportunities', lazy: lazyFrom(portalPages, 'PortalOpportunitiesPage') },
                        { path: '/portal/learning', lazy: lazyFrom(portalPages, 'PortalLearningPage') },
                        { path: '/portal/events', lazy: lazyFrom(portalPages, 'PortalEventsPage') },
                        // Member discovery (Phase 9A): any signed-in, compliant
                        // member may browse approved mentors and open the profile
                        // of a member who chose to be visible; the backend decides
                        // visibility on every request.
                        { path: '/portal/mentors', lazy: lazyFrom(portalPages, 'MentorDirectoryPage') },
                        { path: '/portal/members/:accountId', lazy: lazyFrom(portalPages, 'MemberProfilePage') },
                        {
                          // Capability-gated areas: the guard decides from the
                          // backend's authorization, never from the category.
                          element: <RequireCapability capability="mentor:access" areaLabel="the mentor portal" />,
                          children: [{ path: '/portal/mentor', lazy: lazyFrom(portalPages, 'MentorPortalPage') }],
                        },
                        {
                          element: <RequireCapability capability="recruiter:access" areaLabel="the recruiter portal" />,
                          children: [{ path: '/portal/recruiter', lazy: lazyFrom(portalPages, 'RecruiterPortalPage') }],
                        },
                        ],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  },
])
