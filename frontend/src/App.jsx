// Minimal themed shell proving the Atelier Minimalism tokens and font wiring.
// The adaptive two-column/single-column app shell arrives in task 5.6 and the
// Input Studio / Obsidian Theater components in tasks 5.4-5.7.
export default function App() {
  return (
    <main className="min-h-screen bg-canvas p-6">
      <div className="card-atelier p-6">
        <h1 className="font-display text-xl">DukaanStudio</h1>
        <p className="font-body text-sm">
          Sales kit studio scaffolded. Fonts wired: Plus Jakarta Sans headings, Inter body.
        </p>
        <p className="mono-price text-base">Rs. 2,499</p>
      </div>
      <div className="theater-panel mt-4 p-6">
        <p className="font-body text-sm">Obsidian Theater panel token applied.</p>
      </div>
    </main>
  );
}
