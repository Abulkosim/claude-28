import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";
import { App } from "./app/app";
import { linkAddressBar, useStore } from "./app/store";

const wanted = location.hash;
linkAddressBar();
void useStore.getState().start(wanted);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
