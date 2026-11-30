import { Mail } from 'lucide-react'
import { Link } from 'react-router-dom'
import logo from '../../assets/upliftra-logo.png'
import InfoNotice from '../../components/feedback/InfoNotice'
import Button from '../../components/ui/Button'
import ButtonLink from '../../components/ui/ButtonLink'
import { usePageMeta } from '../../hooks/usePageMeta'

function VerifyEmailPage() {
  usePageMeta('Verify your email', 'Confirm the email address for your Upliftra Network account.')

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

      <div className="text-center">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-brand-50 text-brand-600">
          <Mail className="h-6 w-6" aria-hidden="true" />
        </div>

        <p className="mt-6 text-eyebrow text-brand-600">Email verification</p>
        <h1 className="mt-3 text-title text-navy-900">Verify your email</h1>
        <p className="mx-auto mt-3 max-w-sm text-body text-muted">
          When accounts launch, a verification link will be sent to the email
          address you register with, and this page will confirm it.
        </p>
      </div>

      <InfoNotice title="Email verification is under development." className="mt-8">
        No verification email has been sent. Accounts are not available yet,
        so there is nothing to verify at the moment.
      </InfoNotice>

      <div className="mt-4 text-center">
        <Button
          type="button"
          variant="outline"
          disabled
          aria-describedby="resend-note"
          className="w-full"
        >
          Resend verification email
        </Button>
        <p id="resend-note" className="mt-2 text-caption text-muted">
          Resending is not available until accounts launch.
        </p>
      </div>

      <div className="mt-7 flex flex-col items-center gap-3">
        <ButtonLink to="/login" size="lg" className="w-full">
          Continue to sign in
        </ButtonLink>

        <Link
          to="/"
          className="hidden min-h-11 items-center rounded-control px-2 text-label text-muted transition-colors duration-150 hover:text-brand-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-focus/30 lg:inline-flex"
        >
          Back to home
        </Link>
      </div>
    </div>
  )
}

export default VerifyEmailPage
