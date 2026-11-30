import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import logo from '../../assets/upliftra-logo.png'
import Alert from '../../components/feedback/Alert'
import InfoNotice from '../../components/feedback/InfoNotice'
import Button from '../../components/ui/Button'
import Checkbox from '../../components/ui/Checkbox'
import Input from '../../components/ui/Input'
import PasswordField from '../../components/ui/PasswordField'
import { usePageMeta } from '../../hooks/usePageMeta'

const linkClass =
  'rounded-sm font-semibold text-brand-600 transition-colors duration-150 hover:text-brand-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-focus/30'

function LoginPage() {
  const [attempted, setAttempted] = useState(false)

  usePageMeta('Sign in', 'Sign in to your Upliftra Network account.')

  // Authentication is not implemented. Stop the browser's native submission,
  // which would otherwise reload the page with every field (including the
  // password) in the URL query string. Nothing is read, stored or sent.
  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setAttempted(true)
  }

  return (
    <div className="w-full">
      <div className="mb-8 text-center lg:hidden">
        <img
          src={logo}
          alt="Upliftra Network"
          width={263}
          height={144}
          className="mx-auto h-12 w-auto object-contain"
        />
      </div>

      <div className="mb-8">
        <p className="text-eyebrow text-brand-600">Welcome back</p>
        <h1 className="mt-3 text-title text-navy-900">Sign in to Upliftra</h1>
        <p className="mt-3 text-body text-muted">
          Access your opportunities, connections, learning, and career
          journey.
        </p>
      </div>

      <InfoNotice title="Sign-in is under development." className="mb-6">
        Accounts are not available yet. This form is a preview: use placeholder
        details only, because nothing you type is submitted, stored or sent.
      </InfoNotice>

      <form className="space-y-5" onSubmit={handleSubmit} noValidate={false}>
        <Input
          id="email"
          name="email"
          type="email"
          label="Email address"
          autoComplete="email"
          placeholder="you@example.com"
        />

        <div>
          <div className="mb-2 flex items-center justify-between gap-4">
            <label htmlFor="password" className="block text-label text-ink">
              Password
            </label>
            <Link
              to="/forgot-password"
              className={`${linkClass} -my-2 inline-flex min-h-11 items-center text-sm`}
            >
              Forgot password?
            </Link>
          </div>
          <PasswordField
            id="password"
            name="password"
            autoComplete="current-password"
            placeholder="Enter your password"
          />
        </div>

        <Checkbox id="remember-me" name="rememberMe" label="Remember me" />

        <Button type="submit" size="lg" className="w-full">
          Sign in
        </Button>

        {attempted && (
          <Alert variant="info">
            Nothing was submitted. Sign-in will be enabled once authentication
            launches.
          </Alert>
        )}
      </form>

      <div className="my-7 flex items-center gap-4" aria-hidden="true">
        <div className="h-px flex-1 bg-line" />
        <span className="text-eyebrow text-subtle">or continue with</span>
        <div className="h-px flex-1 bg-line" />
      </div>

      <Button
        type="button"
        variant="outline"
        size="lg"
        disabled
        aria-describedby="google-signin-note"
        className="w-full"
      >
        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-canvas text-xs font-bold text-brand-700">
          G
        </span>
        Continue with Google
      </Button>
      <p id="google-signin-note" className="mt-2 text-center text-caption text-muted">
        Google sign-in is not available yet.
      </p>

      <p className="mt-8 text-center text-supporting text-muted">
        Don't have an account?{' '}
        <Link to="/register" className={linkClass}>
          Create an account
        </Link>
      </p>

      <p className="mt-6 text-center text-caption text-muted">
        Upliftra Network's{' '}
        <Link to="/terms" className={linkClass}>
          Terms and Conditions
        </Link>{' '}
        and{' '}
        <Link to="/privacy" className={linkClass}>
          Privacy Policy
        </Link>{' '}
        are drafts under review. They will apply once approved and accounts
        launch.
      </p>
    </div>
  )
}

export default LoginPage
