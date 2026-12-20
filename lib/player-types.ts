export type Position = "GK" | "DEF" | "MID" | "FWD";

export type Player = {
  id: number; // footballdata.io player id, used for /api/photo/[id]
  n: string; // name
  c: string; // club (short display name)
  nat: string; // nationality
  pos: Position;
  age: number;
  hgt: number; // cm
  apps: number; // league appearances this season
  reg: string; // world region of nationality
  cReg: string; // region of England the club is based in
};
