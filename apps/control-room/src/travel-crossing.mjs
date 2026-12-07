// World coordinates and chart points are in metres.
export function travelCrossing(plan, run, previous, fix, now) {
  if (!previous || !fix || fix.at <= previous.at || previous.session !== fix.session ||
      now < fix.at || now - fix.at > 4000) return false;
  const visit = plan.visits[run.index];
  if (!visit || !visit.events.length) return false;
  const distance = (sample, id) => {
    const point = plan.points.find(p => p.id === id);
    if (!point || point.system !== sample.system || sample.xyz?.length !== 3 ||
        !sample.xyz.every(Number.isFinite)) return Infinity;
    return Math.hypot(...point.position.map((v, i) => v - sample.xyz[i]));
  };
  const jump = visit.jumps[run.jump];
  if (jump) return !!fix.session && now - previous.at <= 600000 && previous.system !== fix.system &&
    distance(previous, jump.entryId) <= 50000 && distance(fix, jump.exitId) <= 50000;
  if (now - previous.at > 4000 || previous.system !== fix.system) return false;
  const before = distance(previous, visit.locationId), after = distance(fix, visit.locationId);
  if (!Number.isFinite(before) || !Number.isFinite(after)) return false;
  if (visit.events.every(e => e.type === 'departure')) return before <= 3000 && after > 3000;
  return visit.events.every(e => e.type === 'waypoint') && before > 3000 && after <= 3000;
}
