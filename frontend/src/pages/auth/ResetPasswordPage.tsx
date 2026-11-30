import { useState } from 'react'
import { Info } from 'lucide-react'
import { Link } from 'react-router-dom'
import logo from '../../assets/upliftra-logo.png'
import InfoNotice from '../../components/feedback/InfoNotice'
import Button from '../../components/ui/Button'
import ButtonLink from '../../components/ui/ButtonLink'
import PasswordField from '../../components/ui/PasswordField'
import { usePageMeta } from '../../hooks/usePageMeta'

const linkClass =
  'rounded-sm font-semibold text-brand-600 transition-colors duration-150 hover:text-brand-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-focus/30'

function ResetPasswordPage() {
  const [updated, setUpdated] = useState(false)

  usePageMeta('Reset password', 'Set a new password for your Upliftra Network account.')

  // Password reset is not implemented. The native submission is stopped so
  // the new password never reaches the URL, and nothing is changed.
  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setUpdated(true)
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

      {!updated ? (
        <>
          <div className="mb-8">
            <p className="text-eyebrow text-brand-600">Account security</p>
            <h1 className="mt-3 text-title text-navy-900">Set a new password</h1>
            <p className="mt-3 text-body text-muted">
              Create a strong new password for your Upliftra Network account.
            </p>
          </div>

          <InfoNotice title="Password reset is under development." className="mb-6">
            Accounts are not available yet. This form is a preview: use
            placeholder values only, because nothing you type is changed, stored or sent.
          </InfoNotice>

          <form className="space-y-5" onSubmit={handleSubmit}>
            <PasswordField
              id="password"
              name="password"
              label="New password"
              autoComplete="new-password"
              required
              minLength={8}
              placeholder="Enter your new password"
              hint="Use at least 8 characters with a combination of letters, numbers, and symbols."
            />

            <PasswordField
              id="confirmPassword"
              name="confirmPassword"
              label="Confirm new password"
              autoComplete="new-password"
              required
              minLength={8}
              placeholder="Re-enter your new password"
            />

            <Button type="submit" size="lg" className="w-full">
              Update password
            </Button>
          </form>

          <p className="mt-8 text-center text-supporting text-muted">
            Remember your password?{' '}
            <Link to="/login" className={linkClass}>
              Sign in
            </Link>
          </p>
        </>
      ) : (
        <div className="text-center" role="status">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-brand-50 text-brand-600">
            <Info className="h-6 w-6" aria-hidden="true" />
          </div>

          <p className="mt-6 text-eyebrow text-brand-600">Under development</p>
          <h1 className="mt-3 text-title text-navy-900">
            Password reset is not available yet
          </h1>
          <p className="mx-auto mt-3 max-w-sm text-body text-muted">
            No password was changed and nothing was stored. Password reset
            will work once accounts and authentication launch.
          </p>

          <div className="mt-7">
            <ButtonLink to="/login" size="lg" className="w-full">
              Back to sign in
            </ButtonLink>
          </div>

          <Button
            type="button"
            variant="ghost"
            onClick={() => setUpdated(false)}
            className="mt-3"
          >
            Back to the form
          </Button>
        </div>
      )}
    </div>
  )
}

export default ResetPasswordPage
