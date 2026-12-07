import type {FlightPlan} from './flight-types';
import type {Run} from './flight-session';
import type {RouteOrigin} from '../../../integration/log/live-client.mjs';
export function travelCrossing(plan: FlightPlan, run: Run, previous: RouteOrigin | null, fix: RouteOrigin, now: number): boolean;
