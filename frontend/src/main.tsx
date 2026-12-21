import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { initYandexMetrika, trackEvent } from "./analytics";
import { App } from "./App";
import { AnalyticsWidgets } from "./components/AnalyticsWidgets";
import "./index.css";

initYandexMetrika();
trackEvent("landing_view");

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
    <AnalyticsWidgets />
  </StrictMode>,
);
