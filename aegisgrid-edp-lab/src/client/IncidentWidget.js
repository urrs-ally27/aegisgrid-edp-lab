import { EVENTS } from "./AlertStateModel.js";

/**
 * Memory-safe, XSS-safe, accessible view for AlertStateModel.
 *
 * - Handlers are bound ONCE in the constructor and cached, so the exact same
 *   reference can be passed to removeEventListener().
 * - Dismiss buttons use { once: true }.
 * - All dynamic text goes through textContent (never innerHTML).
 * - A live-region container announces updates: role="alert" for critical
 *   alerts, role="status" for everything else (WCAG 4.1.3).
 * - Controls are semantic <button> elements (WCAG 2.1.1).
 */
export class IncidentWidget {
  /**
   * @param {import("./AlertStateModel.js").AlertStateModel} model
   * @param {HTMLElement} mount  element the widget renders into
   * @param {Document} [doc]     injectable for tests; defaults to global document
   */
  constructor(model, mount, doc = globalThis.document) {
    this._model = model;
    this._doc = doc;

    // Cached bound references (never inline arrow functions).
    this._onAlert = this.renderAlert.bind(this);
    this._onResolved = this.renderResolved.bind(this);

    /** @type {Map<string, {item: HTMLElement, button: HTMLElement, handler: Function}>} */
    this._rows = new Map();

    this._root = mount;
    this._status = doc.createElement("div");
    this._status.className = "status";
    this._status.setAttribute("role", "status");
    this._status.setAttribute("aria-atomic", "true");

    this._list = doc.createElement("ul");
    this._list.className = "alert-list";
    this._list.setAttribute("aria-label", "Active incidents");

    this._root.appendChild(this._status);
    this._root.appendChild(this._list);

    model.addEventListener(EVENTS.ALERT_TRIGGERED, this._onAlert);
    model.addEventListener(EVENTS.ALERT_RESOLVED, this._onResolved);
  }

  /**
   * Announce text to screen readers by (re)setting role + textContent.
   * @param {"alert"|"status"} role
   * @param {string} text
   */
  _announce(role, text) {
    this._status.setAttribute("role", role);
    this._status.setAttribute("aria-live", role === "alert" ? "assertive" : "polite");
    this._status.textContent = text;
  }

  /**
   * Render a triggered alert. Bound to `alert:triggered`.
   * @param {CustomEvent} event
   */
  renderAlert(event) {
    const { incidentId, severity, message, timestamp } = event.detail;
    this._removeRow(incidentId); // re-trigger replaces the old row cleanly

    const doc = this._doc;
    const item = doc.createElement("li");
    item.className = `alert alert--${severity === "critical" ? "critical" : "other"}`;

    const sev = doc.createElement("strong");
    sev.textContent = severity;

    const text = doc.createElement("span");
    text.className = "alert__text";
    text.textContent = `${incidentId}: ${message}`;

    const time = doc.createElement("time");
    time.setAttribute("datetime", new Date(timestamp).toISOString());
    time.textContent = new Date(timestamp).toLocaleTimeString();

    const button = doc.createElement("button");
    button.setAttribute("type", "button");
    button.setAttribute("aria-label", `Acknowledge and dismiss ${incidentId}`);
    button.textContent = "Dismiss";

    const handler = (e) => {
      e.preventDefault();
      this._model.resolveAlert(incidentId);
    };
    button.addEventListener("click", handler, { once: true });

    item.append(sev, text, time, button);
    this._list.appendChild(item);
    this._rows.set(incidentId, { item, button, handler });

    this._announce(
      severity === "critical" ? "alert" : "status",
      `${severity} incident ${incidentId}: ${message}`
    );
  }

  /**
   * Render a resolved notice. Bound to `alert:resolved`.
   * @param {CustomEvent} event
   */
  renderResolved(event) {
    const { incidentId } = event.detail;
    this._removeRow(incidentId);
    this._announce("status", `Incident ${incidentId} resolved`);
  }

  /** @param {string} id */
  _removeRow(id) {
    const row = this._rows.get(id);
    if (!row) return;
    // Harmless if { once: true } already detached it.
    row.button.removeEventListener("click", row.handler);
    row.item.remove();
    this._rows.delete(id);
  }

  /**
   * Detach every listener with the exact cached references, remove DOM
   * nodes and null out references so the widget can be garbage collected.
   */
  destroy() {
    if (!this._model) return; // idempotent
    this._model.removeEventListener(EVENTS.ALERT_TRIGGERED, this._onAlert);
    this._model.removeEventListener(EVENTS.ALERT_RESOLVED, this._onResolved);
    for (const id of [...this._rows.keys()]) this._removeRow(id);
    this._status.remove();
    this._list.remove();

    this._onAlert = null;
    this._onResolved = null;
    this._rows = null;
    this._status = null;
    this._list = null;
    this._root = null;
    this._model = null;
    this._doc = null;
  }
}
