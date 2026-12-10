#!/usr/bin/env node
/**
 * Hard gate for the Android real-device test round.
 *
 * Fails unless:
 *   1. docs/android-test-cases.md defines case IDs (TC-xNN);
 *   2. docs/android-test-report.md mentions every one of them with a verdict
 *      token (PASS / FAIL / BLOCKED);
 *   3. no case is left pending ("⬜", "TODO", "待测");
 *   4. every FAIL carries a "修复" note, so nothing is silently swept away;
 *   5. the report records the build/test baseline (build + cargo test) as green.
 *
 * Exits 0 only when all of the above hold.
 */
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const casesPath = resolve(root, "docs/android-test-cases.md");
const reportPath = resolve(root, "docs/android-test-report.md");

const problems = [];
const say = (msg) => console.log(msg);

if (!existsSync(casesPath)) {
  problems.push("缺少 docs/android-test-cases.md");
}
if (!existsSync(reportPath)) {
  problems.push("缺少 docs/android-test-report.md");
}

const caseIds = new Set();
if (existsSync(casesPath)) {
  const cases = readFileSync(casesPath, "utf8");
  for (const m of cases.matchAll(/\bTC-[A-G]\d{2}\b/g)) caseIds.add(m[0]);
  if (caseIds.size < 15) {
    problems.push(`用例数量不足：仅 ${caseIds.size} 条（要求 ≥ 15）`);
  }
}

if (existsSync(reportPath)) {
  const report = readFileSync(reportPath, "utf8");
  const missing = [];
  const pending = [];
  const badFail = [];

  for (const id of caseIds) {
    // One row/line per case in the results table: id ... verdict
    const line = report
      .split(/\r?\n/)
      .find((l) => l.includes(id) && !l.trim().startsWith("| 编号"));
    if (!line) {
      missing.push(id);
      continue;
    }
    const verdict = /\b(PASS|FAIL|BLOCKED)\b/.exec(line);
    if (!verdict) {
      pending.push(id);
      continue;
    }
    if (verdict[1] === "FAIL" && !/修复|FIXED|known issue/i.test(line)) {
      badFail.push(id);
    }
  }

  if (missing.length) problems.push(`报告未覆盖用例：${missing.join(", ")}`);
  if (pending.length) problems.push(`以下用例没有判定：${pending.join(", ")}`);
  if (badFail.length) problems.push(`以下 FAIL 未写修复结论：${badFail.join(", ")}`);

  if (/⬜|TODO|待测/.test(report)) {
    problems.push("报告中仍有未完成标记（⬜ / TODO / 待测）");
  }

  const baseline = /npm run build[^\n]*0[^\n]*\n?/i.test(report) &&
    /cargo test[^\n]*(passed|全绿|0 failed)/i.test(report);
  if (!baseline) {
    problems.push("报告未记录 npm run build 与 cargo test 的全绿基线");
  }
}

if (problems.length) {
  say("✗ Android 测试验收未通过：");
  for (const p of problems) say(`  - ${p}`);
  process.exit(1);
}

say(`✓ Android 测试验收通过：${caseIds.size} 条用例均有判定，基线全绿`);
