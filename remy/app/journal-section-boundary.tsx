"use client";

import { Component, type ReactNode } from "react";
import { RefreshCw } from "lucide-react";

export class JournalSectionBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (this.state.failed) return <section className="card journal-load-error" role="alert">
      <h2>History couldn’t be displayed</h2>
      <p>Your saved records are unchanged. Try loading the charts again, or use the food journal below.</p>
      <button className="quiet-button" onClick={() => this.setState({ failed: false })}><RefreshCw size={16} /> Retry charts</button>
    </section>;
    return this.props.children;
  }
}
