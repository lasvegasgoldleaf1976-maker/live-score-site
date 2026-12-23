import test from "node:test";
import assert from "node:assert/strict";

import {
  DIMENSIONS,
  MODES,
  ballotTotal,
  aggregateBucket,
  buildStats,
  sanitizeScores,
  weightsTotal
} from "../lib/scoring.js";

test("7 个维度与权重合计为 100%", () => {
  assert.equal(DIMENSIONS.length, 7);
  assert.deepEqual(
    DIMENSIONS.map((d) => [d.name, d.weight]),
    [
      ["演出编排", 15],
      ["歌单", 20],
      ["演出水平", 20],
      ["活动氛围", 15],
      ["舞台制作", 10],
      ["现场体验", 5],
      ["情感价值", 15]
    ]
  );
  assert.equal(weightsTotal(), 100);
  assert.deepEqual(MODES.map((m) => m.name), ["现地", "配信"]);
});

test("全维度评分：加权总分 = Σ(得分×权重)/100", () => {
  const scores = {
    arrangement: 8,
    setlist: 9,
    performance: 10,
    atmosphere: 8,
    stage: 6,
    experience: 4,
    emotion: 10
  };
  const t = ballotTotal(scores);
  const expected = (8 * 15 + 9 * 20 + 10 * 20 + 8 * 15 + 6 * 10 + 4 * 5 + 10 * 15) / 100;
  assert.equal(t.total, expected);
  assert.equal(t.weightSum, 100);
  assert.equal(t.scoredCount, 7);
});

test("跳过部分维度：未评分维度不参与计算，权重在已评维度内重新归一", () => {
  // 只评了「演出编排」(15%) 和「歌单」(20%)
  const t = ballotTotal({ arrangement: 10, setlist: 5 });
  assert.equal(t.scoredCount, 2);
  assert.equal(t.weightSum, 35);
  assert.equal(t.total, (10 * 15 + 5 * 20) / 35);
});

test("一个维度都没评 => 无效评分（null）", () => {
  assert.equal(ballotTotal({}), null);
  assert.equal(ballotTotal(null), null);
  assert.equal(ballotTotal({ arrangement: null, setlist: null }), null);
});

test("sanitizeScores 丢弃越界与非法值，视为跳过", () => {
  const s = sanitizeScores({ arrangement: 11, setlist: 7, performance: "x", stage: 0 });
  assert.equal(s.arrangement, null);
  assert.equal(s.setlist, 7);
  assert.equal(s.performance, null);
  assert.equal(s.stage, 0);
  assert.equal(s.emotion, null);
});

test("aggregateBucket：平均分、份数、各维度平均（跳过不计）", () => {
  const ballots = [
    { scores: { arrangement: 8, setlist: 9, performance: 10, atmosphere: 8, stage: 6, experience: 4, emotion: 10 } },
    { scores: { arrangement: 6, setlist: 7, performance: null, atmosphere: 8, stage: null, experience: null, emotion: 9 } }
  ];
  const agg = aggregateBucket(ballots);
  assert.equal(agg.count, 2);
  const t1 = ballotTotal(ballots[0].scores).total;
  const t2 = ballotTotal(ballots[1].scores).total;
  assert.equal(agg.average, Math.round(((t1 + t2) / 2) * 100) / 100);
  assert.equal(agg.dimensions.arrangement.average, 7);
  assert.equal(agg.dimensions.arrangement.count, 2);
  // performance 只有第 1 条评了
  assert.equal(agg.dimensions.performance.average, 10);
  assert.equal(agg.dimensions.performance.count, 1);
  // experience 只有第 1 条评了
  assert.equal(agg.dimensions.experience.count, 1);
});

test("aggregateBucket：无评分时 average 为 null", () => {
  const agg = aggregateBucket([]);
  assert.equal(agg.count, 0);
  assert.equal(agg.average, null);
  assert.equal(agg.dimensions.arrangement.average, null);
});

test("buildStats：现地与配信分开统计", () => {
  const options = [{ id: "a", name: "A" }];
  const ballots = [
    { optionId: "a", mode: "live", scores: { arrangement: 10 } },
    { optionId: "a", mode: "live", scores: { arrangement: 8 } },
    { optionId: "a", mode: "stream", scores: { arrangement: 4 } }
  ];
  const stats = buildStats(ballots, options);
  assert.equal(stats.a.live.count, 2);
  assert.equal(stats.a.live.average, 9);
  assert.equal(stats.a.stream.count, 1);
  assert.equal(stats.a.stream.average, 4);
});
