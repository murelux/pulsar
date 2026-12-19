import { Component, type ErrorInfo, type ReactNode } from "react"

type Props = {
  children: ReactNode
  fallback?: (retry: () => void) => ReactNode
}

type State = { failed: boolean }

/**
 * Catches render and lazy-chunk failures so a broken chunk or unexpected data
 * error degrades locally with a retry action instead of blanking the whole page.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { failed: false }

  static getDerivedStateFromError(): State {
    return { failed: true }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("UI boundary caught error:", error, info.componentStack)
  }

  retry = () => {
    this.setState({ failed: false })
  }

  render() {
    if (this.state.failed) {
      return this.props.fallback ? this.props.fallback(this.retry) : null
    }
    return this.props.children
  }
}
