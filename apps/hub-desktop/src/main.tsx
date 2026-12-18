import React from "react";
import ReactDOM from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import { App } from "./App";
import { Popout, PopoutErrorBoundary, TrayStatus } from "./Popout";
import { currentWindowLabel } from "./lib/tauri";
import { isMacOS } from "./lib/platform";
import { queryClient } from "./lib/query";
import "./styles/globals.css";

// ONE bundle, branched on the webview window's label (ADR-0050): the console
// mounts <App/>, the tray popout mounts <Popout/>. One dist, one CSP, shared
// lib/ + query-client setup — the popout parsing the console's bundle is noise
// on a warm, pre-created local webview. The body class scopes the popout's
// opaque composite material in globals.css.
const label = currentWindowLabel();
if (label === "popout") {
  document.body.classList.add("popout-window");
  // macOS only, and stamped HERE rather than queried in CSS (ADR-0148 §2):
  // Windows 11 rounds the undecorated window and draws its own frame round
  // it, which is the Popout's only frame there (#891); macOS does neither,
  // so Rust masks the window layer and this class draws the hairline and
  // curves it to match. Synchronous by design: a frame of square corners
  // would show on every open.
  if (isMacOS()) document.body.classList.add("popout-rounded");
}

// The popout tree is the one branch that gets an error boundary: it is a
// frameless tray window with no titlebar, no menu and no reload, so an
// uncaught render error would strand the user with a blank square.
// <TrayStatus/> sits OUTSIDE the boundary as a render-nothing sibling — the
// tray's tooltip and icon are the only hub UI while both windows are hidden,
// and they must keep writing even if the popout's own tree is down (see
// Popout.tsx).
ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      {label === "popout" ? (
        <>
          <TrayStatus />
          <PopoutErrorBoundary>
            <Popout />
          </PopoutErrorBoundary>
        </>
      ) : (
        <App />
      )}
    </QueryClientProvider>
  </React.StrictMode>,
);
