export function Effects() {
  return (
    <section className="surface-panel p-4">
      <h2 className="type-heading text-text" />
      <p className="type-eyebrow text-notice-fg bg-notice-bg" />
      <div className="shadow-raised backdrop-blur-frost blur-frost rounded-pill font-display" />
      <button className="focus-visible:outline-(length:--stapel-dimension-ring-width) outline-focus-ring" />
      <span style={{ color: "var(--stapel-glass-edge)" }} />
    </section>
  );
}
