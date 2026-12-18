/**
 * Authentication preview pages, grouped so that the router loads them as one
 * chunk: a visitor who opens one of them very often opens another next, and
 * each page on its own is only a few kilobytes.
 */
export { default as LoginPage } from '../../pages/auth/LoginPage'
export { default as RegisterPage } from '../../pages/auth/RegisterPage'
export { default as ForgotPasswordPage } from '../../pages/auth/ForgotPasswordPage'
export { default as ResetPasswordPage } from '../../pages/auth/ResetPasswordPage'
export { default as VerifyEmailPage } from '../../pages/auth/VerifyEmailPage'
export { default as LegalAcceptPage } from '../../pages/auth/LegalAcceptPage'
