"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MIN_APPS, type Player } from "@/lib/player-types";

const MAX = 8;
const EPOCH = new Date("2025-01-01").getTime();
const COLS = ["Club", "Country", "Pos", "Age", "Hgt", "Apps", "Wld Reg", "Club Reg"];
const EMOJI = { green: "🟩", yellow: "🟦", gray: "⬜" } as const;

type Score = keyof typeof EMOJI;
type Cell = { v: string; s: Score; ar: "↑" | "↓" | null };
type Guess = { n: string; result: Cell[] };
type Status = "playing" | "won" | "lost";
type Tab = "play" | "help" | "stats";
type Stats = { played: number; wins: number; streak: number; maxStreak: number; lastWin: number; dist: number[] };

const TABS: { id: Tab; label: string }[] = [
  { id: "play", label: "Play" },
  { id: "help", label: "How to Play" },
  { id: "stats", label: "Stats" },
];

// ─── storage (wrapped: private mode or blocked storage must not break the game) ───
const ls = {
  get(k: string) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k: string, v: string) { try { localStorage.setItem(k, v); } catch {} },
};
const emptyStats = (): Stats => ({ played: 0, wins: 0, streak: 0, maxStreak: 0, lastWin: -1, dist: Array(MAX).fill(0) });
function loadStats(): Stats {
  try {
    const s = JSON.parse(ls.get("skr_stats") || "null");
    if (s && Array.isArray(s.dist)) return { ...emptyStats(), ...s };
  } catch {}
  // Carry over the streak saved by the original standalone version.
  const old = parseInt(ls.get("skr_sk") || "", 10);
  return old > 0 ? { ...emptyStats(), streak: old, maxStreak: old } : emptyStats();
}

// ─── puzzle selection ───
const dayNumber = () => Math.floor((Date.now() - EPOCH) / 864e5);
function pickPlayer(players: Player[], day: number) {
  let h = day * 1234567 + 98765;
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  h ^= h >>> 16;
  // Answers are regulars with a photo, so the target is someone people have heard of and the
  // hint can show their face. Anyone can still be guessed.
  const withPhoto = players.filter((p) => p.apps >= MIN_APPS && p.photo);
  const regulars = players.filter((p) => p.apps >= MIN_APPS);
  const pool = withPhoto.length >= 20 ? withPhoto : regulars.length >= 20 ? regulars : players;
  return pool[Math.abs(h) % pool.length];
}

// ─── comparison ───
const ORDER = ["GK", "DEF", "MID", "FWD"];
function numCell(g: number, t: number, tol: number, v: string, unknownIsZero = false): Cell {
  if (unknownIsZero && (g === 0 || t === 0)) return { v, s: "gray", ar: null };
  if (g === t) return { v, s: "green", ar: null };
  return { v, s: Math.abs(g - t) <= tol ? "yellow" : "gray", ar: g < t ? "↑" : "↓" };
}
const eq = (g: string, t: string): Cell => ({ v: g, s: g === t ? "green" : "gray", ar: null });
function compare(g: Player, t: Player): Cell[] {
  const posDiff = Math.abs(ORDER.indexOf(g.pos) - ORDER.indexOf(t.pos));
  return [
    eq(g.c, t.c),
    eq(g.nat, t.nat),
    { v: g.pos, s: posDiff === 0 ? "green" : posDiff === 1 ? "yellow" : "gray", ar: null },
    numCell(g.age, t.age, 2, String(g.age)),
    numCell(g.hgt, t.hgt, 3, `${g.hgt}cm`),
    numCell(g.apps, t.apps, 3, String(g.apps)),
    eq(g.reg, t.reg),
    eq(g.cReg, t.cReg),
  ];
}
const normalize = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export default function Game() {
  const [players, setPlayers] = useState<Player[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [tab, setTab] = useState<Tab>("play");
  const [day, setDay] = useState(0);
  const [guesses, setGuesses] = useState<Guess[]>([]);
  const [status, setStatus] = useState<Status>("playing");
  const [revealed, setRevealed] = useState(false); // hint text: position and club
  const [silhouette, setSilhouette] = useState(false); // greyed, blurred photo
  const [stats, setStats] = useState<Stats>(emptyStats);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [copied, setCopied] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const fetchPlayers = useCallback(async () => {
    setLoadError(false);
    setPlayers(null);
    try {
      const res = await fetch("/api/players");
      if (!res.ok) throw new Error();
      const data = (await res.json()) as { players: Player[] };
      setPlayers(data.players);
    } catch {
      setLoadError(true);
    }
  }, []);

  // Restore today's board and stats, then load players. localStorage only exists in the
  // browser, so this has to run after hydration or server and client markup would differ.
  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    const d = dayNumber();
    setDay(d);
    try {
      const saved = JSON.parse(ls.get(`skr_gs_${d}`) || "{}");
      if (Array.isArray(saved.g)) setGuesses(saved.g);
      if (saved.st) setStatus(saved.st);
      if (saved.sr) setRevealed(true);
      if (saved.ss) setSilhouette(true);
    } catch {}
    setStats(loadStats());
    fetchPlayers();
  }, [fetchPlayers]);
  /* eslint-enable react-hooks/set-state-in-effect */

  const target = useMemo(() => (players?.length ? pickPlayer(players, day) : null), [players, day]);
  const guessed = useMemo(() => new Set(guesses.map((g) => g.n)), [guesses]);
  const suggestions = useMemo(() => {
    const q = normalize(query.trim());
    if (!q || !players) return [];
    return players.filter((p) => !guessed.has(p.n) && normalize(p.n).includes(q)).slice(0, 10);
  }, [query, players, guessed]);

  const persist = (g: Guess[], st: Status, sr: boolean, ss: boolean) =>
    ls.set(`skr_gs_${day}`, JSON.stringify({ g, st, sr, ss }));

  function finish(won: boolean, count: number) {
    const next = { ...stats, dist: [...stats.dist], played: stats.played + 1 };
    if (won) {
      next.wins += 1;
      next.streak = stats.lastWin === day - 1 ? stats.streak + 1 : 1;
      next.maxStreak = Math.max(next.maxStreak, next.streak);
      next.lastWin = day;
      next.dist[count - 1] += 1;
    } else {
      next.streak = 0;
    }
    setStats(next);
    ls.set("skr_stats", JSON.stringify(next));
    setTimeout(() => dialogRef.current?.showModal(), 800);
  }

  function makeGuess(p: Player) {
    if (!target || status !== "playing" || guessed.has(p.n)) return;
    const result = compare(p, target);
    const next = [...guesses, { n: p.n, result }];
    const won = result.every((c) => c.s === "green");
    const st: Status = won ? "won" : next.length >= MAX ? "lost" : "playing";
    setGuesses(next);
    setStatus(st);
    setQuery("");
    setActive(0);
    persist(next, st, revealed, silhouette);
    if (st !== "playing") finish(won, next.length);
  }

  function reveal() {
    setRevealed(true);
    persist(guesses, status, true, silhouette);
  }

  function revealSilhouette() {
    setSilhouette(true);
    persist(guesses, status, revealed, true);
  }

  // Reopen the result when coming back to a finished puzzle.
  useEffect(() => {
    if (target && status !== "playing") {
      const t = setTimeout(() => dialogRef.current?.showModal(), 500);
      return () => clearTimeout(t);
    }
    // Only on first load of a finished board, not on every status change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target]);

  const shareText = useMemo(() => {
    const cnt = status === "won" ? guesses.length : "X";
    const rows = guesses.map((g) => g.result.map((c) => EMOJI[c.s]).join("")).join("\n");
    return `⚽ Skrtel #${day}\n${cnt}/${MAX}\n\n${rows}\n\n#Skrtel #PremierLeague`;
  }, [guesses, status, day]);

  async function share() {
    try {
      await navigator.clipboard.writeText(shareText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {
      window.prompt("Copy your result:", shareText);
    }
  }

  function onTabKey(e: React.KeyboardEvent, i: number) {
    const dir = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!dir) return;
    e.preventDefault();
    const n = (i + dir + TABS.length) % TABS.length;
    setTab(TABS[n].id);
    tabRefs.current[n]?.focus();
  }

  function onSearchKey(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(a + 1, suggestions.length - 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
    else if (e.key === "Enter" && suggestions.length) { e.preventDefault(); makeGuess(suggestions[active] ?? suggestions[0]); }
    else if (e.key === "Escape") setQuery("");
  }

  const winPct = stats.played ? Math.round((stats.wins / stats.played) * 100) : 0;
  const maxDist = Math.max(1, ...stats.dist);
  const listOpen = suggestions.length > 0 && status === "playing";

  return (
    <>
      <header className="site-header">
        <div className="utility-bar">
          <span>Fan-made daily game</span>
          <span className="utility-note">Not affiliated with the Premier League</span>
        </div>
        <nav className="main-nav" aria-label="Main">
          <Link className="logo" href="/" aria-label="Skrtel home">
            <span className="logo-mark" aria-hidden="true">S</span>
            <span className="logo-word">Skrtel</span>
          </Link>
          <div className="tabs" role="tablist" aria-label="Sections">
            {TABS.map((t, i) => (
              <button
                key={t.id}
                ref={(el) => { tabRefs.current[i] = el; }}
                role="tab"
                id={`tab-${t.id}`}
                aria-selected={tab === t.id}
                aria-controls={`panel-${t.id}`}
                tabIndex={tab === t.id ? 0 : -1}
                className="tab"
                onClick={() => setTab(t.id)}
                onKeyDown={(e) => onTabKey(e, i)}
              >
                {t.label}
              </button>
            ))}
          </div>
        </nav>
      </header>

      <main className="page">
        {/* PLAY */}
        <section role="tabpanel" id="panel-play" aria-labelledby="tab-play" hidden={tab !== "play"}>
          <div className="page-head">
            <h1>Guess the Premier League player</h1>
            <p className="meta">
              Puzzle <b>#{day || "–"}</b> · Streak <b>{stats.streak}</b> · {MAX} chances, new player daily
            </p>
          </div>

          {loadError ? (
            <div className="panel state" role="alert">
              <h2>Couldn&apos;t load today&apos;s players</h2>
              <p>Check your connection and try again.</p>
              <button className="btn btn-primary" onClick={fetchPlayers}>Try again</button>
            </div>
          ) : !players ? (
            <div className="panel state" aria-live="polite">
              <div className="spinner" aria-hidden="true" />
              <h2>Loading Premier League players</h2>
              <p>The first load of the day can take a few seconds.</p>
            </div>
          ) : (
            <>
              <div className="search">
                <label htmlFor="srch" className="sr-only">Guess a player</label>
                <input
                  id="srch"
                  className="input"
                  autoComplete="off"
                  role="combobox"
                  aria-expanded={listOpen}
                  aria-controls="suggestions"
                  aria-activedescendant={listOpen ? `opt-${active}` : undefined}
                  disabled={status !== "playing"}
                  value={query}
                  onChange={(e) => { setQuery(e.target.value); setActive(0); }}
                  onKeyDown={onSearchKey}
                  placeholder={
                    status === "won" ? "Correct! Come back tomorrow"
                      : status === "lost" ? "Game over. Try again tomorrow"
                      : "Type a player name (e.g. Haaland, Salah, Palmer)"
                  }
                />
                {listOpen && (
                  <ul id="suggestions" role="listbox" className="dropdown">
                    {suggestions.map((p, i) => (
                      <li
                        key={p.n}
                        id={`opt-${i}`}
                        role="option"
                        aria-selected={i === active}
                        className="option"
                        onMouseDown={(e) => { e.preventDefault(); makeGuess(p); }}
                        onMouseEnter={() => setActive(i)}
                      >
                        <span className="option-name">{p.n}</span>
                        <span className="option-club">{p.c} · {p.cReg}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="board" role="table" aria-label="Your guesses">
                <div className="row head" role="row">
                  <div role="columnheader" className="col-name">Player</div>
                  {COLS.map((c) => <div key={c} role="columnheader">{c}</div>)}
                </div>
                {Array.from({ length: MAX }, (_, i) => {
                  const g = guesses[i];
                  return (
                    <div className="row" role="row" key={i}>
                      <div role="cell" className="col-name" title={g?.n}>
                        {g ? g.n : i === 0 && status === "playing" ? <span className="hint-arrow">Type above</span> : ""}
                      </div>
                      {g
                        ? g.result.map((c, ci) => (
                            <div
                              key={ci}
                              role="cell"
                              className={`cell cell-${c.s}`}
                              style={{ animationDelay: `${ci * 55}ms` }}
                              aria-label={`${COLS[ci]} ${c.v}, ${c.s === "green" ? "exact" : c.s === "yellow" ? "close" : "no match"}${c.ar ? c.ar === "↑" ? ", answer is higher" : ", answer is lower" : ""}`}
                            >
                              <span className="cell-v">{c.v}</span>
                              {c.ar && <span className="cell-ar" aria-hidden="true">{c.ar}</span>}
                            </div>
                          ))
                        : COLS.map((c) => <div key={c} role="cell" className="cell cell-empty" />)}
                    </div>
                  );
                })}
              </div>

              {status === "playing" && (
                <p className="remaining">Guesses remaining: <b>{MAX - guesses.length}</b></p>
              )}

              {/* Nothing is shown until asked for. The silhouette is a grey, blurred photo;
                  the hint adds position and club and brings the photo back to colour. */}
              <div className="panel hint">
                {target && (status !== "playing" || revealed || silhouette) ? (
                  <PlayerPhoto
                    key={target.id}
                    id={target.id}
                    blur={status !== "playing" ? "none" : revealed ? "light" : "heavy"}
                  />
                ) : (
                  <div className="sil-box sil-hidden" aria-hidden="true">?</div>
                )}
                <p className="hint-text" aria-live="polite">
                  {target && (revealed || status !== "playing")
                    ? <>Hint: <b>{target.pos}</b> at <b>{target.c}</b> ({target.cReg})</>
                    : silhouette
                      ? "That's their silhouette. Still stuck? Reveal the hint."
                      : "Stuck? Reveal their silhouette or a hint."}
                </p>
                {status === "playing" && (!revealed || !silhouette) && (
                  <div className="hint-actions">
                    {!silhouette && !revealed && (
                      <button className="btn btn-outline" onClick={revealSilhouette}>Reveal silhouette</button>
                    )}
                    {!revealed && <button className="btn btn-primary" onClick={reveal}>Reveal hint</button>}
                  </div>
                )}
              </div>
            </>
          )}
        </section>

        {/* HOW TO PLAY */}
        <section role="tabpanel" id="panel-help" aria-labelledby="tab-help" hidden={tab !== "help"}>
          <div className="page-head">
            <h1>How to play</h1>
            <p className="meta">Find the mystery Premier League player in {MAX} guesses.</p>
          </div>
          <div className="panel prose">
            <p>Each guess is compared with the mystery player across eight attributes. The colours tell you how close you are.</p>
            <ul className="legend">
              <li><span className="swatch cell-green" aria-hidden="true" /> Exact match for that attribute</li>
              <li><span className="swatch cell-yellow" aria-hidden="true" /> Close: age within 2 years, height within 3cm, league appearances this season within 3, or an adjacent position (GK, DEF, MID, FWD)</li>
              <li><span className="swatch cell-gray" aria-hidden="true" /> No match</li>
            </ul>
            <p><b>Wld Reg</b> is the world region of the player&apos;s nationality (W. Europe, S. America, Africa and so on).</p>
            <p><b>Club Reg</b> is where in England the club is based (London, Northwest, Midlands and so on).</p>
            <p>↑ and ↓ show whether the real value is higher or lower than your guess. Press Enter to pick the highlighted suggestion.</p>
            <button className="btn btn-primary" onClick={() => setTab("play")}>Start playing</button>
          </div>
        </section>

        {/* STATS */}
        <section role="tabpanel" id="panel-stats" aria-labelledby="tab-stats" hidden={tab !== "stats"}>
          <div className="page-head">
            <h1>Your stats</h1>
            <p className="meta">Saved on this device.</p>
          </div>
          {stats.played === 0 ? (
            <div className="panel state">
              <h2>No games yet</h2>
              <p>Finish today&apos;s puzzle to start your record.</p>
              <button className="btn btn-primary" onClick={() => setTab("play")}>Play today&apos;s puzzle</button>
            </div>
          ) : (
            <div className="panel">
              <dl className="stat-row">
                <div><dt>Played</dt><dd>{stats.played}</dd></div>
                <div><dt>Win %</dt><dd>{winPct}</dd></div>
                <div><dt>Current streak</dt><dd>{stats.streak}</dd></div>
                <div><dt>Best streak</dt><dd>{stats.maxStreak}</dd></div>
              </dl>
              <h2 className="dist-title">Guess distribution</h2>
              <ol className="dist">
                {stats.dist.map((n, i) => (
                  <li key={i}>
                    <span className="dist-label">{i + 1}</span>
                    <span className="dist-bar" style={{ width: `${Math.max(8, (n / maxDist) * 100)}%` }}>{n}</span>
                  </li>
                ))}
              </ol>
            </div>
          )}
        </section>
      </main>

      <footer className="site-footer">
        Skrtel is an unofficial fan game. Player data is refreshed weekly.
      </footer>

      <dialog ref={dialogRef} className="result" aria-labelledby="result-title">
        <h2 id="result-title">{status === "won" ? "Brilliant!" : "Better luck tomorrow"}</h2>
        {target && <PlayerPhoto key={`result-${target.id}`} id={target.id} blur="none" large />}
        {target && (
          <p className="result-player">
            The player was <b>{target.n}</b>
            <span>{target.c} · {target.cReg}</span>
          </p>
        )}
        <p className="result-streak">
          {status === "won" ? <>Streak: <b>{stats.streak}</b></> : "Streak reset"}
        </p>
        <div className="emoji-grid" aria-label="Your result grid">
          {guesses.map((g, i) => <div key={i}>{g.result.map((c) => EMOJI[c.s]).join("")}</div>)}
        </div>
        <button className="btn btn-primary btn-block" onClick={share}>{copied ? "Copied" : "Copy result"}</button>
        <button className="btn btn-outline btn-block" onClick={() => dialogRef.current?.close()}>Close</button>
      </dialog>
    </>
  );
}

// The mystery player's photo: grey and heavily blurred as a silhouette, in colour and
// lightly blurred after the hint, sharp once the game ends. Falls back to a figure when no photo exists.
function PlayerPhoto({ id, blur, large = false }: { id: number; blur: "heavy" | "light" | "none"; large?: boolean }) {
  const [failed, setFailed] = useState(false);
  return (
    <div className={`sil-box${large ? " sil-box-lg" : ""}`}>
      {failed ? (
        <svg className={`sil blur-${blur}`} width="48" height="76" viewBox="0 0 48 76" aria-hidden="true">
          <circle cx="24" cy="8" r="8" />
          <rect x="21" y="14.5" width="6" height="6" rx="2" />
          <path d="M11 25 Q24 32 37 25 L39 53 Q30 58 24 59 Q18 58 9 53 Z" />
          <line x1="11" y1="28" x2="2" y2="46" strokeWidth="6" strokeLinecap="round" />
          <line x1="37" y1="28" x2="46" y2="40" strokeWidth="6" strokeLinecap="round" />
          <line x1="17" y1="57" x2="13" y2="76" strokeWidth="7" strokeLinecap="round" />
          <line x1="31" y1="57" x2="37" y2="76" strokeWidth="7" strokeLinecap="round" />
        </svg>
      ) : (
        // Plain <img>: the photo is already a small, cached file from our own route.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          className={`photo blur-${blur}`}
          src={`/api/photo/${id}`}
          alt={blur === "none" ? "Photo of the mystery player" : "Blurred photo of the mystery player"}
          onError={() => setFailed(true)}
        />
      )}
    </div>
  );
}
