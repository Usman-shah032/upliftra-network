import { Link } from 'react-router-dom'
import logo from '../../assets/upliftra-logo.png'
import { usePageMeta } from '../../hooks/usePageMeta'

function VerifyEmailPage() {
  usePageMeta('Verify your email', 'Confirm the email address for your Upliftra Network account.')

  return (
    <div className="w-full">
      <div className="mb-8 text-center lg:hidden">
        <img
          src={logo}
          alt="Upliftra Network"
          className="mx-auto h-12 w-auto object-contain"
        />
      </div>

      <div className="text-center">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-[#eff6ff]">
          <span className="text-2xl text-[#1769e0]">✉</span>
        </div>

        <p className="mt-6 text-sm font-semibold text-[#1769e0]">
          Email verification
        </p>

        <h1 className="mt-2 text-3xl font-bold tracking-tight text-[#172033]">
          Verify your email
        </h1>

        <p className="mx-auto mt-3 max-w-sm text-sm leading-6 text-[#5e6b7d]">
          When accounts launch, a verification link will be sent to the email
          address you register with, and this page will confirm it.
        </p>
      </div>

      <div className="mt-8 rounded-2xl border border-[#dce3ec] bg-white p-5 text-center shadow-sm">
        <p className="text-sm font-semibold text-[#172033]">
          Email verification is under development
        </p>

        <p className="mt-2 text-xs leading-5 text-[#8b96a7]">
          No verification email has been sent. Accounts are not available
          yet, so there is nothing to verify at the moment.
        </p>

        <button
          type="button"
          disabled
          className="mt-4 inline-flex h-11 items-center justify-center rounded-xl border border-[#dce3ec] bg-white px-5 text-sm font-semibold text-[#1769e0] opacity-60"
        >
          Resend verification email
        </button>
      </div>

      <div className="mt-7 space-y-3 text-center">
        <Link
          to="/login"
          className="inline-flex h-12 w-full items-center justify-center rounded-xl bg-[#1769e0] px-5 text-sm font-semibold text-white shadow-sm transition hover:bg-[#0b1f3a] focus:outline-none focus:ring-4 focus:ring-[#1769e0]/20"
        >
          Continue to sign in
        </Link>

        <Link
          to="/"
          className="inline-flex text-sm font-semibold text-[#5e6b7d] transition hover:text-[#1769e0]"
        >
          Back to home
        </Link>
      </div>
    </div>
  )
}

export default VerifyEmailPage