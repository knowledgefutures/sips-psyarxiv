/**
 * Links to the terms of service and the privacy policy, under a sign-in button. Kept apart from
 * MarkdownPage so sign-in screens don't load the Markdown renderer.
 */
import { Link } from 'react-router'

export function LegalLinks({ className = '' }: { className?: string }) {
  return (
    <p className={`text-muted text-sm ${className}`}>
      See PsyArXiv's{' '}
      <Link className="link" to="/terms">
        terms of service
      </Link>{' '}
      and{' '}
      <Link className="link" to="/privacy">
        privacy policy
      </Link>
      .
    </p>
  )
}
