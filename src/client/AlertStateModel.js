/**
 * Event name constants. Using constants instead of raw strings prevents
 * silent typo mismatches between dispatchers and listeners.
 * @readonly
 * @enum {string}
 */
export const EVENTS = Object.freeze({
  ALERT_TRIGGERED: "alert:triggered",
  ALERT_RESOLVED: "alert:resolved",
});

/**
 * @typedef {Object} AlertDetail
 * @property {string} incidentId
 * @property {string} severity   e.g. "critical" | "warning" | "info"
 * @property {string} message
 * @property {number} timestamp  epoch milliseconds
 */

/**
 * Domain model holding active alerts. Extends EventTarget and has ZERO
 * references to the DOM or any view: views subscribe to its events.
 * @extends EventTarget
 */
export class AlertStateModel extends EventTarget {
  /** @type {Map<string, AlertDetail>} */
  #alerts = new Map();

  /**
   * Record an alert and synchronously dispatch `alert:triggered`.
   * @param {string} incidentId
   * @param {string} severity
   * @param {string} message
   * @returns {AlertDetail} the payload that was dispatched
   * @throws {TypeError} when incidentId is not a non-empty string
   */
  triggerAlert(incidentId, severity, message) {
    if (typeof incidentId !== "string" || incidentId.trim() === "") {
      throw new TypeError("incidentId must be a non-empty string");
    }
    const detail = {
      incidentId,
      severity: String(severity),
      message: String(message),
      timestamp: Date.now(),
    };
    this.#alerts.set(incidentId, detail);
    this.dispatchEvent(
      new CustomEvent(EVENTS.ALERT_TRIGGERED, { bubbles: true, detail })
    );
    return detail;
  }

  /**
   * Remove an alert and synchronously dispatch `alert:resolved`.
   * @param {string} incidentId
   * @returns {boolean} true if an active alert was resolved, false if unknown
   */
  resolveAlert(incidentId) {
    if (!this.#alerts.delete(incidentId)) return false;
    this.dispatchEvent(
      new CustomEvent(EVENTS.ALERT_RESOLVED, {
        bubbles: true,
        detail: { incidentId, timestamp: Date.now() },
      })
    );
    return true;
  }

  /**
   * @returns {AlertDetail[]} snapshot of currently active alerts
   */
  getActiveAlerts() {
    return [...this.#alerts.values()];
  }
}
