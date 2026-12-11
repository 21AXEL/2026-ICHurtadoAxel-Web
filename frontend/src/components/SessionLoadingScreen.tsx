export function SessionLoadingScreen() {
  return (
    <main className="page-center" aria-busy="true" aria-live="polite">
      <section className="session-loading-card">
        <div className="brand-mark">
          <span className="brand-dot" aria-hidden="true" />
          <span>ComercialPOS</span>
        </div>
        <div className="session-loading-row">
          <span className="spinner spinner-dark" aria-hidden="true" />
          <span>Verificando sesión...</span>
        </div>
      </section>
    </main>
  );
}

