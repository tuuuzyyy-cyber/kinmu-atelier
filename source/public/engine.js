import {SEASONAL_LEAVE,canRequestSeasonalLeave,resolveAutoDutyRows, dutiesForDay, dutyFlagsForDay, splitDutyAreas, FLEX_REST, FLEX_REST_LABEL, flexibleRestDisplay, nextDayRulesFor, validNextDayRules, supportTargetFor} from './roster-rules.mjs';

// Browser-only scheduling engine. No embedded staff or roster data.
var SHEET_SET = '設定';
var SHEET_HOPE = '希望休';
var SHEET_OUT = '担務指定表';
var SHEET_PRIORITY = '担務優先度';

var R_WD = 5;
var R_SAT = 6;
var R_SUN = 7;
var R_HOL = 8;
var R_HEAD = 9;
var R_ST = 10;
var C_NAME = 7;
var C_DUTY = 10;
var C_HOJO = 31;
var C_NIGHT = 32; // AF列：職員ごとの夜翌日配慮
var NIGHT_HEADER = '翌日の配慮';
var pNightAfter = [], nextDayPreferences = new Map(), nightSummary = '';
var MAXDUTY = 25;
var MAXSTAFF = 60;
var MAXDAYS = 62;     // 希望休シートに用意する日数の上限
var R_H0 = 5;         // 希望休シートの1人目の行
var C_PAT = 2;        // 希望休シートの休日パターン列（B列）
var C_HD = 3;         // 希望休シートの日付の最初の列（C列）
var C_LIST = 1;
var R_LIST0 = 22;
var HOLIDAY_RANGE = 'D4:E13'; // D列＝祝日、E列＝補助を残す日（各10件）
var BIGC = 1e13;
// 担務表にない勤務（研修・出張など）。希望休シートに入力すると、その日はその人を担務に入れず、
// 入力した名前のまま表に表示します（要員数には数えません）。必要に応じて書き換えてください。
var OTHER_WORK = ['研修', '出張'];
// 連続出勤の上限（日）。休み（非番・週休・年休・祝日休）をはさまずに続けて出勤できる日数。
// 補助・研修・出張も出勤として数えます。0 にすると制限しません。期間の前後（前月末など）は数えません。
var MAX_CONSEC = 5;
var C_KEQ = 2;
var R_KEQT = 20;
var R_KEQ0 = 22;
var R_PAT = 2;
var PW_COL = 2;
var PW_ROW0 = 11;      // その表の最初のデータ行（見出しは10行目、11〜19行目に9項目、20行目に注記）（Z・AA列）
var N_KEQ = 30;        // 欠区の入力行数
var RUN_W = 20000;     // 上限を超える並べ方を後回しにする重み（休日パターンの5000より強い）
var runFailSeen = false;
var keq, dayDuty;      // keq[日][担務]=true：欠区 / dayDuty[日]=その日に配置する担務の番号リスト（欠区を除く）
var keqText = '', keqSummary = '';

// ---------------------------------------------------------------------
//  計算用の状態（makeTanmu のたびに作り直されます）
// ---------------------------------------------------------------------
var NP, ND, NDT, nWd, nWk, NSEED, nLeave, prefDow, seedBase;
var MAX_LEAVE = 20;    // 年休回数（人ごと）の上限
var pHonmu = [];       // pHonmu[職員]＝true：本務者（表では年休を「計年」と表示）
var leaveN = [];       // leaveN[職員]＝その人の計画年休の回数
var pNames, pGrp, pDisplayNames, dName, ok, allL, weekdayLists, satL, sunL, holL, wkL;
var staffDutyPriority; // staffDutyPriority[職員][担務] = -3～3（マイナスは避けたい）
var staffHojoPriority; // staffHojoPriority[職員] = -3～3（補助になりやすさ。マイナスはなりにくい）
// 優先度の強さ。設定シートの表（B11:B19）に 1〜100 で入力する。配列の添字＝級-1（1級,2級,3級の順）。
// 1〜99は従来の点数。100は通常の点数より先に優先希望として評価する。
// PRIO_DEFAULT は点数での初期値。
var PRIO_DEFAULT = { d: [15, 40, 70], a: [15, 40, 70], h: [400, 1500, 5000] };
var PRIO_HOJO_SCALE = 50;   // 補助の保存値は入力値の50倍。
var PRIO_MAX = 100;
// 最大30人の日別割当で、下位の点数の合計より優先する。
var STRONG_PRIORITY_COST = 1e7, CONVERSION_COST_FACTOR = 1e5, REQUIRED_WEEKEND_COST = 1e12;
var strongDutyPriorities, strongSupportPriorities, hasStrongAssignmentPriority;
var prioW = { d: PRIO_DEFAULT.d.slice(), a: PRIO_DEFAULT.a.slice(), h: PRIO_DEFAULT.h.slice() };
var startNum, createNum, dates, isHolD, dow, weekOf, offDay, keepDay, noYK;
var specialRestRequests = [], retainedSpecialRest = [], specialRestRecords = [], specialRestSummary = '';
var wkDuty, absLab, absCnt, nl, wkCnt, tot, per, prevD, sVal, sKind;
var wkHojo;    // wkHojo[日][職員]=true：土日祝に「補助」として出勤
var hopeTyp, hopeFlag, hopeOther, reqWk, reqNow, fixDuty, fixNow;
var flexibleRequests, flexibleAnnual;
var fixHojo;   // fixHojo[日][職員]=true：希望休シートで「補助」を指定された日（担務なしで出勤）
var RND = Math.random;
// 追加機能：失敗原因の集計・探索制限
var failureStats = {};
var searchStats = { attempts: 0, planOk: 0, scheduleOk: 0, repairs: 0 };
var MAX_LOCAL_REPAIR = 80;
var lastFailedDay = -1;
// 休日パターン（職員ごと）：pPat[職員] = 0=指定なし 1=二連休 2=単休。PAT_GMIN～PAT_GMAX=単休で休みの間に空ける日数（全員共通）
var pPat = [], PAT_GMIN = 2, PAT_GMAX = 3;
var PAT_W = 5000;      // パターンに合わない日を後回しにする重み（補助を寄せたい曜日の1000より強い）
var patSummary = '';

function mk2(a, b, v) {
  var r = [], i, j, row;
  for (i = 0; i < a; i++) {
    row = [];
    for (j = 0; j < b; j++) row.push(v);
    r.push(row);
  }
  return r;
}
function mk1(a, v) {
  var r = [], i;
  for (i = 0; i < a; i++) r.push(v);
  return r;
}
function makeRng(seed) {
  var a = Math.imul(seed + 1, 0x9E3779B1) >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) | 0;
    var t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function fmtMD(num) {
  var d = new Date(num * 86400000);
  return (d.getUTCMonth() + 1) + '/' + d.getUTCDate();
}
function dowOf(num) {      // 1=月 ... 6=土 7=日
  var w = (num + 4) % 7;   // 0=日（1970/1/1 は木曜）
  return w === 0 ? 7 : w;
}
function isMark(v) {
  return v !== null && v !== undefined && String(v).trim().length > 0;
}
var DOW_CH = '月火水木金土日';

// 日ごとの必要担務リスト。祝日を土日より優先して判定する。
var baseDayDuty = [], reservedStaffCellDuties = [];
function baseListForDay(j) { return baseDayDuty[j]; }
// 欠区を除いた、その日に配置する担務（prepare で作る）
function dutyListForDay(j) {
  return dayDuty[j];
}

// ---------------------------------------------------------------------
//  割当（ハンガリアン法）  a は 1 始まり、ans[i] = 選ばれた列
// ---------------------------------------------------------------------
function hung(n, m, a) {
  var u = mk1(n + 1, 0), v = mk1(m + 1, 0), minv = mk1(m + 1, 0);
  var p = mk1(m + 1, 0), way = mk1(m + 1, 0), used = mk1(m + 1, false);
  var i, j, j0, j1, i0, delta, cur;
  for (i = 1; i <= n; i++) {
    p[0] = i;
    j0 = 0;
    for (j = 0; j <= m; j++) { minv[j] = 1e15; used[j] = false; }
    do {
      used[j0] = true;
      i0 = p[j0];
      delta = 1e15;
      j1 = 0;
      for (j = 1; j <= m; j++) {
        if (!used[j]) {
          cur = a[i0][j] - u[i0] - v[j];
          if (cur < minv[j]) { minv[j] = cur; way[j] = j0; }
          if (minv[j] < delta) { delta = minv[j]; j1 = j; }
        }
      }
      for (j = 0; j <= m; j++) {
        if (used[j]) { u[p[j]] += delta; v[j] -= delta; }
        else { minv[j] -= delta; }
      }
      j0 = j1;
    } while (p[j0] !== 0);
    do {
      j1 = way[j0];
      p[j0] = p[j1];
      j0 = j1;
    } while (j0 !== 0);
  }
  var ans = mk1(n + 1, 0);
  for (j = 1; j <= m; j++) if (p[j] !== 0) ans[p[j]] = j;
  var good = true;
  for (i = 1; i <= n; i++) if (a[i][ans[i]] >= BIGC) good = false;
  return { ok: good, ans: ans };
}

// 補助の指定まわりの判定
function isFixed(j, p) { return fixDuty[j][p] >= 0 || fixHojo[j][p]; }   // 担務または補助が指定されている日
function noFix(j, p) { return !isFixed(j, p); }
function worksWk(j, p) { return wkDuty[j][p] >= 0 || wkHojo[j][p]; }     // 土日祝に出勤している（担務または補助）

// 日 j の担務指定を fixNow に読み込む（matchDay の前に呼ぶ）
function setFix(j) {
  for (var p = 0; p < NP; p++) fixNow[p] = fixDuty[j][p];
}

var auditCandidate=null;
function noteFailure(reason) {
  if (auditCandidate) auditCandidate.reasons[String(reason)] = (auditCandidate.reasons[String(reason)] || 0)+1;
  reason = reason || '原因未分類';
  failureStats[reason] = (failureStats[reason] || 0) + 1;
}
function failureSummary() {
  var keys = Object.keys(failureStats).sort(function(a,b){ return failureStats[b]-failureStats[a]; });
  if (!keys.length) return '失敗原因の記録はありません。';
  return keys.slice(0, 12).map(function(k){ return '・' + k + '：' + failureStats[k] + '回'; }).join('\n');
}
// Failure diagnostics are observational: never consume RNG or change solver state.
var failureDiagnostics = null, solveFailureKind = 'conflict', searchLimitSeen = false;
var planningFailureDetail = '';
function diagnosticRow(j, avail, fixed, phase) {
  var list = dutyListForDay(j), owner = mk1(NP, -1), assigned = mk1(NDT, 0), candidates = mk1(NDT, 0);
  function allowed(d, p) {
    if (!avail[p] || !ok[d][p] || (fixed[p] >= 0 && fixed[p] !== d)) return false;
    for (var q = 0; q < NP; q++) if (fixed[q] === d && q !== p) return false;
    return true;
  }
  function place(d, seen) {
    for (var p = 0; p < NP; p++) if (!seen[p] && allowed(d, p)) {
      seen[p] = true;
      if (owner[p] < 0 || place(owner[p], seen)) { owner[p] = d; return true; }
    }
    return false;
  }
  list.forEach(function(d) {
    for (var p = 0; p < NP; p++) if (allowed(d, p)) candidates[d]++;
    place(d, mk1(NP, false));
  });
  owner.forEach(function(d) { if (d >= 0) assigned[d]++; });
  return { num: dates[j], phase: phase, cells: dName.map(function(name, d) {
    return { required: list.indexOf(d) >= 0 ? 1 : 0, assigned: assigned[d], candidates: candidates[d] };
  }) };
}
function initializeFailureDiagnostics() {
  failureDiagnostics = { duties: dName.slice(), rows: [], extra: [] };
  for (var j = 0; j < ND; j++) {
    var avail = [], fixed = fixDuty[j];
    for (var p = 0; p < NP; p++) avail.push(!hopeFlag[j][p] && !fixHojo[j][p] || fixed[p] >= 0);
    failureDiagnostics.rows.push(diagnosticRow(j, avail, fixed, '入力条件の人数診断'));
  }
}
function recordDutyFailure(j, avail, phase) {
  if (!failureDiagnostics) return;
  // Each row is one actual failed attempt, not a sum over the search.
  failureDiagnostics.rows[j] = diagnosticRow(j, avail, fixDuty[j], phase);
}
function recordExtraFailure(records) {
  if (!failureDiagnostics) return;
  var rows = [];
  for (var j = 0; j < ND; j++) {
    var required = extraRequests.filter(function(r) { return r.day === j; }).reduce(function(n,r) { return n + r.count; }, 0);
    if (required) rows.push({ num: dates[j], required: required, assigned: records.filter(function(r) { return r.day === j; }).length });
  }
  failureDiagnostics.extra = rows;
}
function candidateCount(duty, avail) {
  var c = 0;
  for (var p = 0; p < NP; p++) if (ok[duty][p] && avail[p]) c++;
  return c;
}

// 職員ごとの担務優先度。0=指定なし、1=少し、2=中、3=高。-1〜-3=できれば避けたい（-3が最も避ける）。
// 強さ（点）は設定シートの表（prioW）。プラスは入りやすく（費用を下げる）、マイナスは入りにくく（費用を上げる）。
function priorityCost(staffIndex, dutyIndex) {
  var level = (staffDutyPriority && staffDutyPriority[staffIndex]) ? Number(staffDutyPriority[staffIndex][dutyIndex] || 0) : 0;
  // 希少担務の優先確保と勤務負担の均等化を壊さない範囲で希望を反映。
  if (level >= 1 && level <= 3) return -prioW.d[level - 1];
  if (level <= -1 && level >= -3) return prioW.a[-level - 1];
  return 0;
}

// 補助の優先度。0=指定なし、1=少し、2=中、3=高。マイナス＝補助になりにくい（同じ級の強さで逆向き）。
// 平日に担務が余る日（補助が出る日）に、優先度の高い人が担務に入らず補助になりやすくなるよう、
// 担務に入るときの費用に上乗せする。出勤回数の均等化（回数×100）より強く効くよう大きめにしている。
function hojoCost(p) {
  var level = (staffHojoPriority && staffHojoPriority[p]) ? Number(staffHojoPriority[p]) : 0;
  if (level >= 1 && level <= 3) return prioW.h[level - 1];
  if (level <= -1 && level >= -3) return -prioW.h[-level - 1];
  return 0;
}

// 優先希望を1件満たせば -1、避けたい配置が1件あれば +1。
function strongAssignmentCost(p, value) {
  if (value === '補助') return -strongSupportPriorities[p];
  var duty = dName.indexOf(value);
  return duty < 0 ? 0 : strongDutyPriorities[p][duty];
}
function rosterStrongPriorityStats() {
  var matched = 0, avoidedMisses = 0;
  for (var p = 0; p < NP; p++) for (var day = 0; day < ND; day++) {
    var cost = strongAssignmentCost(p, sVal[p][day]);
    if (cost < 0) matched++;
    if (cost > 0) avoidedMisses++;
  }
  return {matched:matched, avoidedMisses:avoidedMisses};
}

// lst[0..n-1] の担務を、avail の人に1人ずつ割り当てる。res[p]=担務番号 / -1
// mode 0=可否のみ, 1=土日祝用(回数と乱数), 2=平日用(回数の平準化), 3=土日祝の可否（出勤必須の人を優先）
function matchDay(lst, n, avail, mode, res, preferredWeekend, day, supportCount = 0, support = [], useStrongPriority = true) {
  checkCalculationTime();
  if (n + supportCount > NP) return false;
  var a = [null], i, p, d, fp;
  var hasWeekdaySurplus = mode === 2 && avail.filter(Boolean).length > n;
  var useStrong = useStrongPriority && hasStrongAssignmentPriority;
  var strongCost = useStrong ? STRONG_PRIORITY_COST : 0;
  var conversionFactor = useStrong ? CONVERSION_COST_FACTOR : 1;
  var requiredWeekendCost = mode === 1 && useStrong ? REQUIRED_WEEKEND_COST : 100000;
  // MRV（候補者が最も少ない担務を先に処理）。固定指定がある担務も優先。
  // ハンガリアン法自体の最適割当は維持し、入力行列の順序だけを変更する。
  lst = lst.slice().sort(function(da, db) {
    var fa = -1, fb = -1, pa, pb;
    for (pa = 0; pa < NP; pa++) if (fixNow[pa] === da) fa = pa;
    for (pb = 0; pb < NP; pb++) if (fixNow[pb] === db) fb = pb;
    if ((fa >= 0) !== (fb >= 0)) return fa >= 0 ? -1 : 1;
    var ca = candidateCount(da, avail), cb = candidateCount(db, avail);
    if (ca !== cb) return ca - cb;
    return da - db;
  });
  for (i = 1; i <= n; i++) {
    var row = mk1(NP + 1, 0);
    d = lst[i - 1];
    for (p = 0; p < NP; p++) {
      if (ok[d][p] && avail[p]) {
        if (mode === 1 || mode === 3) {
          if (mode === 1) {
            row[p + 1] = wkCnt[p] * 100 + RND() * 50 + priorityCost(p, d) +
              strongDutyPriorities[p][d] * strongCost + extraDutyCost(day, p) * conversionFactor -
              (preferredWeekend?.[p] ? 5000 : 0);
          } else row[p + 1] = 0;
          if (reqNow[p]) row[p + 1] -= requiredWeekendCost;
        } else if (mode === 2) {
          row[p + 1] = tot[p] * 100 + per[p][d] * 10 + priorityCost(p, d) + hojoCost(p) +
            (strongDutyPriorities[p][d] + (hasWeekdaySurplus ? strongSupportPriorities[p] : 0)) * strongCost +
            extraDutyCost(day, p) * conversionFactor;
          if (prevD[p] === d) row[p + 1] += 5;
        } else {
          row[p + 1] = 0;
        }
      } else {
        row[p + 1] = BIGC;
      }
    }
    a.push(row);
  }
  // 担務の指定：指定された人をその担務に固定し、他の人はその担務に入れない
  for (i = 1; i <= n; i++) {
    d = lst[i - 1];
    fp = -1;
    for (p = 0; p < NP; p++) if (fixNow[p] === d) fp = p;
    for (p = 0; p < NP; p++) {
      if (fp >= 0) {
        if (p === fp && ok[d][p] && avail[p]) a[i][p + 1] = -500000;
        else a[i][p + 1] = BIGC;
      } else if (fixNow[p] >= 0) {
        a[i][p + 1] = BIGC;
      }
    }
  }
  // 土日祝の補助も必要枠として同時に割り当て、担務と補助の希望を比較する。
  if (supportCount) {
    var supportRow = [0];
    for (p = 0; p < NP; p++) {
      supportRow.push(avail[p] && !isFixed(day, p) ?
        wkCnt[p] * 100 - hojoCost(p) - strongSupportPriorities[p] * strongCost +
          RND() * 50 - (reqNow[p] ? requiredWeekendCost : 0) : BIGC);
    }
    for (i = 0; i < supportCount; i++) a.push(supportRow);
  }
  for (p = 0; p < NP; p++) res[p] = -1;
  var h = hung(n + supportCount, NP, a);
  if (h.ok) {
    for (i = 1; i <= n; i++) res[h.ans[i] - 1] = lst[i - 1];
    for (; i <= n + supportCount; i++) support.push(h.ans[i] - 1);
  }
  return h.ok;
}

// key の小さい順に idx を並べ替える（同じ値は元の順）
function sortByKey(idx, key, n) {
  var arr = [], i;
  for (i = 0; i < n; i++) arr.push([idx[i], key[i]]);
  arr.sort(function (x, y) { return x[1] - y[1]; });
  var out = [];
  for (i = 0; i < n; i++) out.push(arr[i][0]);
  return out;
}

// 日 x に p さんが休んでも、全担務が埋まるか
function canAbsent(x, p) {
  var avail = [], res = mk1(NP, -1), q;
  if (isFixed(x, p)) return false;
  if (keepDay[x] && absCnt[x] >= NP - dutyListForDay(x).length - keepDay[x]) return false;
  for (q = 0; q < NP; q++) avail.push(absLab[x][q] === '' && q !== p && !fixHojo[x][q]);
  setFix(x);
  var dlx = dutyListForDay(x);
  return matchDay(dlx, dlx.length, avail, 0, res);
}
function hasLeave(p, w) {
  for (var x = 0; x < ND; x++) {
    if (weekOf[x] === w && absLab[x][p] === '年休') return true;
  }
  return false;
}

// 日 x に希望休の人の名前
function namesOn(x) {
  var r = [];
  for (var i = 0; i < NP; i++) if (hopeFlag[x][i]) r.push(pNames[i]);
  return r.join('、');
}
// 担務が埋まらない理由（担当できる人が残っていない担務）
function explainList(lst, n, avail) {
  var r = [], k, i, cnt;
  for (k = 0; k < n; k++) {
    cnt = 0;
    for (i = 0; i < NP; i++) if (ok[lst[k]][i] && avail[i]) cnt++;
    if (cnt === 0) r.push(dName[lst[k]]);
  }
  if (r.length > 0) return '担当できる人がいない担務：' + r.join('、');
  return '担当できる人の組合せが足りません。';
}

// ---------------------------------------------------------------------
//  設定の確認と、計算用の表づくり（問題があれば文字列で返す。なければ ''）
//  cfg: {startNum,endNum,createNum,nLeave,prefDow,nSeed,hol[],keep[],
//        duty[],wd[],wk[],staff[{name,grp,leave,kind,ok[]}],hope[人][日]}
// ---------------------------------------------------------------------
// Saved placements are separate from user requests. The latter are still
// used by the planner, but the locked output is checked independently.
var rosterLockCells = [], lockedExtra = [], retainedWeeklyExtra = new Map();
function isSundayNonban(num, value) {
  return value === '非番' && dowOf(num) === 7;
}

function readRosterLocks(cfg) {
  var byName = new Map(cfg.staff.map(function(person,p) { return [person.name,p]; }));
  return Array.from({length:cfg.endNum-cfg.startNum+1},function(_,day) {
    var cells = [];
    for (var entry of (cfg.rosterLocks?.[cfg.startNum+day] || [])) {
      if (byName.has(entry.name)) cells[byName.get(entry.name)] = entry;
    }
    return cells;
  });
}
function displayLockValue(entry) {
  return entry.value === '計年' ? '年休' : entry.value;
}
// A fully locked week already includes the work and both sides of the rest swap.
function readRetainedWeeklyExtra(cfg, previousRosters) {
  var retained = new Map(), used = new Set();
  if (!cfg.rosterLocks) return retained;
  for (var [index, row] of (cfg.extraRaw || []).entries()) {
    if (Number(row.count) !== 1 || !['廃休','買上',AUTO_EXTRA_REST].includes(row.kind)) continue;
    var day = row.num - cfg.startNum;
    if (!Number.isInteger(day) || day < 0 || row.num > cfg.endNum) continue;
    var name = String(row.name || '').trim();
    if (!name && row.dutyIndex == null) continue;
    var first = cfg.startNum + Math.floor(day/7)*7;
    var week = Array.from({length:Math.min(7,cfg.endNum-first+1)},function(_,i) { return first+i; });
    var entries = cfg.rosterLocks[row.num] || [];
    var entry = entries.find(function(cell) {
      return cell.extraDuty && (cell.restLabel === '非番' || cell.restLabel === '週休') &&
        (row.kind === AUTO_EXTRA_REST || cell.restLabel === (row.kind === '廃休' ? '週休' : '非番')) &&
        (!name || cell.name.trim() === name) &&
        (row.dutyIndex == null || cfg.duty[row.dutyIndex] === cell.value) &&
        (!used.has(day+':'+cell.name)) &&
        (name || !(cfg.extraRaw || []).some(function(other) {
          return other !== row && other.num === row.num && String(other.name || '').trim() === cell.name.trim();
        }));
    });
    if (!entry) continue;
    var p = cfg.staff.findIndex(function(staff) { return staff.name === entry.name; });
    var duty = cfg.duty.indexOf(entry.value);
    if (p < 0 || duty < 0 || !cfg.staff[p].ok[duty]) continue;
    var fixed = week.map(function(num) {
      return cfg.rosterLocks[num]?.find(function(cell) { return cell.name === entry.name; });
    });
    if (fixed.some(function(cell) { return !cell; })) continue;
    var kind = entry.restLabel === '週休' ? '廃休' : '買上';
    var matches = function(use) {
      return use?.kind === kind && use.label === entry.restLabel && week.includes(use.source);
    };
    var use = matches(entry.restUse) ? entry.restUse : undefined;
    if (!use) {
      var sources = new Set();
      for (var previous of previousRosters || []) {
        var oldUse = previous.extraRestUses?.[p+':'+day];
        if (matches(oldUse) && week.every(function(num,i) {
          return previous.values[p]?.[num-cfg.startNum] === fixed[i].value;
        })) sources.add(oldUse.source);
      }
      if (sources.size === 1) use = {kind:kind,label:entry.restLabel,source:sources.values().next().value};
    }
    if (row.restSourceNum !== undefined) {
      if (!week.includes(row.restSourceNum) || (use && use.source !== row.restSourceNum)) continue;
      use = {kind:kind,label:entry.restLabel,source:row.restSourceNum};
    }
    used.add(day+':'+entry.name);
    retained.set(index,{day:day,p:p,duty:duty,label:entry.restLabel,use:use});
  }
  return retained;
}
function hasRetainedWeeklyExtra(day,p) {
  for (var r of retainedWeeklyExtra.values()) if (r.p === p && r.day === day) return true;
  return false;
}
function hasRetainedWeekRest(day,p,label) {
  var week = weekOf[day];
  for (var r of retainedWeeklyExtra.values()) if (r.p === p && weekOf[r.day] === week &&
      (label === undefined || r.label === label)) return true;
  return false;
}
function lockedRunLimit(p,start,end) {
  if (end-start+1 <= MAX_CONSEC || weekOf[start] !== weekOf[end]) return MAX_CONSEC;
  for (var day=start;day<=end;day++) if (lockedExtra[day]?.[p] || plannedRestConversions[day]?.[p]) return Math.max(MAX_CONSEC,6);
  return MAX_CONSEC;
}
function prepare(cfg, requestedHope = cfg.hope, retainedExtra = new Map()) {
  retainedWeeklyExtra = retainedExtra;
  plannedRestConversions = [];
  plannedConversionPreferences = null;
  rosterLockCells = [];
  lockedExtra = [];
  retainedSpecialRest = [];
  bestReview = null;
  if (!Number.isInteger(cfg.startNum) || new Date(cfg.startNum * 86400000).getUTCDay() !== 0) return '勤務開始日は日曜日を選択してください。';
  var i, j, k, d, jj, js, tg, cnt, nh, nfx, i2, dd, t, canWk, okAll, nm2, inL, dl;
  var errs = '';
  var avail = mk1(0, false), res;

  ND = cfg.endNum - cfg.startNum + 1;
  if (!Number.isInteger(ND) || ND < 14 || ND > MAXDAYS) return '期間は14日～' + MAXDAYS + '日にしてください。（今は ' + ND + ' 日です）';
  if (cfg.rosterLocks) rosterLockCells = readRosterLocks(cfg);
  startNum = cfg.startNum;
  createNum = cfg.createNum;
  nLeave = Math.max(0, Math.min(4, cfg.nLeave));
  prefDow = cfg.prefDow;
  NSEED = Math.max(1, Math.min(500, cfg.nSeed));
  seedBase = Math.max(0, Math.min(100000, cfg.seedBase || 0));
  PAT_GMIN = Math.max(1, Math.min(5, Math.round(cfg.patMin || 2)));
  PAT_GMAX = Math.max(1, Math.min(5, Math.round(cfg.patMax || 3)));
  if (PAT_GMIN > PAT_GMAX) { var tmpG = PAT_GMIN; PAT_GMIN = PAT_GMAX; PAT_GMAX = tmpG; }

  NDT = cfg.duty.length;
  NP = cfg.staff.length;
  if (NDT > MAXDUTY) return '担務は最大' + MAXDUTY + '種類まで登録できます。';
  if (NDT === 0) return '担務名（見出し行）が入力されていません。';
  if (NP === 0) return '職員の氏名が入力されていません。';
  // 同名担務は固定指定・集計を曖昧にする。休み等の予約語も担務名には使わない。
  var dutyNamesSeen = Object.create(null);
  var reservedDutyNames = [FLEX_REST, FLEX_REST_LABEL, ...SEASONAL_LEAVE, '特別休', '年休', '計年', '非番', '週休', '祝日休', '補助'].concat(OTHER_WORK);
  for (d = 0; d < NDT; d++) {
    if (reservedDutyNames.indexOf(cfg.duty[d]) >= 0) return '担務名「' + flexibleRestDisplay(cfg.duty[d]) + '」は休み・補助・その他勤務に使うため、別の担務名にしてください。';
    if (dutyNamesSeen[cfg.duty[d]]) return '担務名「' + cfg.duty[d] + '」が重複しています。担務名は重複しないようにしてください。';
    dutyNamesSeen[cfg.duty[d]] = true;
  }

  if (!validNextDayRules(cfg.nextDayRules, NDT)) return '「翌日の配慮」で、元の担務と翌日の担務の設定を確認してください。';
  nextDayPreferences = new Map(nextDayRulesFor(cfg.duty,cfg.nextDayRules).map(function(rule) {
    return [cfg.duty[rule.after],new Set(rule.next.map(function(index) { return cfg.duty[index]; }))];
  }));
  pNightAfter = []; nightSummary = '';
  pNames = []; pGrp = []; pDisplayNames = []; noYK = []; leaveN = []; pHonmu = []; pPat = []; dName = cfg.duty.slice();
  ok = mk2(NDT, NP, false);
  nWd = 0; nWk = 0;
  allL = []; satL = []; sunL = []; holL = [];
  function indices(flags) { return dName.flatMap(function(_, i) { return flags[i] ? [i] : []; }); }
  allL = indices(cfg.wd); nWd = allL.length;
  satL = indices(dutyFlagsForDay(cfg, 6, false));
  sunL = indices(dutyFlagsForDay(cfg, 0, false));
  holL = indices(dutyFlagsForDay(cfg, 0, true));
  wkL = satL.concat(sunL, holL);
  nWk = Math.max(satL.length, sunL.length, holL.length);
  weekdayLists = [null];
  for (var weekday = 1; weekday <= 5; weekday++) {
    weekdayLists.push(cfg.weekdayDuties?.[weekday] ? indices(dutyFlagsForDay(cfg, weekday, false)) : allL);
  }
  if (nWd === 0 && weekdayLists.includes(allL)) return '「平日」に配置する担務に、○を1つ以上付けてください。';
  var capacityError = weekdayLists.slice(1).some(function(list) { return list.length > NP; }) || satL.length > NP || sunL.length > NP || holL.length > NP ? '配置する担務の数が、職員の人数より多くなっています。' : '';
  var capabilityError = '';
  if (!satL.length) return '「土曜日」に配置する担務に、○を1つ以上付けてください。';
  if (!sunL.length) return '「日曜日」に配置する担務に、○を1つ以上付けてください。';
  if (!holL.length) return '「祝日」に配置する担務に、○を1つ以上付けてください。';
  for (i = 0; i < NP; i++) {
    pNames.push(cfg.staff[i].name);
    pGrp.push(cfg.staff[i].grp);
    var surname = String(cfg.staff[i].name).trim().split(/[\s\u3000]+/)[0]; // 氏名の名前を消す（苗字だけ表示）
    pDisplayNames.push(surname);
    // 年休回数：その人の欄に数字があればそれ（0〜20）、空欄なら設定シートの「計画年休の回数（人ごと）」
    leaveN.push(cfg.staff[i].leave >= 0 ? Math.min(MAX_LEAVE, cfg.staff[i].leave) : Math.max(0, Math.min(4, cfg.nLeave)));
    noYK.push(leaveN[i] === 0);
    pHonmu.push(cfg.staff[i].kind === '本務者');
    pNightAfter.push(cfg.staff[i].nightAfter === true);
    pPat.push((cfg.staff[i].pat === 1 || cfg.staff[i].pat === 2) ? cfg.staff[i].pat : 0);
    for (d = 0; d < NDT; d++) ok[d][i] = !!cfg.staff[i].ok[d];
  }
  nLeave = 0;
  for (i = 0; i < NP; i++) if (leaveN[i] > nLeave) nLeave = leaveN[i];
  // 苗字が同じ職員がいる場合だけ、区別のため氏名をそのまま表示する
  (function () {
    var cnt = {}, k, sn;
    for (k = 0; k < NP; k++) { sn = String(pNames[k]).trim().split(/[\s\u3000]+/)[0]; cnt[sn] = (cnt[sn] || 0) + 1; }
    for (k = 0; k < NP; k++) {
      sn = String(pNames[k]).trim().split(/[\s\u3000]+/)[0];
      if (cnt[sn] > 1) pDisplayNames[k] = pNames[k];
    }
  })();
  prioW = { d: PRIO_DEFAULT.d.slice(), a: PRIO_DEFAULT.a.slice(), h: PRIO_DEFAULT.h.slice() };
  if (cfg.prioW) { prioW.d = cfg.prioW.d.slice(); prioW.a = cfg.prioW.a.slice(); prioW.h = cfg.prioW.h.slice(); }
  staffDutyPriority = mk2(NP, NDT, 0);
  if (cfg.priority) {
    for (i = 0; i < NP; i++) for (d = 0; d < NDT; d++) {
      var pv = Number((cfg.priority[i] || [])[d] || 0);
      staffDutyPriority[i][d] = (pv >= -3 && pv <= 3) ? Math.round(pv) : 0;
    }
  }

  staffHojoPriority = mk1(NP, 0);
  if (cfg.hojo) {
    for (i = 0; i < NP; i++) {
      var hv0 = Number(cfg.hojo[i] || 0);
      staffHojoPriority[i] = (hv0 >= -3 && hv0 <= 3) ? Math.round(hv0) : 0;
    }
  }

  strongDutyPriorities = staffDutyPriority.map(function(row, person) {
    return row.map(function(level, duty) {
      if (!ok[duty][person]) return 0;
      if (level > 0 && prioW.d[level - 1] === PRIO_MAX) return -1;
      if (level < 0 && prioW.a[-level - 1] === PRIO_MAX) return 1;
      return 0;
    });
  });
  strongSupportPriorities = staffHojoPriority.map(function(level) {
    return prioW.h[Math.abs(level) - 1] === PRIO_MAX * PRIO_HOJO_SCALE ? Math.sign(level) : 0;
  });
  hasStrongAssignmentPriority = strongSupportPriorities.some(Boolean) ||
    strongDutyPriorities.some(function(row) { return row.some(Boolean); });

  for (d = 0; d < NDT; d++) {
    if (weekdayLists.slice(1).some(function(list) { return list.includes(d); }) || wkL.includes(d)) {
      cnt = 0;
      for (i = 0; i < NP; i++) if (ok[d][i]) cnt++;
      if (cnt === 0 && !capabilityError) capabilityError = '担務「' + dName[d] + '」を担当できる人がいません。担当エリア表に 0〜3 を入れてください。';
    }
  }

  // 日付まわり
  dates = []; isHolD = []; dow = []; weekOf = []; offDay = []; keepDay = [];
  var off = (startNum + 4) % 7;     // 開始日の曜日（日=0）
  for (j = 0; j < ND; j++) {
    dates.push(startNum + j);
    dow.push(dowOf(startNum + j));
    weekOf.push(Math.floor((j + off) / 7));
    isHolD.push(cfg.hol.indexOf(startNum + j) >= 0);
    keepDay.push(supportTargetFor(cfg, startNum + j));
    offDay.push(dow[j] >= 6 || isHolD[j]);
  }

  // 欠区（その日、その担務には要員を配置しない）
  keq = mk2(ND, NDT, false);
  var keqErr = '', keqOut = 0, keqHit = 0, keqNoop = 0, keqRawL = cfg.keqRaw || [], ke, kn, kk, kjx, kbase, kdn;
  for (k = 0; k < keqRawL.length; k++) {
    ke = keqRawL[k];
    if (ke.num < 0) { keqErr += '設定シート ' + ke.row + '行目：欠区の日付を、日付の形（例 2026/11/24）で入力してください。\n'; continue; }
    kn = splitDutyAreas(ke.areas);
    if (!kn.length) { keqErr += '設定シート ' + ke.row + '行目：' + fmtMD(ke.num) + ' の欠区の担務が入力されていません。\n'; continue; }
    kjx = ke.num - startNum;
    for (kk = 0; kk < kn.length; kk++) {
      d = dName.indexOf(kn[kk]);
      if (d < 0) { keqErr += '設定シート ' + ke.row + '行目：欠区の担務「' + kn[kk] + '」は、担務名にありません。\n'; continue; }
      if (kjx < 0 || kjx >= ND) { keqOut++; continue; }
      keq[kjx][d] = true;
    }
  }
  if (keqErr) return '欠区の入力を確認してください。\n\n' + keqErr;
  baseDayDuty = []; dayDuty = []; keqText = ''; kdn = [];
  for (j = 0; j < ND; j++) {
    var lists = dutiesForDay(cfg, dates[j]);
    kbase = lists.base;
    baseDayDuty.push(kbase);
    keqHit += lists.cancelled.length;
    kn = lists.cancelled.map(function(index) { return dName[index]; });
    for (d = 0; d < NDT; d++) if (keq[j][d] && kbase.indexOf(d) < 0) keqNoop++;
    for (var conversion of retainedWeeklyExtra.values()) if (conversion.day === j &&
        !keq[j][conversion.duty] && !lists.required.includes(conversion.duty)) lists.required.push(conversion.duty);
    dayDuty.push(lists.required);
    if (kn.length) kdn.push(fmtMD(dates[j]) + ' ' + kn.join('・'));
  }
  keqText = kdn.join('／');
  keqSummary = (keqHit + keqNoop + keqOut > 0)
    ? '\n欠区：' + keqHit + '件を反映' + (keqNoop ? '（その日に配置しない担務への指定 ' + keqNoop + '件は無視）' : '') + (keqOut ? '（期間外 ' + keqOut + '件は無視）' : '')
    : '';

  // 希望休・担務の指定
  hopeTyp = mk2(ND, NP, '');
  flexibleRequests = [];
  hopeFlag = mk2(ND, NP, false);
  hopeOther = mk2(ND, NP, '');
  reqWk = mk2(ND, NP, false);
  reqNow = mk1(NP, false);
  fixDuty = mk2(ND, NP, -1);
  fixHojo = mk2(ND, NP, false);
  fixNow = mk1(NP, -1);
  for (i = 0; i < NP; i++) {
    for (j = 0; j < ND; j++) {
      var v = (cfg.hope[i] && cfg.hope[i][j] !== undefined) ? cfg.hope[i][j] : '';
      if (isMark(v)) {
        t = String(v).trim();
        dd = -1;
        for (d = 0; d < NDT; d++) if (dName[d] === t) dd = d;
        if (dd >= 0) {
          fixDuty[j][i] = dd;
        } else if (t === '補助') {
          fixHojo[j][i] = true;          // 補助：その日は担務なしで出勤（平日・土日祝とも）
        } else if (SEASONAL_LEAVE.includes(t)) {
          if (!canRequestSeasonalLeave(dow[j])) errs += pNames[i] + 'さんの冬休・夏休は月曜〜金曜に指定してください。\n';
          hopeTyp[j][i] = t;
          hopeFlag[j][i] = true;
        } else if (t !== '特別休' && t !== '年休' && t !== '非番' && t !== '週休' && t !== '祝日休' && t !== FLEX_REST && OTHER_WORK.indexOf(t) < 0) {
          errs += pNames[i] + 'さんの ' + fmtMD(dates[j]) + ' の入力「' + t + '」は、冬休・夏休・特別休・年休・非番・週休・祝日休、' + FLEX_REST_LABEL + '、補助、担務名、または「その他の勤務」（' + OTHER_WORK.join('・') + '）から選んでください。\n';
        } else if (t === '祝日休' && !isHolD[j]) {
          errs += pNames[i] + 'さんの ' + fmtMD(dates[j]) + ' の「祝日休」は、祝日の日にだけ入力できます。\n';
        } else if (offDay[j] && t === '年休' && requestedHope[i]?.[j] === '年休') {
          errs += pNames[i] + 'さんの ' + fmtMD(dates[j]) + '：年休・計年は土日祝に指定できません。\n';
        } else if (offDay[j]) {
          if (t === '特別休' || (isHolD[j] && t === '非番')) hopeTyp[j][i] = t;
          hopeFlag[j][i] = true;
          if (OTHER_WORK.indexOf(t) >= 0) hopeOther[j][i] = t;
        } else {
          hopeTyp[j][i] = t;
          if (t === FLEX_REST) flexibleRequests.push({ day: j, p: i });
          hopeFlag[j][i] = true;
          if (OTHER_WORK.indexOf(t) >= 0) hopeOther[j][i] = t;
        }
      }
    }
  }
  var specialError = prepareSpecialRest(cfg, requestedHope);
  if (specialError) return specialError;
  flexibleRequests = flexibleRequests.filter(function(r) { return hopeTyp[r.day][r.p] === FLEX_REST; });
  // 担務の指定の確認（担当できるか／その日に配置する担務か／同じ担務が重なっていないか）
  for (j = 0; j < ND; j++) {
    for (i = 0; i < NP; i++) {
      dd = fixDuty[j][i];
      if (dd >= 0) {
        if (!ok[dd][i]) {
          errs += pNames[i] + 'さんの ' + fmtMD(dates[j]) + ' の担務指定「' + dName[dd] + '」は、担当エリア表が空欄（担当できない）のため指定できません。\n';
        }
        inL = dutyListForDay(j).indexOf(dd) >= 0;
        if (!inL) {
          errs += pNames[i] + 'さんの ' + fmtMD(dates[j]) + ' の担務指定「' + dName[dd] + '」は、' + (keq[j][dd] ? '欠区（要員を配置しない）のため指定できません。' : 'その日（' + (offDay[j] ? '土日祝' : '平日') + '）に配置しない担務です。') + '\n';
        }
        for (i2 = i + 1; i2 < NP; i2++) {
          if (fixDuty[j][i2] === dd) {
            errs += fmtMD(dates[j]) + '：担務「' + dName[dd] + '」を ' + pNames[i] + 'さんと ' + pNames[i2] + 'さんの両方に指定しています。\n';
          }
        }
      }
    }
  }
  // 非番・週休の希望休は、その週の土曜・日曜に出勤して振り替える
  for (i = 0; i < NP; i++) {
    canWk = false;
    for (k = 0; k < wkL.length; k++) if (ok[wkL[k]][i]) canWk = true;
    for (j = 0; j < ND; j++) {
      t = hopeTyp[j][i];
      // A retained roster cell is already allocated. Only the original
      // request may require a new weekend assignment.
      var retainedNonban = retainedSpecialRest.some(function(r) {
        return r.p === i && r.nonbanSource === j && r.nonbanOriginal;
      });
      if (retainedSpecialSource(j,i) && !retainedNonban) continue;
      if (rosterLockCells[j]?.[i] && (t === '非番' || t === '週休') && requestedHope[i]?.[j] !== t &&
          requestedHope[i]?.[j] !== FLEX_REST && !rosterLockCells[j][i].flexSubstitute && !retainedNonban) continue;
      if (t === '非番' || t === '週休' || (!offDay[j] && specialReplacedRest(j, i))) {
        tg = (t === '非番' || retainedNonban || specialReplacedRest(j, i) === '非番') ? 6 : 7;
        // 祝日の非番は、その週の非番として確保。土曜自体が祝日なら振替出勤は不要。
        if (isHolD[j] && t === '非番') {
          for (jj = 0; jj < ND; jj++) if (jj !== j && weekOf[jj] === weekOf[j] && hopeTyp[jj][i] === '非番')
            errs += pNames[i] + 'さん：' + fmtMD(dates[j]) + 'の祝日に非番を指定した週は、ほかの日に非番を指定できません。\n';
          var saturday = -1;
          for (jj = 0; jj < ND; jj++) if (weekOf[jj] === weekOf[j] && dow[jj] === 6 && !isHolD[jj]) saturday = jj;
          if (saturday < 0) continue;
        }
        js = -1;
        for (jj = 0; jj < ND; jj++) {
          if (weekOf[jj] === weekOf[j] && dow[jj] === tg && !isHolD[jj]) js = jj;
        }
        if (js < 0) {
          errs += pNames[i] + 'さんの ' + fmtMD(dates[j]) + ' の' + t + 'は、その週の' + (tg === 6 ? '土曜日' : '日曜日') + 'が期間内にない（または祝日）ため指定できません。\n';
        } else if (!canWk) {
          errs += pNames[i] + 'さんは土日祝の担務ができないため、' + fmtMD(dates[j]) + ' の' + t + '（振替）は指定できません。\n';
        } else if (reqWk[js][i]) {
          errs += pNames[i] + 'さんは、' + fmtMD(dates[js]) + ' の' + (tg === 6 ? '土曜日' : '日曜日') + 'に出勤する振替の希望休が重なっています。\n';
        } else {
          reqWk[js][i] = true;
        }
      }
    }
  }
  initializeFailureDiagnostics();
  if (capacityError || capabilityError) return capacityError || capabilityError;
  // 平日：希望休・担務の指定で担務が埋まらない日はないか
  res = mk1(NP, -1);
  for (j = 0; j < ND; j++) {
    if (!offDay[j]) {
      cnt = 0; nfx = 0;
      dl = dutyListForDay(j);
      avail = [];
      for (i = 0; i < NP; i++) {
        avail.push(!hopeFlag[j][i] && !fixHojo[j][i]);
        if (hopeFlag[j][i]) cnt++;
        if (isFixed(j, i)) nfx++;
      }
      if (cnt > 0 || nfx > 0) {
        setFix(j);
        if (!matchDay(dl, dl.length, avail, 0, res)) {
          if (cnt > 0) {
            errs += fmtMD(dates[j]) + '：希望休が' + cnt + '人（' + namesOn(j) + '）' + (nfx > 0 ? 'と担務指定が' : '') + '重なり、担務が埋まりません。' + explainList(dl, dl.length, avail) + '\n';
          } else {
            errs += fmtMD(dates[j]) + '：担務の指定により、担務が埋まりません。' + explainList(dl, dl.length, avail) + '\n';
          }
        }
      }
    }
  }
  // 土日祝：希望休の人を除いて担務が埋まるか／振替のために出勤が必要な人が入れるか
  for (j = 0; j < ND; j++) {
    if (offDay[j]) {
      cnt = 0; nh = 0; nfx = 0;
      avail = [];
      for (i = 0; i < NP; i++) {
        reqNow[i] = reqWk[j][i];
        avail.push(!hopeFlag[j][i] && !fixHojo[j][i]);
        if (reqWk[j][i]) cnt++;
        if (hopeFlag[j][i]) nh++;
        if (isFixed(j, i)) nfx++;
        if (reqWk[j][i] && hopeFlag[j][i]) {
          errs += pNames[i] + 'さんは、' + fmtMD(dates[j]) + ' に出勤する振替の希望休が必要ですが、その日が希望休になっています。\n';
        }
      }
      if (cnt > 0 || nh > 0 || nfx > 0) {
        setFix(j);
        var dayList = dutyListForDay(j);
        okAll = matchDay(dayList, dayList.length, avail, 3, res);
        if (!okAll) {
          errs += fmtMD(dates[j]) + '（' + DOW_CH.charAt(dow[j] - 1) + '）：土日祝の担務が埋まりません。';
          if (nh > 0) errs += '希望休' + nh + '人（' + namesOn(j) + '）。';
          errs += explainList(dayList, dayList.length, avail) + '\n';
        } else {
          nm2 = [];
          for (i = 0; i < NP; i++) if (reqWk[j][i] && res[i] < 0 && !fixHojo[j][i]) nm2.push(pNames[i]);
          if (nm2.length > Math.max(0, keepDay[j] - fixHojo[j].filter(Boolean).length)) {
            errs += fmtMD(dates[j]) + '（' + DOW_CH.charAt(dow[j] - 1) + '）：振替の希望休で出勤が必要な人が多すぎるか、担当できる担務が重なっています（' + nm2.join(' ') + '）。\n';
          }
        }
      }
    }
  }
  if (errs.length > 0) return '希望休を確認してください。\n\n' + errs;
  var extraError = prepareExtraStaffing(cfg);
  if (extraError) return extraError;
  for (j = 0; j < ND; j++) if (keepDay[j]) {
    var requiredDuties = new Set(dutyListForDay(j));
    for (var extra of extraRequests) if (extra.day === j && extra.duty != null) requiredDuties.add(extra.duty);
    var maxSupport = NP - hopeFlag[j].filter(Boolean).length - requiredDuties.size;
    if (maxSupport < keepDay[j]) return supportShortage(j, Math.max(0, maxSupport));
  }
  reserveStaffCellDuties();
  // Leave a requested district open for the extra worker if the vacancy is
  // explicit or its only eligible worker would otherwise be allocated twice.
  for (var req of extraRequests) {
    if (req.duty == null) continue;
    if (vacancyDuties[req.day].includes(req.duty) || ok[req.duty].filter(Boolean).length===1) {
      dayDuty[req.day]=dayDuty[req.day].filter(function(area){return area!==req.duty;});
    }
  }
  if (rosterLockCells.length) {
    lockedExtra = rosterLockCells.map(function(cells,day) {
      var named = extraRequests.filter(function(r) { return r.day === day && r.label === '年休' && r.person >= 0; })
        .map(function(r) { return r.person; });
      var members = automaticExtraFixedMembers(day).concat(named);
      return cells.map(function(entry,p) { return hasRetainedWeeklyExtra(day,p) || (entry.value === '補助' && members.includes(p)); });
    });
  }

  // 指定された担務・補助・研修・出張、振替のための土日出勤だけで、連続出勤の上限を超えていないか
  if (MAX_CONSEC > 0) {
    for (i = 0; i < NP; i++) {
      var run0 = 0, st0 = 0;
      for (j = 0; j <= ND; j++) {
        var sure = j < ND && (fixDuty[j][i] >= 0 || fixHojo[j][i] || hopeOther[j][i] !== '' || reqWk[j][i]);
        if (sure) { if (run0 === 0) st0 = j; run0++; continue; }
        var limit = lockedRunLimit(i,st0,j-1);
        if (run0 > limit) errs += pNames[i] + 'さんは、指定した担務・補助・研修・出張・振替出勤だけで ' + run0 + ' 日連続（' + fmtMD(dates[st0]) + '～' + fmtMD(dates[j - 1]) + '）になり、上限 ' + limit + ' 日を超えます。\n';
        run0 = 0;
      }
    }
  }
  for (i = 0; i < NP; i++) reqNow[i] = false;
  if (errs.length > 0) return '希望休を確認してください。\n\n' + errs;

  wkDuty = mk2(ND, NP, -1);
  wkHojo = mk2(ND, NP, false);
  absLab = mk2(ND, NP, '');
  absCnt = mk1(ND, 0);
  nl = mk1(NP, 0);
  wkCnt = mk1(NP, 0);
  tot = mk1(NP, 0);
  per = mk2(NP, NDT, 0);
  prevD = mk1(NP, -1);
  sVal = mk2(NP, ND, '');
  sKind = mk2(NP, ND, 0);
  return '';
}

// ---------------------------------------------------------------------
//  振替休の初期配置で、同じ週の非番・週休の位置を優先する。
//  1週間（日曜～土曜）の2つの休み＝「非番」（土曜の枠）と「週休」（日曜の枠）の位置関係を見る。
//  土日に出勤した人は、その休みが同じ週の平日に移る（振替）。移した先の2つの休みが
//    二連休：隣り合う日（間が0日）
//    単休（飛び石）：間に PAT_GMIN～PAT_GMAX 日空ける
//  になるように、振替先の候補の優先順位を付ける（努力目標。守れなくても配置は続ける）。
// ---------------------------------------------------------------------
function holidayNonbanDay(p, week) {
  for (var day = 0; day < ND; day++) if (weekOf[day] === week && isHolD[day] && hopeTyp[day][p] === '非番') return day;
  return -1;
}
function isHolidayNonban(day, p) { return isHolD[day] && hopeTyp[day][p] === '非番'; }
function patOk(a, b, p) {
  var g = Math.abs(a - b) - 1;
  if (pPat[p] === 1) return g === 0;
  return g >= PAT_GMIN && g <= PAT_GMAX;
}
// 週 w の p さんについて、lab（'非番'か'週休'）の相手側の休みの位置を調べる
// st: 'none'=判定しない / 'fixed'=土日に休み（日付 idx）/ 'placed'=平日に配置済み / 'pending'=まだ未配置
function patPartner(p, w, lab) {
  var pdow = (lab === '非番') ? 7 : 6;
  var pl = (lab === '非番') ? '週休' : '非番';
  if (pl === '非番') { var holiday = holidayNonbanDay(p, w); if (holiday >= 0) return { st: 'placed', idx: holiday }; }
  var wd = -1, x;
  for (x = 0; x < ND; x++) if (weekOf[x] === w && dow[x] === pdow && !isHolD[x]) wd = x;
  if (wd < 0) return { st: 'none', idx: -1 };
  if (!worksWk(wd, p)) return { st: 'fixed', idx: wd };
  for (x = 0; x < ND; x++) if (!offDay[x] && weekOf[x] === w && absLab[x][p] === pl) return { st: 'placed', idx: x };
  return { st: 'pending', idx: -1 };
}
// 平日 x に p さんの lab を置くときの、パターンに合わない度合い（0=合う／PAT_W=合わない）
function patCostFor(p, x, lab, w) {
  if (!pPat[p]) return 0;
  var par = patPartner(p, w, lab), y, c;
  if (par.st === 'none') return 0;
  if (par.st === 'pending') {
    // 相手側がまだ未配置：合う置き場所が1日でも残っていれば、この日は合格
    c = 0;
    for (y = 0; y < ND; y++) {
      if (y !== x && !offDay[y] && weekOf[y] === w && absLab[y][p] === '' && noFix(y, p) && patOk(x, y, p)) c++;
    }
    return c > 0 ? 0 : PAT_W;
  }
  return patOk(x, par.idx, p) ? 0 : PAT_W;
}
// p さんの週 w の、土曜枠（非番）・日曜枠（週休）の休みの日（見つからなければ -1）
function patSlotDay(p, wd, lab, w) {
  var x;
  if (lab === '非番') { var holiday = holidayNonbanDay(p, w); if (holiday >= 0) return holiday; }
  if (!worksWk(wd, p)) return wd;
  for (x = 0; x < ND; x++) if (!offDay[x] && weekOf[x] === w && absLab[x][p] === lab) return x;
  return -1;
}
// 期間全体の実際の休日を評価する。週境界でも連続する休日は同じ連休。
function restPatternMetrics(p, isRest) {
  var days = 0, singles = 0, paired = 0, run = 0, previous = -1;
  var gaps = 0, matchingGaps = 0, gapDistance = 0;
  for (var day = 0; day <= ND; day++) {
    if (day < ND && isRest(day)) {
      if (pPat[p] === 2 && previous >= 0) {
        var gap = day - previous - 1;
        gaps++;
        if (gap >= PAT_GMIN && gap <= PAT_GMAX) matchingGaps++;
        gapDistance += Math.max(0, PAT_GMIN - gap, gap - PAT_GMAX);
      }
      previous = day;
      days++;
      run++;
    } else {
      if (run === 1) singles++;
      if (run === 2) paired += 2;
      run = 0;
    }
  }
  // どちらの希望も、希望に合う休日の日数を優先する。単休は間隔も評価する。
  var unmatched = days - (pPat[p] === 1 ? paired : singles);
  var penalty = unmatched * (ND * 5 + 1) + gapDistance;
  return {days:days, singles:singles, paired:paired, gaps:gaps, matchingGaps:matchingGaps, penalty:penalty};
}
function outputPattern(p, addedDay, removedDay) {
  return restPatternMetrics(p, function(day) {
    return day === addedDay || (day !== removedDay && isExtraRest(sVal[p][day]));
  });
}
function plannedPattern(p, addedDay) {
  return restPatternMetrics(p, function(day) { return day === addedDay || isRestNow(day, p); });
}
function totalPatternPenalty(metrics) {
  var total = 0;
  for (var p = 0; p < NP; p++) if (pPat[p]) total += metrics(p).penalty;
  return total;
}
function patternSummaryText() {
  var lines = [];
  for (var p = 0; p < NP; p++) {
    if (!pPat[p]) continue;
    var result = outputPattern(p);
    var detail = pPat[p] === 1
      ? '二連休）：二連休に含まれる休日 ' + result.paired + '／' + result.days + ' 日'
      : '単休）：単休 ' + result.singles + '／' + result.days + ' 日、間隔' + PAT_GMIN + '～' + PAT_GMAX + '日 ' + result.matchingGaps + '／' + result.gaps + ' 件';
    lines.push('・' + pNames[p] + '（' + detail);
  }
  return lines.length ? '\n\n休日パターン（作成期間全体）\n' + lines.join('\n') : '';
}

// 振替休の配置を深さ優先で探索し、行き詰まったら以前の配置を戻す（バックトラック）
// 連続出勤のチェック（plan の途中の状態で使う）。休み＝非番・週休・年休、または土日祝に出勤していない日。
function isRestNow(x, p) {
  if (plannedRestConversions[x]?.[p]) return false;
  if (offDay[x]) return !worksWk(x, p) && !hopeOther[x][p];
  var l = absLab[x][p];
  return SEASONAL_LEAVE.includes(l) || l === '非番' || l === '週休' || l === '年休' || l === '特別休';
}
function longestRun(p) {
  var run = 0, best = 0, x;
  for (x = 0; x < ND; x++) {
    if (isRestNow(x, p)) run = 0;
    else { run++; if (run > best) best = run; }
  }
  return best;
}
// 平日 x に p さんの lab を置いたときの、上限超過の度合い（0=超えない）。まだ置いていない休みは出勤とみなすので、目安として使う
function runCostFor(p, x, lab) {
  if (MAX_CONSEC <= 0) return 0;
  var old = absLab[x][p], over;
  absLab[x][p] = lab;
  over = longestRun(p) - MAX_CONSEC;
  absLab[x][p] = old;
  return over > 0 ? over * RUN_W : 0;
}

// 未配置の振替休（tasks[at]以降）と残りの年休で休める日を楽観的に考慮しても、
// 連続出勤の上限を超える人がいるか。超えるなら、この先をいくら探しても成立しないので打ち切る。
function runsStillPossible(tasks, at) {
  if (MAX_CONSEC <= 0) return true;
  var pend = {}, k, p, x, w, run, key;
  for (k = at; k < tasks.length; k++) {
    key = tasks[k].p + '_' + weekOf[tasks[k].j];
    pend[key] = true;
  }
  for (p = 0; p < NP; p++) {
    run = 0;
    for (x = 0; x < ND; x++) {
      if (isRestNow(x, p) || (!offDay[x] && absLab[x][p] === '' && noFix(x, p) && (pend[p + '_' + weekOf[x]] || nl[p] < leaveN[p]))) run = 0;
      else if (++run > lockedRunLimit(p,x-run+1,x)) return false;
    }
  }
  return true;
}

// 未配置の年休を連勤解消に先行使用する。設定回数・希望休・固定勤・必要担務を守る。
// 最初の上限超過区間には必ず休みが必要。その区間の平日だけを分岐し、失敗時は全て戻す。
function placeRunBreakingLeave(nodeState) {
  checkCalculationTime();
  if (MAX_CONSEC <= 0) return true;
  var person = -1, end = -1;
  for (var p = 0; p < NP && person < 0; p++) {
    var run = 0;
    for (var j = 0; j < ND; j++) {
      if (isRestNow(j, p)) run = 0;
      else if (++run > lockedRunLimit(p,j-run+1,j)) { person = p; end = j; break; }
    }
  }
  if (person < 0) return true;
  if (nl[person] >= leaveN[person]) return false;
  if (++nodeState.nodes > nodeState.limit) return false;
  var idx = [], key = [];
  var start = end;
  while (start > 0 && !isRestNow(start - 1,person)) start--;
  for (var x = start; x <= end; x++) {
    if (offDay[x] || absLab[x][person] !== '' || hopeFlag[x][person] || isFixed(x, person)) continue;
    if (!canAbsent(x, person)) continue;
    idx.push(x);
    key.push(runCostFor(person, x, '年休') + extraRestPlacementCost(x, person, '年休') + (hasLeave(person, weekOf[x]) ? 10000 : 0) +
      (dow[x] === prefDow ? 1000 : 0) - (NP - dutyListForDay(x).length - absCnt[x]) * 10 + RND());
  }
  var order = sortByKey(idx, key, idx.length);
  for (var k = 0; k < order.length; k++) {
    var day = order[k];
    absLab[day][person] = '年休'; absCnt[day]++; nl[person]++;
    if (placeRunBreakingLeave(nodeState)) return true;
    absLab[day][person] = ''; absCnt[day]--; nl[person]--;
    searchStats.repairs++;
    if (nodeState.nodes > nodeState.limit) break;
  }
  return false;
}

function placeSubstituteTasks(tasks, at, nodeState) {
  if ((nodeState.nodes & 31) === 0) checkCalculationTime();
  if (!runsStillPossible(tasks, at)) { runFailSeen = true; return false; }
  if (at >= tasks.length) {
    if (placeRunBreakingLeave(nodeState)) return true;
    runFailSeen = true;
    return false;
  }
  nodeState.nodes++;
  if (nodeState.nodes > nodeState.limit) return false;
  var task = tasks[at], p = task.p, j = task.j, lab = task.lab;
  var idx = [], key = [], x, k, order;
  for (x = 0; x < ND; x++) {
    if (!offDay[x] && weekOf[x] === weekOf[j] && absLab[x][p] === '' && noFix(x, p)) {
      if (canAbsent(x, p)) {
        idx.push(x);
        key.push(patCostFor(p, x, lab, weekOf[j]) + runCostFor(p, x, lab) + extraRestPlacementCost(x, p, lab) + (dow[x] === prefDow ? 1000 : 0) - (NP - dutyListForDay(x).length - absCnt[x]) * 10 + RND());
      }
    }
  }
  order = sortByKey(idx, key, idx.length);
  for (k = 0; k < order.length; k++) {
    x = order[k];
    absLab[x][p] = lab; absCnt[x]++;
    if (placeSubstituteTasks(tasks, at + 1, nodeState)) return true;
    absLab[x][p] = ''; absCnt[x]--;
    searchStats.repairs++;
  }
  return false;
}

// ---------------------------------------------------------------------
//  土日祝の出勤者・振替休・年休を決める（seed ごとに別の組合せ）
// ---------------------------------------------------------------------
function needsSubstitute(day, p, label) {
  return !reqWk[day][p] && !lockedExtra[day]?.[p] && !hasRetainedWeekRest(day,p,label) && !rosterLockCells.some(function(cells, at) {
    if (weekOf[at] !== weekOf[day] || cells[p]?.value !== label || retainedSpecialSource(at,p)) return false;
    return offDay[at] ? hasRetainedWeekRest(day,p) && !worksWk(at,p) : absLab[at][p] === label;
  });
}

// Explore rest placement jointly for named conversions on the same weekday.
var plannedConversionPreferences = null;
function conversionRestProfiles() {
  var groups = new Map(), perWorkerWeek = new Map();
  for (var request of extraRequests) {
    if (request.person < 0 || (request.label !== '非番' && request.label !== '週休')) continue;
    var workerWeek = weekOf[request.day] + '|' + request.person;
    perWorkerWeek.set(workerWeek,(perWorkerWeek.get(workerWeek) || 0) + 1);
    if (!request.fromStaffCell || offDay[request.day] || request.restSource !== undefined) continue;
    var key = request.day + '|' + request.label;
    if (!groups.has(key)) groups.set(key,[]);
    groups.get(key).push(request);
  }
  var coupled = Array.from(groups.values(),function(group) {
    return group.filter(function(r) { return perWorkerWeek.get(weekOf[r.day] + '|' + r.person) === 1; });
  }).filter(function(group) { return group.length > 1; });
  // 指定のある増員を先に扱い、職員未指定の枠では有資格者を入れ替えて試す。
  var linked = extraRequests.filter(function(r) {
    return (r.label === '非番' || r.label === '週休') && r.count === 1 && !offDay[r.day] &&
      (r.duty ?? r.reservedDuty) != null && !hasRetainedConversion(r);
  }).sort(function(a,b) {
    return Number(b.person >= 0) - Number(a.person >= 0) ||
      Number(b.restSource !== undefined) - Number(a.restSource !== undefined) || a.index - b.index;
  });
  var profiles = [null], seen = new Set();
  var variants = Math.max(linked.length ? 3 : 0, ...coupled.map(function(group) { return group.length; }));
  for (var choice = -1; choice < variants; choice++) {
    var preferences = new Map();
    for (var group of coupled) for (var i = 0; i < group.length; i++) {
      var r = group[i], week = weekOf[r.day], label = r.label;
      if (choice >= 0 && i === choice % group.length) label = label === '非番' ? '週休' : '非番';
      var weekend = dates.findIndex(function(_,day) {
        return weekOf[day] === week && !isHolD[day] && dow[day] === (label === '非番' ? 6 : 7);
      });
      if (weekend >= 0) preferences.set(week + '|' + r.person,{day:r.day,person:r.person,label:label,weekend:weekend});
    }
    for (var r of linked) {
      var week = weekOf[r.day], area = r.duty ?? r.reservedDuty;
      var weekend = dates.findIndex(function(_,day) {
        return weekOf[day] === week && !isHolD[day] && dow[day] === (r.label === '非番' ? 6 : 7);
      });
      if (weekend < 0 || r.restSource === weekend) continue;
      var people = pNames.map(function(_,p) { return p; }).filter(function(p) {
        var key = week + '|' + p;
        if (preferences.has(key) || (r.person >= 0 ? r.person !== p : perWorkerWeek.has(key)) ||
            !ok[area][p] || hopeFlag[r.day][p] || isFixed(r.day,p) || hopeFlag[weekend][p]) return false;
        return isFixed(weekend,p) || keepDay[weekend] > 0 ||
          dutyListForDay(weekend).some(function(d) { return ok[d][p]; });
      });
      if (people.length) {
        var p = people[(choice + 1) % people.length];
        preferences.set(week + '|' + p,{day:r.day,person:p,label:r.label,weekend:weekend,requestIndex:r.index});
      }
    }
    if (!preferences.size) continue;
    var signature = JSON.stringify(Array.from(preferences));
    if (!seen.has(signature)) {
      seen.add(signature);
      profiles.push(preferences);
    }
  }
  return profiles;
}
function hasRetainedConversion(request) {
  return request.person >= 0 && hasRetainedWeeklyExtra(request.day,request.person);
}
function plannedConversionPreference(day,person) {
  return plannedConversionPreferences?.get(weekOf[day] + '|' + person);
}

// The interim row is a rest so the existing staffing transaction can consume
// it. Run checks see the planned work, and no separate substitute is allocated.
var plannedRestConversions = [];
function reservePlannedRestConversions(seed) {
  var skipped = new Set(), groups = new Map();
  for (var request of extraRequests) if (request.person >= 0 && (request.label === '非番' || request.label === '週休')) {
    var key = weekOf[request.day] + '|' + request.person;
    if (!groups.has(key)) groups.set(key,[]);
    groups.get(key).push(request);
  }
  // Try only on some seeds so the ordinary exploration remains available.
  // A weekday conversion can use the rest earned by a qualified weekend worker.
  if (seed % 4 !== 1) for (var request of extraRequests) {
    if (request.person >= 0 || request.count !== 1 || request.duty == null || offDay[request.day] ||
        (request.label !== '週休' && request.label !== '非番')) continue;
    var day = request.day, week = weekOf[day];
    var weekend = dates.findIndex(function(_,j) {
      return weekOf[j] === week && !isHolD[j] && dow[j] === (request.label === '週休' ? 7 : 6);
    });
    if (weekend < 0) continue;
    var people = [];
    for (var p = 0; p < NP; p++) {
      var key = week+'|'+p;
      if (groups.has(key) || !ok[request.duty][p] || !worksWk(weekend,p) ||
          hopeFlag[day][p] || isFixed(day,p) || absLab[day][p] ||
          flexibleRequests.some(function(flex){return flex.p===p && weekOf[flex.day]===week;}) ||
          !canAbsent(day,p)) continue;
      people.push(p);
    }
    if (people.length) {
      var p = people.find(function(person) {
        return plannedConversionPreference(day,person)?.requestIndex === request.index;
      }) ?? people[seed % people.length];
      groups.set(week+'|'+p,[Object.assign({},request,{person:p,fromStaffCell:true})]);
    }
  }
  for (var requests of groups.values()) {
    if (requests.length !== 1) continue;
    var r = requests[0], day = r.day, p = r.person, week = weekOf[day];
    if (hasRetainedConversion(r) || offDay[day] || (r.duty ?? r.reservedDuty) == null ||
        absLab[day][p] !== '' || hopeFlag[day][p] || isFixed(day,p) ||
        flexibleRequests.some(function(flex) { return flex.p === p && weekOf[flex.day] === week; })) continue;
    var nonban = r.label === '非番';
    var workDay = dates.findIndex(function(_,j) {
      return weekOf[j] === week && !isHolD[j] && dow[j] === (nonban ? 6 : 7);
    });
    if (workDay < 0) continue;
    var source = day, label = r.label, dutyDay = workDay;
    if (!worksWk(workDay,p)) {
      // The bought/cancelled label stays on its original weekend in the
      // interim table. The unconsumed rest can take that day in the swap.
      source = workDay;
      label = nonban ? '週休' : '非番';
      dutyDay = dates.findIndex(function(_,j) {
        return weekOf[j] === week && !isHolD[j] && dow[j] === (nonban ? 7 : 6);
      });
      if (dutyDay < 0 || isSundayNonban(dates[source],label) || hopeFlag[source][p] || isFixed(source,p) || rosterLockCells[source]?.[p]) continue;
    }
    if (r.restSource !== undefined && r.restSource !== source) continue;
    if (!worksWk(dutyDay,p) || !needsSubstitute(dutyDay,p,label) || !canAbsent(day,p)) continue;
    if (!plannedRestConversions[day]) plannedRestConversions[day] = [];
    plannedRestConversions[day][p] = {requestIndex:r.index,source:source};
    absLab[day][p] = label;
    absCnt[day]++;
    skipped.add(dutyDay + '|' + p);
  }
  return skipped;
}

function plan(seed, conversionPreferences) {
  plannedRestConversions = [];
  plannedConversionPreferences = conversionPreferences ?? null;
  specialRestRecords = []; specialRestSummary = '';
  checkCalculationTime();
  var j, p, q, x, k, m, ri, lab, placed, idx, key, order;
  var avail = [], res = mk1(NP, -1);
  RND = makeRng(seed);
  flexibleAnnual = 0;
  var flexibleNeeds = new Map();
  for (var request of flexibleRequests) {
    var requestKey = weekOf[request.day] + '|' + request.p;
    flexibleNeeds.set(requestKey, (flexibleNeeds.get(requestKey) || 0) + 1);
  }

  for (p = 0; p < NP; p++) { wkCnt[p] = 0; nl[p] = 0; }
  for (var retained of retainedSpecialRest) nl[retained.p]++;
  for (j = 0; j < ND; j++) {
    absCnt[j] = 0;
    for (p = 0; p < NP; p++) { wkDuty[j][p] = -1; wkHojo[j][p] = false; absLab[j][p] = ''; }
  }

  // (0) 希望休を先に入れる
  for (p = 0; p < NP; p++) {
    for (x = 0; x < ND; x++) {
      if (hopeTyp[x][p] !== '') {
        absLab[x][p] = hopeTyp[x][p];
        absCnt[x]++;
        if (hopeTyp[x][p] === '年休') nl[p]++;
      }
    }
  }

  // (1) 土日祝の出勤者（土日続けての出勤もあり）
  if (nWk > 0 || keepDay.some(function(count,j) { return count && offDay[j]; })) {
    // 祝日の出勤／祝日休を先に確定し、その結果を土曜日の優先判定に使う。
    var specialDayOrder = [];
    for (j = 0; j < ND; j++) if (offDay[j] && isHolD[j]) specialDayOrder.push(j);
    for (j = 0; j < ND; j++) if (offDay[j] && !isHolD[j]) specialDayOrder.push(j);
    specialDayOrder.sort(function(a,b) { return Number(isHolD[b]) - Number(isHolD[a]) || dayDifficulty(a) - dayDifficulty(b) || a - b; });
    for (var sj = 0; sj < specialDayOrder.length; sj++) {
      j = specialDayOrder[sj];
      if (offDay[j]) {
        var dayList = dutyListForDay(j);
        lab = dow[j] === 7 ? '週休' : '非番';
        var preferredWeekend = [];
        if (!isHolD[j] && flexibleNeeds.size) {
          for (p = 0; p < NP; p++) {
            var needs = flexibleNeeds.get(weekOf[j] + '|' + p);
            preferredWeekend[p] = needs > 0 && needsSubstitute(j, p, lab);
          }
        }
        if (dayList.length === 0 && !keepDay[j]) {            // 全担務が欠区の日：補助の指定だけ出勤させる
          for (p = 0; p < NP; p++) if (fixHojo[j][p]) {
            wkHojo[j][p] = true;
            wkCnt[p]++;
            if (preferredWeekend[p]) {
              key = weekOf[j] + '|' + p;
              flexibleNeeds.set(key, flexibleNeeds.get(key) - 1);
            }
          }
          continue;
        }
        avail = [];
        for (p = 0; p < NP; p++) avail.push(!hopeFlag[j][p] && !fixHojo[j][p]);
        for (p = 0; p < NP; p++) if (fixDuty[j][p] >= 0) avail[p] = true;
        for (p = 0; p < NP; p++) reqNow[p] = reqWk[j][p];
        setFix(j);
        var automaticSupport = [];
        var neededSupport = keepDay[j] - fixHojo[j].filter(Boolean).length;
        // 振替休まで成立させるため、通常の優先点で土日祝を配る候補も残す。
        var useStrong = seed % 4 !== 3;
        var jointSupport = useStrong && neededSupport > 0 && avail.some(function(available,p) {
          if (!available || isFixed(j,p)) return false;
          return strongSupportPriorities[p] !== 0 || dayList.some(function(d) {
            return strongDutyPriorities[p][d] !== 0;
          });
        });
        if (jointSupport && avail.filter(Boolean).length < dayList.length + neededSupport) {
          noteFailure(supportShortage(j, Math.max(0, avail.filter(Boolean).length - dayList.length) + fixHojo[j].filter(Boolean).length));
          return false;
        }
        // Leave some attempts unbiased in case extra weekend work blocks another constraint.
        if (!matchDay(dayList, dayList.length, avail, 1, res, seed % 4 === 3 ? undefined : preferredWeekend,
            j, jointSupport ? neededSupport : 0, automaticSupport, useStrong)) {
          recordDutyFailure(j, avail, '土日祝の割当失敗例'); noteFailure('土日祝の担務割当が不成立'); return false;
        }
        if (!jointSupport && neededSupport > 0) {
          var supportScores = [];
          for (p = 0; p < NP; p++) if (avail[p] && res[p] < 0 && !isFixed(j,p)) {
            automaticSupport.push(p);
            supportScores.push((reqNow[p] ? -100000 : 0) + wkCnt[p] * 100 - hojoCost(p) + RND() * 50);
          }
          if (automaticSupport.length < neededSupport) {
            noteFailure(supportShortage(j, automaticSupport.length + fixHojo[j].filter(Boolean).length));
            return false;
          }
          automaticSupport = sortByKey(automaticSupport, supportScores, automaticSupport.length).slice(0,neededSupport);
        }
        for (p = 0; p < NP; p++) {
          if (reqNow[p] && res[p] < 0 && !fixHojo[j][p] && !automaticSupport.includes(p)) { noteFailure('振替出勤が必要な職員を休日に配置できない'); return false; }
          reqNow[p] = false;
        }
        for (p = 0; p < NP; p++) {
          if (res[p] >= 0) { wkDuty[j][p] = res[p]; wkCnt[p]++; }
          else if (fixHojo[j][p] || automaticSupport.includes(p)) { wkHojo[j][p] = true; wkCnt[p]++; }   // 補助として出勤
          if (preferredWeekend[p] && worksWk(j, p)) {
            key = weekOf[j] + '|' + p;
            flexibleNeeds.set(key, flexibleNeeds.get(key) - 1);
          }
        }
      }
    }
  }

  // (2) 土日出勤の振替休：全件を集め、バックトラックでまとめて配置
  // 祝日出勤は従来仕様どおり振替なし。
  // Keep ordinary candidates in the search as well as the early-conversion route.
  var reservedSubstitutes = seed % 4 === 0 ? new Set() : reservePlannedRestConversions(seed);
  var subTasks = [];
  for (j = 0; j < ND; j++) {
    if (offDay[j] && !isHolD[j]) {
      lab = (dow[j] === 7) ? '週休' : '非番';
      for (p = 0; p < NP; p++) {
        if (!worksWk(j, p) || !needsSubstitute(j, p, lab) || reservedSubstitutes.has(j + '|' + p)) continue;
        var flexible = flexibleRequests.find(function(r) {
          return r.p === p && weekOf[r.day] === weekOf[j] && absLab[r.day][p] === FLEX_REST;
        });
        if (flexible) absLab[flexible.day][p] = lab;
        else subTasks.push({ j: j, p: p, lab: lab });
      }
    }
  }
  for (var request of flexibleRequests) {
    p = request.p;
    if (absLab[request.day][p] !== FLEX_REST) continue;
    if (nl[p] >= leaveN[p]) {
      noteFailure(pNames[p] + 'さん ' + fmtMD(dates[request.day]) + '：' + FLEX_REST_LABEL + 'に使える同じ週の振替休・年休（計年）がありません。');
      return false;
    }
    absLab[request.day][p] = '年休';
    nl[p]++;
    flexibleAnnual++;
  }
  // 担当の重なりも含め、実際に全担務を埋められる日が少ない振替を先に探索。
  for (var task of subTasks) {
    task.openings = 0;
    for (var x = 0; x < ND; x++) {
      if (!offDay[x] && weekOf[x] === weekOf[task.j] && absLab[x][task.p] === '' &&
          noFix(x,task.p) && canAbsent(x,task.p)) task.openings++;
    }
  }
  subTasks.sort(function(a, b) {
    var pa = plannedConversionPreference(a.j,a.p), pb = plannedConversionPreference(b.j,b.p);
    return Number(pb?.label === b.lab) - Number(pa?.label === a.lab) || a.openings - b.openings ||
      leaveN[a.p] - leaveN[b.p];
  });
  runFailSeen = false;
  var blockedTask = subTasks.find(function(task) { return task.openings === 0; });
  if (blockedTask) {
    var detail = fmtMD(dates[blockedTask.j]) + '：' + pNames[blockedTask.p] + 'さんの' + blockedTask.lab +
      'を同じ週に入れると、必要担務または補助を確保できないか、希望・固定指定と重なります。';
    if (!planningFailureDetail) planningFailureDetail = detail;
    noteFailure('同じ週に振替休を入れられる日がない');
    return false;
  }
  var substituteSearch = { nodes: 0, limit: 5000 };
  if (!placeSubstituteTasks(subTasks, 0, substituteSearch)) {
    if (substituteSearch.nodes > substituteSearch.limit) searchLimitSeen = true;
    noteFailure(runFailSeen ? '振替休の配置が不成立（連続出勤' + MAX_CONSEC + '日以内にできない）' : '振替休の配置をバックトラックしても不成立');
    return false;
  }

  // (3) 計画年休（補助を寄せたい曜日を避けて、他の日から埋める）
  for (ri = 1; ri <= nLeave; ri++) {
    var idxP = [], keyP = [];
    for (p = 0; p < NP; p++) { idxP.push(p); keyP.push(nl[p] + RND()); }
    var orderP = sortByKey(idxP, keyP, NP);
    for (q = 0; q < NP; q++) {
      p = orderP[q];
      if (nl[p] < ri && ri <= leaveN[p]) {
        idx = []; key = []; m = 0;
        for (x = 0; x < ND; x++) {
          if (!offDay[x]) {
            var kv = 0;
            if (hasLeave(p, weekOf[x])) kv += 10000;
            if (dow[x] === prefDow) kv += 1000;
            kv += extraRestPlacementCost(x, p, '年休');
            if (pPat[p]) kv += plannedPattern(p, x).penalty * 20;
            kv += -(NP - dutyListForDay(x).length - absCnt[x]) * 10 + RND();
            idx.push(x); key.push(kv); m++;
          }
        }
        order = sortByKey(idx, key, m);
        for (k = 0; k < m; k++) {
          x = order[k];
          if (absLab[x][p] === '' && canAbsent(x, p)) {
            absLab[x][p] = '年休';
            absCnt[x]++;
            nl[p]++;
            break;
          }
        }
      }
    }
  }
  return true;
}

// ---------------------------------------------------------------------
//  日ごとの担務を決めて sVal / sKind に入れる
//  sKind: 0=なし 1=灰(非番・週休・祝日休) 2=未使用 3=灰(年休)
//         4=薄橙(祝日出勤) 5=薄緑(希望休) 6=灰(希望の担務)
// ---------------------------------------------------------------------
function buildSchedule() {
  var j, p, d, avail, res = mk1(NP, -1);
  lastFailedDay = -1;
  extraRecords = []; extraBase = null; extraOnDay = mk2(ND, NP, false); extraSummary = '';
  for (p = 0; p < NP; p++) {
    tot[p] = 0;
    prevD[p] = -1;
    for (d = 0; d < NDT; d++) per[p][d] = 0;
  }
  for (j = 0; j < ND; j++) {
    if (offDay[j]) {
      for (p = 0; p < NP; p++) {
        if (wkDuty[j][p] >= 0) {
          sVal[p][j] = dName[wkDuty[j][p]];
          tot[p]++;
          if (fixDuty[j][p] === wkDuty[j][p]) sKind[p][j] = 6;
          else if (isHolD[j]) sKind[p][j] = 4;
          else sKind[p][j] = 0;
        } else if (wkHojo[j][p]) {
          sVal[p][j] = '補助';            // 土日祝に補助として出勤（指定どおり）
          tot[p]++;
          sKind[p][j] = fixHojo[j][p] ? 6 : isHolD[j] ? 4 : 0;
        } else if (hopeOther[j][p]) {
          sVal[p][j] = hopeOther[j][p];   // 担務表にない勤務（研修など）
          sKind[p][j] = 5;
        } else {
          var lock = rosterLockCells[j]?.[p];
          if (lock && isExtraRest(lock.value)) sVal[p][j] = displayLockValue(lock);
          else if (isHolD[j] && hopeTyp[j][p] === '非番') sVal[p][j] = '非番';
          else if (hopeTyp[j][p] === '特別休' || SEASONAL_LEAVE.includes(hopeTyp[j][p])) sVal[p][j] = hopeTyp[j][p];
          else if (isHolD[j]) sVal[p][j] = '祝日休';
          else if (dow[j] === 7) sVal[p][j] = '週休';
          else sVal[p][j] = '非番';
          sKind[p][j] = hopeFlag[j][p] ? 5 : 1;
        }
        prevD[p] = -1;
      }
    } else {
      avail = [];
      for (p = 0; p < NP; p++) avail.push(absLab[j][p] === '' && !fixHojo[j][p]);
      setFix(j);
      var dlj = dutyListForDay(j);
      if (!matchDay(dlj, dlj.length, avail, 2, res, undefined, j)) { recordDutyFailure(j, avail, '平日の割当失敗例'); if (lastFailedDay < 0) lastFailedDay = j; noteFailure('平日の担務割当が不成立'); res = maximumDayAssignment(dlj, avail, fixDuty[j]); }
      for (p = 0; p < NP; p++) {
        if (res[p] >= 0) {
          sVal[p][j] = dName[res[p]];
          tot[p]++;
          per[p][res[p]]++;
          sKind[p][j] = (fixDuty[j][p] === res[p]) ? 6 : 0;
        } else if (absLab[j][p] !== '') {
          sVal[p][j] = absLab[j][p];
          if (hopeFlag[j][p]) sKind[p][j] = 5;
          else if (absLab[j][p] === '年休') sKind[p][j] = 3;
          else sKind[p][j] = 0;
        } else {
          sVal[p][j] = '補助';
          sKind[p][j] = fixHojo[j][p] ? 6 : 0;
        }
      }
      for (p = 0; p < NP; p++) prevD[p] = res[p];
    }
  }
  return lastFailedDay < 0;
}

// 局所修復：平日の割当が失敗した場合、失敗日にある計画年休を同じ週の別平日に移して再試行
function buildScheduleWithLocalRepair() {
  if (buildSchedule()) return true;
  var failed = lastFailedDay, p, x, oldLabel, oldCount, attempts = 0;
  if (failed < 0 || offDay[failed]) return false;
  for (p = 0; p < NP && attempts < MAX_LOCAL_REPAIR; p++) {
    if (absLab[failed][p] !== '年休' || hopeFlag[failed][p] || isFixed(failed, p)) continue;
    oldLabel = absLab[failed][p];
    absLab[failed][p] = ''; absCnt[failed]--;
    for (x = 0; x < ND && attempts < MAX_LOCAL_REPAIR; x++) {
      if (x === failed || offDay[x] || weekOf[x] !== weekOf[failed] || absLab[x][p] !== '' || isFixed(x, p)) continue;
      attempts++;
      if (!canAbsent(x, p)) continue;
      absLab[x][p] = oldLabel; absCnt[x]++;
      searchStats.repairs++;
      if (buildSchedule()) return true;
      absLab[x][p] = ''; absCnt[x]--;
    }
    absLab[failed][p] = oldLabel; absCnt[failed]++;
  }
  // 失敗日の同じ週だけ、複数の自動休の移動も試す。
  return repairPlanWeek(failed);
}

// 事前診断：担当可能者が少ない担務、固定指定の競合、日別の候補不足を検出
function preflightDiagnostics() {
  var out = [], j, p, d, list, avail, count, fixedCount;
  for (d = 0; d < NDT; d++) {
    if (!weekdayLists.slice(1).some(function(list){ return list.includes(d); }) && !wkL.some(function(x){ return x === d; })) continue;
    count = 0; for (p = 0; p < NP; p++) if (ok[d][p]) count++;
    if (count === 1) out.push('担務「' + dName[d] + '」は担当可能者が1人だけです。');
  }
  for (j = 0; j < ND; j++) {
    list = dutyListForDay(j);
    if (!list.length) continue;
    avail = [];
    for (p = 0; p < NP; p++) avail.push((!hopeFlag[j][p] && !fixHojo[j][p]) || fixDuty[j][p] >= 0);
    fixedCount = 0;
    for (p = 0; p < NP; p++) if (fixDuty[j][p] >= 0) fixedCount++;
    if (fixedCount > list.length) out.push(fmtMD(dates[j]) + '：担務指定の人数が必要担務数を超えています。');
    for (var z = 0; z < list.length; z++) {
      count = 0;
      for (p = 0; p < NP; p++) if (ok[list[z]][p] && avail[p]) count++;
      if (count === 0) out.push(fmtMD(dates[j]) + '：担務「' + dName[list[z]] + '」の候補者がいません。');
    }
  }
  return out;
}

// 月間検証：必須担務、能力、固定指定、同日重複、振替休の配置を確認
function scheduledSupportCount(day) {
  return sVal.filter(function(row) { return row[day] === '補助'; }).length;
}

function supportShortage(day, available) {
  return fmtMD(dates[day]) + '：補助を' + keepDay[day] + '人残す設定ですが、確保できる補助は' + available + '人です。';
}

function validateMonthlySchedule() {
  var errors = [], j, p, d, seen, v, expected, actual;
  for (j = 0; j < ND; j++) {
    seen = Object.create(null);
    if (keepDay[j] && scheduledSupportCount(j) < keepDay[j]) errors.push(supportShortage(j, scheduledSupportCount(j)));
    expected = dutyListForDay(j);
    for (p = 0; p < NP; p++) {
      v = sVal[p][j];
      if (isSundayNonban(dates[j],v)) errors.push(fmtMD(dates[j]) + '：日曜日に' + pNames[p] + 'さんの非番が配置されています。');
      if (v === FLEX_REST || (hopeTyp[j][p] === FLEX_REST && !isExtraRest(v))) {
        errors.push(pNames[p] + 'さん ' + fmtMD(dates[j]) + '：' + FLEX_REST_LABEL + 'の種類を確定できていません。');
      }
      if (dow[j] >= 6 && (v === '年休' || v === '計年')) errors.push(fmtMD(dates[j]) + '：' + pNames[p] + 'さんの年休・計年が土日に配置されています。');
      d = dName.indexOf(v);
      if (d >= 0) {
        if (!ok[d][p]) errors.push(fmtMD(dates[j]) + '：' + pNames[p] + 'さんに担当不可の担務「' + v + '」が割り当てられています。');
        var requestedExtra = extraRecords.some(function(r){return r.day===j && r.p===p && (extraRequests[r.requestIndex]?.duty ?? r.vacancyDuty)===d;});
        if (!requestedExtra && expected.indexOf(d) < 0) errors.push(fmtMD(dates[j]) + '：その日に配置しない担務「' + v + '」に' + pNames[p] + 'さんが配置されています。');
        if (keq[j][d]) errors.push(fmtMD(dates[j]) + '：欠区の担務「' + v + '」に' + pNames[p] + 'さんが配置されています。');
        if (seen[v]) errors.push(fmtMD(dates[j]) + '：担務「' + v + '」が重複しています。');
        seen[v] = true;
      }
    }
    for (p = 0; p < NP; p++) {
      if (fixDuty[j][p] >= 0 && sVal[p][j] !== dName[fixDuty[j][p]]) errors.push(fmtMD(dates[j]) + '：' + pNames[p] + 'さんの固定指定と割当が一致しません。');
      if (fixHojo[j][p] && sVal[p][j] !== '補助') errors.push(fmtMD(dates[j]) + '：' + pNames[p] + 'さんの補助の指定と割当が一致しません。');
    }
    for (var q = 0; q < expected.length; q++) {
      if (!seen[dName[expected[q]]]) errors.push(fmtMD(dates[j]) + '：必要担務「' + dName[expected[q]] + '」が未配置です。');
    }
  }
  // 土日出勤者には、祝日出勤を除き同じ週の平日に振替休があるかを確認
  for (j = 0; j < ND; j++) {
    if (offDay[j] && !isHolD[j]) {
      for (p = 0; p < NP; p++) if (worksWk(j, p) && !reqWk[j][p]) {
        if (extraOnDay[j]?.[p] || hasRetainedWeeklyExtra(j,p)) continue;
        actual = false;
        var substituteLabel = dow[j] === 6 ? '非番' : '週休';
        if (hasRetainedWeekRest(j,p,substituteLabel) || extraRestCancelled(p, weekOf[j], substituteLabel) ||
            (substituteLabel === '非番' && specialNonbanMoved(p, weekOf[j]))) actual = true;
        var adjustedWeek = hasRetainedWeekRest(j,p) || extraWeekAdjusted(p, weekOf[j]);
        for (var x = 0; x < ND; x++) if ((!offDay[x] || adjustedWeek) && weekOf[x] === weekOf[j] && sVal[p][x] === substituteLabel && (offDay[x] || absLab[x][p] === substituteLabel)) actual = true;
        if (!actual) errors.push(fmtMD(dates[j]) + '：' + pNames[p] + 'さんの土日出勤に対応する振替休がありません。');
      }
    }
  }
  // 通常は5連勤。増員対象者だけ、その週内に収まる6連勤を認める。
  if (MAX_CONSEC > 0) {
    for (p = 0; p < NP; p++) {
      var runIssues = outputWorkRunIssues(p);
      for (var ri = 0; ri < runIssues.length; ri++) {
        var issue = runIssues[ri];
        errors.push(pNames[p] + 'さんの連続出勤が ' + issue.length + ' 日になっています（' + fmtMD(dates[issue.start]) + '～' + fmtMD(dates[issue.end]) + '）。この期間の上限は ' + issue.limit + ' 日です。');
      }
    }
  }
  for (p = 0; p < NP; p++) {
    for (j = 0; j < ND; j++) if (isHolD[j] && hopeTyp[j][p] === '非番') {
      if (sVal[p][j] !== '非番') errors.push(pNames[p] + 'さんの' + fmtMD(dates[j]) + '：祝日に指定した非番が保持されていません。');
      for (var other = 0; other < ND; other++) if (other !== j && weekOf[other] === weekOf[j] && sVal[p][other] === '非番')
        errors.push(pNames[p] + 'さんの' + fmtMD(dates[other]) + '：祝日に非番を指定した週に、別の非番が配置されています。');
    }
    var requestedLeave = 0;
    for (j = 0; j < ND; j++) if (hopeTyp[j][p] === '年休' && !specialRestRecords.some(function(r) { return r.p === p && r.source === j; })) requestedLeave++;
    if (outputLeaveCount(p) > Math.max(requestedLeave, automaticLeaveTarget(p)))
      errors.push(pNames[p] + 'さんの自動年休が設定回数を超えています。');
  }
  rosterLockCells.forEach(function(cells,day) {
    cells.forEach(function(entry,p) {
      if (sVal[p][day] !== displayLockValue(entry))
        errors.push(fmtMD(dates[day]) + '：' + entry.name + 'さんの固定済みの配置を保持できません。');
    });
  });
  return errors.concat(validateSpecialRest(), validateExtraStaffing());
}

// 組合せを試して、いちばん良い案で表を作る。成功なら '' を返す
// Upper bound for the base roster, before special-rest transfers and extra staffing.
function transferCapacityError() {
  var pending = specialRestRequests.filter(function(r) { return !retainedSpecialRest.some(function(a) { return a.p === r.p && a.day === r.day; }); });
  if (!pending.length) return '';
  var capacity = 0, substitutions = 0, annual = mk1(NP, 0), transfers = mk1(NP, 0);
  for (var day = 0; day < ND; day++) {
    var duties = dutyListForDay(day).length;
    var support = fixHojo[day].filter(Boolean).length;
    if (offDay[day]) {
      if (!isHolD[day]) substitutions += Math.max(0, duties + support - reqWk[day].filter(Boolean).length);
      continue;
    }
    capacity += NP - duties - Math.max(support, keepDay[day]);
    for (var p = 0; p < NP; p++) {
      if (hopeTyp[day][p] === '年休') annual[p]++;
      else if (hopeTyp[day][p]) capacity--;
    }
  }
  pending.forEach(function(r) { transfers[r.p]++; });
  // A fixed annual leave can be used as a transfer source only by the same person.
  var required = annual.reduce(function(total, count, p) { return total + Math.max(count, transfers[p]); }, 0);
  var available = Math.max(0, capacity - substitutions);
  if (available >= required) return '';
  return '[特別休の振替枠不足] 対象期間の平日に確保できる年休・計年は最大' + available +
    '人日です。特別休の振替元' + pending.length + '人日と、振替元に使わない固定年休' +
    (required - pending.length) + '人日を合わせて' + required + '人日必要です（' +
    (required - available) + '人日不足）。平日の必要担務・補助・固定指定・土日出勤の振替休を反映した、増員処理前の合計です。';
}
function solveCandidates(onProgress, options) {
  var sd, p, x, s1, s2, s3, sp, balance;
  var candidates = [], lastValidationErrors = [];
  var target = options && options.count === 3 ? 3 : 1;
  var attemptLimit = options?.attemptLimit ?? Math.max(NSEED, target);
  var randomOffset = options && options.randomize ? Math.floor(Math.random() * 1000000000) : 0;
  var signatures = Object.create(null), conversionProfiles = conversionRestProfiles();
  generatedRosters = []; variantSummary = '';
  patSummary = ''; nightSummary = '';
  failureStats = {};
  searchStats = { attempts: 0, planOk: 0, scheduleOk: 0, repairs: 0, candidateAttempts: 0, selectedCandidateRank: 0 };
  initializeFailureDiagnostics();
  searchStats.candidates=[]; searchStats.limit=attemptLimit; auditCandidate=null;
  var transferError = transferCapacityError();
  if (transferError) return transferError;
  var inputShortage = failureDiagnostics.rows.find(function(row) {
    return row.cells.some(function(cell) { return cell.assigned < cell.required; });
  });
  if (inputShortage) {
    var missing = inputShortage.cells.flatMap(function(cell,d) {
      return cell.assigned < cell.required ? [dName[d]] : [];
    });
    return fmtMD(inputShortage.num) + '：必要担務を別々の職員に割り当てられません。未配置の例「' +
      missing.join('・') + '」。担当可否・希望休・固定勤務を確認してください。';
  }
  solveFailureKind = 'searchExhausted';
  var diag = preflightDiagnostics();
  if (diag.length) { for (var di = 0; di < diag.length; di++) noteFailure('事前診断：' + diag[di]); }
  // 休みの計画が成立した全候補を残し、従来の評価順で最終割当を試す。
  for (sd = 0; sd < attemptLimit; sd++) {
    if (calculationTimeExpired()) { timeLimitReached = true; break; }
    if (onProgress) onProgress(sd + 1, attemptLimit, 'search');
    searchStats.attempts++;
    var preferences = conversionProfiles[sd % conversionProfiles.length];
    // Keep an early repeatable set as well as the randomized attempts.
    var offset = preferences && sd < conversionProfiles.length * 2 ? 0 : randomOffset;
    // Search a reproducible subset on every retry. Other candidates still
    // vary between runs; the configured base seed applies to both subsets.
    if (options?.districtRetry && sd < 8 && offset !== 0) offset = 432100000;
    var seed = sd + seedBase * NSEED + offset;
    auditCandidate={stage:'休みの計画',seed:seed,reasons:{}};searchStats.candidates.push(auditCandidate);
    var planned;
    try { planned = plan(seed,preferences); }
    catch (error) { if (error.name !== 'TanmuTimeLimit') throw error; break; }
    auditCandidate.result=planned?'割当候補':'計画不成立';
    if (planned) {
      searchStats.planOk++;
      s1 = 99; s2 = 0;
      for (p = 0; p < NP; p++) {
        s2 += nl[p];
        if (leaveN[p] > 0 && nl[p] - leaveN[p] < s1) s1 = nl[p] - leaveN[p];
      }
      s3 = 0;
      if (prefDow > 0) {
        for (x = 0; x < ND; x++) {
          if (!offDay[x] && dow[x] !== prefDow) s3 -= (NP - dutyListForDay(x).length - absCnt[x]);
        }
      }
      balance = 0;
      for (x = 0; x < ND; x++) if (!offDay[x]) {
        var surplus = Math.max(0, NP - dutyListForDay(x).length - absCnt[x]);
        balance += surplus * surplus;
      }
      sp = -totalPatternPenalty(plannedPattern);
      var conversionFit = preferences && Array.from(preferences.values()).every(function(r) {
        return absLab[r.day][r.person] === r.label;
      }) ? 1 : 0;
      candidates.push({ seed: seed, preferences: preferences, conversionFit: conversionFit, flexibleAnnual: flexibleAnnual, s1: s1, s2: s2, sp: sp, s3: s3, balance: balance });
    }
  }
  activeCalcDeadline = finalCalcDeadline;
  if (!candidates.length && timeLimitReached) return calculationTimeoutMessage();
  if (!candidates.length) return '条件を満たす組合せが見つかりませんでした。' +
    (planningFailureDetail ? '\n' + planningFailureDetail : '') + '\n\n試行回数：' + searchStats.attempts + '\n' + failureSummary() + '\n\n担当エリア（空欄＝担当不可）、担務数、希望休、振替休の条件を確認してください。';
  candidates.sort(function(a, b) {
    return b.conversionFit - a.conversionFit || a.flexibleAnnual - b.flexibleAnnual || b.s1 - a.s1 || b.s2 - a.s2 || b.s3 - a.s3 || b.sp - a.sp || a.balance - b.balance || a.seed - b.seed;
  });
  for (var ci = 0; ci < candidates.length; ci++) {
    if (onProgress) onProgress(ci + 1, candidates.length, 'candidate');
    searchStats.candidateAttempts++;
    auditCandidate={stage:'担務割当・振替・増員・最終検証',seed:candidates[ci].seed,reasons:{},result:'不成立'};searchStats.candidates.push(auditCandidate);
    // シードから再作成し、直前の候補の局所修復・担務交換を引き継がない。
    try {
      checkCalculationTime();
      if (!plan(candidates[ci].seed,candidates[ci].preferences)) { noteFailure('候補の再作成が不成立'); continue; }
      if (!buildScheduleWithLocalRepair()) { rememberReview('局所修復後も平日担務割当が不成立'); noteFailure('局所修復後も平日担務割当が不成立'); continue; }
      rememberReview('担務割当後');
      var linkedError = solveSpecialAndExtraWithRepair();
      if (linkedError) { noteFailure(linkedError); continue; }
      improveAutomaticLeaveAndSupport();
    } catch (error) {
      if (error.name !== 'TanmuTimeLimit') throw error;
      if (target > 1 && generatedRosters.length) return finishRosterOptions(target);
      return calculationTimeoutMessage();
    }
    improveNightPreferences();
    var validationErrors = validateMonthlySchedule();
    for (var record of extraRecords) if (record.displaced >= 0 && sVal[record.displaced][record.day] === '補助' &&
        !extraRecords.some(function(other) { return other.p === record.displaced && other.day === record.day; })) {
      validationErrors.push(fmtMD(dates[record.day]) + '：' + pNames[record.displaced] +
        'さんの別日の担務または年休を確保できませんでした。');
    }
    if (validationErrors.length) {
      auditCandidate.validation=validationErrors.slice();
      lastValidationErrors = validationErrors.slice(0, 20);
      rememberReview('月間検証で不成立');
      noteFailure('月間検証で不成立');
      continue;
    }
    var signature = JSON.stringify(sVal);
    if (target > 1 && signatures[signature]) { noteFailure('同じ割当の案を除外'); continue; }
    auditCandidate.result='成立';
    signatures[signature] = true;
    searchStats.scheduleOk++;
    searchStats.selectedCandidateRank = ci + 1;
    patSummary = patternSummaryText();
    nightSummary = nightPreferenceSummary();
    if (target === 1) return '';
    var option = captureRosterOption(candidates[ci].seed, ci + 1);
    option.autoRest = extraRecords.reduce(function(cost, r) {
      if (extraRequests[r.requestIndex].kind === AUTO_EXTRA_REST) {
        if (r.kind === '買上') cost.buy++;
        else if (r.kind === '廃休') cost.cancel++;
      }
      return cost;
    }, {buy:0, cancel:0});
    option.leave = rosterLeaveScore();
    option.flexibleAnnual = flexibleAnnual;
    option.patternPenalty = totalPatternPenalty(outputPattern);
    option.nextDayMisses = nightPreferenceStats().missed;
    if (hasStrongAssignmentPriority) {
      option.strongPriority = rosterStrongPriorityStats();
      option.strongPriorityCost = option.strongPriority.avoidedMisses - option.strongPriority.matched;
    }
    generatedRosters.push(option);
    generatedRosters.sort(compareRosterLeave);
    if (generatedRosters.length >= target) {
      generatedRosters.length = target;
      var last = generatedRosters[target - 1];
      if (!hasStrongAssignmentPriority && !last.autoRest.buy && !last.autoRest.cancel && !last.flexibleAnnual && !last.leave.missing && !last.leave.zero && !last.patternPenalty && !last.nextDayMisses) break;
    }
  }
  if (target > 1 && generatedRosters.length) return finishRosterOptions(target);
  return '全候補で担務の割当または最終検証が不成立となったため、未成立の確認用勤務表を出力します。\n確認した候補数：' + searchStats.candidateAttempts +
    (lastValidationErrors.length ? '\n\n最終検証のエラー例：\n' + lastValidationErrors.join('\n') : '') + '\n\n失敗原因集計：\n' + failureSummary();
}

// 翌日の配慮は、配置担務と休みの条件を保ったまま改善する。
function nextDayChoices(p, j) {
  if (pNightAfter[p] && j > 0 && j < ND) return nextDayPreferences.get(sVal[p][j - 1]);
}
function nightViolation(p, j) {
  var allowed = nextDayChoices(p, j);
  return !!allowed && !allowed.has(sVal[p][j]) && !isExtraRest(sVal[p][j]);
}
function nightPreferenceStats() {
  var stats = { staff: 0, target: 0, missed: 0, details: [] };
  if (!nextDayPreferences.size) return stats;
  for (var p = 0; p < NP; p++) if (pNightAfter[p]) {
    stats.staff++;
    for (var j = 1; j < ND; j++) if (nextDayChoices(p, j)) {
      stats.target++;
      if (nightViolation(p, j)) {
        stats.missed++;
        stats.details.push(fmtMD(dates[j]) + ' ' + pNames[p] + '：' + sVal[p][j]);
      }
    }
  }
  return stats;
}
function movableNightAssignment(day, p, duty) {
  if (extraOnDay[day]?.[p] || isFixed(day, p) || hopeFlag[day][p] || absLab[day][p] !== '') return false;
  // 土日祝は出勤者自体を変えず、担務同士のみ交換する。
  return duty >= 0 || (!offDay[day] && sVal[p][day] === '補助');
}
function canSwapForNight(day, p, q) {
  var a = sVal[p][day], b = sVal[q][day], da = dName.indexOf(a), db = dName.indexOf(b);
  if (a === b || !movableNightAssignment(day,p,da) || !movableNightAssignment(day,q,db)) return false;
  return (db < 0 || ok[db][p]) && (da < 0 || ok[da][q]);
}
function localNightMisses(day, p, q) {
  var n = 0;
  if (nightViolation(p, day)) n++;
  if (nightViolation(p, day + 1)) n++;
  if (nightViolation(q, day)) n++;
  if (nightViolation(q, day + 1)) n++;
  return n;
}
function swapNightValues(day, p, q) {
  var v = sVal[p][day]; sVal[p][day] = sVal[q][day]; sVal[q][day] = v;
}
function nightAssignmentCost(p, value) {
  var d = dName.indexOf(value);
  return strongAssignmentCost(p, value) * STRONG_PRIORITY_COST + (d < 0 ? 0 : priorityCost(p, d) + hojoCost(p));
}
function individualNightMisses(day,p) {
  return Number(nightViolation(p,day)) + Number(nightViolation(p,day+1));
}

// 日ごとに担当可否と配慮の改善数を計算してから、3人の交代を探す。
function findNightTriple() {
  var anchorsByDay = new Map();
  for (var p = 0; p < NP; p++) for (var j = 1; j < ND; j++) if (nightViolation(p,j)) {
    for (var day of [j-1,j]) {
      if (!anchorsByDay.has(day)) anchorsByDay.set(day,new Set());
      anchorsByDay.get(day).add(p);
    }
  }
  var best = null, bestGain = 0, bestCost = Infinity;
  for (var [day,anchors] of anchorsByDay) {
    if (calculationTimeExpired()) { timeLimitReached = true; break; }
    var people = [];
    for (var p = 0; p < NP; p++) {
      var value = sVal[p][day], duty = dName.indexOf(value);
      if (movableNightAssignment(day,p,duty)) people.push({p:p,value:value,duty:duty});
    }
    if (people.length < 3 || !people.some(function(person) { return anchors.has(person.p); })) continue;
    var changes = people.map(function(person) {
      var p = person.p, before = individualNightMisses(day,p), oldCost = nightAssignmentCost(p,person.value);
      return people.map(function(next) {
        if (person.value === next.value || (next.duty >= 0 && !ok[next.duty][p])) return null;
        sVal[p][day] = next.value;
        var gain = before - individualNightMisses(day,p);
        sVal[p][day] = person.value;
        return {gain:gain,cost:nightAssignmentCost(p,next.value)-oldCost};
      });
    });
    for (var a = 0; a < people.length; a++) if (anchors.has(people[a].p)) {
      for (var b = 0; b < people.length; b++) {
        var ab = changes[a][b];
        if (!ab) continue;
        for (var c = 0; c < people.length; c++) {
          var bc = changes[b][c], ca = changes[c][a];
          if (!bc || !ca) continue;
          var gain = ab.gain + bc.gain + ca.gain;
          if (gain <= 0 || gain < bestGain) continue;
          var cost = ab.cost + bc.cost + ca.cost;
          if (gain === bestGain && cost >= bestCost) continue;
          best = {day:day,people:[people[a].p,people[b].p,people[c].p],values:[people[b].value,people[c].value,people[a].value]};
          bestGain = gain; bestCost = cost;
        }
      }
    }
  }
  return best;
}

function applyNightExchange(exchange) {
  var day = exchange.day;
  exchange.people.forEach(function(p,i) {
    var oldDuty = dName.indexOf(sVal[p][day]);
    var newDuty = dName.indexOf(exchange.values[i]);
    sVal[p][day] = exchange.values[i];
    sKind[p][day] = isHolD[day] ? 4 : 0;
    if (offDay[day]) wkDuty[day][p] = newDuty;
    else {
      if (oldDuty >= 0) { per[p][oldDuty]--; tot[p]--; }
      if (newDuty >= 0) { per[p][newDuty]++; tot[p]++; }
    }
  });
}

function improveNightPreferences() {
  var initial = nightPreferenceStats();
  if (!initial.staff || !initial.missed) return;
  // 隣接日の担務を交換し、配慮対象者全体の例外が必ず減る交換だけを採用。
  // 職員の休み・研修・出張・固定指定・担当可否・日別担務数はそのまま維持する。
  for (var step = 0; step < Math.min(200, NP * ND); step++) {
    if (calculationTimeExpired()) { timeLimitReached = true; break; }
    var best = null, bestGain = 0, bestCost = Infinity;
    for (var p = 0; p < NP; p++) if (pNightAfter[p]) {
      for (var j = 1; j < ND; j++) if (nightViolation(p, j)) {
        for (var side = 0; side < 2; side++) {
          var day = j - side;
          for (var q = 0; q < NP; q++) if (canSwapForNight(day, p, q)) {
            var a = sVal[p][day], b = sVal[q][day];
            var before = localNightMisses(day, p, q);
            swapNightValues(day, p, q);
            var gain = before - localNightMisses(day, p, q);
            swapNightValues(day, p, q);
            if (gain < 1) continue;
            var cost = nightAssignmentCost(p, b) + nightAssignmentCost(q, a) - nightAssignmentCost(p, a) - nightAssignmentCost(q, b);
            if (gain > bestGain || (gain === bestGain && cost < bestCost)) {
              best = {day:day,people:[p,q],values:[b,a]}; bestGain = gain; bestCost = cost;
            }
          }
        }
      }
    }
    if (!best) best = findNightTriple();
    if (!best) break;
    applyNightExchange(best);
  }
}
function nightPreferenceSummary() {
  var stats = nightPreferenceStats();
  if (!stats.staff) return '';
  var text = '\n' + NIGHT_HEADER + '：対象' + stats.staff + '人、対象日' + stats.target + '件、反映' + (stats.target - stats.missed) + '件';
  if (stats.missed) text += '\n条件に合わない配置' + stats.missed + '件（固定指定・必要配置等を優先）\n' + stats.details.slice(0, 15).join('\n') + (stats.details.length > 15 ? '\nほか' + (stats.details.length - 15) + '件' : '');
  return text;
}


// 計算の時間枠。探索3分、最終割当まで合計4分を目安にし、出力用の時間を残す。
var SEARCH_BUDGET_MS = 180000;
var CALC_BUDGET_MS = 240000;
var searchDeadline = 0, finalCalcDeadline = 0, activeCalcDeadline = 0;
var timeLimitReached = false, timingSummary = '';
function startCalculationTimer(options) {
  var now = Date.now(), multiple = options && options.count === 3;
  searchDeadline = now + (multiple ? MULTI_SEARCH_BUDGET_MS : SEARCH_BUDGET_MS);
  finalCalcDeadline = now + (multiple ? MULTI_CALC_BUDGET_MS : CALC_BUDGET_MS);
  if (options?.deadline) {
    finalCalcDeadline = Math.min(finalCalcDeadline,options.deadline);
    searchDeadline = Math.min(searchDeadline,now + (finalCalcDeadline-now)*0.6);
  }
  activeCalcDeadline = searchDeadline;
  timeLimitReached = false; timingSummary = '';
}
function calculationTimeExpired() {
  return activeCalcDeadline > 0 && Date.now() >= activeCalcDeadline;
}
function checkCalculationTime() {
  if (!calculationTimeExpired()) return;
  timeLimitReached = true;
  var error = new Error('計算時間の目安に達しました。');
  error.name = 'TanmuTimeLimit';
  throw error;
}
function calculationTimeoutMessage() {
  return '計算時間の目安に達したため、安全に処理を終了しました。\n検証に合格した担務表はまだないため、未成立の確認用勤務表を出力します。\n探索試行：' + (searchStats.attempts || 0) + '回／候補確認：' + (searchStats.candidateAttempts || 0) + '案\n\n希望休・担当可能者の重なりを確認し、試行回数を減らすか乱数の開始値を変えて再実行してください。';
}
function solve(onProgress, options) {
  startCalculationTimer(options);
  solveFailureKind = 'conflict';
  searchLimitSeen = false;
  planningFailureDetail = '';
  try {
    var result = solveCandidates(onProgress, options);
    if (result && solveFailureKind !== 'conflict' && (timeLimitReached || searchLimitSeen)) solveFailureKind = 'searchLimit';
    if (!result && timeLimitReached) timingSummary = '\n計算時間管理：時間枠に合わせて探索・調整を切り上げ、検証に合格した候補を採用しました。';
    return result;
  } finally { activeCalcDeadline = 0; }
}
// 末尾の空欄は許可し、空欄の後に入力が再開している場合だけ停止する。
var AUTO_EXTRA_REST = '自動（廃休・買上あり）';
var vacancyDuties = [], extraRequests = [], extraRecords = [], extraBase = null, extraSummary = '', extraIgnored = 0;
var extraOnDay = [], EXTRA_SEARCH_LIMIT = 12000;
function prepareExtraStaffing(cfg) {
  extraRequests = []; extraRecords = []; extraBase = null; extraSummary = ''; extraIgnored = 0; extraOnDay = [];
  vacancyDuties = Array.from({length:ND},function(){return [];});
  var raw = cfg.extraRaw || [], totals = Object.create(null), namedDays = Object.create(null);
  for (var i = 0; i < raw.length; i++) {
    var row = raw[i], n = Number(row.count), kind = String(row.kind || '').trim();
    if (row.num < 0 || !isFinite(row.num)) return '増員設定' + row.row + '行目：日付を正しく入力してください。';
    if (!isMark(row.count) || !isFinite(n) || Math.round(n) !== n || n < 1 || n > NP) return '増員設定' + row.row + '行目：人数は1〜' + NP + 'の整数で入力してください。';
    if (['', '指定なし', '廃休', '買上', AUTO_EXTRA_REST].indexOf(kind) < 0) return '増員設定' + row.row + '行目：区分は自動（廃休・買上あり）、廃休、買上、指定なし、または空欄にしてください。';
    var day = row.num - startNum;
    if (day < 0 || day >= ND) { extraIgnored++; continue; }
    if ((dow[day]===7||isHolD[day])&&kind==='買上')return fmtMD(row.num)+'：日曜・祝日は買上にできません。指定を変更または解除してください。';
    if ((isHolD[day] || dow[day] === 6) && kind === '廃休') return fmtMD(row.num)+(dow[day]===6?'（土）':'（祝）')+'は廃休にできません。指定を変更または解除してください。';
    if (row.mode === 'vacancy') {
      var area = row.dutyIndex;
      if (n !== 1 || !Number.isInteger(area) || area < 0 || area >= NDT) return '欠員の担当区を選んでください。';
      if (keq[day][area]) return fmtMD(row.num)+'：'+dName[area]+'が欠区と欠員の両方に指定されています。';
      if (vacancyDuties[day].includes(area)) return fmtMD(row.num)+'：欠員の担当区「'+dName[area]+'」が重複しています。';
      vacancyDuties[day].push(area);
      // Automatic coverage is handled by the normal duty plan. A specified
      // rest conversion uses the same reservation and checks as extra staffing.
      if (kind !== '買上' && kind !== '廃休' && kind !== AUTO_EXTRA_REST) continue;
    }
    var fixedConversion = retainedWeeklyExtra.get(i);
    if (fixedConversion) {
      var fixedKey = day + '|' + fixedConversion.p;
      if (namedDays[fixedKey]) return '増員設定' + row.row + '行目：同じ日・同じ職員の指定が重複しています。';
      namedDays[fixedKey] = true;
      totals[day] = (totals[day] || 0) + n;
      if (totals[day] > NP) return fmtMD(row.num) + 'の増員人数の合計が職員数を超えています。';
      continue;
    }
    var name = String(row.name || '').trim(), person = -1;
    var duty = row.dutyIndex;
    if (duty == null && row.supportSlot == null && row.fromStaffCell === true && name) {
      var savedDuty = (cfg.rosterLocks?.[row.num] || []).find(function(entry) {
        return entry.extraDuty && entry.name === name;
      });
      if (savedDuty && dName.includes(savedDuty.value)) duty = dName.indexOf(savedDuty.value);
    }
    var retainedDuty = duty == null ? null : (cfg.rosterLocks?.[row.num] || []).find(function(entry){
      return entry.extraDuty && entry.value === dName[duty] && (!name || entry.name===name) &&
        !namedDays[day+'|'+pNames.indexOf(entry.name)] && (name || !raw.some(function(other){return other.num===row.num && other.name===entry.name;}));
    });
    if (retainedDuty) name = retainedDuty.name;
    if (duty != null && (n !== 1 || !Number.isInteger(duty) || duty < 0 || duty >= NDT || keq[day][duty]))
      return '増員設定' + row.row + '行目：担当区は人数1人で、欠区以外の登録担務を選んでください。';
    if (duty != null && extraRequests.some(function(r){return r.day===day && r.duty===duty;})) return fmtMD(row.num)+'：増員の担当区「'+dName[duty]+'」が重複しています。';
    if (duty != null && fixDuty[day].includes(duty)) return fmtMD(row.num)+'：担当区「'+dName[duty]+'」は固定勤務で指定されています。';
    if (name) {
      var matches = [];
      for (var p = 0; p < NP; p++) if (String(pNames[p]).trim() === name) matches.push(p);
      if (matches.length !== 1) return '増員設定' + row.row + '行目：指定名「' + name + '」が職員一覧にないか、同名の職員が複数います。';
      if (n !== 1) return '増員設定' + row.row + '行目：職員を指定するときは人数を1にしてください。複数人は行を分けて指定してください。';
      person = matches[0];
      if (row.restSourceNum !== undefined && duty == null && fixDuty[day][person] >= 0 &&
          Number.isInteger(row.restSourceNum)) {
        var conversionDay = row.restSourceNum - startNum;
        if (conversionDay !== day && conversionDay >= 0 && conversionDay < ND && weekOf[conversionDay] === weekOf[day]) day = conversionDay;
      }
      if (duty != null && !ok[duty][person]) return name + 'さんは増員の指定区「' + dName[duty] + '」を担当できません。';
      if (duty != null && isFixed(day,person)) return name + 'さんには同日の固定勤務があります。増員担当区との重複を確認してください。';
      if (hopeFlag[day][person])
        return '増員設定' + row.row + '行目：' + fmtMD(dates[day]) + 'の' + name + 'さんは希望休・その他勤務の指定があるため、増員対象にできません。';
      if (isFixed(day, person) && (kind === '廃休' || kind === '買上'))
        return '増員設定' + row.row + '行目：固定指定した職員を増員枠に含める場合は、区分を「指定なし」にしてください。廃休・買上は自動の休みを減らす指定です。';
      var key = day + '|' + person;
      if (namedDays[key]) return '増員設定' + row.row + '行目：同じ日・同じ職員の指定が重複しています。';
      namedDays[key] = true;
    }
    var restSource = undefined;
    if (row.restSourceNum !== undefined) {
      restSource = row.restSourceNum - startNum;
      if (!Number.isInteger(row.restSourceNum) || restSource < 0 || restSource >= ND ||
          weekOf[restSource] !== weekOf[day] || person < 0 || (kind !== '買上' && kind !== '廃休'))
        return '増員設定' + row.row + '行目：職員と同じ週の休みを指定してください。';
      if (hopeFlag[restSource][person] || isFixed(restSource,person))
        return '[指定の重複] ' + fmtMD(dates[day]) + 'の' + kind + '：' + name + 'さんの' +
          fmtMD(dates[restSource]) + 'は希望休・勤務・勤務表固定の指定があり、自動' +
          (kind === '買上' ? '非番' : '週休') + 'として使えません。';
    }
    totals[day] = (totals[day] || 0) + n;
    if (totals[day] > NP) return fmtMD(row.num) + 'の増員人数の合計が職員数を超えています。';
    // Older roster-cell entries stored the chosen rest date without the flag.
    var fromStaffCell = row.supportSlot == null && person >= 0 && (kind === '廃休' || kind === '買上') &&
      (row.fromStaffCell === true || (day === row.num - startNum && duty == null && restSource !== undefined && (!offDay[day] || restSource === day)));
    extraRequests.push({ index: extraRequests.length, duty: duty, day: day, count: n, kind: kind, restSource: restSource, supportSlot: row.supportSlot, fromStaffCell: fromStaffCell, label: kind === '廃休' ? '週休' : kind === '買上' ? '非番' : '年休', row: row.row, person: person, name: name });
  }
  for (var fixedDay = 0; fixedDay < ND; fixedDay++) {
    var automaticSlots = 0, hasExplicitRequest = false;
    for (var er = 0; er < extraRequests.length; er++) {
      var request = extraRequests[er];
      if (request.day !== fixedDay) continue;
      if (request.person >= 0 || request.duty != null) hasExplicitRequest = true;
      else if (request.label === '年休') automaticSlots += request.count;
    }
    if (!automaticSlots || hasExplicitRequest) continue;
    var fixedSupportCount = fixHojo[fixedDay].filter(Boolean).length;
    if (fixedSupportCount > automaticSlots) return fmtMD(dates[fixedDay]) + '：固定補助が' + fixedSupportCount + '人いますが、「指定なし」の増員枠は' + automaticSlots + '人です。人数または固定指定を確認してください。';
  }
  return '';
}
// Staff-cell rest conversions own their duty before ordinary assignment. The
// remaining workers can then be distributed without displacing an assignee.
function reserveStaffCellDuties() {
  reservedStaffCellDuties = mk1(ND, 0);
  for (var day = 0; day < ND; day++) {
    var rows = extraRequests.filter(function(r) { return r.day === day; });
    var explicit = new Set(rows.flatMap(function(r) { return r.duty == null ? [] : [r.duty]; }));
    var reserved = new Map();
    function place(request, seen) {
      for (var area of dayDuty[day]) {
        if (seen.has(area) || explicit.has(area) || fixDuty[day].includes(area) || !ok[area][request.person]) continue;
        seen.add(area);
        var previous = reserved.get(area);
        if (!previous || place(previous, seen)) { reserved.set(area, request); return true; }
      }
      return false;
    }
    for (var request of rows) if (request.fromStaffCell && request.duty == null) place(request, new Set());
    if (reserved.size) {
      // If a first-choice reservation blocks a remaining duty, augment the
      // day's assignment while keeping every already matched worker assigned.
      var openDuties = dayDuty[day].filter(function(area) { return !explicit.has(area); });
      var owners = mk1(NP, -1);
      for (var [area, request] of reserved) owners[request.person] = area;
      var unavailable = new Set(rows.filter(function(r) { return r.duty != null && r.person >= 0; })
        .map(function(r) { return r.person; }));
      var available = hopeFlag[day].map(function(absent,p) {
        return !absent && !fixHojo[day][p] && !unavailable.has(p);
      });
      var ordinary = maximumDayAssignment(openDuties.filter(function(area) { return !reserved.has(area); }),
        available.map(function(canWork,p) { return canWork && owners[p] < 0; }), fixDuty[day]);
      if (openDuties.some(function(area) { return !reserved.has(area) && !ordinary.includes(area); })) {
        var combined = maximumDayAssignment(openDuties, available, fixDuty[day], owners);
        reserved = new Map(Array.from(reserved.values(), function(r) { return [combined[r.person],r]; }));
      }
    }
    for (var [area, request] of reserved) request.reservedDuty = area;
    var named = rows.flatMap(function(r) { return r.fromStaffCell && r.duty != null ? [r.duty] : []; });
    if (named.length || reserved.size) {
      var available = dayDuty[day].filter(function(area) { return !reserved.has(area) && !named.includes(area); });
      reservedStaffCellDuties[day] = dayDuty[day].length - available.length;
      dayDuty[day] = available;
    }
  }
}
function isExtraRest(value) {
  return SEASONAL_LEAVE.includes(value) || value === FLEX_REST || value === '年休' || value === '計年' || value === '非番' || value === '週休' || value === '祝日休' || value === '特別休';
}
function extraRestLabel(value) { return value === '計年' ? '年休' : value; }
function isAutomaticRest(p, day) {
  return isExtraRest(sVal[p][day]) && !hopeFlag[day][p] && !isFixed(day, p) && !specialRestProtected(p, day);
}
function outputWorkRun(p) {
  var run = 0, best = 0;
  for (var day = 0; day < ND; day++) {
    if (isExtraRest(sVal[p][day])) run = 0;
    else { run++; best = Math.max(best, run); }
  }
  return best;
}
// 同じ設定回数の職員間で、年休を1日減らした後の取得回数の偏りを比較する。
function annualLeaveBalanceCosts() {
  var groups = Object.create(null);
  var counts = sVal.map(function(row, p) {
    var count = row.filter(function(value) { return extraRestLabel(value) === '年休'; }).length;
    var group = groups[leaveN[p]] || (groups[leaveN[p]] = { total: 0, size: 0 });
    group.total += count;
    group.size++;
    return count;
  });
  return counts.map(function(count, p) {
    var group = groups[leaveN[p]];
    // グループ内の偏差平方和の増分。小さいほど減算後の差が小さい。
    return 1 - 1 / group.size - 2 * (count - group.total / group.size);
  });
}
// 減配置の実数を週ごとに数える。休日の減配置も、同じ週の振替休を減らす余力になる。
function reductionCapacity(week) {
  var capacity = 0;
  for (var day = 0; day < ND; day++) if (weekOf[day] === week)
    capacity += baseListForDay(day).length - dutyListForDay(day).length - (reservedStaffCellDuties[day] || 0);
  return capacity;
}
function reductionSourceAvailable(p, source, target) {
  if (source === target || offDay[source] || weekOf[source] !== weekOf[target] ||
      sVal[p][source] !== '補助' || hopeFlag[source][p] || isFixed(source, p)) return false;
  // 増員日の必要人数、既に使用した余力、希望・固定の補助を取り崩さない。
  if (extraRequests.some(function(r) { return r.day === source; }) ||
      extraRecords.some(function(r) { return r.p === p && (r.day === source || r.source === source); })) return false;
  if (keepDay[source] && scheduledSupportCount(source) <= keepDay[source]) return false;
  return true;
}
// 既に出勤する指定職員も、当日の通常担務に引き継ぎ手がいれば増員枠に確保する。
function matchExistingExtra(task, person) {
  var day = task.day, fixed = fixDuty[day].slice(), available = mk1(NP, false);
  var required = dutyListForDay(day).slice();
  for (var p = 0; p < NP; p++) {
    var duty = dName.indexOf(sVal[p][day]);
    var protectedCell = isFixed(day,p) || hopeFlag[day][p] || rosterLockCells[day]?.[p] ||
      extraRecords.some(function(r) { return r.day === day && r.p === p; });
    available[p] = !protectedCell && (duty >= 0 || sVal[p][day] === '補助');
    if (protectedCell && duty >= 0) fixed[p] = duty;
  }
  if (!available[person] || !sVal.some(function(row,p) { return available[p] && row[day] === '補助'; })) return null;
  if (task.duty != null) {
    if (fixed.includes(task.duty)) return null;
    fixed[person] = task.duty;
    if (!required.includes(task.duty)) required.push(task.duty);
  }
  available[person] = false;
  var assigned = maximumDayAssignment(required, available, fixed);
  if (required.some(function(d) { return !assigned.includes(d); })) return null;
  var values = sVal.map(function(row,p) {
    if (!available[p] && p !== person) return row[day];
    return assigned[p] >= 0 ? dName[assigned[p]] : '補助';
  });
  if (keepDay[day] && values.filter(function(value) { return value === '補助'; }).length < keepDay[day]) return null;
  return values;
}

// 自動での休み減算は許可された行だけに追加する。
function extraActionsForTier(task, tier) {
  var actions = extraActions(task);
  if (task.kind !== AUTO_EXTRA_REST || task.fixedMember !== undefined) return actions;
  if (tier >= 1) actions = actions.concat(extraActions(Object.assign({}, task, {kind: '廃休', label: '週休'})));
  if (tier >= 2) actions = actions.concat(extraActions(Object.assign({}, task, {kind: '買上', label: '非番'})));
  return actions;
}

function extraActions(task) {
  var actions = [], day = task.day;
  if ((dow[day]===7||isHolD[day])&&task.kind==='買上')return actions;
  if ((isHolD[day] || dow[day] === 6) && task.kind === '廃休') return actions;
  if (task.fixedMember !== undefined) {
    var member = task.fixedMember, fixedValue = fixHojo[day][member] ? '補助' : dName[fixDuty[day][member]];
    if (sVal[member][day] !== fixedValue) return [];
    return [{ day: day, source: day, p: member, label: '余力', mode: 'fixed', kind: task.kind,
      requestIndex: task.index, requestRow: task.row, oldTarget: fixedValue, oldSource: fixedValue,
      targetKind: sKind[member][day], sourceKind: sKind[member][day], score: 0 }];
  }
  var balance = task.label === '年休' && task.person < 0 ? annualLeaveBalanceCosts() : null;
  var reductionLeft = reductionCapacity(weekOf[day]) - extraRecords.filter(function(r) {
    return r.mode === 'reduction' && weekOf[r.source] === weekOf[day];
  }).length;
  for (var p = 0; p < NP; p++) if (task.person == null || task.person < 0 || task.person === p) {
    if (task.duty != null && !ok[task.duty][p]) continue;
    // 既にその日にいる自動の補助は、指定なしの増員枠として確保する。
    // さらに休みを減らして同じ補助枠を二重に作らない。
    if (task.label === '年休' && sVal[p][day] === '補助' &&
        (task.duty == null || !keepDay[day] || scheduledSupportCount(day)>keepDay[day]) && !hopeFlag[day][p] && !isFixed(day, p) &&
        !extraRecords.some(function(r) { return r.p === p && (r.day === day || r.source === day); })) {
      actions.push({ day: day, source: day, p: p, label: '余力', mode: 'existing', kind: task.kind,
        requestIndex: task.index, requestRow: task.row, oldTarget: '補助', oldSource: '補助',
        targetKind: sKind[p][day], sourceKind: sKind[p][day], score: tot[p] || 0 });
    }
    if (task.label === '年休' && task.person === p && dName.includes(sVal[p][day])) {
      var reassigned = matchExistingExtra(task, p);
      if (reassigned) actions.push({ day: day, source: day, p: p, label: '余力', mode: 'existing',
        kind: task.kind, requestIndex: task.index, requestRow: task.row,
        oldTarget: sVal[p][day], oldSource: sVal[p][day], reassigned: reassigned,
        score: tot[p] || 0 });
    }
    if (!isAutomaticRest(p, day)) continue;
    // 指定なしは、まず減配置で生まれた補助と増員日の自動休を交換する。
    // 年休の総数・同じ週の非番/週休を維持したまま、増員日の勤務人数を増やす。
    if (task.label === '年休' && reductionLeft > 0) {
      for (var donor = 0; donor < ND; donor++) if (reductionSourceAvailable(p, donor, day)) {
        actions.push({ day: day, source: donor, p: p, label: '余力', mode: 'reduction', kind: task.kind,
          requestIndex: task.index, requestRow: task.row, oldTarget: sVal[p][day], oldSource: '補助', targetKind: sKind[p][day], sourceKind: sKind[p][donor],
          score: extraRecords.filter(function(r) { return r.p === p; }).length * 100 + (tot[p] || 0) });
      }
    }
    var sources = [];
    var reservedRest = plannedRestConversions[day]?.[p];
    if (reservedRest?.requestIndex === task.index) {
      var source = reservedRest.source;
      if (isAutomaticRest(p,source) && extraRestLabel(sVal[p][source]) === task.label) sources.push(source);
    } else if (task.restSource !== undefined) {
      if (isAutomaticRest(p,task.restSource) && extraRestLabel(sVal[p][task.restSource]) === task.label) sources.push(task.restSource);
    } else if (extraRestLabel(sVal[p][day]) === task.label) sources.push(day);
    else for (var x = 0; x < ND; x++) {
      if (x !== day && (weekOf[x] === weekOf[day] || task.label === '年休') && isAutomaticRest(p, x) && extraRestLabel(sVal[p][x]) === task.label) sources.push(x);
    }
    for (var z = 0; z < sources.length; z++) {
      // 増員日の休みはsourceへ移る。年休・計年を土日へ移す交換は候補にしない。
      var targetRest = extraRestLabel(sVal[p][day]);
      if (weekOf[sources[z]] !== weekOf[day] && (targetRest === '週休' || targetRest === '非番')) continue;
      if (sources[z] !== day && ((offDay[sources[z]] && targetRest === '年休') || isSundayNonban(dates[sources[z]],targetRest))) continue;
      if (task.label !== '年休' && extraRecords.some(function(record) {
        return record.p === p && (record.day === day || record.source === day ||
          record.day === sources[z] || record.source === sources[z]);
      })) continue;
      var used = extraRecords.filter(function(r) { return r.p === p; }).length;
      var conversion = { day: day, source: sources[z], p: p, label: task.label, kind: task.kind,
        requestIndex: task.index, requestRow: task.row, oldTarget: sVal[p][day], oldSource: sVal[p][sources[z]], targetKind: sKind[p][day], sourceKind: sKind[p][sources[z]],
        score: used * 100 + (nextDayChoices(p, day) ? 1000 : 0) + (sources[z] === day ? 0 : 10) + (tot[p] || 0) };
      if (task.supportSlot != null || (!task.fromStaffCell && (task.restSource === undefined || task.duty != null))) {
        actions.push(conversion);
        continue;
      }
      var selectedDuty = task.duty ?? task.reservedDuty;
      var candidateAreas = selectedDuty != null ? [selectedDuty] : dutyListForDay(day).concat(vacancyDuties[day]);
      var areas = candidateAreas.filter(function(area,index,list) {
        return list.indexOf(area) === index && ok[area][p] && !keq[day][area] && !fixDuty[day].includes(area) &&
          !extraRequests.some(function(r) { return r.index !== task.index && r.day === day && r.duty === area; });
      });
      for (var area of areas) {
        var owner = sVal.findIndex(function(row) { return row[day] === dName[area]; });
        if (owner >= 0 && (hopeFlag[day][owner] || isFixed(day,owner) || rosterLockCells[day]?.[owner] ||
            extraRecords.some(function(r) { return r.p === owner && (r.day === day || r.source === day); }))) continue;
        actions.push(Object.assign({}, conversion, {vacancyDuty:area, displaced:owner,
          displacedKind:owner >= 0 ? sKind[owner][day] : undefined, score:conversion.score + (owner >= 0 ? 100 : 0)}));
      }
    }
  }
  function modeRank(action) { return action.mode === 'existing' ? 0 : action.mode === 'reduction' ? 1 : 2; }
  function canCoverVacancy(person) {
    if (task.duty!=null || (task.kind!=='廃休' && task.kind!=='買上')) return false;
    return vacancyDuties[day].some(function(area){return ok[area][person] && !fixDuty[day].includes(area) &&
      !extraRequests.some(function(r){return r.day===day && r.duty===area;});});
  }
  actions.sort(function(a,b) { return modeRank(a) - modeRank(b) ||
    Number(canCoverVacancy(b.p))-Number(canCoverVacancy(a.p)) ||
    (balance ? balance[a.p] - balance[b.p] : 0) || Number(weekOf[a.source] !== weekOf[day]) - Number(weekOf[b.source] !== weekOf[day]) || a.score - b.score || a.p - b.p || a.source - b.source; });
  return actions;
}
function putExtraAction(action, apply) {
  if (action.mode === 'fixed') return; // 区・職員・表示色を保持したまま増員枠へ計上する。
  if (action.reassigned) {
    var day = action.day;
    if (apply) action.previousDay = sVal.map(function(row) { return row[day]; });
    var values = apply ? action.reassigned : action.previousDay;
    for (var person = 0; person < NP; person++) sVal[person][day] = values[person];
    return;
  }
  if (apply) {
    if (action.source !== action.day) {
      sVal[action.p][action.source] = action.oldTarget;
      // 移動先の日区分と休みの種類に合わせて、表示色も再計算する。
      sKind[action.p][action.source] = offDay[action.source] ? 1 : (extraRestLabel(action.oldTarget) === '年休' ? 3 : 0);
    }
    var duty = extraRequests[action.requestIndex]?.duty ?? action.vacancyDuty;
    if (action.displaced >= 0) { sVal[action.displaced][action.day] = '補助'; sKind[action.displaced][action.day] = 0; }
    sVal[action.p][action.day] = duty == null ? '補助' : dName[duty];
    sKind[action.p][action.day] = isHolD[action.day] ? 4 : 0;
  } else {
    if (action.displaced >= 0) { sVal[action.displaced][action.day] = dName[action.vacancyDuty]; sKind[action.displaced][action.day] = action.displacedKind; }
    sVal[action.p][action.day] = action.oldTarget;
    sVal[action.p][action.source] = action.oldSource;
    sKind[action.p][action.day] = action.targetKind;
    sKind[action.p][action.source] = action.sourceKind;
  }
}
// 自動増員枠は固定補助を優先し、残枠だけ固定担務で満たす。
// 明示された職員は専用の行へ予約し、固定人数が多くても枠を超えて数えない。
function automaticExtraFixedMembers(day) {
  var slots = 0, named = Object.create(null), support = [], duty = [];
  extraRequests.forEach(function(r) {
    if (r.day !== day || r.label !== '年休') return;
    if (r.person >= 0) named[r.person] = true;
    else if (r.duty == null) slots += r.count;
  });
  for (var p = 0; p < NP; p++) if (!named[p]) {
    if (fixHojo[day][p]) support.push(p);
    else if (fixDuty[day][p] >= 0) duty.push(p);
  }
  return support.concat(duty).slice(0, slots);
}
function settleExtraDuties() {
  // Keep one assignee per district. An extra worker taking an occupied
  // district releases its regular assignee to support on the same day.
  var covered = new Set();
  for (var record of extraRecords) {
    var requested = extraRequests[record.requestIndex].duty;
    if (requested == null) {
      if (record.vacancyDuty != null) covered.add(record.day+'|'+record.vacancyDuty);
      continue;
    }
    covered.add(record.day+'|'+requested);
    for (var other=0;other<NP;other++) if (other!==record.p && sVal[other][record.day]===dName[requested]) {
      sVal[other][record.day]='補助';
    }
  }
  for (var record of extraRecords) {
    if (record.kind!=='廃休' && record.kind!=='買上' || sVal[record.p][record.day]!=='補助') continue;
    for (var area of vacancyDuties[record.day]) {
      if (!ok[area][record.p] || covered.has(record.day+'|'+area)) continue;
      var owner=sVal.findIndex(function(row){return row[record.day]===dName[area];});
      if (owner<0 || isFixed(record.day,owner) || rosterLockCells[record.day]?.[owner] ||
          extraRecords.some(function(r){return r.day===record.day && r.p===owner;})) continue;
      sVal[owner][record.day]='補助';
      sVal[record.p][record.day]=dName[area];
      record.vacancyDuty=area;
      covered.add(record.day+'|'+area);
      break;
    }
  }
}

function verifyExtraCombination() {
  // These are trial values. Other solver state is updated only on commit.
  var days = new Set();
  for (var record of extraRecords) { days.add(record.day); days.add(record.source); }
  var previous = Array.from(days,function(day) {
    return {day:day,values:sVal.map(function(row) { return row[day]; })};
  });
  var previousDuties = extraRecords.map(function(record) { return record.vacancyDuty; });
  settleExtraDuties();

  var issue = '';
  for (var day of days) {
    var required = new Set(dutyListForDay(day));
    for (var record of extraRecords) if (record.day === day) {
      var area = extraRequests[record.requestIndex]?.duty ?? record.vacancyDuty;
      if (area != null) required.add(area);
    }
    var coverage = mk1(NDT, 0), support = 0;
    for (var p = 0; p < NP; p++) {
      var value = sVal[p][day], area = dName.indexOf(value);
      if (area >= 0) coverage[area]++;
      if (value === '補助') support++;
    }
    var missing = Array.from(required).find(function(area) { return coverage[area] !== 1; });
    if (missing !== undefined) {
      issue = '[担務割当不足] ' + fmtMD(dates[day]) + '：必要担務「' + dName[missing] + '」を1人に割り当てられません。';
      break;
    }
    if (support < keepDay[day]) { issue = '[補助不足] ' + supportShortage(day,support); break; }
  }
  if (issue) {
    for (var saved of previous) for (var p = 0; p < NP; p++) sVal[p][saved.day] = saved.values[p];
    extraRecords.forEach(function(record,i) { record.vacancyDuty = previousDuties[i]; });
  }
  return issue;
}

function applyExtraStaffing(onBoundaryConflict) {
  extraRecords = []; extraOnDay = mk2(ND, NP, false); extraBase = null; extraSummary = '';
  if (!extraRequests.length) { if (extraIgnored) extraSummary = '\n増員：期間外の設定' + extraIgnored + '行は対象外です。'; return ''; }
  extraBase = { values: sVal.map(function(row) { return row.slice(); }), kinds: sKind.map(function(row) { return row.slice(); }) };
  var tasks = [], states = [], at = 0, nodes = 0, noSource = 0, runRejected = 0;
  var bestDiagnosticRecords = [], blockedDays = Object.create(null), combinationIssue = '';
  var pendingFixed = [];
  for (var fd = 0; fd < ND; fd++) pendingFixed[fd] = automaticExtraFixedMembers(fd);
  for (var r = 0; r < extraRequests.length; r++) for (var n = 0; n < extraRequests[r].count; n++) {
    var request = extraRequests[r], task = Object.assign({}, request);
    if (request.label === '年休') {
      if (request.person >= 0 && isFixed(request.day, request.person)) task.fixedMember = request.person;
      else if (request.person < 0 && request.duty == null && pendingFixed[request.day].length) {
        task.person = pendingFixed[request.day].shift(); task.fixedMember = task.person;
      }
    }
    tasks.push(task);
  }
  // 指定のある増員枠を先に確保し、完全自動の枠には残りの候補を使う。
  function taskRank(task) {
    if (extraRequests[task.index].person >= 0) return 0;
    if (task.duty != null) return 1;
    return task.fixedMember !== undefined ? 2 : 3;
  }
  tasks.sort(function(a, b) {
    return taskRank(a) - taskRank(b) || extraActions(a).length - extraActions(b).length || a.row - b.row;
  });
  try {
    // 反復型バックトラック。大人数でもJavaScriptの再帰スタックを消費しない。
    var maxTier = tasks.some(function(task) { return task.kind === AUTO_EXTRA_REST; }) ? 2 : 0;
    for (var tier = 0; tier <= maxTier && nodes < EXTRA_SEARCH_LIMIT; tier++) {
      if (at === tasks.length) break;
      at = 0;
      states = [];
      blockedDays = Object.create(null);
      while (at >= 0 && at < tasks.length) {
        checkCalculationTime();
        if (!states[at]) {
          states[at] = { actions: extraActionsForTier(tasks[at], tier), next: 0, applied: null };
          if (!states[at].actions.length) { noSource++; blockedDays[tasks[at].day] = true; }
        }
        var state = states[at];
        if (state.next >= state.actions.length || nodes >= EXTRA_SEARCH_LIMIT) {
          states.length = at; at--;
          if (at >= 0) { putExtraAction(states[at].applied, false); states[at].applied = null; extraRecords.pop(); }
          if (nodes >= EXTRA_SEARCH_LIMIT) break;
          continue;
        }
        var action = state.actions[state.next++]; nodes++;
        putExtraAction(action, true);
        var runIssues = outputWorkRunIssues(action.p, action);
        if (runIssues.length) {
          if (onBoundaryConflict && (action.label === '週休' || action.label === '非番')) {
            for (var issue of runIssues) if (weekOf[issue.start] !== weekOf[issue.end] &&
                ((action.day >= issue.start && action.day <= issue.end) || (action.source >= issue.start && action.source <= issue.end)))
              onBoundaryConflict(action.p, action.day, issue);
          }
          runRejected++; putExtraAction(action, false); continue;
        }
        extraRecords.push(action);
        if (at + 1 === tasks.length) {
          var issue = verifyExtraCombination();
          if (issue) {
            combinationIssue = issue;
            extraRecords.pop();
            putExtraAction(action, false);
            continue;
          }
        }
        if (extraRecords.length > bestDiagnosticRecords.length) { bestDiagnosticRecords = extraRecords.slice(); rememberReview('増員の途中配置'); }
        state.applied = action; at++; states.length = at;
      }
    }
    if (at !== tasks.length) {
      recordExtraFailure(bestDiagnosticRecords);
      var details = extraFailureDetails(tasks, blockedDays, runRejected, nodes);
      sVal = extraBase.values.map(function(row) { return row.slice(); }); sKind = extraBase.kinds.map(function(row) { return row.slice(); });
      extraRecords = []; extraBase = null;
      if (nodes >= EXTRA_SEARCH_LIMIT) searchLimitSeen = true;
      return [combinationIssue,details].filter(Boolean).join('\n') + '\n増員条件を満たせません（既存補助・同じ週の減配置余力・対象休の不足、指定職員の配置条件、連続出勤上限、または探索上限）。' +
        '\n探索内訳：配置候補なし' + noSource + '回、連勤上限で除外' + runRejected + '回' + (nodes >= EXTRA_SEARCH_LIMIT ? '、探索上限に到達' : '') +
        extraRequests.filter(function(r) { return r.person >= 0; }).map(function(r) { return '\n' + r.row + '行目：' + fmtMD(dates[r.day]) + ' ' + r.name; }).join('');
    }
  } catch (error) {
    recordExtraFailure(bestDiagnosticRecords);
    sVal = extraBase.values.map(function(row) { return row.slice(); }); sKind = extraBase.kinds.map(function(row) { return row.slice(); });
    extraRecords = []; extraBase = null; throw error;
  }
  // 成功したときだけ内部状態へ反映。
  for (var p = 0; p < NP; p++) {
    for (var day = 0; day < ND; day++) {
      var oldValue = extraBase.values[p][day], newValue = sVal[p][day];
      if (oldValue === newValue) continue;
      if (extraRestLabel(oldValue) === '年休') nl[p]--;
      if (extraRestLabel(newValue) === '年休') nl[p]++;
      if (!offDay[day]) {
        absCnt[day] += Number(isExtraRest(newValue)) - Number(isExtraRest(oldValue));
        absLab[day][p] = isExtraRest(newValue) ? newValue : '';
      } else if (isExtraRest(oldValue) && !isExtraRest(newValue)) {
        wkHojo[day][p] = true; wkCnt[p]++; tot[p]++;
      }
      var fromDuty=dName.indexOf(oldValue), toDuty=dName.indexOf(newValue);
      if (offDay[day] && (fromDuty>=0 || toDuty>=0)) {
        wkDuty[day][p]=toDuty; wkHojo[day][p]=newValue==='補助';
      } else if (!offDay[day]) {
        if (fromDuty>=0) { per[p][fromDuty]--; tot[p]--; }
        if (toDuty>=0) { per[p][toDuty]++; tot[p]++; }
      }
      if (isExtraRest(oldValue) && !isExtraRest(newValue)) extraOnDay[day][p] = true;
    }
  }
  for (var ei = 0; ei < extraRecords.length; ei++) if (extraRecords[ei].mode !== 'fixed' || lockedExtra[extraRecords[ei].day]?.[extraRecords[ei].p]) extraOnDay[extraRecords[ei].day][extraRecords[ei].p] = true;
  var transferred = extraRecords.filter(function(r) { return r.mode === 'reduction'; }).length;
  var existing = extraRecords.filter(function(r) { return r.mode === 'existing'; }).length;
  var fixed = extraRecords.filter(function(r) { return r.mode === 'fixed'; }).length;
  extraSummary = '\n増員枠：' + extraRecords.length + '人日を確保（固定指定' + fixed + '人日、既存補助' + existing + '人日、減配置余力の振替' + transferred + '人日、休みの減算' + (extraRecords.length - transferred - existing - fixed) + '人日。増員対象者は週内最大6連勤）。';
  var displayedRecords = extraRecords.filter(function(r, index) {
    return index < 15 || (extraRequests[r.requestIndex].kind === AUTO_EXTRA_REST && (r.kind === '廃休' || r.kind === '買上'));
  });
  for (var rec of displayedRecords) {
    extraSummary += '\n' + fmtMD(dates[rec.day]) + ' ' + pNames[rec.p] + (extraRequests[rec.requestIndex].duty != null ? '（担当区：' + dName[extraRequests[rec.requestIndex].duty] + '）' : '') + '：' +
      (rec.mode === 'fixed' ? '固定指定「' + rec.oldTarget + '」を増員枠に計上（固定区・休みを維持）' :
       rec.mode === 'existing' ? '既存の補助を確保（休みの減算なし）' :
       rec.mode === 'reduction' ? fmtMD(dates[rec.source]) + 'の減配置余力を振替（休みの総数維持）' :
       (rec.kind === AUTO_EXTRA_REST || !rec.kind ? '年休・計年' :
         extraRequests[rec.requestIndex].kind === AUTO_EXTRA_REST ? '自動で' + rec.kind : rec.kind) + '（' + fmtMD(dates[rec.source]) + 'の' + rec.label + 'を1日減）');
  }
  if (extraRecords.length > displayedRecords.length) extraSummary += '\nほか' + (extraRecords.length - displayedRecords.length) + '人日';
  if (extraIgnored) extraSummary += '\n期間外の設定' + extraIgnored + '行は対象外です。';
  return '';
}
// 個人の年休設定を上限に、未取得分を自動の補助から取得する。
// 増員後も個人設定回数までの取得を目標にする。希望・固定勤務・増員の交換元と交換先は保護する。
function automaticLeaveTarget(p) {
  return Math.max(0, leaveN[p] - specialRestRequests.filter(function(r) { return r.p === p; }).length);
}
// 特別休は指定したセルだけに配置。非番・週休からの置換は元の休みを記録して扱う。
function prepareSpecialRest(cfg, requestedHope) {
  specialRestRequests = []; specialRestRecords = []; specialRestSummary = '';
  var origins = Array.isArray(cfg.specialRestOrigins) ? cfg.specialRestOrigins : [];
  for (var p = 0; p < NP; p++) {
    for (var day = 0; day < ND; day++) {
      if (hopeTyp[day][p] !== '特別休') continue;
      var origin = null;
      for (var i = 0; i < origins.length; i++) if (origins[i].name === pNames[p] && origins[i].num === startNum + day) origin = origins[i];
      // 元の表がない土日は、それぞれ通常の非番・週休からの置換として扱う。
      var replaced = origin?.from ?? rosterLockCells[day]?.[p]?.specialRestFrom ?? (!isHolD[day] && dow[day] === 6 ? '非番' : !isHolD[day] && dow[day] === 7 ? '週休' : '');
      if (replaced === '非番' || replaced === '週休') { specialRestRequests.push({p: p, day: day, kind: replaced}); }
    }
  }
  retainedSpecialRest = readRetainedSpecialRest(requestedHope);
  for (var p = 0; p < NP; p++) {
    var count = specialRestRequests.filter(function(r) { return r.p === p; }).length;
    var held = retainedSpecialRest.filter(function(r) { return r.p === p; }).length;
    var requestedAnnual = hopeTyp.filter(function(row) { return row[p] === '年休'; }).length;
    var available = Math.max(leaveN[p], requestedAnnual + held);
    if (count > available) return pNames[p] + 'さん：非番・週休から特別休への置換が' + count + '日ありますが、振替先に使える計年・年休は最大' + available + '日です（' + (count - available) + '日不足）。';
  }
  return '';
}

function retainedSpecialSource(day,p) {
  return retainedSpecialRest.some(function(r) { return r.p === p && r.source === day; });
}

function retainLinkedRest(day, p, value) {
  if (rosterLockCells[day][p]) return;
  // This dependency applies only to the current calculation.
  rosterLockCells[day][p] = {name:pNames[p], value:value};
  if (!offDay[day]) hopeTyp[day][p] = value;
  hopeFlag[day][p] = true;
}

function readRetainedSpecialRest(requestedHope) {
  var retained = [], used = new Set();
  for (var r of specialRestRequests) {
    var locks = rosterLockCells.map(function(cells) { return cells[r.p]; });
    var records = locks.flatMap(function(entry) { return Array.isArray(entry?.specialTransfers) ? entry.specialTransfers : []; });
    var candidates = records.filter(function(a) { return a?.day === startNum + r.day && a.kind === r.kind; });
    // Recover older complete locks only when exactly one nonban can be the extra rest.
    if (!candidates.length && r.kind === '非番' && locks.length === ND &&
        locks.every(Boolean) && specialRestRequests.filter(function(a) { return a.p === r.p; }).length === 1) {
      var legacy = [];
      for (var j = 0; j < ND; j++) if (!offDay[j] && locks[j].value === '非番' && !locks[j].restLabel &&
          !locks.some(function(entry, day) {
            return weekOf[j] === weekOf[day] && dow[day] === 6 && !isHolD[day] && !isExtraRest(entry.value);
          })) legacy.push(j);
      if (legacy.length === 1) candidates.push({source:startNum + legacy[0]});
    }
    for (var record of candidates) {
      var source = record.source - startNum, intermediate = record.nonbanSource - startNum;
      if (!Number.isInteger(source) || source < 0 || source >= ND || offDay[source] ||
          used.has(r.p + '|' + source)) continue;
      var sourceValue = locks[source]?.value ?? record.sourceValue ?? '非番';
      if (!['非番','週休'].includes(sourceValue)) continue;
      var weekly = r.kind === '週休';
      if (weekly && (!Number.isInteger(intermediate) || intermediate < 0 || intermediate >= ND ||
          intermediate === source || weekOf[intermediate] !== weekOf[r.day] ||
          (locks[intermediate] && locks[intermediate].value !== '週休'))) continue;
      var keepPair = weekly && (locks[source] || locks[intermediate]);
      if (!locks[source] && !keepPair) continue;
      if (!locks[source] && !['','年休'].includes(requestedHope[r.p]?.[source] || '')) continue;
      if (keepPair && !locks[intermediate] &&
          !['','非番','週休',FLEX_REST].includes(requestedHope[r.p]?.[intermediate] || '')) continue;
      if (keepPair) retainLinkedRest(intermediate,r.p,'週休');
      retainLinkedRest(source,r.p,sourceValue);
      var result = {p:r.p, day:r.day, kind:r.kind, source:source, oldSource:'年休', retained:true};
      if (r.kind === '週休') {
        result.nonbanSource = intermediate;
        result.nonbanOriginal = record.nonbanOriginal === true;
      }
      retained.push(result);
      used.add(r.p + '|' + source);
      break;
    }
  }
  return retained;
}

function specialReplacedRest(day, p) {
  for (var i = 0; i < specialRestRequests.length; i++) if (specialRestRequests[i].p === p && specialRestRequests[i].day === day) return specialRestRequests[i].kind;
  return '';
}
function specialNonbanMoved(p, week) {
  return specialRestRecords.some(function(r) { return r.p === p && r.kind === '週休' && r.nonbanOriginal && weekOf[r.nonbanSource] === week; });
}
function specialRestProtected(p, day) {
  return specialRestRecords.some(function(r) { return r.p === p && (r.day === day || r.source === day || r.nonbanSource === day); });
}
function applySpecialRest() {
  specialRestRecords = []; specialRestSummary = '';
  var used = Object.create(null), actions = mk1(specialRestRequests.length, null);
  for (var person = 0; person < NP; person++) {
    var needed = specialRestRequests.filter(function(r) { return r.p === person; }).length;
    var available = sVal[person].filter(function(v) { return v === '年休'; }).length;
    if (needed > available) return pNames[person] + 'さん：特別休に置き換えた非番・週休の振替には計年・年休が' + needed + '日必要ですが、配置できたのは' + available + '日です（' + (needed - available) + '日不足）。';
  }
  // 全員分の振替先を確保できてから、まとめて反映する。
  // 同じ週の計年・年休を先に選ぶ。日付指定済みの年休も対象にできる。
  var requestOrder = [];
  for (var ri = 0; ri < specialRestRequests.length; ri++) requestOrder.push(ri);
  requestOrder.sort(function(a,b) { return Number(specialRestRequests[a].kind === '週休') - Number(specialRestRequests[b].kind === '週休') || a - b; });
  for (var phase = 0; phase < 2; phase++) for (var oi = 0; oi < requestOrder.length; oi++) {
    var i = requestOrder[oi];
    if (actions[i]) continue;
    var request = specialRestRequests[i], p = request.p, source = -1;
    for (var day = 0; day < ND; day++) if (sVal[p][day] === '年休' && !used[p + '|' + day] &&
        (phase === 1 || weekOf[day] === weekOf[request.day])) { source = day; break; }
    if (source < 0) {
      if (phase === 0) continue;
      return pNames[p] + 'さん：' + fmtMD(dates[request.day]) + 'の特別休に置き換えた非番の振替先となる計年・年休が1日不足しています。年休の設定回数・希望日を確認してください。';
    }
    used[p + '|' + source] = true;
    actions[i] = {p: p, day: request.day, kind: request.kind, source: source, oldSource: '年休'};
  }
  var nonbanUsed = Object.create(null);
  // 週休→特別休の場合は、同じ週の非番を週休へ移す。
  // 同時に非番も特別休へ置換した場合、先に年休から復元した非番も利用できる。
  for (var wi = 0; wi < actions.length; wi++) {
    var weekly = actions[wi];
    if (weekly.kind !== '週休') continue;
    var chosen = -1, original = false;
    for (var stage = 0; stage < 2 && chosen < 0; stage++) for (var nd = 0; nd < ND; nd++) {
      if (nd === weekly.source || weekOf[nd] !== weekOf[weekly.day] || nonbanUsed[weekly.p + '|' + nd]) continue;
      var originalNonban = sVal[weekly.p][nd] === '非番' && !isHolidayNonban(nd,weekly.p);
      var restoredNonban = actions.some(function(r) { return r.p === weekly.p && r.kind === '非番' && r.source === nd; });
      if ((stage === 0 && originalNonban) || (stage === 1 && restoredNonban)) { chosen = nd; original = originalNonban; break; }
    }
    if (chosen < 0) return pNames[weekly.p] + 'さん：' + fmtMD(dates[weekly.day]) + 'の週休→特別休に伴い、同じ週で週休へ置き換える非番を確保できません。';
    weekly.nonbanSource = chosen; weekly.nonbanOriginal = original;
    nonbanUsed[weekly.p + '|' + chosen] = true;
  }
  recordSpecialRestActions(actions, '特別休への置換：' + actions.length + '日（計年・年休を非番へ振替、年休の補充なし）。', '計年・年休');
  return '';
}
function recordSpecialRestActions(actions, heading, annualLabel) {
  // Restore nonban before converting any of those days to weekly rest.
  for (var action of actions) {
    if (action.retained) { nl[action.p]--; continue; }
    sVal[action.p][action.source] = '非番';
    sKind[action.p][action.source] = 0;
    absLab[action.source][action.p] = '非番';
    nl[action.p]--;
  }
  for (var action of actions) if (action.kind === '週休' && !action.retained) {
    sVal[action.p][action.nonbanSource] = '週休';
    sKind[action.p][action.nonbanSource] = 0;
    absLab[action.nonbanSource][action.p] = '週休';
  }
  specialRestRecords = cloneRosterData(actions);
  specialRestSummary = actions.length ? '\n' + heading + actions.map(function(action) {
    return '\n' + pNames[action.p] + '：' + fmtMD(dates[action.day]) + ' ' + action.kind + '→特別休、' +
      (action.kind === '週休' ? fmtMD(dates[action.nonbanSource]) + ' 非番→週休、' : '') + fmtMD(dates[action.source]) + ' ' + annualLabel + '→非番';
  }).join('') : '';
}
function validateSpecialRest() {
  var errors = [], sources = Object.create(null), intermediates = Object.create(null);
  for (var p = 0; p < NP; p++) for (var day = 0; day < ND; day++)
    if (sVal[p][day] === '特別休' && hopeTyp[day][p] !== '特別休') errors.push(pNames[p] + 'さんの特別休が指定のない日に配置されています。');
  for (var i = 0; i < specialRestRequests.length; i++) {
    var request = specialRestRequests[i];
    if (!specialRestRecords.some(function(r) { return r.p === request.p && r.day === request.day; }))
      errors.push(pNames[request.p] + 'さんの特別休に置き換えた非番・週休が振り替えられていません。');
  }
  for (var a = 0; a < specialRestRecords.length; a++) {
    var record = specialRestRecords[a], key = record.p + '|' + record.source;
    var borrowed = specialRestRecords.some(function(r) { return r.p === record.p && r.kind === '週休' && r.nonbanSource === record.source; });
    if (sources[key] || specialReplacedRest(record.day, record.p) !== record.kind || record.oldSource !== '年休' ||
        sVal[record.p][record.day] !== '特別休' || sVal[record.p][record.source] !== (borrowed ? '週休' : '非番'))
      errors.push('特別休への置換に伴う計年・年休と非番の対応が一致しません。');
    sources[key] = true;
    if (record.kind === '週休') {
      var intermediate = record.p + '|' + record.nonbanSource;
      if (intermediates[intermediate] || record.nonbanSource === record.source ||
          weekOf[record.nonbanSource] !== weekOf[record.day] || sVal[record.p][record.nonbanSource] !== '週休' ||
          (!record.nonbanOriginal && !specialRestRecords.some(function(r) { return r.p === record.p && r.kind === '非番' && r.source === record.nonbanSource; })))
        errors.push('週休→特別休に伴う同じ週の非番→週休の振替が一致しません。');
      intermediates[intermediate] = true;
    }
  }
  return errors;
}
function supportProtected(p, day) {
  return offDay[day] || hopeFlag[day][p] || isFixed(day, p) || specialRestProtected(p, day) ||
    extraRecords.some(function(r) { return r.p === p && (r.day === day || r.source === day); });
}
function automaticSupportCounts() {
  var counts = mk1(ND, 0);
  for (var day = 0; day < ND; day++) for (var p = 0; p < NP; p++)
    if (sVal[p][day] === '補助' && !supportProtected(p, day)) counts[day]++;
  return counts;
}
function outputLeaveCount(p) {
  return sVal[p].filter(function(v) { return v === '年休' || v === '計年'; }).length;
}
function improveAutomaticLeaveAndSupport() {
  var protectedCells = mk2(ND, NP, false), p, day, source, pass;
  for (day = 0; day < ND; day++) for (p = 0; p < NP; p++) protectedCells[day][p] = supportProtected(p, day);
  var conversionDays = new Set(extraRecords.filter(function(r) {
    return r.kind === '買上' || r.kind === '廃休';
  }).map(function(r) { return r.day; }));
  function change(person, at, value) {
    var old = sVal[person][at], wasRest = isExtraRest(old), nowRest = isExtraRest(value);
    var oldDuty = dName.indexOf(old), newDuty = dName.indexOf(value);
    if (oldDuty >= 0) { per[person][oldDuty]--; tot[person]--; }
    if (newDuty >= 0) { per[person][newDuty]++; tot[person]++; }
    sVal[person][at] = value;
    sKind[person][at] = value === '年休' ? 3 : 0;
    absLab[at][person] = nowRest ? value : '';
    absCnt[at] += Number(nowRest) - Number(wasRest);
    nl[person] += Number(value === '年休') - Number(old === '年休');
    // 交換記録に触れない自動配置の改善を、増員前の基準表にも同時反映する。
    if (extraBase) { extraBase.values[person][at] = value; extraBase.kinds[person][at] = sKind[person][at]; }
  }
  function canRemoveSupport(person, at) {
    if (protectedCells[at][person] || sVal[person][at] !== '補助') return false;
    if (keepDay[at] && scheduledSupportCount(at) <= keepDay[at]) return false;
    return true;
  }
  // 本人が担務中でも、補助者でその担務を埋め直せるなら年休へ回す。
  // 担務間の連鎖的な交代も探索し、保護対象のセルは元の配置に固定する。
  function reassignForLeave(person, at) {
    if (protectedCells[at][person] || dName.indexOf(sVal[person][at]) < 0) return false;
    var removable = false, avail = [], result = mk1(NP, -1), q;
    setFix(at);
    for (q = 0; q < NP; q++) {
      var v = sVal[q][at], duty = dName.indexOf(v);
      if (canRemoveSupport(q, at)) removable = true;
      avail.push(q !== person && (duty >= 0 || (v === '補助' && !protectedCells[at][q])));
      if (protectedCells[at][q] && duty >= 0) fixNow[q] = duty;
    }
    if (!removable || !matchDay(dutyListForDay(at), dutyListForDay(at).length, avail, 2, result)) return false;
    var oldValues = [], oldKinds = [], night = nightPreferenceStats().missed;
    for (q = 0; q < NP; q++) { oldValues.push(sVal[q][at]); oldKinds.push(sKind[q][at]); }
    for (q = 0; q < NP; q++) {
      if (protectedCells[at][q]) continue;
      var next = q === person ? '年休' : result[q] >= 0 ? dName[result[q]] :
        dName.indexOf(oldValues[q]) >= 0 ? '補助' : oldValues[q];
      if (next !== oldValues[q]) change(q, at, next);
    }
    if (nightPreferenceStats().missed <= night && !validateMonthlySchedule().length) return true;
    for (q = 0; q < NP; q++) if (sVal[q][at] !== oldValues[q]) {
      change(q, at, oldValues[q]); sKind[q][at] = oldKinds[q];
      if (extraBase) extraBase.kinds[q][at] = oldKinds[q];
    }
    return false;
  }
  // After required staffing and transfers, count the support slots that can
  // become annual leave. Keep protected work and the last required support.
  var people = Array.from({length:NP},function(_,i){return i;});
  var targets = people.map(automaticLeaveTarget), counts;
  for (var record of extraRecords) {
    var person = record.displaced, at = record.day;
    if (!(person >= 0) || !canRemoveSupport(person, at)) continue;
    var moves = [];
    for (var otherDay=0; otherDay<ND; otherDay++) {
      if (otherDay === at || protectedCells[otherDay][person] || sVal[person][otherDay] !== '年休') continue;
      for (var other of people) {
        var area = dName.indexOf(sVal[other][otherDay]);
        if (area < 0 || !ok[area][person] || protectedCells[otherDay][other] || outputLeaveCount(other) >= targets[other]) continue;
        moves.push({day:otherDay,person:other,area:area,ratio:outputLeaveCount(other)/targets[other]});
      }
    }
    moves.sort(function(a,b){return a.ratio-b.ratio || a.day-b.day || a.person-b.person;});
    for (var move of moves) {
      if (calculationTimeExpired()) break;
      change(person, at, '年休');
      change(person, move.day, dName[move.area]);
      change(move.person, move.day, '年休');
      if (!validateMonthlySchedule().length) break;
      change(move.person, move.day, dName[move.area]);
      change(person, move.day, '年休');
      change(person, at, '補助');
    }
  }

  var capacity = automaticSupportCounts().map(function(free, at) {
    if (!free || !keepDay[at]) return free;
    return Math.max(0, Math.min(free, scheduledSupportCount(at) - keepDay[at]));
  });
  // Allocate one day per round. At the same leave count, try people with
  // fewer possible dates first so they do not lose their only opening.
  var days = Array.from({length:ND},function(_,i){return i;});
  var changed;
  do {
    changed = false;
    var ranked = [];
    for (var person of people) {
      var leaveCount = outputLeaveCount(person);
      if (leaveCount >= targets[person]) continue;
      var openings = days.filter(function(at) {
        return capacity[at] > 0 && !protectedCells[at][person] &&
          (sVal[person][at] === '補助' || dName.indexOf(sVal[person][at]) >= 0);
      });
      if (openings.length) ranked.push({ person: person, leave: leaveCount, days: openings });
    }
    ranked.sort(function(a,b) {
      return a.leave / targets[a.person] - b.leave / targets[b.person] || a.days.length - b.days.length || a.person - b.person;
    });
    for (var entry of ranked) {
      if (calculationTimeExpired()) break;
      var penalty = pPat[entry.person] ? entry.days.map(function(at) {
        return [at, outputPattern(entry.person, at).penalty];
      }) : [];
      var penaltyByDay = new Map(penalty);
      entry.days.sort(function(a,b) {
        return Number(nightViolation(entry.person,b)) - Number(nightViolation(entry.person,a)) ||
          strongAssignmentCost(entry.person, sVal[entry.person][b]) - strongAssignmentCost(entry.person, sVal[entry.person][a]) ||
          (penaltyByDay.get(a) ?? 0) - (penaltyByDay.get(b) ?? 0) ||
          Number(conversionDays.has(b)) - Number(conversionDays.has(a)) || capacity[b] - capacity[a] || Number(dow[a] === prefDow) - Number(dow[b] === prefDow) || a - b;
      });
      for (var at of entry.days) {
        if (!capacity[at]) continue;
        if (canRemoveSupport(entry.person, at)) change(entry.person, at, '年休');
        else if (!reassignForLeave(entry.person, at)) continue;
        changed = true;
        capacity[at]--;
        break;
      }
    }
  } while (changed && !calculationTimeExpired());

  // Give staff with a positive target their first day before balancing remaining deficits.
  // A transfer must improve the same measures used to rank complete rosters.
  do {
    changed = false;
    var leave = people.map(outputLeaveCount);
    var recipients = people.filter(function(person){return leave[person]<targets[person];});
    recipients.sort(function(a,b){return leave[a]-leave[b] || a-b;});
    for (var recipient of recipients) {
      if (changed || calculationTimeExpired()) break;
      for (var donor of people) {
        if (changed || calculationTimeExpired()) break;
        if (donor === recipient || !leave[donor]) continue;
        var donorDeficit = Math.max(0, targets[donor] - leave[donor]);
        var nextDonorDeficit = Math.max(0, targets[donor] - leave[donor] + 1);
        var recipientDeficit = targets[recipient] - leave[recipient];
        var zeroChange = Number(targets[donor] > 0 && leave[donor] === 1) - Number(leave[recipient] === 0);
        if (nextDonorDeficit > donorDeficit && (zeroChange > 0 ||
            (zeroChange === 0 && donorDeficit + 1 >= recipientDeficit))) continue;
        for (var at=0;at<ND;at++) {
          if (calculationTimeExpired()) break;
          if (protectedCells[at][donor] || protectedCells[at][recipient] || sVal[donor][at]!=='年休') continue;
          var old = sVal[recipient][at];
          if (old!=='補助' && dName.indexOf(old)<0) continue;
          var donorKind = sKind[donor][at];
          var night = nightPreferenceStats().missed;
          change(donor,at,'補助');
          if (old==='補助') {
            change(recipient,at,'年休');
            changed = nightPreferenceStats().missed<=night && !validateMonthlySchedule().length;
            if (!changed) change(recipient,at,'補助');
          } else {
            changed = reassignForLeave(recipient,at);
          }
          if (changed) break;
          change(donor,at,'年休');
          sKind[donor][at] = donorKind;
          if (extraBase) extraBase.kinds[donor][at] = donorKind;
        }
      }
    }
  } while (changed && !calculationTimeExpired());
  // 同じ職員の自動休を移し、休日パターンを改善する。同点なら補助の偏りを減らす。
  // 非番・週休は同じ週内。年休の総数と夜翌日の配慮を守る。
  for (pass = 0; pass < NP * ND; pass++) {
    if (calculationTimeExpired()) break;
    counts = automaticSupportCounts();
    var actions = [];
    var basePenalty = people.map(function(person) { return pPat[person] ? outputPattern(person).penalty : 0; });
    for (p = 0; p < NP; p++) for (source = 0; source < ND; source++) {
      var label = sVal[p][source];
      if (protectedCells[source][p] || ['年休', '非番', '週休'].indexOf(label) < 0) continue;
      for (day = 0; day < ND; day++) {
        if (!canRemoveSupport(p, day)) continue;
        if (label !== '年休' && weekOf[day] !== weekOf[source]) continue;
        var conversionGain = Number(conversionDays.has(day)) - Number(conversionDays.has(source));
        if (conversionGain < 0) continue;
        var gain = counts[day] - counts[source];
        var nextDayGain = Number(nightViolation(p,day)) - Number(!!nextDayChoices(p,source));
        var preferredGain = prefDow > 0 ? Number(dow[source] === prefDow) - Number(dow[day] === prefDow) : 0;
        if (preferredGain < 0 || nextDayGain < 0) continue;
        if (!preferredGain && !conversionGain && !nextDayGain && gain <= 1 && !basePenalty[p]) continue;
        var patternGain = pPat[p] ? basePenalty[p] - outputPattern(p, day, source).penalty : 0;
        if (!preferredGain && !conversionGain && !nextDayGain && (patternGain < 0 || (!patternGain && gain <= 1))) continue;
        actions.push({ preferredGain: preferredGain, p: p, source: source, day: day, label: label, gain: gain, patternGain: patternGain, nextDayGain: nextDayGain, conversionGain: conversionGain });
      }
    }
    actions.sort(function(a,b) { return b.preferredGain - a.preferredGain || b.conversionGain - a.conversionGain || b.nextDayGain - a.nextDayGain || b.patternGain - a.patternGain || b.gain - a.gain || a.p - b.p || a.source - b.source || a.day - b.day; });
    var accepted = false, night = nightPreferenceStats().missed;
    for (var ai = 0; ai < actions.length; ai++) {
      if ((ai & 31) === 0 && calculationTimeExpired()) break;
      var action = actions[ai]; p = action.p; source = action.source; day = action.day;
      var oldKinds = [sKind[p][source], sKind[p][day]];
      change(p, source, '補助'); change(p, day, action.label);
      if (nightPreferenceStats().missed <= night && !validateMonthlySchedule().length) { accepted = true; break; }
      change(p, day, '補助'); change(p, source, action.label);
      sKind[p][source] = oldKinds[0]; sKind[p][day] = oldKinds[1];
      if (extraBase) { extraBase.kinds[p][source] = oldKinds[0]; extraBase.kinds[p][day] = oldKinds[1]; }
    }
    if (!accepted) break;
  }
}
function extraWeekAdjusted(p, week) {
  return extraRecords.some(function(r) { return r.mode !== 'fixed' && r.p === p && weekOf[r.day] === week; });
}
function extraRestCancelled(p, week, label) {
  return extraRecords.some(function(r) { return r.p === p && weekOf[r.day] === week && r.label === label; });
}
function validateExtraStaffing() {
  var errors = [];
  if (!extraRequests.length || !extraBase) return errors;
  for (var q = 0; q < extraRequests.length; q++) {
    var request = extraRequests[q];
    if (extraRecords.filter(function(rec) { return rec.requestIndex === request.index; }).length !== request.count)
      errors.push('増員設定' + request.row + '行目：確保人数が設定と一致しません。');
    if (request.person >= 0 && !extraRecords.some(function(rec) {
      return rec.requestIndex === request.index && rec.day === request.day && rec.p === request.person;
    })) errors.push('増員設定' + request.row + '行目：指定職員「' + request.name + '」への増員が反映されていません。');
  }
  var usedTargets = Object.create(null), existingOnDay = mk1(ND, 0);
  for (var e0 = 0; e0 < extraRecords.length; e0++) {
    var placed = extraRecords[e0];
    var targetKey = placed.p + '|' + placed.day;
    if (usedTargets[targetKey]) errors.push('同じ職員・同じ日の補助を増員へ重複計上しています。');
    usedTargets[targetKey] = true;
    if (placed.mode === 'fixed') {
      existingOnDay[placed.day]++;
      var assignedRequest = extraRequests[placed.requestIndex];
      var expectedFixed = fixHojo[placed.day][placed.p] ? '補助' : dName[fixDuty[placed.day][placed.p]];
      if (!assignedRequest || assignedRequest.label !== '年休' || !isFixed(placed.day, placed.p) ||
          (assignedRequest.person >= 0 ? assignedRequest.person !== placed.p : automaticExtraFixedMembers(placed.day).indexOf(placed.p) < 0) ||
          placed.source !== placed.day || sVal[placed.p][placed.day] !== expectedFixed ||
          extraBase.values[placed.p][placed.day] !== expectedFixed)
        errors.push('増員枠に含めた固定指定の区・職員が一致しません。');
    }
    if (placed.mode === 'existing') {
      existingOnDay[placed.day]++;
      if (placed.source !== placed.day || (extraBase.values[placed.p][placed.day] !== '補助' && !(placed.reassigned && dName.includes(extraBase.values[placed.p][placed.day]))) ||
          hopeFlag[placed.day][placed.p] || isFixed(placed.day, placed.p)) errors.push('既存補助の確保対象が一致しません。');
    }
    var duty = extraRequests[placed.requestIndex]?.duty ?? placed.vacancyDuty;
    if (placed.mode !== 'fixed' && sVal[placed.p][placed.day] !== (duty == null ? '補助' : dName[duty]))
      errors.push(fmtMD(dates[placed.day]) + '：' + pNames[placed.p] + 'さんの増員勤務が指定した配置と一致しません。');
  }
  for (var fixedDay = 0; fixedDay < ND; fixedDay++) if (extraRequests.some(function(r) { return r.day === fixedDay && r.label === '年休'; })) {
    var expectedMembers = automaticExtraFixedMembers(fixedDay);
    for (var fi = 0; fi < expectedMembers.length; fi++) {
      var fixedPerson = expectedMembers[fi];
      if (!extraRecords.some(function(r) { return r.mode === 'fixed' && r.day === fixedDay && r.p === fixedPerson; }))
        errors.push(fmtMD(dates[fixedDay]) + '：' + pNames[fixedPerson] + 'さんの固定勤務が増員枠に含まれていません。');
    }
  }
  var reductionUse = Object.create(null), donated = mk1(ND, 0), usedDonors = Object.create(null);
  for (var re = 0; re < extraRecords.length; re++) {
    var transfer = extraRecords[re];
    if (transfer.mode !== 'reduction') continue;
    var donorKey = transfer.p + '|' + transfer.source, donorWeek = weekOf[transfer.source];
    reductionUse[donorWeek] = (reductionUse[donorWeek] || 0) + 1;
    donated[transfer.source]++;
    if (usedDonors[donorKey] || donorWeek !== weekOf[transfer.day] || offDay[transfer.source] ||
        transfer.source === transfer.day || extraRequests.some(function(r) { return r.day === transfer.source; }) ||
        hopeFlag[transfer.source][transfer.p] || isFixed(transfer.source, transfer.p) ||
        extraBase.values[transfer.p][transfer.source] !== '補助' ||
        sVal[transfer.p][transfer.source] !== transfer.oldTarget || !isExtraRest(transfer.oldTarget))
      errors.push('減配置余力の振替元・振替先または同じ週の休みが一致しません。');
    usedDonors[donorKey] = true;
  }
  for (var rw in reductionUse) if (reductionUse[rw] > reductionCapacity(Number(rw)))
    errors.push('減配置で確保した人日を超えて増員へ振り替えています。');
  var required = Object.create(null);
  for (var r = 0; r < extraRequests.length; r++) required[extraRequests[r].day] = (required[extraRequests[r].day] || 0) + extraRequests[r].count;
  for (var day = 0; day < ND; day++) {
    var before = 0, after = 0;
    for (var p = 0; p < NP; p++) {
      if (!isExtraRest(extraBase.values[p][day]) && OTHER_WORK.indexOf(extraBase.values[p][day]) < 0 && extraBase.values[p][day] !== '') before++;
      if (!isExtraRest(sVal[p][day]) && OTHER_WORK.indexOf(sVal[p][day]) < 0 && sVal[p][day] !== '') after++;
      if (hopeFlag[day][p] && sVal[p][day] !== extraBase.values[p][day]) errors.push(fmtMD(dates[day]) + '：増員調整で' + pNames[p] + 'さんの希望休が変更されています。');
    }
    if (after !== before + (required[day] || 0) - existingOnDay[day] - donated[day]) errors.push(fmtMD(dates[day]) + '：増員人数または余力の振替人数が設定と一致しません。');
  }
  // 職員・週・休み区分ごとに減った数を照合。他週への波及も検出する。
  for (var person = 0; person < NP; person++) {
    var expected = Object.create(null), actual = Object.create(null);
    for (var j = 0; j < ND; j++) {
      var old = extraRestLabel(extraBase.values[person][j]), next = extraRestLabel(sVal[person][j]);
      if (isExtraRest(old)) { var k = weekOf[j] + '|' + old; expected[k] = (expected[k] || 0) + 1; }
      if (isExtraRest(next)) { var a = weekOf[j] + '|' + next; actual[a] = (actual[a] || 0) + 1; }
    }
    for (var e = 0; e < extraRecords.length; e++) if (extraRecords[e].p === person) {
      var rec = extraRecords[e], sourceWeek = weekOf[rec.source], targetWeek = weekOf[rec.day];
      if (rec.mode === 'reduction' || rec.mode === 'existing' || rec.mode === 'fixed') continue; // 休みの減数はない。
      var key = sourceWeek + '|' + rec.label;
      if (sourceWeek !== targetWeek) {
        if (rec.label !== '年休') errors.push('週をまたぐ増員調整は自動年休・計年だけが対象です。');
        var movedRest = extraRestLabel(rec.oldTarget);
        if (movedRest === '週休' || movedRest === '非番') errors.push('週休・非番は同じ週内でのみ振り替えできます。');
        var from = targetWeek + '|' + movedRest, to = sourceWeek + '|' + movedRest;
        expected[from] = (expected[from] || 0) - 1;
        expected[to] = (expected[to] || 0) + 1;
      }
      expected[key] = (expected[key] || 0) - 1;
    }
    var keys = Object.keys(expected).concat(Object.keys(actual));
    for (var x = 0; x < keys.length; x++) if ((expected[keys[x]] || 0) !== (actual[keys[x]] || 0)) {
      errors.push(pNames[person] + 'さんの増員による休みの減数が、その週の設定と一致しません。'); break;
    }
  }
  return errors;
}

// 出力表の連続出勤を判定。増員処理の仮配置と最終検証で同じ基準を使う。
function outputWorkRunIssues(p, provisionalExtra) {
  var issues = [];
  if (MAX_CONSEC <= 0) return issues;
  if (outputWorkRun(p) <= MAX_CONSEC) return issues;
  var start = -1;
  for (var day = 0; day <= ND; day++) {
    if (day < ND && !isExtraRest(sVal[p][day])) { if (start < 0) start = day; continue; }
    if (start < 0) continue;
    var end = day - 1, length = day - start, limit = MAX_CONSEC;
    if (weekOf[start] === weekOf[end]) {
      var added = extraRecords.some(function(r) { return r.p === p && r.day >= start && r.day <= end; });
      if (!added) for (var retained of retainedWeeklyExtra.values()) {
        if (retained.p === p && retained.day >= start && retained.day <= end) { added = true; break; }
      }
      if (provisionalExtra && provisionalExtra.p === p && provisionalExtra.day >= start && provisionalExtra.day <= end) added = true;
      if (added) limit = Math.max(limit, 6);
    }
    if (length > limit) issues.push({ start: start, end: end, length: length, limit: limit });
    start = -1;
  }
  return issues;
}


// 3案は同じ入力から乱数だけを変え、検証済みの異なる割当を保存する。
var generatedRosters = [], variantSummary = '';
var MULTI_SEARCH_BUDGET_MS = 120000, MULTI_CALC_BUDGET_MS = 180000;
function cloneRosterData(value) { return JSON.parse(JSON.stringify(value)); }
function rosterLeaveScore() {
  var days = 0, missing = 0, zero = 0, squaredDeficit = 0;
  for (var p = 0; p < NP; p++) {
    var target = automaticLeaveTarget(p), actual = outputLeaveCount(p);
    var deficit = Math.max(0, target - actual);
    days += actual;
    missing += deficit;
    if (target > 0 && !actual) zero++;
    squaredDeficit += deficit * deficit;
  }
  return { days: days, missing: missing, zero: zero, squaredDeficit: squaredDeficit };
}
function compareRosterLeave(a, b) {
  return (a.autoRest?.buy ?? 0) - (b.autoRest?.buy ?? 0) || (a.autoRest?.cancel ?? 0) - (b.autoRest?.cancel ?? 0) ||
    (a.flexibleAnnual ?? 0) - (b.flexibleAnnual ?? 0) || a.leave.zero - b.leave.zero || a.leave.missing - b.leave.missing ||
    a.leave.squaredDeficit - b.leave.squaredDeficit ||
    (a.nextDayMisses ?? 0) - (b.nextDayMisses ?? 0) ||
    (a.strongPriorityCost ?? 0) - (b.strongPriorityCost ?? 0) ||
    (b.preferredSupport ?? 0) - (a.preferredSupport ?? 0) ||
    (a.patternPenalty ?? 0) - (b.patternPenalty ?? 0) || a.rank - b.rank;
}
function rosterLeaveSummary(leave) {
  return '\n年休・計年：合計' + leave.days + '日｜設定に対する未配置 ' + leave.missing +
    '日｜取得目標があり、今回0日の職員 ' + leave.zero + '人';
}
function captureRosterOption(seed, rank) {
  return {
    preferredSupport: prefDow > 0 ? sVal.reduce(function(total,row) {
      return total + row.filter(function(value,day) { return value === '補助' && !offDay[day] && dow[day] === prefDow; }).length;
    },0) : 0,
    seed: seed, rank: rank, signature: JSON.stringify(sVal), special: specialRestSummary,
    pattern: patSummary, night: nightSummary, extra: extraSummary,
    state: cloneRosterData({ sVal: sVal, sKind: sKind, absLab: absLab, absCnt: absCnt, nl: nl,
      wkDuty: wkDuty, wkHojo: wkHojo, wkCnt: wkCnt, tot: tot, per: per, prevD: prevD,
      extraRecords: extraRecords, extraBase: extraBase, extraOnDay: extraOnDay, specialRestRecords: specialRestRecords })
  };
}
function restoreRosterOption(option) {
  var state = cloneRosterData(option.state);
  sVal = state.sVal; sKind = state.sKind; absLab = state.absLab; absCnt = state.absCnt;
  nl = state.nl; wkDuty = state.wkDuty; wkHojo = state.wkHojo; wkCnt = state.wkCnt;
  tot = state.tot; per = state.per; prevD = state.prevD;
  extraRecords = state.extraRecords; extraBase = state.extraBase; extraOnDay = state.extraOnDay;
  specialRestRecords = state.specialRestRecords || []; specialRestSummary = option.special || '';
  patSummary = option.pattern; nightSummary = option.night; extraSummary = option.extra;
  searchStats.selectedCandidateRank = option.rank;
}
function finishRosterOptions(target) {
  if (generatedRosters.length) restoreRosterOption(generatedRosters[0]);
  variantSummary = generatedRosters.length < target
    ? '\n異なる案は' + generatedRosters.length + '件でした（目標' + target + '件）。条件が同じになる候補は除外しました。試行回数・乱数開始値・固定指定を確認して再作成できます。'
    : '\n異なる割当の' + generatedRosters.length + '案を作成しました。';
  if (timeLimitReached) variantSummary += '\n時間枠に達したため、確保済みの検証済み候補だけを出力します。';
  return '';
}
function extraRestDisplay(records) {
  var labels = {};
  records.forEach(function(record) {
    if (record.kind === '買上' || record.kind === '廃休') {
      labels[record.p + ':' + record.day] = record.label;
    }
  });
  return labels;
}

function extraRestUses(records) {
  return Object.fromEntries(records.filter(function(record) {
    return (record.kind === '廃休' && record.label === '週休') ||
      (record.kind === '買上' && record.label === '非番');
  }).map(function(record) {
    return [record.p + ':' + record.day, {kind:record.kind, source:startNum+record.source, label:record.label}];
  }));
}

// 増員を見越した休みの費用。必須条件ではなく探索の優先順位だけに使う。
function reserveExtraRestCost(day, p) {
  var requests = extraRequests.filter(function(r) { return r.day === day && (r.person < 0 || r.person === p); });
  return requests.reduce(function(cost, r) { return cost + (r.person === p ? 12000 : r.count * 1200); }, 0);
}
function extraRestPlacementCost(day, person, label) {
  var cost = reserveExtraRestCost(day, person);
  var preferred = plannedConversionPreference(day,person);
  if (preferred?.day === day && preferred.label === label) cost -= 100000;
  for (var request of extraRequests) {
    if (request.restSource === day && request.person === person && request.label === label) cost -= 30000;
    if (request.day !== day) continue;
    if (request.label !== '年休' && request.label === label &&
        (request.person < 0 || request.person === person) &&
        (request.duty == null || ok[request.duty][person])) cost -= 15000;
    if (request.label === '年休' && request.person >= 0 && request.duty != null && request.person !== person) cost += 12000;
  }
  return cost;
}
function extraDutyCost(day, p) {
  if (plannedConversionPreference(day,p)?.weekend === day) return -30000;
  return extraRequests.some(function(r) { return r.day === day && r.person === p && !isFixed(day, p); }) ? 30000 : 0;
}
function dayDifficulty(day) {
  var list = dutyListForDay(day), min = NP, available = 0;
  for (var p = 0; p < NP; p++) if (!hopeFlag[day][p] && !fixHojo[day][p]) available++;
  list.forEach(function(d) {
    var count = 0;
    for (var p = 0; p < NP; p++) if (ok[d][p] && !hopeFlag[day][p] && !fixHojo[day][p]) count++;
    min = Math.min(min, count);
  });
  return min * 100 + available - list.length - extraRequests.filter(function(r) { return r.day === day; }).reduce(function(n,r) { return n + r.count; },0) * 10;
}
// 最大部分割当。成立しない日も、担当不可を割り当てずに残せる担務を残す。
function maximumDayAssignment(list, avail, fixed, initialOwner) {
  var owner = initialOwner ? initialOwner.slice() : mk1(NP, -1);
  for (var p = 0; p < NP; p++) if (fixed[p] >= 0) owner[p] = fixed[p];
  function place(d, seen) {
    for (var p = 0; p < NP; p++) if (!seen[p] && avail[p] && fixed[p] < 0 && ok[d][p]) {
      seen[p] = true;
      if (owner[p] < 0 || place(owner[p], seen)) { owner[p] = d; return true; }
    }
    return false;
  }
  list.slice().sort(function(a,b) { return candidateCount(a,avail) - candidateCount(b,avail); }).forEach(function(d) {
    if (owner.indexOf(d) < 0) place(d,mk1(NP,false));
  });
  return owner;
}
// 失敗した週の自動休のみを移動。最大2段、80状態に制限する。
function repairPlanWeek(failed) {
  var base = captureRosterOption(0,0), nodes = 0, seen = Object.create(null);
  function search(depth) {
    checkCalculationTime();
    if (++nodes > MAX_LOCAL_REPAIR) return false;
    var signature = JSON.stringify(absLab);
    if (seen[signature]) return false;
    seen[signature] = true;
    if (buildSchedule()) return true;
    rememberReview('平日担務・週内の局所修復');
    if (!depth) return false;
    var snapshot = captureRosterOption(0,0), target = lastFailedDay;
    if (weekOf[target] !== weekOf[failed]) return false;
    var actions = [];
    for (var p = 0; p < NP; p++) if (!plannedRestConversions[target]?.[p] && !hopeFlag[target][p] && !isFixed(target,p) && ['年休','非番','週休'].indexOf(absLab[target][p]) >= 0)
      for (var day = 0; day < ND; day++) if (day !== target && weekOf[day] === weekOf[failed] && !offDay[day] && !hopeFlag[day][p] && !isFixed(day,p) && absLab[day][p] === '')
        actions.push({p:p,from:target,to:day,label:absLab[target][p]});
    actions.sort(function(a,b) { return reserveExtraRestCost(a.to,a.p) - reserveExtraRestCost(b.to,b.p) || a.to - b.to; });
    for (var i = 0; i < actions.length && nodes < MAX_LOCAL_REPAIR; i++) {
      restoreRosterOption(snapshot);
      var a = actions[i];
      absLab[a.from][a.p] = ''; absCnt[a.from]--;
      if (!canAbsent(a.to,a.p)) continue;
      absLab[a.to][a.p] = a.label; absCnt[a.to]++;
      searchStats.repairs++;
      if (search(depth-1)) return true;
    }
    restoreRosterOption(snapshot);
    return false;
  }
  if (search(2)) return true;
  restoreRosterOption(base); buildSchedule();
  return false;
}

// 特別休の振替候補を列挙し、増員と月間検証が通るまで戻って試す。
function solveSpecialAndExtra(limit, onBoundaryConflict) {
  var base = captureRosterOption(0,0), actions = retainedSpecialRest.slice(), used = Object.create(null), nodes = 0, leaves = 0;
  var lastError = '', limitHit = false, solved = false;
  var requests = specialRestRequests.filter(function(r) {
    return !retainedSpecialRest.some(function(a) { return a.p === r.p && a.day === r.day; });
  });
  for (var action of actions) used[action.p+'|'+action.source] = true;
  requests.sort(function(a,b) {
    // 非番の復元を先に行い、その非番を週休への振替にも利用する。
    return Number(a.kind === '週休') - Number(b.kind === '週休') ||
      Number(!sVal[a.p].some(function(v,j) { return v === '年休' && weekOf[j] === weekOf[a.day]; })) - Number(!sVal[b.p].some(function(v,j) { return v === '年休' && weekOf[j] === weekOf[b.day]; })) ||
      sVal[a.p].filter(function(v) { return v === '年休'; }).length - sVal[b.p].filter(function(v) { return v === '年休'; }).length || a.day - b.day;
  });
  function search(at) {
    checkCalculationTime();
    if (++nodes > limit * 20 || leaves >= limit) { limitHit = true; return false; }
    if (at === requests.length) {
      leaves++; searchStats.jointAttempts = (searchStats.jointAttempts || 0) + 1;
      restoreRosterOption(base);
      recordSpecialRestActions(actions, '特別休の振替と増員を一体探索：' + actions.length + '日。', '年休・計年');
      lastError = applyExtraStaffing(onBoundaryConflict);
      if (!lastError) {
        var errors = validateMonthlySchedule();
        if (!errors.length) return true;
        lastError = errors.join('\n');
      }
      rememberReview(lastError);
      restoreRosterOption(base);
      return false;
    }
    var r = requests[at], sources = [];
    for (var day = 0; day < ND; day++) if (base.state.sVal[r.p][day] === '年休' && hopeTyp[day][r.p] !== FLEX_REST && !rosterLockCells[day]?.[r.p] && !used[r.p+'|'+day]) sources.push(day);
    sources.sort(function(a,b) {
      return Number(weekOf[b] === weekOf[r.day]) - Number(weekOf[a] === weekOf[r.day]) ||
        reserveExtraRestCost(a,r.p) - reserveExtraRestCost(b,r.p) || a-b;
    });
    if (!sources.length) lastError = '[振替先不足] ' + pNames[r.p] + 'さん ' + fmtMD(dates[r.day]) + '：特別休の振替に使える年休・計年が不足しています。';
    for (var si = 0; si < sources.length && !limitHit; si++) {
      var source = sources[si], intermediates = [-1];
      if (r.kind === '週休') {
        intermediates = [];
        for (var d = 0; d < ND; d++) if (d !== source && weekOf[d] === weekOf[r.day] &&
            !actions.some(function(a) { return a.p === r.p && a.nonbanSource === d; }) &&
            ((base.state.sVal[r.p][d] === '非番' && !isHolidayNonban(d,r.p) && !rosterLockCells[d]?.[r.p]) || actions.some(function(a) { return a.p === r.p && a.kind === '非番' && a.source === d; }))) intermediates.push(d);
        if (!intermediates.length) lastError = '[振替先不足] ' + pNames[r.p] + 'さん ' + fmtMD(dates[r.day]) + '：同じ週で週休へ置き換える非番を確保できません。';
      }
      for (var mi = 0; mi < intermediates.length && !limitHit; mi++) {
        var record = {p:r.p,day:r.day,kind:r.kind,source:source,oldSource:'年休'};
        if (r.kind === '週休') { record.nonbanSource = intermediates[mi]; record.nonbanOriginal = base.state.sVal[r.p][record.nonbanSource] === '非番'; }
        used[r.p+'|'+source] = true; actions.push(record);
        if (search(at+1)) return true;
        actions.pop(); delete used[r.p+'|'+source];
      }
    }
    return false;
  }
  try {
    if (search(0)) { solved = true; return ''; }
    if (limitHit) searchLimitSeen = true;
    if (limitHit) lastError += '\n[探索上限] 特別休・増員の組合せ探索を' + limit + '通りで切り上げました（成立不能とは限りません）。';
    return lastError || '[振替先不足] 特別休と増員を両立できる振替先を確保できません。';
  } catch(error) { rememberReview('特別休・増員の探索時間上限'); throw error; }
  finally { if (!solved) restoreRosterOption(base); }
}
function solveSpecialAndExtraWithRepair() {
  var boundaryConflicts = new Map();
  var base = captureRosterOption(0,0);
  var error = solveSpecialAndExtra(128,function(p,day,issue) {
    if (boundaryConflicts.size < 6) boundaryConflicts.set(p+':'+day+':'+issue.start+':'+issue.end,
      {p:p,day:day,start:issue.start,end:issue.end});
  });
  if (!error) return '';
  restoreRosterOption(base);
  var actions = [], weeks = Object.create(null);
  extraRequests.forEach(function(r) { weeks[weekOf[r.day]] = true; });
  specialRestRequests.forEach(function(r) { weeks[weekOf[r.day]] = true; });
  // 特別休・増員のある週だけを動かす。自動の非番・週休・年休以外は保持。
  for (var p = 0; p < NP; p++) for (var from = 0; from < ND; from++) {
    var label = absLab[from][p];
    if (!weeks[weekOf[from]] || offDay[from] || plannedRestConversions[from]?.[p] || hopeFlag[from][p] || isFixed(from,p) || ['年休','非番','週休'].indexOf(label) < 0) continue;
    for (var to = 0; to < ND; to++) if (to !== from && !offDay[to] && weekOf[to] === weekOf[from] && !hopeFlag[to][p] && !isFixed(to,p) && absLab[to][p] === '')
      actions.push({p:p,from:from,to:to,label:label,score:reserveExtraRestCost(to,p)-reserveExtraRestCost(from,p)});
  }
  function extraRestRepairPriority(action) {
    return extraRequests.some(function(r) {
      return (r.restSource ?? r.day) === action.to && (r.person < 0 || r.person === action.p) &&
        (r.duty == null || ok[r.duty][action.p]) && r.label === action.label;
    }) ? 2 : extraRequests.some(function(r) {
      return r.day === action.from && r.label === '年休' && r.person >= 0 && r.duty != null && r.person !== action.p;
    }) ? 1 : 0;
  }
  actions.sort(function(a,b) {
    return extraRestRepairPriority(b)-extraRestRepairPriority(a) || a.score-b.score || a.from-b.from || a.to-b.to;
  });
  function tryMoves(moves) {
    checkCalculationTime();
    restoreRosterOption(base);
    for (var a of moves) {
      if (absLab[a.from][a.p] !== a.label || absLab[a.to][a.p] !== '') return false;
      absLab[a.from][a.p] = ''; absCnt[a.from]--;
      if (!canAbsent(a.to,a.p)) return false;
      absLab[a.to][a.p] = a.label; absCnt[a.to]++;
    }
    searchStats.repairs++;
    return buildSchedule() && !solveSpecialAndExtra(32);
  }
  var relevant = actions.filter(function(a) { return extraRestRepairPriority(a) === 2; }).slice(0,8);
  var pairs = [];
  for (var i = 0; i < relevant.length; i++) for (var j = i + 1; j < relevant.length; j++) {
    var first = relevant[i], second = relevant[j];
    if (first.p === second.p && first.label === second.label) continue;
    var linked = extraRequests.filter(function(r) { return r.label !== '年休' && weekOf[r.day] === weekOf[first.to]; });
    if (linked.length > 1 && weekOf[first.to] === weekOf[second.to]) pairs.push([first,second]);
  }
  for (var pair of pairs.slice(0,6)) if (tryMoves(pair)) return '';
  for (var a of actions.slice(0,24)) if (tryMoves([a])) return '';
  restoreRosterOption(base);
  var adjacent = adjacentBoundaryRestMoves(boundaryConflicts.values());
  for (var move of adjacent.slice(0,12)) if (tryMoves([move])) return '';
  restoreRosterOption(base);
  if (adjacent.length) error += '\n[隣週再探索] 週をまたぐ連勤を解消するため、隣の週の自動休を同じ週の中で動かしましたが、成立しませんでした。';
  return error + (actions.length ? '\n[週内再探索] 関連する週の自動休を動かしても、探索範囲内では成立しませんでした。' : '');
}
// Move an existing automatic weekday rest into the offending run. Its
// week and label stay the same, and normal generation validates the result.
function adjacentBoundaryRestMoves(conflicts) {
  var moves = new Map();
  for (var conflict of conflicts) {
    var p = conflict.p, targetWeek = weekOf[conflict.day];
    function open(day) {
      return !offDay[day] && !hopeFlag[day][p] && !isFixed(day,p) &&
        !rosterLockCells[day]?.[p] && !plannedRestConversions[day]?.[p];
    }
    for (var to = conflict.start; to <= conflict.end; to++) {
      if (Math.abs(weekOf[to]-targetWeek) !== 1 || absLab[to][p] !== '' || !open(to)) continue;
      for (var from = 0; from < ND; from++) {
        var label = absLab[from][p];
        if (weekOf[from] !== weekOf[to] || (from >= conflict.start && from <= conflict.end) || !open(from) ||
            !['非番','週休','年休'].includes(label)) continue;
        moves.set(p+':'+from+':'+to,{p:p,from:from,to:to,label:label});
      }
    }
  }
  return Array.from(moves.values());
}
function extraFailureDetails(tasks, blockedDays, runRejected, nodes) {
  var lines = [];
  Object.keys(blockedDays).forEach(function(key) {
    var day = Number(key), dayTasks = tasks.filter(function(t) { return t.day === day; });
    var available = 0;
    for (var p = 0; p < NP; p++) {
      if (!hopeFlag[day][p] && !hopeOther[day][p]) available++;
    }
    var duties = new Set(dutyListForDay(day)), supportSlots = 0;
    for (var task of dayTasks) {
      var area = task.duty ?? task.reservedDuty ?? (task.fixedMember === undefined ? -1 : fixDuty[day][task.fixedMember]);
      if (area >= 0) duties.add(area);
      else supportSlots++;
    }
    var need = duties.size + Math.max(supportSlots, keepDay[day] || 0);
    var uncovered = Array.from(duties).find(function(area) {
      return !pNames.some(function(_,p) {
        return !hopeFlag[day][p] && !fixHojo[day][p] && ok[area][p] &&
          (fixDuty[day][p] < 0 || fixDuty[day][p] === area);
      });
    });
    if (uncovered !== undefined) lines.push('[担当可能者不足] ' + fmtMD(dates[day]) +
      '：担当区「' + dName[uncovered] + '」を担当できる職員がいません。');
    lines.push((need > available ? '[人数不足] ' : '[対象休・振替先不足] ') + fmtMD(dates[day]) + '：勤務可能' + available + '人、必要担務' + duties.size + '枠、増員指定' + dayTasks.length + '枠（担当区指定は必要担務に含む）。' +
      dayTasks.filter(function(t) { return t.person >= 0; }).map(function(t) { return pNames[t.person]; }).join('・'));
    dayTasks.forEach(function(task) {
      if (task.label !== '年休' && extraBase) {
        var sourcePeople = task.person < 0 ? pNames.map(function(_,p) { return p; }) : [task.person];
        var taskArea = task.duty ?? task.reservedDuty;
        var hasSource = sourcePeople.some(function(p) {
          return (taskArea == null || ok[taskArea][p]) && dates.some(function(_,source) {
            return weekOf[source] === weekOf[day] && (task.restSource === undefined || task.restSource === source) &&
              !hopeFlag[source][p] && !isFixed(source,p) && !specialRestProtected(p,source) &&
              extraRestLabel(extraBase.values[p][source]) === task.label;
          });
        });
        if (!hasSource) {
          var detail = task.person < 0 ? '担当可能な職員' : pNames[task.person] + 'さん';
          lines.push('[対象休不足] ' + fmtMD(dates[day]) +
            (taskArea == null ? '' : '・' + dName[taskArea]) + '：' + detail + 'について、' +
            (task.restSource === undefined ? '同じ週' : fmtMD(dates[task.restSource])) + 'に使える自動' + task.label + 'がありません。');
          return;
        }
      }
      if (task.restSource !== undefined) {
        lines.push(fmtMD(dates[day]) + '：' + pNames[task.person] + 'さんの' + fmtMD(dates[task.restSource]) +
          'の自動' + task.label + 'を' + task.kind + 'に使える配置を確保できませんでした。');
        return;
      }
      var duty = task.duty ?? task.reservedDuty;
      if (duty == null && !task.fromStaffCell) return;
      var location = fmtMD(dates[day]) + (duty == null ? '' : '・' + dName[duty]);
      var name = task.person < 0 ? '担当可能な職員' : pNames[task.person] + 'さん';
      if (task.label !== '年休') {
        lines.push(location + '：' + name + 'について、同じ週の自動' +
          task.label + 'を使える配置を確保できませんでした。');
      } else if (task.person >= 0) {
        lines.push(location + '：' + name +
          'の休みの振替、または通常担務の引き継ぎに必要な職員を確保できませんでした。');
      }
    });
  });
  if (runRejected) lines.push('[連勤上限] 増員の仮配置を' + runRejected + '回除外しました。');
  if (nodes >= EXTRA_SEARCH_LIMIT) lines.push('[探索上限] 増員の探索上限に到達しました（成立不能とは限りません）。');
  return lines.join('\n');
}

// 1つの実際の途中候補を保持。日ごとの別候補を合成しない。
var bestReview = null;
function rememberReview(reason) {
  if (!sVal || sVal.length !== NP || sVal.some(function(row) { return row.length !== ND || row.some(function(v) { return !v; }); })) return;
  var issues = validateMonthlySchedule();
  extraRequests.forEach(function(r) {
    var got = extraRecords.filter(function(a) { return a.requestIndex === r.index; }).length;
    if (got < r.count) issues.push('[増員不足] ' + fmtMD(dates[r.day]) + '：増員設定' + r.row + '行目 ' + got + '/' + r.count + '人（不足' + (r.count-got) + '人）。');
  });
  var missing = 0;
  for (var j = 0; j < ND; j++) dutyListForDay(j).forEach(function(d) { if (!sVal.some(function(row) { return row[j] === dName[d]; })) missing++; });
  var extraMissing = extraRequests.reduce(function(n,r) { return n + Math.max(0,r.count-extraRecords.filter(function(a) { return a.requestIndex === r.index; }).length); },0);
  var score = missing * 1000000 + extraMissing * 10000 + Math.max(0,specialRestRequests.length-specialRestRecords.length)*1000 + issues.length;
  if (!bestReview || score < bestReview.score) {
    bestReview = { score:score, option:captureRosterOption(0,0), issues:issues, reason:reason };
  }
}
function actualRosterDiagnostic(cfg, values, records, initialized) {
  var duties = cfg.duty, rows = [], extra = [];
  for (var j = 0; j <= cfg.endNum-cfg.startNum; j++) {
    var num = cfg.startNum+j;
    var requiredDuties = dutiesForDay(cfg, num).required;
    rows.push({num:num,phase:'表示中の未成立勤務表',cells:duties.map(function(name,d) {
      var required = requiredDuties.includes(d) || cfg.extraRaw.some(function(r){return r.num===num && r.count===1 && r.dutyIndex===d;}) ? 1 : 0;
      return {required:required,assigned:values.filter(function(row) { return row[j] === name; }).length,
        candidates:cfg.staff.filter(function(p,i) { return p.ok[d] && (values[i][j] === '補助' || duties.indexOf(values[i][j]) >= 0) && (!cfg.hope[i][j] || cfg.hope[i][j] === name); }).length};
    })});
    var requests = cfg.extraRaw.filter(function(r) { return (r.mode !== 'vacancy' || r.kind === '買上' || r.kind === '廃休') && r.num === num && Number.isInteger(r.count) && r.count > 0; });
    if (requests.length) extra.push({num:num,required:requests.reduce(function(n,r) { return n+r.count; },0),assigned:initialized ? records.filter(function(r) { return r.day === j; }).length +
      Array.from(retainedWeeklyExtra.values()).filter(function(r) { return r.day === j; }).length : 0});
  }
  return {duties:duties.slice(),rows:rows,extra:extra,actual:true};
}
// prepareで停止した場合も、今回の入力のみから独立した新しい部分勤務表を作る。
function fallbackReview(cfg, message) {
  var np = cfg.staff.length, nd = cfg.endNum-cfg.startNum+1, values = mk2(np,nd,''), kinds = mk2(np,nd,0), runs = mk1(np,0), loads = mk1(np,0);
  for (var j = 0; j < nd; j++) {
    var num = cfg.startNum+j, wd = new Date(num*86400000).getUTCDay(), holiday = cfg.hol.includes(num);
    var owner = mk1(np,-1), fixed = mk1(np,false);
    for (var p = 0; p < np; p++) {
      var hope = cfg.hope[p][j] || '';
      values[p][j] = hope === '計年' ? '年休' : hope;
      if (hope === FLEX_REST) {
        if (holiday) values[p][j] = '祝日休';
        else if (wd === 0) values[p][j] = '週休';
        else if (wd === 6) values[p][j] = '非番';
      }
      fixed[p] = !!hope;
      if (hope) { owner[p] = cfg.duty.indexOf(hope); kinds[p][j] = owner[p] >= 0 || hope === '補助' ? 6 : 5; }
    }
    function place(d, seen) {
      var people = [];
      for (var i = 0; i < np; i++) if (!fixed[i] && !seen[i] && cfg.staff[i].ok[d]) people.push(i);
      people.sort(function(a,b) { return runs[a]-runs[b] || loads[a]-loads[b] || a-b; });
      for (var pi = 0; pi < people.length; pi++) {
        var p = people[pi]; seen[p] = true;
        if (owner[p] < 0 || place(owner[p],seen)) { owner[p] = d; return true; }
      }
      return false;
    }
    var list = dutiesForDay(cfg, num).required;
    list.sort(function(a,b) { return cfg.staff.filter(function(p) { return p.ok[a]; }).length-cfg.staff.filter(function(p) { return p.ok[b]; }).length; });
    list.forEach(function(d) { if (owner.indexOf(d) < 0) place(d,mk1(np,false)); });
    for (var p = 0; p < np; p++) if (!fixed[p]) {
      values[p][j] = owner[p] >= 0 ? cfg.duty[owner[p]] : holiday ? '祝日休' : wd === 0 ? '週休' : wd === 6 ? (cfg.hope[p].some(function(v,d) { return v === '非番' && cfg.hol.includes(cfg.startNum+d) && Math.floor(d/7) === Math.floor(j/7); }) ? '補助' : '非番') : '補助';
      kinds[p][j] = isExtraRest(values[p][j]) ? 1 : 0;
    }
    for (var p = 0; p < np; p++) { if (isExtraRest(values[p][j])) runs[p]=0; else { runs[p]++; if (cfg.duty.indexOf(values[p][j])>=0) loads[p]++; } }
  }
  var repaired = repairFallbackRest(cfg, values, kinds);
  return {values:values,kinds:kinds,extraRestLabels:{},pattern:'',night:'',extra:'',seed:0,verified:false,
    reviewRepairs:repaired.count,
    issues:['[停止原因] '+message,
      '[未確定] 入力チェックで停止したため、日別の部分割当から確認用勤務表を作成しました。年休・振替休を可能な範囲で仮配置しています。特別休の振替・増員・月間条件は未確定です。'].concat(repaired.issues)};
}
// 確認用だけの補修。既存の勤務者間で担務を引き継ぎ、固定セルと日別の担務人数を保つ。
// 休んでいる他職員を呼び出さず、増員指定日は触らない。成立済みの探索処理には使用しない。
function repairFallbackRest(cfg, values, kinds) {
  var np=values.length, nd=cfg.endNum-cfg.startNum+1, count=0, issues=[];
  function fixed(p,j) { return !!cfg.hope[p][j]; }
  function weekday(j) {
    var num=cfg.startNum+j, wd=new Date(num*86400000).getUTCDay();
    return wd!==0 && wd!==6 && cfg.hol.indexOf(num)<0;
  }
  function protectedDay(j) { return cfg.extraRaw.some(function(r){return r.num===cfg.startNum+j;}); }
  function score(p) {
    var run=0, result=0;
    for(var j=0;j<nd;j++) { if(isExtraRest(values[p][j])) run=0; else if(++run>MAX_CONSEC) result+=(run-MAX_CONSEC)*100; }
    return result;
  }
  // 戻り値は仮の1日分。途中で失敗しても元の表を変更しない。
  function release(p,j) {
    if(fixed(p,j)||!weekday(j)||protectedDay(j)||isExtraRest(values[p][j])||OTHER_WORK.indexOf(values[p][j])>=0) return null;
    var col=values.map(function(row){return row[j];}), duty=cfg.duty.indexOf(col[p]);
    var keep = supportTargetFor(cfg, cfg.startNum+j);
    if(keep && col.filter(function(v){return v==='補助';}).length<=keep) return null;
    if(duty<0) return col[p]==='補助'?col:null;
    var seen=mk1(np,false); seen[p]=true;
    function take(d) {
      for(var q=0;q<np;q++) {
        if(seen[q]||fixed(q,j)||!cfg.staff[q].ok[d]) continue;
        var old=col[q], previous=cfg.duty.indexOf(old);
        if(old!=='補助'&&previous<0) continue;
        seen[q]=true;
        if(old==='補助'||take(previous)) { col[q]=cfg.duty[d]; return true; }
      }
      return false;
    }
    return take(duty)?col:null;
  }
  function choose(p,label,lo,hi,oldDay) {
    var best=null, bestScore=Infinity, baseline=score(p);
    for(var j=lo;j<hi;j++) {
      if(j===oldDay) continue;
      var col=release(p,j); if(!col) continue;
      var old=values[p][j], oldSource=oldDay>=0?values[p][oldDay]:null;
      values[p][j]=label; if(oldDay>=0) values[p][oldDay]='補助';
      var cost=score(p)*1000;
      // 同点では、休みをはさんで区切れる連続勤務の長い日を優先する。
      var left=0,right=0;
      for(var k=j-1;k>=0&&!isExtraRest(values[p][k]);k--) left++;
      for(var k=j+1;k<nd&&!isExtraRest(values[p][k]);k++) right++;
      cost-=(left+right)*10-Math.abs(left-right);
      values[p][j]=old; if(oldDay>=0) values[p][oldDay]=oldSource;
      if(cost<bestScore) {bestScore=cost;best={day:j,col:col};}
    }
    if(!best) return false;
    var j=best.day, old=values[p][j];
    if(oldDay>=0) {
      values[p][oldDay]='補助'; values[p][j]=label;
      var improved=score(p)<baseline;
      values[p][oldDay]=label; values[p][j]=old;
      if(!improved) return false;
    }
    for(var q=0;q<np;q++) if(q!==p&&values[q][j]!==best.col[q]) {values[q][j]=best.col[q];kinds[q][j]=0;}
    values[p][j]=label; kinds[p][j]=0;
    if(oldDay>=0) {values[p][oldDay]='補助';kinds[p][oldDay]=0;}
    count++; return true;
  }
  function weeklyMissing(p,ws,label) {
    var we=Math.min(ws+7,nd), weekend=label==='週休'?ws:ws+6;
    if(weekend>=nd||cfg.hol.indexOf(cfg.startNum+weekend)>=0) return false;
    if(isExtraRest(values[p][weekend])||OTHER_WORK.indexOf(values[p][weekend])>=0) return false;
    for(var j=ws;j<we;j++) if(values[p][j]===label) return false;
    return true;
  }
  // 振替休を先に確保してから、個人設定の未取得年休を配置する。
  for(var p=0;p<np;p++) for(var ws=0;ws<nd;ws+=7) for(var label of ['非番','週休']) {
    if(weeklyMissing(p,ws,label)) choose(p,label,ws,Math.min(ws+7,nd),-1);
  }
  function annualTarget(p) {
    var target=cfg.staff[p].leave>=0?cfg.staff[p].leave:cfg.nLeave;
    // 特別休の振替は本探索で扱う。確認用ではその分の年休枠を予約する。
    for(var j=0;j<nd;j++) if(cfg.hope[p][j]==='特別休') {
      var origin=(cfg.specialRestOrigins||[]).find(function(r){return r.name===cfg.staff[p].name&&r.num===cfg.startNum+j;});
      var wd=new Date((cfg.startNum+j)*86400000).getUTCDay();
      if(origin?['非番','週休'].indexOf(origin.from)>=0:cfg.hol.indexOf(cfg.startNum+j)<0&&(wd===0||wd===6)) target--;
    }
    return Math.max(0,target);
  }
  for(var p=0;p<np;p++) {
    var target=annualTarget(p), have=values[p].filter(function(v){return v==='年休'||v==='計年';}).length;
    while(have<target) {if(!choose(p,'年休',0,nd,-1)) break;have++;}
    if(have<target) issues.push('[休み未配置] '+cfg.staff[p].name+'：年休・計年の仮配置'+have+'/'+target+'日。');
  }
  // 同じ週内で自動休を動かし、残った連勤だけを短くする（休みの数は維持）。
  if(MAX_CONSEC>0) for(var pass=0;pass<4;pass++) {
    var changed=false;
    for(var p=0;p<np;p++) if(score(p)>0) for(var j=0;j<nd;j++) {
      var label=values[p][j];
      if(fixed(p,j)||!weekday(j)||protectedDay(j)||['年休','非番','週休'].indexOf(label)<0) continue;
      var ws=Math.floor(j/7)*7;
      if(choose(p,label,ws,Math.min(ws+7,nd),j)) changed=true;
    }
    if(!changed) break;
  }
  for(var p=0;p<np;p++) for(var ws=0;ws<nd;ws+=7) for(var label of ['非番','週休']) {
    if(weeklyMissing(p,ws,label)) issues.push('[休み未配置] '+cfg.staff[p].name+' '+fmtMD(cfg.startNum+ws)+'の週：'+label+'の振替先を仮配置できません。');
  }
  return {count:count,issues:issues};
}

function preserveRosterLocks(cfg, roster) {
  if (!cfg.rosterLocks) return roster;
  roster.extraRestLabels ||= {};
  if (roster.verified !== false) for (var conversion of retainedWeeklyExtra.values()) {
    var key = conversion.p+':'+conversion.day;
    (roster.extraDutyCells ||= {})[key] = true;
    if (conversion.use) (roster.extraRestUses ||= {})[key] = conversion.use;
  }
  readRosterLocks(cfg).forEach(function(cells,day) {
    cells.forEach(function(entry,p) {
      var key = p+':'+day;
      roster.values[p][day] = displayLockValue(entry);
      if (Number.isInteger(entry.kind)) roster.kinds[p][day] = entry.kind;
      if (entry.restLabel === '週休' || entry.restLabel === '非番') roster.extraRestLabels[key] = entry.restLabel;
      else if (entry.kind !== undefined) delete roster.extraRestLabels[key];
    });
  });
  return roster;
}
function finalizeReview(cfg, message, useBest) {
  var roster;
  if (useBest && bestReview) {
    var r = bestReview.option;
    roster = {values:cloneRosterData(r.state.sVal),kinds:cloneRosterData(r.state.sKind),extraRestLabels:extraRestDisplay(r.state.extraRecords),
      pattern:r.pattern,night:r.night,extra:r.extra+(r.special||''),seed:r.seed,verified:false,issues:bestReview.issues.concat(['[探索結果] '+message])};
    preserveRosterLocks(cfg,roster);
    roster.diagnostics = actualRosterDiagnostic(cfg,roster.values,r.state.extraRecords,true);
  } else {
    roster = fallbackReview(cfg,message);
    preserveRosterLocks(cfg,roster);
    roster.diagnostics = actualRosterDiagnostic(cfg,roster.values,[],false);
  }
  roster.stopReason = message;
  roster.failureKind = useBest ? solveFailureKind : 'conflict';
  roster.reviewStage = useBest && bestReview ? 'search' : 'input';
  if(useBest && bestReview) roster.issues = roster.issues.filter(function(s){return s.indexOf('[探索結果] ')!==0;}).concat(['[停止原因] '+message]);
  var issues = roster.issues, cells = {};
  roster.diagnostics.rows.forEach(function(row,j) {
    row.cells.forEach(function(c,d) {
      if (c.required && !c.candidates) issues.push('[担当可能者不足] '+fmtMD(row.num)+' '+cfg.duty[d]+'：表示中の配置で担当候補が0人です。');
      if (c.assigned < c.required) issues.push('[担務不足] '+fmtMD(row.num)+' '+cfg.duty[d]+'：'+c.assigned+'/'+c.required+'人（不足'+(c.required-c.assigned)+'人）。');
      if (c.assigned > c.required) issues.push('[重複・対象外] '+fmtMD(row.num)+' '+cfg.duty[d]+'：配置'+c.assigned+'人、必要'+c.required+'人。');
    });
    for (var p = 0; p < cfg.staff.length; p++) {
      var v = roster.values[p][j], d = cfg.duty.indexOf(v);
      if (v === FLEX_REST) {
        cells[p+':'+j] = true;
        issues.push('['+FLEX_REST_LABEL+'] '+cfg.staff[p].name+' '+fmtMD(row.num)+'：休みの種類を確定できていません。');
      }
      if (d >= 0 && (!cfg.staff[p].ok[d] || row.cells[d].assigned !== row.cells[d].required)) cells[p+':'+j] = true;
      if (d >= 0 && !cfg.staff[p].ok[d]) issues.push('[担当可能者不足] '+cfg.staff[p].name+' '+fmtMD(row.num)+'：担当不可の固定指定「'+v+'」。');
    }
  });
  roster.diagnostics.extra.forEach(function(r) { if (r.assigned < r.required) issues.push('[増員不足] '+fmtMD(r.num)+'：確保'+r.assigned+'/'+r.required+'人。'); });
  // 検証済み候補と同じ連勤基準。部分表で増員が未確定なら通常上限を使う。
  for (var p = 0; p < cfg.staff.length; p++) {
    var runStart = 0;
    for (var j = 0; j <= roster.values[p].length; j++) {
      if (j < roster.values[p].length && !isExtraRest(roster.values[p][j])) continue;
      var length = j-runStart;
      var extraWeek = useBest && bestReview && bestReview.option.state.extraRecords.some(function(r) { return r.p === p && r.day >= runStart && r.day < j; });
      var allowed = extraWeek && Math.floor(runStart/7) === Math.floor((j-1)/7) ? 6 : MAX_CONSEC;
      if (length > allowed) {
        issues.push((roster.reviewStage==='input'?'[仮配置の連勤・要確認] ':'[連勤上限] ')+cfg.staff[p].name+' '+fmtMD(cfg.startNum+runStart)+'～'+fmtMD(cfg.startNum+j-1)+'：'+length+'連勤（上限'+allowed+'日）。');
        for (var k = runStart; k < j; k++) cells[p+':'+k] = true;
      }
      runStart = j+1;
    }
  }
  for (var p = 0; p < cfg.staff.length; p++) for (var j = 0; j < roster.values[p].length; j++) if (cfg.hol.includes(cfg.startNum+j) && cfg.hope[p][j] === '非番') {
    if (roster.values[p][j] !== '非番') { cells[p+':'+j] = true; issues.push('[固定指定] '+cfg.staff[p].name+' '+fmtMD(cfg.startNum+j)+'：祝日の非番が保持されていません。'); }
    for (var other = 0; other < roster.values[p].length; other++) if (other !== j && Math.floor(other/7) === Math.floor(j/7) && roster.values[p][other] === '非番') {
      cells[p+':'+other] = true; cells[p+':'+j] = true;
      issues.push('[非番重複] '+cfg.staff[p].name+' '+fmtMD(cfg.startNum+other)+'：祝日に非番を指定した週は、ほかの日に非番を配置できません。');
    }
  }
  roster.issueCells = cells;
  roster.issues = Array.from(new Set(issues));
  return roster;
}
function generateRoster(e, emit, pass, options) {
  var cfg=e.data.cfg, requestedHope=cfg.hope, prepared=false, changedRest=[];
  try {
    failureDiagnostics=null; bestReview=null; retainedWeeklyExtra=new Map();
    var days = cfg.endNum - cfg.startNum + 1;
    if (!Number.isInteger(days) || days < 14 || days > MAXDAYS) {
      emit({type:'error',failureKind:'conflict',message:'期間は14日～' + MAXDAYS + '日にしてください。'}); return;
    }
    for (var sunday = 0; sunday < days; sunday++) {
      var num = cfg.startNum + sunday;
      if (cfg.hol.includes(num) && cfg.rosterLocks?.[num]?.some(function(entry) { return entry.restUse?.kind === '廃休' || entry.restLabel === '週休'; })) {
        emit({type:'error',failureKind:'conflict',message:fmtMD(num)+'（祝）は廃休にできません。勤務表で日付の固定を解除してください。'});
        return;
      }
      if (dowOf(num) !== 7) continue;
      var fixedNonban = cfg.rosterLocks?.[num]?.find(function(entry) { return entry.value === '非番'; });
      var requestedNonban = cfg.staff.find(function(_,p) { return cfg.hope[p]?.[sunday] === '非番'; });
      if (fixedNonban || requestedNonban) {
        var person = fixedNonban || requestedNonban;
        emit({type:'error',failureKind:'conflict',message:fmtMD(num)+'：日曜日に'+person.name+'さんの非番が指定されています。'+
          (fixedNonban?'勤務表で日付の固定を解除してください。':'希望休・固定勤で非番を変更してください。')});
        return;
      }
    }
    var resolved = resolveAutoDutyRows(cfg,pass);
    if (resolved.error) { emit({type:"error",failureKind:"conflict",message:resolved.error}); return; }
    cfg = resolved.cfg;
    var retainedExtra = readRetainedWeeklyExtra(cfg,e.data.previousRosters);
    var retainedTargets = new Set(Array.from(retainedExtra.values(),function(r) { return r.day+':'+r.p; }));
    if (cfg.rosterLocks) {
      var effectiveHope=cfg.hope.map(function(row){return row.slice();});
      for(var j=0;j<=cfg.endNum-cfg.startNum;j++){
        var entries=cfg.rosterLocks[cfg.startNum+j]||[];
        for(var entry of entries){
          var index=cfg.staff.findIndex(function(person){return person.name===entry.name;});
          if(index<0)continue;
          var hope=effectiveHope[index][j];
          if(hope && hope!==entry.value && !(hope==='計年' && entry.value==='年休') && !(hope===FLEX_REST && isExtraRest(entry.value) && entry.value!==FLEX_REST)){
            var conflict = entry.name+' '+fmtMD(cfg.startNum+j)+'：希望・固定指定「'+flexibleRestDisplay(hope)+'」と勤務表の固定「'+flexibleRestDisplay(entry.value)+'」が異なります。対象日の固定または希望を見直してください。';
            if ((hope === '年休' && (entry.value === '非番' || entry.value === '週休')) ||
                (hope === '非番' && entry.value === '週休')) changedRest.push({p:index, day:j, hope:hope, message:conflict});
            else { emit({type:'error',failureKind:'conflict',message:conflict}); return; }
          }
          effectiveHope[index][j]=entry.extraDuty && !retainedTargets.has(j+':'+index) ? hope : entry.value;
        }
      }
      cfg=Object.assign({},cfg,{hope:effectiveHope});
    }
    var err=prepare(cfg,requestedHope,retainedExtra);
    for (var change of changedRest) {
      var alreadyConverted = retainedSpecialRest.some(function(a) {
        return a.p === change.p && (change.hope === '年休' ? a.source === change.day : a.nonbanSource === change.day && a.nonbanOriginal);
      });
      if (!alreadyConverted) {
        emit({type:'error',failureKind:'conflict',message:change.message}); return;
      }
    }
    if(err) throw new Error(err);
    prepared=true;
    err=solve(function(a,b,phase) { emit({type:'progress',a:a,b:b,phase:phase}); },options);
    if(err) throw new Error(err);
    var retainedSummary = retainedWeeklyExtra.size ? '\n固定済みの買上・廃休：' + retainedWeeklyExtra.size + '人日を引き継ぎました。' : '';
    emit({type:'done',rosters:generatedRosters.map(function(r) { return preserveRosterLocks(cfg,{diagnostics:actualRosterDiagnostic(cfg,r.state.sVal,r.state.extraRecords,true),values:r.state.sVal,kinds:r.state.sKind,extraRestLabels:extraRestDisplay(r.state.extraRecords),extraRestUses:extraRestUses(r.state.extraRecords),extraDutyCells:Object.fromEntries(r.state.extraRecords.filter(function(a){return (extraRequests[a.requestIndex]?.duty ?? a.vacancyDuty)!=null;}).map(function(a){return [a.p+':'+a.day,true];})),specialTransfers:r.state.specialRestRecords.map(function(a) {
      return {p:a.p,day:startNum+a.day,source:startNum+a.source,sourceValue:r.state.sVal[a.p][a.source],kind:a.kind,
        nonbanSource:a.nonbanSource === undefined ? undefined : startNum+a.nonbanSource,nonbanOriginal:a.nonbanOriginal};
    }),pattern:r.pattern,night:r.night,extra:r.extra+(r.special||''),leaveSummary:rosterLeaveSummary(r.leave),strongPriority:r.strongPriority,seed:r.seed,verified:true}); }),summary:variantSummary+retainedSummary,stats:searchStats});
  } catch(err) {
    var message=err.message||String(err);
    try {
      var review=finalizeReview(cfg,message,prepared);
      emit({type:'review',rosters:[review],message:message,summary:'未成立の確認用勤務表です。条件違反・不足を確認してください。',diagnostics:review.diagnostics,stats:searchStats});
    } catch(fallbackError) { emit({type:'error',failureKind:prepared ? solveFailureKind : 'conflict',message:message+'\n確認用勤務表を作成できませんでした：'+fallbackError.message,diagnostics:failureDiagnostics}); }
  }
}

self.onmessage=function(e) {
  const cfg=e.data.cfg;
  const flexible=cfg.extraRaw.some(row=>row.autoDuty && row.num>=cfg.startNum && row.num<=cfg.endNum &&
    !cfg.rosterLocks?.[row.num]?.length && row.kind===AUTO_EXTRA_REST);
  if (!flexible) {
    generateRoster(e,message=>self.postMessage(message),1,{count:3,randomize:true});
    return;
  }
  const deadline=Date.now()+MULTI_CALC_BUDGET_MS;
  const limit=Math.max(3,Math.min(500,cfg.nSeed));
  const totals={attempts:0,planOk:0,candidateAttempts:0,scheduleOk:0,repairs:0};
  let spent=0, result;
  for (let pass=0;spent<limit && Date.now()<deadline;pass++) {
    const attempts=Math.min(pass===0?Math.min(4,Math.max(1,Math.floor(limit/3))):16,limit-spent);
    const sliceEnd=Math.min(deadline,Date.now()+(pass===0?4000:12000));
    generateRoster(e,message=>{
      if (message.type==='progress') {
        if (message.phase==='search') self.postMessage({...message,a:spent+message.a,b:limit});
        else self.postMessage(message);
      } else result=message;
    },pass,{count:3,randomize:pass>0,attemptLimit:attempts,deadline:sliceEnd,districtRetry:pass>0});
    const stats=result.stats;
    if (stats) for (const key of Object.keys(totals)) totals[key]+=stats[key]||0;
    if (result.type==='done') break;
    if (result.type==='error' || (result.type==='review' && !result.stats?.attempts && pass>0)) break;
    spent+=Math.max(1,Math.min(attempts,stats?.attempts||0));
  }
  if (result.stats) Object.assign(result.stats,totals,{limit});
  if (result.type==='review' && (Date.now()>=deadline || spent>=limit)) {
    const message='担当区・職員・休みの組合せを探索しましたが、探索上限までに成立案を確認できませんでした。\n'+result.message;
    result.message=message;
    result.failureKind='searchLimit';
    for (const roster of result.rosters) { roster.failureKind='searchLimit'; roster.stopReason=message; }
  }
  self.postMessage(result);
};
