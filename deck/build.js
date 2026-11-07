const pptxgen = require("pptxgenjs");
const fs = require("fs");
const React = require("react");
const RDS = require("react-dom/server");
const sharp = require("sharp");
const PI = require("react-icons/pi");

const C = { noon:"EB4A26", deep:"081F4B", blue:"3B97FF", sky:"76CBFF", ice:"B6E3FF", tint:"E8F5FF", morning:"FCF0D9", card:"F6F6F3", road:"585858", night:"202020", navy2:"1E3A6E", grey:"9A9A94", hair:"ECECE4" };
async function icon(name, color) {
  const I = PI[name] || PI.PiStack;
  const svg = RDS.renderToStaticMarkup(React.createElement(I, { size: 256, color: "#" + color })).replace(/currentColor/g, "#" + color);
  const buf = await sharp(Buffer.from(svg)).resize(256, 256).png().toBuffer();
  return "image/png;base64," + buf.toString("base64");
}
const p = new pptxgen(); p.layout = "LAYOUT_WIDE";
const R = "Roboto", RM = "Roboto Medium";
const T = (s, text, x, y, w, h, o = {}) => s.addText(text, Object.assign({ x, y, w, h, fontFace: R, fontSize: 11, color: C.night, margin: 0, valign: "top", isTextBox: true }, o));
const box = (s, x, y, w, h, fill) => s.addShape(p.ShapeType.roundRect, { x, y, w, h, fill: { color: fill }, line: { type: "none" }, rectRadius: 0.08 });
const head = (s, label, title, n) => {
  s.background = { color: "FFFFFF" };
  s.addShape(p.ShapeType.roundRect, { x: 0.55, y: 0.28, w: 0.34, h: 0.34, fill: { color: C.noon }, line: { type: "none" }, rectRadius: 0.08 });
  T(s, "PortCall Intelligence", 1.0, 0.28, 5, 0.34, { fontFace: R, bold: true, fontSize: 13, color: C.deep, valign: "middle" });
  s.addShape(p.ShapeType.line, { x: 0.55, y: 0.75, w: 12.23, h: 0, line: { color: C.noon, width: 1 } });
  s.addShape(p.ShapeType.line, { x: 0.55, y: 6.9, w: 12.23, h: 0, line: { color: C.hair, width: 1 } });
  T(s, label, 0.55, 1.0, 8, 0.25, { fontFace: RM, fontSize: 11, color: C.noon, charSpacing: 2 });
  T(s, title, 0.55, 1.28, 12.2, 0.6, { fontFace: R, bold: true, fontSize: 26, color: C.deep, valign: "middle" });
  T(s, "PortCall Intelligence · Confidential", 0.55, 6.98, 6, 0.2, { fontSize: 9, color: C.grey });
  T(s, String(n), 12.28, 6.98, 0.5, 0.2, { fontSize: 9, color: C.grey, align: "right" });
};
const arrow = (s, x1, y1, x2, y2) => s.addShape(p.ShapeType.line, { x: Math.min(x1,x2), y: Math.min(y1,y2), w: Math.abs(x2-x1), h: Math.abs(y2-y1), line: { color: C.deep, width: 1.5, endArrowType: "triangle" } });

(async () => {
  // ---------- Slide 1
  let s = p.addSlide(); head(s, "THE PROBLEM", "Port-call plans change faster than stakeholders can coordinate", 1);
  box(s, 0.55, 2.0, 7.7, 1.2, C.tint);
  T(s, "ILLUSTRATIVE SCENARIO", 0.75, 2.12, 5, 0.2, { fontFace: RM, fontSize: 9.5, color: C.navy2, charSpacing: 1.5 });
  T(s, "A vessel is expected at 08:00, but its berth is not free until 14:00 because the previous vessel's cargo operations are running late. Early visibility lets the port arrange another berth, revise the movement schedule or tell the agent an adjusted arrival window.", 0.75, 2.38, 7.3, 0.75, { fontSize: 11 });
  const probs = [
    ["Arrival uncertainty", "Declared ETAs can differ widely from actual arrival times.", "PiClock"],
    ["Berth scheduling conflicts", "A late departure disrupts every berth allocation behind it.", "PiAnchor"],
    ["Resource coordination", "Pilots, tugs and terminal teams must follow a moving schedule.", "PiUsersThree"],
    ["Limited downstream visibility", "Nobody sees how one delayed vessel affects other port calls.", "PiTreeStructure"],
    ["Reactive decisions", "Delays are handled after the schedule has already been disrupted.", "PiWarning"],
  ];
  for (let i = 0; i < probs.length; i++) {
    const y = 3.38 + i * 0.7;
    box(s, 0.55, y, 7.7, 0.62, C.card);
    s.addImage({ data: await icon(probs[i][2], C.noon), x: 0.72, y: y + 0.15, w: 0.32, h: 0.32 });
    T(s, probs[i][0], 1.2, y + 0.07, 3.0, 0.48, { fontFace: RM, fontSize: 12.5, color: C.deep, valign: "middle" });
    T(s, probs[i][1], 4.2, y + 0.07, 3.9, 0.48, { fontSize: 10.5, valign: "middle" });
  }
  box(s, 8.5, 2.0, 4.28, 4.88, C.deep);
  T(s, "OMAN PORT NETWORK", 8.8, 2.2, 3.7, 0.2, { fontFace: RM, fontSize: 9.5, color: C.sky, charSpacing: 1.5 });
  T(s, "27.9%", 8.8, 2.5, 3.7, 1.0, { bold: true, fontSize: 60, color: "FFFFFF", valign: "middle" });
  T(s, "growth in vessel calls, January to August 2026, year on year", 8.8, 3.55, 3.7, 0.5, { fontSize: 11, color: C.ice });
  const st = [["13,000+", "vessel calls, full year 2025"], ["11,000+", "vessel calls, Jan to Aug 2026"], ["4M+ TEU", "container throughput, Jan to Aug 2026"], ["~146M t", "cargo throughput, Jan to Aug 2026"]];
  st.forEach((a, i) => {
    const y = 4.3 + i * 0.5;
    T(s, a[0], 8.8, y, 1.45, 0.4, { bold: true, fontSize: 15, color: "FFFFFF", valign: "middle" });
    T(s, a[1], 10.3, y, 2.3, 0.4, { fontSize: 10, color: C.ice, valign: "middle" });
  });
  T(s, "Source: Oman Ministry of Transport, Communications and Information Technology. Network-wide figures, not individual ports. The five problems are industry-level and are to be validated at the pilot port.", 8.8, 6.3, 3.75, 0.5, { fontSize: 8, color: C.sky });
  s.addNotes("TALKING SCRIPT (2 min)\nOman's ports are growing fast, with vessel calls up 27.9% year on year. Every call depends on agents, the port authority, marine and terminals staying in step. When one ETA moves, the plan behind it moves too.\nThese five problems are industry-level. We will validate them at the pilot port, not claim them as measured inefficiency across Oman.");

  // ---------- Slide 2: architecture
  s = p.addSlide(); head(s, "THE PRODUCT", "PortCall Intelligence adds a predictive layer to MSW/PCS", 2);
  T(s, "SOURCE SYSTEMS", 0.55, 2.0, 3.4, 0.2, { fontFace: RM, fontSize: 9.5, color: C.noon, charSpacing: 1.5 });
  const src = [
    ["Existing MSW/PCS", "Vessel master, IMO, SCN, declared ETA/ETD, e-PAN, AC/DC status"],
    ["AIS / vessel tracking", "Live position, speed, heading, history"],
    ["Port Management System", "Actual movements, berth schedules, occupancy"],
    ["Terminal Operating System", "Cargo progress, equipment, handling completion"],
    ["Marine, pilotage and tugs", "Resource availability and movement windows"],
    ["Weather and tidal providers", "Weather, tides, marine restrictions"],
  ];
  src.forEach((a, i) => {
    const y = 2.3 + i * 0.68;
    box(s, 0.55, y, 3.5, 0.6, i === 0 ? C.tint : C.card);
    T(s, a[0], 0.7, y + 0.06, 3.25, 0.22, { fontFace: RM, fontSize: 10.5, color: C.deep });
    T(s, a[1], 0.7, y + 0.28, 3.25, 0.3, { fontSize: 8.5, color: C.road });
  });
  arrow(s, 4.1, 4.3, 4.65, 4.3);
  T(s, "INTELLIGENCE LAYER", 4.7, 2.0, 3.6, 0.2, { fontFace: RM, fontSize: 9.5, color: C.noon, charSpacing: 1.5 });
  box(s, 4.7, 2.3, 3.6, 0.85, C.navy2);
  T(s, "Integration and event processing", 4.85, 2.4, 3.3, 0.3, { fontFace: RM, fontSize: 12, color: "FFFFFF" });
  T(s, "Connects all sources and turns movements into events", 4.85, 2.72, 3.3, 0.35, { fontSize: 9.5, color: C.ice });
  arrow(s, 6.5, 3.17, 6.5, 3.45);
  box(s, 4.7, 3.47, 3.6, 3.43, C.deep);
  T(s, "NEW", 4.9, 3.6, 1, 0.2, { fontFace: RM, fontSize: 9.5, color: C.sky, charSpacing: 1.5 });
  T(s, "PortCall Intelligence Engine", 4.9, 3.85, 3.2, 0.35, { bold: true, fontSize: 15, color: "FFFFFF" });
  const eng = ["Predictive vessel ETA", "Delay risk", "Berth availability and conflicts", "Departure and congestion prediction", "Optimisation recommendations"];
  eng.forEach((e, i) => T(s, e, 4.9, 4.4 + i * 0.46, 3.2, 0.4, { fontSize: 11, color: C.ice, valign: "middle" }));
  arrow(s, 8.35, 4.3, 8.9, 4.3);
  T(s, "EXISTING PCS/MSW EXPERIENCE", 8.95, 2.0, 3.8, 0.2, { fontFace: RM, fontSize: 9.5, color: C.noon, charSpacing: 1.5 });
  box(s, 8.95, 2.3, 3.83, 1.6, C.tint);
  T(s, "Dashboards, workflows and notifications", 9.1, 2.4, 3.55, 0.3, { fontFace: RM, fontSize: 12, color: C.deep });
  T(s, "Port Call Control Tower: declared and predicted ETAs, milestones and readiness in one view. Alerts on material schedule changes.", 9.1, 2.75, 3.55, 1.05, { fontSize: 10 });
  arrow(s, 10.86, 3.95, 10.86, 4.2);
  const ppl = [["Port Authority", "PiBuildings"], ["Marine Department", "PiGlobe"], ["Terminal Operator", "PiPackage"], ["Shipping Agent", "PiHandshake"]];
  for (let i = 0; i < 4; i++) {
    const x = 8.95 + (i % 2) * 1.95, y = 4.25 + Math.floor(i / 2) * 0.85;
    box(s, x, y, 1.88, 0.77, C.card);
    s.addImage({ data: await icon(ppl[i][1], C.noon), x: x + 0.12, y: y + 0.23, w: 0.3, h: 0.3 });
    T(s, ppl[i][0], x + 0.52, y + 0.05, 1.3, 0.67, { fontFace: RM, fontSize: 10.5, color: C.deep, valign: "middle" });
  }
  box(s, 8.95, 6.0, 3.83, 0.9, C.morning);
  s.addImage({ data: await icon("PiWarning", "8A5A0B"), x: 9.08, y: 6.2, w: 0.3, h: 0.3 });
  T(s, "MSW/PCS stays the system of record. The engine recommends and alerts; port stakeholders confirm berth and movement decisions.", 9.5, 6.05, 3.2, 0.8, { fontSize: 9, valign: "middle" });
  T(s, "External integrations are proposed, not confirmed. Data ownership, API access and licensing are assessed in feasibility.", 0.55, 6.4, 3.5, 0.5, { fontSize: 8.5, color: C.road });
  s.addNotes("TALKING SCRIPT (3 min)\nLeft to right: six source systems feed an integration and event layer, which feeds the new engine. Results come back through the PCS/MSW dashboards that stakeholders already use.\nExternal integrations are proposed requirements. Data ownership, API availability and licensing need to be confirmed at the pilot port.");

  // ---------- Slide 3
  s = p.addSlide(); head(s, "IMPACT AND NEXT STEP", "Earlier visibility means less waiting and fewer manual calls", 3);
  const val = [
    ["Less avoidable waiting", "Vessel and berth conflicts spotted earlier", "PiClock"],
    ["Better turnaround", "Arrival, cargo operations and departure coordinated", "PiChartBar"],
    ["Better resource use", "Berths, pilots and tugs scheduled with more information", "PiUsersThree"],
    ["Reliable schedules", "More accurate arrival and departure visibility", "PiListChecks"],
    ["Less manual coordination", "Shared view and proactive alerts replace calls", "PiPlugs"],
    ["New PCS value", "Predictive intelligence for ports and terminals", "PiStack"],
  ];
  for (let i = 0; i < 6; i++) {
    const x = 0.55 + (i % 3) * 2.6, y = 2.0 + Math.floor(i / 3) * 1.6;
    box(s, x, y, 2.5, 1.5, C.card);
    s.addImage({ data: await icon(val[i][2], C.noon), x: x + 0.18, y: y + 0.18, w: 0.38, h: 0.38 });
    T(s, val[i][0], x + 0.18, y + 0.65, 2.15, 0.3, { fontFace: RM, fontSize: 12.5, color: C.deep });
    T(s, val[i][1], x + 0.18, y + 0.95, 2.15, 0.5, { fontSize: 10 });
  }
  box(s, 8.5, 2.0, 4.28, 3.1, C.deep);
  T(s, "ILLUSTRATIVE OPPORTUNITY", 8.8, 2.18, 3.7, 0.2, { fontFace: RM, fontSize: 9.5, color: C.sky, charSpacing: 1.5 });
  T(s, "550", 8.8, 2.45, 3.7, 1.0, { bold: true, fontSize: 72, color: "FFFFFF", valign: "middle" });
  T(s, "vessel-hours of potential time savings", 8.8, 3.45, 3.7, 0.3, { fontSize: 12, color: "FFFFFF" });
  T(s, "If 10% of a reference base of 11,000 calls saved 30 minutes of avoidable waiting. A scenario, not a baseline or forecast.", 8.8, 3.85, 3.7, 0.8, { fontSize: 10, color: C.ice });
  T(s, "Needs: eligible calls, current waiting patterns, share of delays planning can influence.", 8.8, 4.55, 3.7, 0.45, { fontSize: 9, color: C.sky });
  T(s, "PROPOSED FIRST STEP", 0.55, 5.3, 6, 0.2, { fontFace: RM, fontSize: 9.5, color: C.noon, charSpacing: 1.5 });
  T(s, "Feasibility assessment at one pilot port and terminal, leading to a Predictive Port Call Control Tower on MSW/PCS", 0.55, 5.52, 12.2, 0.3, { fontFace: RM, fontSize: 12.5, color: C.deep });
  const chk = ["Data availability: movements, berth schedules, history", "Integration feasibility: AIS, PMS and terminal systems", "Predictive ETA accuracy against actual arrival milestones", "Value of shared visibility, delay alerts and conflict detection"];
  chk.forEach((c, i) => {
    const x = 0.55 + i * 3.08;
    box(s, x, 5.95, 2.98, 0.95, C.tint);
    box(s, x + 0.14, 6.1, 0.4, 0.4, C.deep);
    T(s, String(i + 1), x + 0.14, 6.1, 0.4, 0.4, { fontFace: RM, bold: true, fontSize: 12, color: "FFFFFF", align: "center", valign: "middle" });
    T(s, c, x + 0.65, 6.0, 2.23, 0.85, { fontSize: 10, valign: "middle" });
  });
  s.addNotes("TALKING SCRIPT (2 min)\nThe 550 vessel-hours is arithmetic on an illustration, not a forecast. We ask approval for a feasibility assessment at one port and terminal, and the pilot will measure ETA accuracy, avoidable waiting, turnaround, berth utilisation and intervention effectiveness.");

  await p.writeFile({ fileName: process.argv[2] || "PortCall_Intelligence_Deck.pptx" });
})();
