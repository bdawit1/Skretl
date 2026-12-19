import "server-only";
import { unstable_cache } from "next/cache";
import type { Player, Position } from "./player-types";

// The upstream URL and key live only on the server; the browser talks to /api/players.
const API_BASE = "https://v3.football.api-sports.io";
const LEAGUE = 39; // Premier League
const SEASON = Number(process.env.PL_SEASON ?? 2025);
const BATCH = 4;
const WEEK = 60 * 60 * 24 * 7;

const CLUB_NAMES: Record<string, string> = {
  "Manchester City": "Man City", "Manchester United": "Man United",
  "Tottenham Hotspur": "Spurs", "Nottingham Forest": "Nott'm Forest",
  "Wolverhampton Wanderers": "Wolves", "West Ham United": "West Ham",
  "Newcastle United": "Newcastle", "Leicester City": "Leicester",
  "Ipswich Town": "Ipswich", "Brighton & Hove Albion": "Brighton",
  "Brighton and Hove Albion": "Brighton", "AFC Bournemouth": "Bournemouth",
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
  Rwanda: 2, Comoros: 2, "Equatorial Guinea": 2,
  USA: 3, Canada: 3, Jamaica: 3, Mexico: 3, "Trinidad and Tobago": 3, "Costa Rica": 3,
  Honduras: 3, Guatemala: 3, Cuba: 3, Haiti: 3, Curacao: 3, "Dominican Republic": 3,
  "El Salvador": 3, Panama: 3,
  Japan: 4, "South Korea": 4, "Saudi Arabia": 4, Iran: 4, Australia: 4, China: 4, Iraq: 4,
  Jordan: 4, Turkey: 4, Qatar: 4, UAE: 4, Uzbekistan: 4, "New Zealand": 4, Indonesia: 4,
  Thailand: 4, Vietnam: 4, Oman: 4, Lebanon: 4, Israel: 4, Syria: 4, India: 4,
};

const POSITIONS: Record<string, Position> = {
  Goalkeeper: "GK", Defender: "DEF", Midfielder: "MID", Attacker: "FWD",
};

type ApiPlayerRow = {
  player?: { name?: string; nationality?: string; age?: number; height?: string | null };
  statistics?: { team?: { name?: string }; games?: { position?: string; number?: number | null } }[];
};
type ApiPage = {
  errors?: unknown;
  paging?: { current: number; total: number };
  response?: ApiPlayerRow[];
};

async function fetchPage(key: string, page: number, attempt = 0): Promise<ApiPage> {
  const url = `${API_BASE}/players?league=${LEAGUE}&season=${SEASON}&page=${page}`;
  const res = await fetch(url, { headers: { "x-apisports-key": key }, cache: "no-store" });
  if (!res.ok) throw new Error(`API-Football HTTP ${res.status} on page ${page}`);
  const data = (await res.json()) as ApiPage;
  const errors = data.errors;
  if (errors && typeof errors === "object" && !Array.isArray(errors) && Object.keys(errors).length) {
    // The free plan rate-limits per minute; wait and retry a couple of times.
    if ("rateLimit" in errors && attempt < 2) {
      await new Promise((r) => setTimeout(r, 7000));
      return fetchPage(key, page, attempt + 1);
    }
    throw new Error(`API-Football error on page ${page}: ${JSON.stringify(errors)}`);
  }
  return data;
}

function toPlayer({ player: p, statistics: s }: ApiPlayerRow): Player | null {
  const st = s?.[0];
  const pos = st?.games?.position ? POSITIONS[st.games.position] : undefined;
  if (!p?.name || !p.nationality || !pos) return null;
  const club = CLUB_NAMES[st?.team?.name ?? ""] ?? st?.team?.name ?? "Unknown";
  return {
    n: p.name,
    c: club,
    nat: p.nationality,
    pos,
    age: p.age || 25,
    hgt: (p.height && parseInt(p.height, 10)) || 180,
    sh: st?.games?.number || 0,
    reg: REGION_NAMES[NATION_REGION[p.nationality] ?? 5],
    cReg: CLUB_REGIONS[club] ?? "Unknown",
  };
}

async function loadAllPlayers(): Promise<Player[]> {
  const key = process.env.APISPORTS_KEY;
  if (!key) throw new Error("APISPORTS_KEY is not set");

  const first = await fetchPage(key, 1);
  const total = first.paging?.total ?? 1;
  const rows = [...(first.response ?? [])];
  for (let pg = 2; pg <= total; pg += BATCH) {
    const pages = Array.from({ length: Math.min(BATCH, total - pg + 1) }, (_, i) => pg + i);
    const results = await Promise.all(pages.map((p) => fetchPage(key, p)));
    for (const r of results) rows.push(...(r.response ?? []));
  }

  const seen = new Set<string>();
  const players = rows
    .map(toPlayer)
    .filter((p): p is Player => p !== null && !seen.has(p.n) && !!seen.add(p.n));
  if (players.length < 20) {
    throw new Error(`Only ${players.length} usable players for season ${SEASON}; check the API plan covers it`);
  }
  return players;
}

// Thrown errors are not cached, so a bad key or rate limit never sticks for a week.
export const getPlayers = unstable_cache(loadAllPlayers, ["pl-players", String(SEASON)], {
  revalidate: WEEK,
  tags: ["players"],
});
