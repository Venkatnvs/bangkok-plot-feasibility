import { Component, type ReactNode } from 'react'

interface State { failed: boolean }

/** Last line of defence: if anything throws while rendering, show a way back instead of a blank page. */
export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { failed: false }
  static getDerivedStateFromError(): State {
    return { failed: true }
  }
  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div className="grid h-full place-items-center bg-night-900 p-6 text-center">
        <div className="max-w-sm">
          <h1 className="font-display text-[32px] leading-tight">Something went wrong</h1>
          <p className="mt-2 text-[13.5px] text-mute">The plot could not be analysed. Start again from the example plot and try a simpler shape.</p>
          <button
            className="mt-5 h-10 rounded-xl bg-mint-400 px-5 text-[13.5px] font-semibold text-night-950 shadow-glow transition hover:bg-mint-300"
            onClick={() => {
              window.location.hash = ''
              window.location.reload()
            }}
          >
            Start over
          </button>
        </div>
      </div>
    )
  }
}
