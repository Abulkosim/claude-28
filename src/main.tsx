import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";
import { App } from "./app/app";
import { linkAddressBar, useStore } from "./app/store";

const wanted = location.hash;
linkAddressBar();
void useStore
  .getState()
  .start()
  .then(() => wanted === "#report" && useStore.getState().show("report"));

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
