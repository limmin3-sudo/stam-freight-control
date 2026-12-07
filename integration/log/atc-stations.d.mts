type StationFrame={frame:string;xyz:number[]};
export function stationRows(text:string):StationFrame[];
export function matchingFrames(a:StationFrame[],b:StationFrame[]):StationFrame[];
export function validStationFrames(rows:unknown):rows is StationFrame[];
export function nearbyStation(fix:{frame:string;at:number;p5l2?:number[];stationFrames?:StationFrame[]}|null,build?:string):{id:string;name:string;ko:string;at:number;km:number}|null;
