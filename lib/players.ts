import "server-only";
import { unstable_cache } from "next/cache";
import { MIN_APPS, type Player, type Position } from "./player-types";

// The upstream URL and key live only on the server; the browser talks to /api/players.
const API_BASE = "https://footballdata.io/api/v1";
// Used when the FOOTBALLDATA_KEY env var isn't set. This file is server-only, so the key
// never reaches the browser, but it is visible to anyone who can read this repo.
const FALLBACK_KEY = "fd_bd1eafe3ce37cbfb835ab89bc0fb9a956aa7d6d5afc90c91";
const LEAGUE_ID = Number(process.env.FOOTBALLDATA_LEAGUE_ID ?? 15); // England Premier League
const BATCH = 5;
const WEEK = 60 * 60 * 24 * 7;
// The free plan is a monthly request quota, so a failing upstream must not be retried on every visit.
const FAILURE_COOLDOWN_MS = 10 * 60 * 1000;

const CLUB_NAMES: Record<string, string> = {
  "Manchester City": "Man City", "Manchester United": "Man United",
  "Tottenham Hotspur": "Spurs", "Nottingham Forest": "Nott'm Forest",
  "Wolverhampton Wanderers": "Wolves", "West Ham United": "West Ham",
  "Newcastle United": "Newcastle", "Leicester City": "Leicester",
  "Ipswich Town": "Ipswich", "Brighton & Hove Albion": "Brighton",
  "Brighton and Hove Albion": "Brighton", "Brighton Hove Albion": "Brighton", "AFC Bournemouth": "Bournemouth",
  "West Bromwich Albion": "West Brom", "Birmingham City": "Birmingham",
  "Coventry City": "Coventry", "Swansea City": "Swansea", "Norwich City": "Norwich",
  "Sheffield Wednesday": "Sheff Wed", "Derby County": "Derby", "Hull City": "Hull",
  "Preston North End": "Preston", "Oxford United": "Oxford Utd",
  "Plymouth Argyle": "Plymouth", "Queens Park Rangers": "QPR",
  "Cardiff City": "Cardiff", "Blackburn Rovers": "Blackburn",
  "Huddersfield Town": "Huddersfield", "Rotherham United": "Rotherham",
  "Sheffield United": "Sheffield Utd", "Luton Town": "Luton",
  "Leeds United": "Leeds", "Stoke City": "Stoke", "Wigan Athletic": "Wigan",
  "Peterborough United": "Peterborough", "Exeter City": "Exeter",
  "Charlton Athletic": "Charlton",
};

const CLUB_REGIONS: Record<string, string> = {
  Arsenal: "London", Chelsea: "London", "Crystal Palace": "London", Spurs: "London",
  "West Ham": "London", Fulham: "London", Brentford: "London", QPR: "London",
  Millwall: "London", Charlton: "London",
  "Man City": "Northwest", "Man United": "Northwest", Liverpool: "Northwest",
  Everton: "Northwest", Burnley: "Northwest", Preston: "Northwest",
  Blackburn: "Northwest", Wigan: "Northwest",
  Newcastle: "Northeast", Sunderland: "Northeast", Middlesbrough: "Northeast",
  "Aston Villa": "Midlands", Wolves: "Midlands", "Nott'm Forest": "Midlands",
  Leicester: "Midlands", "West Brom": "Midlands", Birmingham: "Midlands",
  Coventry: "Midlands", Derby: "Midlands", Stoke: "Midlands",
  Brighton: "South East", Southampton: "South East", Watford: "South East",
  Luton: "South East", "Oxford Utd": "South East", Reading: "South East",
  Portsmouth: "South East",
  Bournemouth: "Southwest", "Bristol City": "Southwest", Plymouth: "Southwest",
  Cardiff: "Southwest", Swansea: "Southwest", "Bristol Rovers": "Southwest",
  Exeter: "Southwest",
  Ipswich: "E. England", Norwich: "E. England", Peterborough: "E. England",
  Leeds: "Yorkshire", "Sheff Wed": "Yorkshire", "Sheffield Utd": "Yorkshire",
  Hull: "Yorkshire", Rotherham: "Yorkshire", Huddersfield: "Yorkshire",
  Barnsley: "Yorkshire",
};

const REGION_NAMES = ["W. Europe", "S. America", "Africa", "C/N. America", "Asia/ME", "Other"];
const NATION_REGION: Record<string, number> = {
  England: 0, France: 0, Germany: 0, Spain: 0, Portugal: 0, Netherlands: 0, Belgium: 0,
  Italy: 0, Denmark: 0, Sweden: 0, Norway: 0, Scotland: 0, Wales: 0, Ireland: 0,
  Switzerland: 0, Austria: 0, Croatia: 0, Serbia: 0, Poland: 0, "Czech Republic": 0,
  Hungary: 0, Slovakia: 0, Slovenia: 0, Romania: 0, Bulgaria: 0, Greece: 0, Finland: 0,
  Iceland: 0, Kosovo: 0, Ukraine: 0, "Northern Ireland": 0, Albania: 0, Montenegro: 0,
  "North Macedonia": 0, Georgia: 0, Armenia: 0, Latvia: 0, Lithuania: 0, Estonia: 0,
  Cyprus: 0, "Bosnia and Herzegovina": 0, Luxembourg: 0, Andorra: 0,
  Brazil: 1, Argentina: 1, Colombia: 1, Uruguay: 1, Chile: 1, Ecuador: 1, Paraguay: 1,
  Peru: 1, Venezuela: 1, Bolivia: 1,
  Nigeria: 2, Senegal: 2, Egypt: 2, Ghana: 2, Cameroon: 2, "Ivory Coast": 2, Morocco: 2,
  Mali: 2, Algeria: 2, Tunisia: 2, "DR Congo": 2, Congo: 2, "Sierra Leone": 2, Guinea: 2,
  "Burkina Faso": 2, "Cape Verde": 2, "South Africa": 2, Zambia: 2, Zimbabwe: 2, Benin: 2,
  Togo: 2, Liberia: 2, Gabon: 2, Mauritania: 2, "Guinea-Bissau": 2, Gambia: 2, Angola: 2,
  Rwanda: 2, Comoros: 2, Mozambique: 2, "Equatorial Guinea": 2,
  USA: 3, Canada: 3, Jamaica: 3, Mexico: 3, "Trinidad and Tobago": 3, "Costa Rica": 3,
  Honduras: 3, Guatemala: 3, Cuba: 3, Haiti: 3, Curacao: 3, "Dominican Republic": 3,
  "El Salvador": 3, Panama: 3,
  Japan: 4, "South Korea": 4, "Saudi Arabia": 4, Iran: 4, Australia: 4, China: 4, Iraq: 4,
  Jordan: 4, Turkey: 4, Qatar: 4, UAE: 4, Uzbekistan: 4, "New Zealand": 4, Indonesia: 4,
  Thailand: 4, Vietnam: 4, Oman: 4, Lebanon: 4, Israel: 4, Syria: 4, India: 4,
};

const POSITIONS: Record<string, Position> = {
  Goalkeeper: "GK", Defender: "DEF", Midfielder: "MID", Forward: "FWD", Attacker: "FWD",
};

// footballdata.io spells some countries differently from the table above.
const NATION_ALIASES: Record<string, string> = {
  "The Netherlands": "Netherlands", "Republic of Ireland": "Ireland",
  "Côte d'Ivoire": "Ivory Coast", "Cote d'Ivoire": "Ivory Coast", "United States": "USA",
  "Korea Republic": "South Korea", "Türkiye": "Turkey", "Czechia": "Czech Republic",
  "Bosnia-Herzegovina": "Bosnia and Herzegovina", "Congo DR": "DR Congo",
  "Bosnia & Herzegovina": "Bosnia and Herzegovina",
};

type FdPlayer = {
  player_id?: number; player_image?: string | null;
  player_name?: string; known_name?: string; nationality?: string; position?: string;
  age?: number | null; height_cm?: number | null; stats?: { appearances?: number | null };
};
type FdTeam = { team_id: number; team_name?: string; team_name_clean?: string };
type FdSeason = { season_id: number; year: number };
type FdResponse<T> = { success: boolean; data: T; error?: { code?: string; message?: string } };

async function fd<T>(path: string): Promise<T> {
  const key = process.env.FOOTBALLDATA_KEY || FALLBACK_KEY;
  const res = await fetch(`${API_BASE}/${path}`, {
    headers: { Authorization: `Bearer ${key}` },
    cache: "no-store",
  });
  const body = (await res.json().catch(() => null)) as FdResponse<T> | null;
  if (!res.ok || !body?.success) {
    throw new Error(`footballdata.io ${res.status} on ${path.split("?")[0]}: ${body?.error?.code ?? "bad response"}`);
  }
  return body.data;
}

// PL_SEASON_ID pins a season; otherwise use the newest one the API lists.
async function currentSeasonId(): Promise<number> {
  if (process.env.PL_SEASON_ID) return Number(process.env.PL_SEASON_ID);
  const { seasons } = await fd<{ seasons: FdSeason[] }>(`leagues/${LEAGUE_ID}/seasons`);
  const latest = seasons?.reduce((a, b) => (b.year > a.year ? b : a));
  if (!latest) throw new Error("No seasons listed for the league");
  return latest.season_id;
}

// Some names arrive HTML-escaped ("Brighton &amp; Hove Albion").
function unescape(s: string): string {
  return s
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&quot;/g, '"').replace(/&#039;|&apos;/g, "'")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
}

// The photo URL stays on the server; browsers load photos through /api/photo/[id].
export type PlayerRecord = Player & { photoUrl?: string };
const PHOTO_HOST = "https://footballdata.io/img/";

function toPlayer(p: FdPlayer, clubName: string): PlayerRecord | null {
  const raw = p.known_name || p.player_name;
  const name = raw && unescape(raw);
  const pos = p.position ? POSITIONS[p.position] : undefined;
  if (!name || !p.nationality || !pos || !p.player_id) return null;
  const nat = NATION_ALIASES[p.nationality] ?? p.nationality;
  const club = CLUB_NAMES[clubName] ?? clubName;
  return {
    id: p.player_id,
    photo: false, // set by attachPhotos
    photoUrl: p.player_image?.startsWith(PHOTO_HOST) ? p.player_image : undefined,
    n: name,
    c: club,
    nat,
    pos,
    age: p.age || 25,
    hgt: p.height_cm || 180,
    apps: p.stats?.appearances ?? 0,
    reg: REGION_NAMES[NATION_REGION[nat] ?? 5],
    cReg: CLUB_REGIONS[club] ?? "Unknown",
  };
}

async function loadAllPlayers(): Promise<PlayerRecord[]> {
  const seasonId = await currentSeasonId();
  const { teams } = await fd<{ teams: FdTeam[] }>(
    `leagues/${LEAGUE_ID}/teams?season_id=${seasonId}&limit=100`,
  );
  if (!teams?.length) throw new Error(`No teams for season ${seasonId}`);

  const players: PlayerRecord[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < teams.length; i += BATCH) {
    const batch = teams.slice(i, i + BATCH);
    const squads = await Promise.all(
      batch.map((t) =>
        fd<FdPlayer[] | { players?: FdPlayer[] } | null>(`teams/${t.team_id}/players?season_id=${seasonId}&league_id=${LEAGUE_ID}&limit=100`),
      ),
    );
    squads.forEach((squad, j) => {
      const team = batch[j];
      const clubName = unescape(team.team_name_clean || team.team_name || "Unknown");
      // Usually a bare array; tolerate an object wrapper or an empty result.
      const rows = Array.isArray(squad) ? squad : (squad?.players ?? []);
      if (!rows.length) console.warn(`[players] no squad rows for ${clubName}`, JSON.stringify(squad).slice(0, 200));
      for (const row of rows) {
        const p = toPlayer(row, clubName);
        if (p && !seen.has(p.n)) {
          seen.add(p.n);
          players.push(p);
        }
      }
    });
  }
  if (players.length < 20) throw new Error(`Only ${players.length} usable players for season ${seasonId}`);
  await attachPhotos(players);
  return players;
}

const UA = "SkrtelFanGame/1.0 (daily football guessing game)";

// Works out, once per weekly refresh, which regulars have a photo, so the game only picks
// daily answers that can show one. Photo files don't count against the API quota.
async function attachPhotos(records: PlayerRecord[]) {
  const regulars = records.filter((r) => r.apps >= MIN_APPS);

  // 1. The provider's photo, if its file actually exists (about a quarter don't).
  for (let i = 0; i < regulars.length; i += 10) {
    await Promise.all(
      regulars.slice(i, i + 10).map(async (r) => {
        if (r.photoUrl && !(await imageExists(r.photoUrl))) r.photoUrl = undefined;
      }),
    );
  }

  // 2. Wikipedia for the rest.
  const missing = regulars.filter((r) => !r.photoUrl);
  try {
    const found = await wikipediaPhotos(missing.map((r) => r.n));
    for (const r of missing) r.photoUrl = found.get(r.n);
  } catch (err) {
    // Those players just sit out of the daily pool until the next refresh.
    console.error("[players] Wikipedia photo lookup failed", err);
  }

  for (const r of records) r.photo = r.apps >= MIN_APPS && !!r.photoUrl;
  const withPhoto = regulars.filter((r) => r.photo).length;
  console.log(`[players] photos for ${withPhoto}/${regulars.length} regulars`);
}

async function imageExists(url: string): Promise<boolean> {
  try {
    const res = await fetch(url, { method: "HEAD", headers: { "User-Agent": UA }, cache: "no-store" });
    return res.ok && (res.headers.get("content-type") ?? "").startsWith("image/");
  } catch {
    return false;
  }
}

type WikiPage = { title: string; missing?: boolean; description?: string; thumbnail?: { source?: string } };
type WikiQuery = {
  query?: { pages?: WikiPage[]; normalized?: { from: string; to: string }[]; redirects?: { from: string; to: string }[] };
};

// Looks names up 50 at a time with Wikipedia's batch API (a handful of requests in total).
// "Name (footballer)" is tried first, then "Name". A page only counts if Wikipedia
// describes the person as a footballer, which rules out namesakes and disambiguation pages.
async function wikipediaPhotos(names: string[]): Promise<Map<string, string>> {
  const found = new Map<string, string>();
  for (const suffix of [" (footballer)", ""]) {
    const todo = names.filter((n) => !found.has(n));
    for (let i = 0; i < todo.length; i += 50) {
      const batch = todo.slice(i, i + 50);
      const url = new URL("https://en.wikipedia.org/w/api.php");
      url.search = new URLSearchParams({
        action: "query", format: "json", formatversion: "2", redirects: "1",
        prop: "pageimages|description", piprop: "thumbnail", pithumbsize: "330",
        titles: batch.map((n) => n + suffix).join("|"),
      }).toString();
      const res = await fetch(url, { headers: { "User-Agent": UA }, cache: "no-store" });
      if (!res.ok) throw new Error(`Wikipedia HTTP ${res.status}`);
      const { query } = (await res.json()) as WikiQuery;

      // Follow Wikipedia's title normalisation and redirects back to the names we asked for.
      const hop = new Map<string, string>();
      for (const m of [...(query?.normalized ?? []), ...(query?.redirects ?? [])]) hop.set(m.from, m.to);
      const pages = new Map((query?.pages ?? []).map((p) => [p.title, p]));
      for (const name of batch) {
        let title = name + suffix;
        for (let n = 0; n < 3 && hop.has(title); n++) title = hop.get(title)!;
        const page = pages.get(title);
        const src = page?.thumbnail?.source;
        if (page && !page.missing && /football/i.test(page.description ?? "") && src && isWikimedia(src)) {
          found.set(name, src);
        }
      }
    }
  }
  return found;
}

function isWikimedia(src: string) {
  try {
    const u = new URL(src);
    return u.protocol === "https:" && (u.hostname === "wikimedia.org" || u.hostname.endsWith(".wikimedia.org"));
  } catch {
    return false;
  }
}

// Thrown errors are not cached, so a failed fetch never sticks for a week.
const cachedPlayers = unstable_cache(loadAllPlayers, ["pl-players-fd-v3", String(LEAGUE_ID)], {
  revalidate: WEEK,
  tags: ["players"],
});

let lastFailure = 0;
export async function getPlayers(): Promise<PlayerRecord[]> {
  if (Date.now() - lastFailure < FAILURE_COOLDOWN_MS) {
    throw new Error("Upstream failed recently; waiting before retrying");
  }
  try {
    return await cachedPlayers();
  } catch (err) {
    lastFailure = Date.now();
    throw err;
  }
}
