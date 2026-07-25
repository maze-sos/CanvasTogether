import { Component, type ReactNode } from "react";

interface State {
  error: Error | null;
}

export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  render() {
    if (this.state.error) {
      return (
        <div className="error-screen">
          <h2>Something broke in the canvas</h2>
          <p className="muted">{this.state.error.message}</p>
          <button
            className="btn primary"
            onClick={() => window.location.reload()}
          >
            Reload room
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
