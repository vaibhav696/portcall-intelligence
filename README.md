# PortCall Intelligence

A predictive ETA and port-call optimisation layer for a Maritime Single Window (MSW) / Port Community System (PCS). It combines approved port-call transactions with vessel tracking, port, terminal, marine and weather data to predict arrival, spot berth conflicts early and recommend options. Port Authority users keep the final decision.

All vessel names, times and figures in this repository are sample data. External integrations are proposed requirements, not confirmed connections.

## What is here

| Folder | Contents |
|---|---|
| `prototype/` | Clickable UI prototype in one HTML file. Open `index.html` in a browser; no build or server needed. |
| `docs/` | Product note (3 pages) and point solution design (7 pages) as PDF. HTML sources are in `docs/source/`. |
| `deck/` | 3-slide summary deck (`.pptx` and `.pdf`) and the script that builds it. |

## Prototype walkthrough

- **Control Tower**: approach map with live vessel positions, KPI tiles, the calls that need attention and the full call list sorted by risk.
- **Call detail**: select a vessel or row to see why it is flagged, clearance status, the predicted ETA trend and the recommended options. The Port Authority can accept or reject an option.
- **Berth Planner**: berth timeline with conflict windows and a preview of the suggested move.
- **Alerts**: role-based alerts, acknowledgement and the email an agent would receive.
- **Port Settings**: switch integrations on or off to see which features each port can use, and set the ETA change threshold.
- **Run day**: advances a simulated clock so vessels move and scripted events fire.
- Use the community and role switchers in the top bar to see the port and user views. Ports without PMS data (Duqm in the demo) get ETA and risk only.

## Rebuilding the documents

PDFs are printed from the HTML sources with headless Chrome:

```bash
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless --no-pdf-header-footer \
  --print-to-pdf=docs/PortCall_Intelligence_Point_Solution.pdf "file://$PWD/docs/source/point_solution.html"
```

The deck needs Node with `pptxgenjs`, `react`, `react-dom`, `react-icons` and `sharp` installed, and the Roboto font for a faithful render:

```bash
cd deck && node build.js PortCall_Intelligence_Deck.pptx
```
