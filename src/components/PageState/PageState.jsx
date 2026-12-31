import { readStoredTheme } from "../../theme-preference.js";
import React from "react";
import "./PageState.css";

export default function PageState({ icon: Icon, title, description, action }) {
  return (
    <main data-theme={readStoredTheme()} className="app-shell page-state-shell">
      <section className="page-state-card">
        {Icon && <Icon aria-hidden="true" size={32} />}
        <h1>{title}</h1>
        <p>{description}</p>
        {action}
      </section>
    </main>
  );
}
