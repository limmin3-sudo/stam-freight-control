export type PlayerFix={frame:string;xyz:number[];at:number;local?:{frame:string;xyz:number[]};place?:string;p5l2?:number[];stationFrames?:{frame:string;xyz:number[]}[]};
export type RouteOrigin={session?:string;system:string;xyz:number[];at:number};
export type BoardedShip={key:string;name:string;ko:string};
export type LiveStatus={boarded?:BoardedShip|null;protocol:number;phase:string;revision?:number;lastReadAt?:string|null;lastChangeAt?:string|null;routeOrigin?:RouteOrigin|null;playerPosition?:PlayerFix|null};
export type LiveConnection={connect:()=>void;disconnect:()=>void;pause:()=>Promise<void>;resume:()=>Promise<void>};
export function connectLive(callbacks:{onSnapshot:(snapshot:unknown,revision:number)=>void;onStatus:(status:LiveStatus)=>void;onError:(code:string)=>void;onDisconnect:()=>void}):LiveConnection|null;
