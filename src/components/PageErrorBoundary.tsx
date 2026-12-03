/**
 * A page that throws while rendering, or whose code chunk fails to load after the one
 * automatic reload (main.tsx), shows a message instead of a blank page. Keyed on the path by
 * App, so moving to another page starts clean.
 */
import { Component, type ReactNode } from 'react'

import { StatusPage } from '~/components/public/states'

export class PageErrorBoundary extends Component<{ children: ReactNode }, { error: unknown }> {
  state = { error: null as unknown }

  static getDerivedStateFromError(error: unknown) {
    return { error }
  }

  componentDidCatch(error: unknown) {
    console.error('[psyarxiv] page error', error)
  }

  render() {
    if (!this.state.error) return this.props.children
    return (
      <StatusPage
        title="This page could not be shown"
        actions={
          <button type="button" className="btn btn-primary" onClick={() => location.reload()}>
            Reload
          </button>
        }
      >
        <p>
          Reloading usually fixes it. If it keeps happening, write to psyarxiv@improvingpsych.org.
        </p>
      </StatusPage>
    )
  }
}
