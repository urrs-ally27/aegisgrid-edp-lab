# aegisgrid-edp-lab

[![CI](https://github.com/<your-username>/aegisgrid-edp-lab/actions/workflows/ci.yml/badge.svg)](https://github.com/<your-username>/aegisgrid-edp-lab/actions/workflows/ci.yml)

Decoupled incident telemetry and alert system for the fictional **AegisGrid**
municipal monitoring platform (IT 307 / 307L, Module IV capstone).

## Architecture

```
 Field sensors
      |  packet {sensorId, reading, unit}
      v
+--------------------+  'telemetry:critical' / 'telemetry:normal'
| TelemetryBroker    |-----------------------------------------> subscribers
| (EventEmitter)     |  'telemetry:forwarded'                    (alerting, logs)
|  validate + route  |  'error' (TypeError / HTTP failure) --> default handler
+--------------------+
      | forwardPacket() -> fetch POST
      v
   HTTP API (operator side)
      |
      v  triggerAlert() / resolveAlert()
+--------------------+  CustomEvent (bubbles)  +------------------+
| AlertStateModel    |------------------------>| IncidentWidget   |
| (EventTarget,      |  alert:triggered        | textContent only |
|  no DOM refs)      |  alert:resolved         | ARIA live region |
+--------------------+<------------------------| <button> Dismiss |
                         resolveAlert(id)      +------------------+
```

## Event contract

| Topic | Emitter | Payload | Notes |
|---|---|---|---|
| `alert:triggered` | `AlertStateModel` | `detail: {incidentId, severity, message, timestamp}` | bubbles |
| `alert:resolved` | `AlertStateModel` | `detail: {incidentId, timestamp}` | bubbles |
| `telemetry:critical` | `TelemetryBroker` | `packet` | `reading >= criticalThreshold` (default 90) |
| `telemetry:normal` | `TelemetryBroker` | `packet` | otherwise |
| `telemetry:forwarded` | `TelemetryBroker` | `packet, response` | HTTP 2xx from `forwardPacket()` |
| `error` | `TelemetryBroker` | `TypeError` / `Error` | invalid packet or failed forward; always attach a handler (`createBroker()` does) |

## Setup

Requires Node.js 20+ (no dependencies).

```bash
git clone https://github.com/<your-username>/aegisgrid-edp-lab.git
cd aegisgrid-edp-lab
npm test                                  # runs node --test
python3 -m http.server -d src/client      # then open http://localhost:8000
```

ES modules need `http://`, not `file://`.

## Design notes

- **No lapsed listeners:** handlers are bound once and cached; `destroy()` and `shutdown()` detach them.
- **XSS-safe:** all dynamic strings use `textContent`; `innerHTML` is never used.
- **WCAG 2.2:** live region switches between `role="alert"` and `role="status"` (4.1.3); all controls are `<button>`s (2.1.1); visible focus and 44px targets.
