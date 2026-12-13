"use client";

// This boundary replaces the root layout. Keep it independent of the router,
// translations and application stores in case one of those modules failed.
export default function GlobalError() {
  return (
    <html lang="en">
      <body style={{ font: "1rem/1.6 system-ui, sans-serif", margin: 0 }}>
        <main style={{ margin: "12vh auto", maxWidth: "32rem", padding: "1.5rem" }}>
          <h1>OpenPrep couldn’t load this page</h1>
          <p>Try reloading. If this keeps happening after an update, save your work in other tabs, close all OpenPrep tabs and windows, then reopen OpenPrep online.</p>
          <p>Keep your browser’s site data. It holds your saved practice.</p>
          <button style={{ minHeight: 44, padding: "0 1rem" }} onClick={() => window.location.reload()} type="button">Reload</button>{" "}
          <button style={{ minHeight: 44, padding: "0 1rem" }} onClick={() => window.history.back()} type="button">Back</button>
        </main>
      </body>
    </html>
  );
}
