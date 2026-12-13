import React, { Suspense } from 'react';

export default class DeferredContent extends React.Component {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    const { label, children } = this.props;
    if (this.state.failed) {
      return (
        <div role="alert" className="rounded-xl bg-surface-container-low p-4 text-body-sm">
          Could not load the {label}.{' '}
          <button type="button" className="font-semibold underline" onClick={() => window.location.reload()}>
            Reload page
          </button>
        </div>
      );
    }

    return (
      <Suspense fallback={<div role="status" className="rounded-xl bg-surface-container-low p-4 text-body-sm">Loading {label}&hellip;</div>}>
        {children}
      </Suspense>
    );
  }
}
