import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./polyfills/pdfjsCompat";
import "./styles/variables.css";
import "./styles/squircle.css";
import App from "./App";
import { isBenignWindowError } from "./utils/benignWindowError";
import { isBooted } from "./utils/bootState";

function showBootError(error: unknown) {
  const message = error instanceof Error ? `${error.message}\n${error.stack ?? ""}` : String(error);
  const root = document.getElementById("root");
  if (root) {
    root.style.padding = "24px";
    root.style.fontFamily = "sans-serif";
    root.style.whiteSpace = "pre-wrap";
    root.textContent = `起動に失敗しました。\n\n${message}`;
  }
}

/** After the first render, a failed background task is reported without tearing down the UI. */
function reportBackgroundError(error: unknown) {
  console.error("Uncaught background error:", error);
  const message = error instanceof Error ? error.message : String(error);
  void import("./stores/toastStore").then(({ showToast }) =>
    showToast({ kind: "error", message: `処理に失敗しました: ${message}` })
  );
}

window.addEventListener("error", (event) => {
  if (isBenignWindowError(event.message)) return;
  if (isBooted()) reportBackgroundError(event.error ?? event.message);
  else showBootError(event.error ?? event.message);
});
window.addEventListener("unhandledrejection", (event) => {
  if (isBooted()) reportBackgroundError(event.reason);
  else showBootError(event.reason);
});

try {
  const root = document.getElementById("root");
  if (!root) {
    throw new Error("root element is missing");
  }
  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>
  );
} catch (error) {
  showBootError(error);
}
