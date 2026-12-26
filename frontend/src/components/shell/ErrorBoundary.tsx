import { Component, type ReactNode } from "react";

import { EmptyState } from "../ui";

/** A failing screen shows what happened and keeps the menu usable, instead of a blank page. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { message: string | null }> {
  state = { message: null as string | null };

  static getDerivedStateFromError(error: unknown) {
    return { message: error instanceof Error ? error.message : "Unknown error" };
  }

  render() {
    if (this.state.message === null) return this.props.children;
    return (
      <EmptyState title="This screen stopped working" action={<button type="button" onClick={() => window.location.reload()} className="qn-btn qn-btn-primary">Reload Qualnexa</button>}>
        Your data is safe. Reload, or open another section from the menu. Detail: {this.state.message}
      </EmptyState>
    );
  }
}
