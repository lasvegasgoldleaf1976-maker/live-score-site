/**
 * 观演评分 · 纯计算模块
 *
 * 7 个维度与权重（合计 100%）：
 *   演出编排 15% · 歌单 20% · 演出水平 20% · 活动氛围 15% ·
 *   舞台制作 10% · 现场体验 5% · 情感价值 15%
 *
 * 规则：
 *   - 每条评分可跳过任意维度（scores[dimId] === null）。
 *   - 单条评分的加权总分 = Σ(得分 × 权重) ÷ Σ(已评维度权重)，即对已评维度重新归一。
 *   - 若一个维度都没评，则该条评分无效（返回 null，不计入任何平均）。
 *   - 平均得分 = 所有有效评分的加权总分的算术平均；维度平均只统计该维度非跳过的评分。
 */

export const DIMENSIONS = Object.freeze([
  { id: "arrangement", name: "演出编排", weight: 15 },
  { id: "setlist", name: "歌单", weight: 20 },
  { id: "performance", name: "演出水平", weight: 20 },
  { id: "atmosphere", name: "活动氛围", weight: 15 },
  { id: "stage", name: "舞台制作", weight: 10 },
  { id: "experience", name: "现场体验", weight: 5 },
  { id: "emotion", name: "情感价值", weight: 15 }
]);

export const MODES = Object.freeze([
  { id: "live", name: "现地" },
  { id: "stream", name: "配信" }
]);

export const SCORE_MIN = 0;
export const SCORE_MAX = 10;

export function isValidScore(value) {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    value >= SCORE_MIN &&
    value <= SCORE_MAX
  );
}

/** 只保留 7 个已知维度；非法/缺省的值记为 null（= 跳过）。 */
export function sanitizeScores(raw) {
  const scores = {};
  for (const d of DIMENSIONS) {
    const v = raw ? raw[d.id] : undefined;
    scores[d.id] = isValidScore(v) ? Math.round(v * 100) / 100 : null;
  }
  return scores;
}

/**
 * 单条评分的加权总分。
 * 跳过的维度不计入；权重在已评维度间重新归一（除以已评维度权重和）。
 * @returns {{ total: number, weightSum: number, scoredCount: number } | null}
 */
export function ballotTotal(scores) {
  let weighted = 0;
  let weightSum = 0;
  let scoredCount = 0;
  for (const d of DIMENSIONS) {
    const v = scores ? scores[d.id] : undefined;
    if (!isValidScore(v)) continue;
    weighted += v * d.weight;
    weightSum += d.weight;
    scoredCount += 1;
  }
  if (scoredCount === 0) return null;
  return { total: weighted / weightSum, weightSum, scoredCount };
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

/**
 * 一组评分的聚合结果（同一选项 × 同一评分模式）。
 */
export function aggregateBucket(ballots) {
  const sums = {};
  const counts = {};
  for (const d of DIMENSIONS) {
    sums[d.id] = 0;
    counts[d.id] = 0;
  }

  let totalSum = 0;
  let totalCount = 0;
  let skipped = 0;

  for (const b of ballots ?? []) {
    const t = ballotTotal(b.scores);
    if (!t) {
      skipped += 1;
      continue;
    }
    totalSum += t.total;
    totalCount += 1;
    for (const d of DIMENSIONS) {
      const v = b.scores ? b.scores[d.id] : undefined;
      if (isValidScore(v)) {
        sums[d.id] += v;
        counts[d.id] += 1;
      }
    }
  }

  const dimensions = {};
  for (const d of DIMENSIONS) {
    dimensions[d.id] = {
      average: counts[d.id] ? round2(sums[d.id] / counts[d.id]) : null,
      count: counts[d.id],
      weight: d.weight
    };
  }

  return {
    count: totalCount,
    average: totalCount ? round2(totalSum / totalCount) : null,
    dimensions
  };
}

/** 全部选项 × 全部模式的统计表。 */
export function buildStats(ballots, options) {
  const stats = {};
  for (const option of options ?? []) {
    stats[option.id] = {};
    for (const mode of MODES) {
      stats[option.id][mode.id] = aggregateBucket(
        (ballots ?? []).filter(
          (b) => b.optionId === option.id && b.mode === mode.id
        )
      );
    }
  }
  return stats;
}

/** 权重自检：应恰好为 100。 */
export function weightsTotal() {
  return DIMENSIONS.reduce((n, d) => n + d.weight, 0);
}
