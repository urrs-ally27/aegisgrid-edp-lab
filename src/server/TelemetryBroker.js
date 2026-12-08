import { EventEmitter } from "node:events";

/**
 * Server-side ingestion broker.
 *
 * Events emitted:
 *  - 'telemetry:critical'  (packet)  reading >= criticalThreshold
 *  - 'telemetry:normal'    (packet)  reading <  criticalThreshold
 *  - 'telemetry:forwarded' (packet, response)  forwardPacket() got HTTP 2xx
 *  - 'error'               (Error)   invalid packet or failed forward
 *
 * @extends EventEmitter
 */
export class TelemetryBroker extends EventEmitter {
  /**
   * @param {Object} [options]
   * @param {number} [options.criticalThreshold=90]
   * @param {string} [options.endpoint] URL used by forwardPacket()
   */
  constructor({ criticalThreshold = 90, endpoint = "http://localhost:3000/ingest" } = {}) {
    super();
    this.criticalThreshold = criticalThreshold;
    this.endpoint = endpoint;
    this._subscriptions = [];
    this._closed = false;
  }

  /**
   * Subscribe and remember the subscription so shutdown() can `.off()` it.
   * @param {string} eventName
   * @param {Function} listener
   * @returns {() => void} unsubscribe function
   */
  subscribe(eventName, listener) {
    this.on(eventName, listener);
    this._subscriptions.push([eventName, listener]);
    return () => this.off(eventName, listener);
  }

  /**
   * Validate a sensor packet and emit the right topic.
   * Invalid packets emit 'error' with a descriptive TypeError.
   * @param {{sensorId: string, reading: number, unit: string}} packet
   * @returns {boolean} true if the packet was valid and emitted
   */
  ingestPacket(packet) {
    if (this._closed) return false;

    const problem = TelemetryBroker.validate(packet);
    if (problem) {
      this.emit("error", new TypeError(`Invalid telemetry packet: ${problem}`));
      return false;
    }
    const topic = packet.reading >= this.criticalThreshold
      ? "telemetry:critical"
      : "telemetry:normal";
    this.emit(topic, packet);
    return true;
  }

  /**
   * @param {unknown} packet
   * @returns {string|null} description of the first problem, or null if valid
   */
  static validate(packet) {
    if (packet === null || typeof packet !== "object") return "packet must be an object";
    if (typeof packet.sensorId !== "string" || packet.sensorId.trim() === "") {
      return "sensorId must be a non-empty string";
    }
    if (typeof packet.reading !== "number" || !Number.isFinite(packet.reading)) {
      return "reading must be a finite number";
    }
    if (typeof packet.unit !== "string" || packet.unit.trim() === "") {
      return "unit must be a non-empty string";
    }
    return null;
  }

  /**
   * Forward a packet to the downstream HTTP endpoint using global fetch.
   * HTTP failures and network errors surface on the 'error' channel.
   * @param {{sensorId: string, reading: number, unit: string}} packet
   * @returns {Promise<boolean>} true on HTTP 2xx
   */
  async forwardPacket(packet) {
    try {
      const res = await fetch(this.endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(packet),
      });
      if (!res.ok) throw new Error(`Forwarding failed with HTTP ${res.status}`);
      this.emit("telemetry:forwarded", packet, res);
      return true;
    } catch (err) {
      this.emit("error", err instanceof Error ? err : new Error(String(err)));
      return false;
    }
  }

  /**
   * Remove every listener to prevent leaks / MaxListenersExceededWarning.
   * Safe to call more than once.
   */
  shutdown() {
    for (const [name, fn] of this._subscriptions) this.off(name, fn);
    this._subscriptions.length = 0;
    this.removeAllListeners();
    this._closed = true;
  }
}

/**
 * Runner helper: builds a broker with a safe default 'error' handler so an
 * invalid payload can never crash the Node process.
 * @param {ConstructorParameters<typeof TelemetryBroker>[0]} [options]
 * @param {(err: Error) => void} [onError]
 * @returns {TelemetryBroker}
 */
export function createBroker(options, onError = (err) => console.error("[broker]", err.message)) {
  const broker = new TelemetryBroker(options);
  broker.subscribe("error", onError);
  return broker;
}
