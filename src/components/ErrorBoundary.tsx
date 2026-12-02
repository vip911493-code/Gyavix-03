import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'Unexpected interface error.',
    };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-[#060a12] p-4 text-center">
          <div className="max-w-md rounded-2xl border border-rose-500/45 bg-[#0a1324] p-6">
            <h2 className="font-display text-lg font-bold text-rose-200">
              GRAVYX Interface Recovery
            </h2>
            <p className="mt-2 text-xs text-slate-300 break-words">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => this.setState({ hasError: false, message: '' })}
              className="mt-4 rounded-xl bg-cyan-500 px-5 py-2.5 font-display text-xs font-bold text-slate-950 cursor-pointer"
            >
              CONTINUE
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
