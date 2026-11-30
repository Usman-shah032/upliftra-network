import { useState } from 'react'
import { ArrowLeft, Info } from 'lucide-react'
import { Link } from 'react-router-dom'
import logo from '../../assets/upliftra-logo.png'
import InfoNotice from '../../components/feedback/InfoNotice'
import Button from '../../components/ui/Button'
import ButtonLink from '../../components/ui/ButtonLink'
import Input from '../../components/ui/Input'
import { usePageMeta } from '../../hooks/usePageMeta'

const linkClass =
  'rounded-sm font-semibold text-brand-600 transition-colors duration-150 hover:text-brand-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-focus/30'

function ForgotPasswordPage() {
  const [submitted, setSubmitted] = useState(false)

  usePageMeta('Forgot password', 'Request password reset instructions for your Upliftra Network account.')

  // Password recovery is not implemented. The native submission is stopped
  // so the email address never reaches the URL, and no reset email is sent.
  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSubmitted(true)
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

      {!submitted ? (
        <>
          <div className="mb-8">
            <Link
              to="/login"
              className="mb-6 inline-flex min-h-11 items-center gap-1.5 rounded-control text-label text-muted transition-colors duration-150 hover:text-brand-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-focus/30"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Back to sign in
            </Link>

            <p className="text-eyebrow text-brand-600">Account recovery</p>
            <h1 className="mt-3 text-title text-navy-900">Forgot your password?</h1>
            <p className="mt-3 text-body text-muted">
              Enter the email address associated with your Upliftra account
              to request password reset instructions.
            </p>
          </div>

          <InfoNotice title="Password recovery is under development." className="mb-6">
            Accounts are not available yet. This form is a preview: use a
            placeholder address only, because no email is sent and nothing is stored.
          </InfoNotice>

          <form className="space-y-5" onSubmit={handleSubmit}>
            <Input
              id="email"
              name="email"
              type="email"
              label="Email address"
              autoComplete="email"
              required
              placeholder="you@example.com"
            />

            <Button type="submit" size="lg" className="w-full">
              Send reset instructions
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
            Password recovery is not available yet
          </h1>
          <p className="mx-auto mt-3 max-w-sm text-body text-muted">
            No email was sent and nothing was stored. Account recovery will
            work once accounts and authentication launch.
          </p>

          <div className="mt-7">
            <ButtonLink to="/login" size="lg" className="w-full">
              Back to sign in
            </ButtonLink>
          </div>

          <Button
            type="button"
            variant="ghost"
            onClick={() => setSubmitted(false)}
            className="mt-3"
          >
            Back to the form
          </Button>
        </div>
      )}
    </div>
  )
}

export default ForgotPasswordPage
