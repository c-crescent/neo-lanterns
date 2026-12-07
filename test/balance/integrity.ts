import { endDay, generateGame, planGang, step, validate, RULES, type GameState, type Planner } from "../../src/core";

/** `npm run integrity`: plays bot-only games, replays every bot plan through the player validator and checks the state invariants daily. Held assets may have no garrison (the start and bribes leave them bare). */
const problems: Record<string, number> = {};
const examples: Record<string, string> = {};
const note = (k: string, ex: string) => {
  problems[k] = (problems[k] ?? 0) + 1;
  examples[k] ??= ex;
};

// Replays each bot plan through the same validator a player faces.
const checking: Planner = (s, g, ctx, rng) => {
  const plan = planGang(s, g, ctx, rng);
  let st: GameState = { ...s, player: g.id, status: { kind: "playing" }, queue: [] };
  for (const a of plan) {
    const err = validate(st, { type: "queue", action: a });
    if (err) {
      note(`invalid ${a.kind}`, `day ${s.day} ${g.id}: ${err} ${JSON.stringify(a)}`);
      continue;
    }
    st = step(st, { type: "queue", action: a });
  }
  const me = st.gangs[g.id]!;
  if (me.credits < 0) note("plan overspends credits", `day ${s.day} ${g.id} credits ${me.credits}`);
  if (me.free < 0) note("plan overspends members", `day ${s.day} ${g.id} free ${me.free}`);
  return plan;
};

const audit = (s: GameState, where: string) => {
  const live = Object.values(s.gangs).filter((g) => g.alive);
  for (const g of Object.values(s.gangs)) {
    for (const [k, v] of Object.entries({
      credits: g.credits,
      free: g.free,
      carry: g.carry,
      pendingHire: g.pendingHire,
    }))
      if (!Number.isFinite(v) || v < 0) note(`gang ${k} invalid`, `${where} ${g.id} ${k}=${v}`);
    if (!g.alive && (g.free || g.pendingHire)) note("dead gang keeps members", `${where} ${g.id}`);
  }
  for (const a of Object.values(s.assets)) {
    if (a.garrison < 0 || !Number.isInteger(a.garrison)) note("garrison invalid", `${where} ${a.id} ${a.garrison}`);
    if (a.holder === null && a.garrison !== 0) note("street asset has garrison", `${where} ${a.id}`);
    if (a.holder !== null && (!s.gangs[a.holder] || !s.gangs[a.holder]!.alive))
      note("asset held by dead/unknown gang", `${where} ${a.id}`);
  }
  for (const g of Object.values(s.gangs)) {
    const rows = s.heat[g.id];
    if (!g.alive) {
      if (rows || s.shpd.tiers[g.id]) note("dead gang keeps heat", `${where} ${g.id}`);
      continue;
    }
    let sum = 0;
    for (const [d, h] of Object.entries(rows ?? {})) {
      if (!s.world.districts[d] || !Number.isFinite(h) || h <= 0) note("heat invalid", `${where} ${g.id} ${d}=${h}`);
      sum += h;
    }
    if (sum > RULES.heat.max + 0.01) note("heat over the cap", `${where} ${g.id} ${sum}`);
  }
  if (s.shpd.warrants.some((w) => !s.gangs[w.gang]?.alive)) note("warrant for a dead gang", where);
  for (const l of s.shpd.lockdowns) {
    if (!s.world.districts[l.district]) note("lockdown on a missing district", `${where} ${l.district}`);
    if (!s.gangs[l.gang]?.alive) note("lockdown on a dead gang", `${where} ${l.gang}`);
    if (l.until < s.day) note("expired lockdown kept", `${where} ${l.gang}`);
  }
  for (const g of Object.keys(s.gangs))
    if (s.shpd.lockdowns.filter((l) => l.gang === g).length > 1) note("two lockdowns on one gang", `${where} ${g}`);
  for (const w of s.shpd.warrants) {
    const asset = s.assets[w.asset];
    if (!asset || asset.kind !== "building" || asset.holder !== w.gang) note("warrant not on a held building", `${where} ${w.id}`);
    if (!(w.strength > 0)) note("warrant strength invalid", `${where} ${w.id}`);
  }
  const perAsset: Record<string, number> = {};
  for (const b of Object.values(s.warbots)) {
    const a = b.asset ? s.assets[b.asset] : undefined;
    if (!a) note("bot not on an asset", `${where} ${b.id}`);
    else {
      if (a.holder !== b.owner) note("bot on an asset its owner does not hold", `${where} ${b.id}`);
      if (a.garrison < 1) note("bot on a garrison with no ganger", `${where} ${b.id}`);
      perAsset[a.id] = (perAsset[a.id] ?? 0) + 1;
    }
    if (!s.gangs[b.owner]!.alive) note("bot of a dead gang", `${where} ${b.id}`);
    if (b.modules.length > RULES.botSlots) note("bot has too many modules", `${where} ${b.id}`);
  }
  for (const g of Object.values(s.gangs))
    for (const id of Object.keys(g.licenses))
      if (!g.alive && id) note("dead gang keeps a licence", `${where} ${g.id}`);
  for (const l of s.loans) {
    if (!s.gangs[l.lender]!.alive || !s.gangs[l.borrower]!.alive) note("loan with dead gang", `${where} ${l.id}`);
  }
  for (const c of s.ceoLoans) if (!s.gangs[c.borrower]!.alive) note("ceo loan for dead gang", `${where} ${c.asset}`);
  for (const t of s.truces) if (!s.gangs[t.a]!.alive || !s.gangs[t.b]!.alive) note("truce with dead gang", `${where}`);
  for (const m of Object.values(s.mercs))
    if (m.employer && !s.gangs[m.employer]!.alive) note("merc employed by dead gang", where);
  for (const r of Object.values(s.relations))
    for (const v of Object.values(r)) if (v < 0 || v > RULES.relationMax) note("regard out of range", where);
  if (live.length === 0) note("no gang alive", where);
  // control must agree with points: a holder has >= controlHold of the district
  for (const [d, g] of Object.entries(s.control))
    if (g) {
      const pts = Object.values(s.assets)
        .filter((a) => a.district === d && a.holder === g)
        .reduce((n, a) => n + a.points, 0);
      if (pts < RULES.controlHold) note("control without points", `${where} ${d} ${g} ${pts}`);
    }
};

let games = 0;
for (let i = 0; i < 6; i++) {
  let s: GameState = { ...generateGame(`int-${i}`), status: { kind: "playing" } };
  const total0 = JSON.stringify(s);
  while (s.status.kind === "playing") {
    const prev = JSON.stringify(s);
    s = endDay(s, checking);
    if (JSON.stringify(JSON.parse(JSON.stringify(s))) !== JSON.stringify(s))
      note("state not plain JSON", `day ${s.day}`);
    audit(s, `seed ${i} day ${s.day}`);
    if (JSON.stringify(s) === prev) note("day changed nothing", `seed ${i}`);
  }
  if (
    JSON.stringify(generateGame(`int-${i}`)) !== JSON.stringify({ ...JSON.parse(total0), status: { kind: "picking" } })
  )
    note("generate not repeatable", `seed ${i}`);
  games++;
}
console.log(games, "games");
console.log(problems);
console.log(examples);
