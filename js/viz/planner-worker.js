// Runs the planner off the main thread so the page stays responsive.
import { buildGrid, plan } from './planner.js';
const grids = {};
onmessage = ({ data: { site, tech } }) => {
    const g = grids[site] ??= buildGrid(site), p = plan(g, tech);
    postMessage({ site, tech, plan: p }, [p.total.buffer, ...p.parts.map(d => d.buffer)]);
};
