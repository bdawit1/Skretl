// Only regulars (this many league appearances or more) can be the daily answer.
export const MIN_APPS = 5;

export type Position = "GK" | "DEF" | "MID" | "FWD";

export type Player = {
  id: number; // footballdata.io player id, used for /api/photo/[id]
  photo: boolean; // a photo was found; only checked for regulars (apps >= MIN_APPS)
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
