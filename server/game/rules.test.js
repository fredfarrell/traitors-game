import { test } from "node:test";
import assert from "node:assert/strict";
import * as R from "./rules.js";

// Most tests play an eight-seat table (the original default); the defaults
// themselves are checked in their own test below.
const IDS = ["a", "b", "c", "d", "e", "f", "g", "h"];
const fresh = (seed = 7, config = {}) => R.newGame(IDS, { players: 8, ...config }, R.seededRng(seed));
const allVotes = (s, val) => Object.fromEntries(R.alive(s).map((p) => [p.id, typeof val === "function" ? val(p) : val]));

test("new game has the right roles and starts on day 1 morning", () => {
  const s = fresh();
  assert.equal(s.players.length, 8);
  assert.equal(R.traitorsOf(s).length, 3);
  assert.equal(s.phase, "morning");
  assert.equal(s.day, 1);
});

test("team size follows the table and shrinks with banishments", () => {
  const s = fresh();
  assert.equal(R.teamSize(s), 3);
  s.players[1].alive = false; s.players[2].alive = false;
  assert.equal(R.teamSize(s), 3); // three while four or more remain
  for (const i of [3, 4, 5]) s.players[i].alive = false;
  assert.equal(R.teamSize(s), 2); // two at three guests: three would be everyone
});

test("an approved mission with one sabotage fails and scores for traitors", () => {
  const s = fresh();
  R.endMorning(s);
  const leader = R.leaderOf(s).id;
  const traitor = R.traitorsOf(s).find((p) => p.id !== leader).id;
  const third = IDS.find((id) => id !== leader && id !== traitor);
  R.propose(s, [leader, traitor, third]);
  R.voteTeam(s, allVotes(s, true));
  assert.equal(s.phase, "mission");
  const cards = { [leader]: "success", [traitor]: "sabotage", [third]: "success" };
  R.playMission(s, cards);
  assert.equal(s.score.traitor, 1);
  assert.equal(s.missions[0].result, "fail");
  assert.equal(s.phase, "roundTable");
});

test("loyal players cannot sabotage", () => {
  const s = fresh();
  R.endMorning(s);
  const leader = R.leaderOf(s).id;
  const loyal = s.players.filter((p) => p.role === "loyal" && p.id !== leader).map((p) => p.id);
  R.propose(s, [leader, loyal[0], loyal[1]]);
  R.voteTeam(s, allVotes(s, true));
  assert.throws(() => R.playMission(s, { [leader]: "success", [loyal[0]]: "sabotage", [loyal[1]]: "success" }));
});

const rejectThrice = (s) => {
  R.endMorning(s);
  for (let i = 0; i < 3; i++) {
    const leader = R.leaderOf(s).id;
    const others = R.alive(s).filter((p) => p.id !== leader).slice(0, 2).map((p) => p.id);
    R.propose(s, [leader, ...others]);
    R.voteTeam(s, allVotes(s, false));
  }
};

test("three rejections in a row hand the traitors the game", () => {
  const s = fresh();
  rejectThrice(s);
  assert.equal(s.winner, "traitor");
  assert.equal(s.phase, "over");
  assert.equal(s.score.traitor, 0);
});

test("with rejectionsWin off, three rejections lose the mission and rotate the leader", () => {
  const s = fresh(7, { rejectionsWin: false });
  rejectThrice(s);
  assert.equal(s.winner, null);
  assert.equal(s.score.traitor, 1);
  assert.equal(s.rejections, 0);
  assert.equal(s.phase, "roundTable");
});

test("the leader's own vote is approve, even when left out or cast against", () => {
  const s = fresh();
  R.endMorning(s);
  const leader = R.leaderOf(s).id;
  const others = R.alive(s).filter((p) => p.id !== leader).slice(0, 2).map((p) => p.id);
  R.propose(s, [leader, ...others]);
  // 4 of the other 7 reject: with the leader's forced aye it is 4-4, rejected.
  const votes = allVotes(s, (p) => others.includes(p.id) || p.id === IDS[7]);
  delete votes[leader];
  R.voteTeam(s, votes);
  assert.equal(s.rejections, 1);
  const next = R.leaderOf(s).id;
  R.propose(s, [next, ...R.alive(s).filter((p) => p.id !== next).slice(0, 2).map((p) => p.id)]);
  // The leader votes against their own team and two others join; the
  // leader's vote still counts for, so it is 6-2, approved.
  const against = R.alive(s).filter((p) => p.id !== next).slice(0, 2).map((p) => p.id);
  R.voteTeam(s, allVotes(s, (p) => p.id !== next && !against.includes(p.id)));
  assert.equal(s.phase, "mission");
  assert.equal(s.missions[1].votes[next], true);
});

test("with leaderApproves off, every living player must vote", () => {
  const s = fresh(7, { leaderApproves: false });
  R.endMorning(s);
  const leader = R.leaderOf(s).id;
  R.propose(s, [leader, ...R.alive(s).filter((p) => p.id !== leader).slice(0, 2).map((p) => p.id)]);
  const votes = allVotes(s, true);
  delete votes[leader];
  assert.throws(() => R.voteTeam(s, votes));
});

test("banishment by plurality; a tie goes to a revote without the accused", () => {
  const s = fresh();
  s.phase = "banishVote";
  R.banish(s, allVotes(s, (p) => (p.id === "a" ? "b" : "a")));
  assert.equal(R.player(s, "a").alive, false);
  assert.equal(s.banished[0].role, R.player(s, "a").role);
  s.phase = "banishVote";
  // 7 left: b,c,d,e,f,g,h. Three on c, three on d, one on b => tie c/d.
  R.banish(s, { b: "c", c: "d", d: "c", e: "d", f: "c", g: "d", h: "b" });
  assert.equal(s.phase, "revote");
  assert.deepEqual(s.revote.candidates, ["c", "d"]);
  assert.equal(R.alive(s).length, 7);
  // c and d do not vote; the other five pick between them.
  assert.throws(() => R.revote(s, { b: "c", c: "d", d: "c", e: "d", f: "c", g: "d", h: "b" }));
  R.revote(s, { b: "d", e: "d", f: "c", g: "d", h: "c" });
  assert.equal(R.player(s, "d").alive, false);
  assert.equal(s.banished[1].id, "d");
  assert.equal(s.banished[1].revote.drawnByLot, false);
  assert.equal(s.phase, "night");
});

test("a tied revote is settled by lot among the candidates", () => {
  const s = fresh();
  s.phase = "banishVote";
  R.banish(s, { a: "b", b: "a", c: "a", d: "b", e: "c", f: "c", g: "d", h: "d" }, () => 0);
  assert.equal(s.phase, "revote");
  assert.deepEqual(s.revote.candidates, ["a", "b", "c", "d"]);
  R.revote(s, { e: "a", f: "b", g: "c", h: "d" }, () => 0.99);
  assert.equal(s.banished[0].id, "d");
  assert.equal(s.banished[0].revote.drawnByLot, true);
  assert.equal(R.alive(s).length, 7);
});

test("game ends when a side reaches three missions", () => {
  const s = fresh();
  s.phase = "banishVote";
  s.score.loyal = 2;
  s.phase = "morning";
  R.endMorning(s);
  const leader = R.leaderOf(s).id;
  const others = R.alive(s).filter((p) => p.id !== leader).slice(0, 2).map((p) => p.id);
  R.propose(s, [leader, ...others]);
  R.voteTeam(s, allVotes(s, true));
  R.playMission(s, Object.fromEntries([leader, ...others].map((id) => [id, "success"])));
  assert.equal(s.winner, "loyal");
  assert.equal(s.phase, "over");
});

test("banishing the last traitor ends the game as a loyal win, unless switched off", () => {
  for (const traitorsGoneWin of [true, false]) {
    const s = fresh(7, { traitorsGoneWin });
    const [last, ...rest] = R.traitorsOf(s);
    for (const t of rest) t.alive = false; // one traitor left
    s.phase = "banishVote";
    const votes = {};
    for (const p of R.alive(s)) votes[p.id] = p.id === last.id ? R.alive(s).find((q) => q.id !== last.id).id : last.id;
    R.banish(s, votes);
    assert.equal(last.alive, false);
    if (traitorsGoneWin) { assert.equal(s.winner, "loyal"); assert.equal(s.phase, "over"); }
    else { assert.equal(s.winner, null); assert.equal(s.phase, "night"); }
  }
});

test("parityWin: the traitors win once they match the loyal guests left, by banishment or murder; off, play goes on", () => {
  for (const parityWin of [true, false]) {
    // 3 traitors and 4 loyal: banish a loyal guest -> 3 against 3
    const s = fresh(7, { parityWin });
    const loyal = s.players.filter((p) => p.role === "loyal");
    loyal[4].alive = false;
    s.phase = "banishVote";
    const votes = {};
    for (const p of R.alive(s)) votes[p.id] = p.id === loyal[0].id ? loyal[1].id : loyal[0].id;
    R.banish(s, votes);
    assert.equal(loyal[0].alive, false);
    if (parityWin) { assert.equal(s.winner, "traitor"); assert.equal(s.phase, "over"); }
    else { assert.equal(s.winner, null); assert.equal(s.phase, "night"); }
  }
  // by murder: 2 traitors and 3 loyal at night, one murdered -> 2 against 2
  const m = fresh(7, { parityWin: true });
  const [t1] = R.traitorsOf(m);
  t1.alive = false;
  const ml = m.players.filter((p) => p.role === "loyal");
  ml[0].alive = false; ml[2].alive = false;
  m.phase = "night"; m.day = 2;
  R.murder(m, ml[1].id);
  assert.equal(m.winner, "traitor");
  assert.equal(m.phase, "over");
});

test("concede: the other side wins", () => {
  const s = fresh();
  const t = R.traitorsOf(s)[0], l = s.players.find((p) => p.role === "loyal");
  R.concede(s, l.id);
  assert.equal(s.winner, "traitor"); assert.equal(s.phase, "over");
  assert.throws(() => R.concede(s, l.id));
  const u = fresh();
  R.concede(u, R.traitorsOf(u)[0].id);
  assert.equal(u.winner, "loyal");
  void t;
});

test("murder: off by flag, not before the first allowed night, loyal victims only, and never below four guests", () => {
  const off = fresh(7, { murders: false });
  off.day = 2; off.phase = "night";
  assert.deepEqual(R.murderCandidates(off), []);

  const s = fresh(7, { murderFirstNight: 2 });
  s.phase = "night";
  assert.deepEqual(R.murderCandidates(s), []); // night 1, a night too early
  s.day = 2;
  const loyal = s.players.filter((p) => p.role === "loyal").map((p) => p.id);
  const traitor = R.traitorsOf(s)[0].id;
  assert.deepEqual(R.murderCandidates(s), loyal);
  assert.throws(() => R.murder(s, traitor));
  s.leader = R.player(s, loyal[0]).seat;
  R.murder(s, loyal[0]);
  assert.equal(R.player(s, loyal[0]).alive, false);
  assert.notEqual(R.leaderOf(s).id, loyal[0]);
  assert.deepEqual(s.murdered, [{ day: 2, id: loyal[0] }]);
  assert.equal(R.publicView(s).players.find((p) => p.id === loyal[0]).role, "loyal");
  // four left: one more murder would leave three
  for (const id of loyal.slice(1, 4)) R.player(s, id).alive = false;
  assert.equal(R.alive(s).length, 4);
  assert.deepEqual(R.murderCandidates(s), []);
  // no traitors left: nobody to do it
  const t = fresh();
  t.day = 2; t.phase = "night";
  for (const p of R.traitorsOf(t)) p.alive = false;
  assert.deepEqual(R.murderCandidates(t), []);
});

test("defaults: nine guests, a team of three on day one, and room for two murders from the first night", () => {
  const s = R.newGame([...IDS, "i"], {}, R.seededRng(7));
  assert.equal(s.players.length, 9);
  assert.equal(R.traitorsOf(s).length, 3);
  assert.equal(R.teamSize(s), 3);
  s.phase = "night";
  const loyal = s.players.filter((p) => p.role === "loyal").map((p) => p.id);
  assert.deepEqual(R.murderCandidates(s), loyal); // night 1, after the first mission
  s.day = 3;
  const traitors = R.traitorsOf(s).map((p) => p.id);
  const only = (ids) => { for (const p of s.players) p.alive = ids.includes(p.id); };
  // five left, two traitors: a murder leaves two loyal, so it fits
  only([...traitors.slice(0, 2), ...loyal.slice(0, 3)]);
  assert.equal(R.murderCandidates(s).length, 3);
  // five left, three traitors: a murder would leave one loyal guest
  only([...traitors, ...loyal.slice(0, 2)]);
  assert.deepEqual(R.murderCandidates(s), []);
  // four left: one traitor and three loyal may murder; two and two may not
  for (const p of s.players) p.alive = false;
  for (const id of [traitors[0], ...loyal.slice(0, 3)]) R.player(s, id).alive = true;
  assert.equal(R.murderCandidates(s).length, 3);
  R.player(s, loyal[2]).alive = false; R.player(s, traitors[1]).alive = true;
  assert.deepEqual(R.murderCandidates(s), []);
  // three left (one traitor, two loyal): never
  R.player(s, traitors[1]).alive = false;
  assert.deepEqual(R.murderCandidates(s), []);
});

test("public view hides living roles and shows banished ones", () => {
  const s = fresh();
  s.phase = "banishVote";
  R.banish(s, allVotes(s, (p) => (p.id === "a" ? "b" : "a")));
  const v = R.publicView(s);
  assert.ok(v.players.filter((p) => p.alive).every((p) => p.role === null));
  assert.equal(v.players.find((p) => p.id === "a").role, R.player(s, "a").role);
});
