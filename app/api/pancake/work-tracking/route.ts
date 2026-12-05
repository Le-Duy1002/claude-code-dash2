import { NextResponse } from "next/server"

import { adminAuth, adminDb } from "@/lib/firebase-admin"
import { pancakePages } from "@/lib/pancake"
import {
  DEMO_TAGS_FROM,
  demoTallyRate,
  shiftDemoTally,
  sumStoredDemoTally,
  type DemoTally,
} from "@/lib/pancake-demo-tally"
import { STAFF } from "@/features/pancake/staff"
import {
  evaluateCriterion,
  totalScore,
  type ScoreEvent,
} from "@/features/pancake/scoring"
import {
  addBucket,
  bucketsForShift,
  emptyBucket,
  mergeDayDoc,
  resolveReportRange,
  vnDatesInRange,
  type AgentDayBucket,
  type AgentDayDoc,
  type PageKey,
  type RangeKey,
  type ShiftKey,
  type StaffEvaluation,
  type WorkReport,
} from "@/features/pancake/types"
import {
  SHIFT_IDS,
  mapScheduleWeek,
  weekIdsForDates,
} from "@/features/schedule/types"
import {
  evaluateSchedule,
  type ActivityMap,
} from "@/features/schedule/scoring"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 30

const RANGE_KEYS: RangeKey[] = [
  "today",
  "yesterday",
  "thisWeek",
  "lastWeek",
  "7d",
  "thisMonth",
  "lastMonth",
  "30d",
  "60d",
  "90d",
  "custom",
]
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/
const SHIFT_KEYS: ShiftKey[] = ["all", "sang", "chieu", "toi"]

async function authorize(request: Request): Promise<boolean> {
  const token = (request.headers.get("authorization") ?? "").replace(
    /^Bearer\s+/i,
    ""
  )
  if (!token) return false
  if (process.env.CRON_SECRET && token === process.env.CRON_SECRET) return true
  try {
    await adminAuth().verifyIdToken(token)
    return true
  } catch {
    return false
  }
}

export async function GET(request: Request) {
  if (!(await authorize(request))) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 })
  }

  const allPages = pancakePages()
  const url = new URL(request.url)
  const range = (
    RANGE_KEYS.includes(url.searchParams.get("range") as RangeKey)
      ? url.searchParams.get("range")
      : "thisMonth"
  ) as RangeKey
  const shift = (
    SHIFT_KEYS.includes(url.searchParams.get("shift") as ShiftKey)
      ? url.searchParams.get("shift")
      : "all"
  ) as ShiftKey
  const page = (url.searchParams.get("page") ?? "all") as PageKey
  const rawFrom = url.searchParams.get("from")
  const rawTo = url.searchParams.get("to")
  const from = rawFrom && ISO_DATE.test(rawFrom) ? rawFrom : null
  const to = rawTo && ISO_DATE.test(rawTo) ? rawTo : null

  const { fromMs, toMs } = resolveReportRange(range, from, to)
  const dates = vnDatesInRange(fromMs, toMs)
  const wantBuckets = bucketsForShift(shift)
  const wantShops = page === "all" ? null : new Set([page])

  // ---- pull the synced day docs (doc id == the date)
  const collection = adminDb().collection("pancakeAgentDaily")
  const snaps = await adminDb()
    .getAll(...dates.map((date) => collection.doc(date)))
    .catch(() => [])

  const docs: AgentDayDoc[] = []
  for (const snap of snaps) {
    if (snap.exists) docs.push(snap.data() as AgentDayDoc)
  }
  const haveDates = new Set(docs.map((doc) => doc.date))
  const missingDays = dates.filter((date) => !haveDates.has(date))
  const lastSyncedAtMs = docs.length
    ? Math.max(...docs.map((doc) => doc.syncedAtMs ?? 0))
    : null

  // ---- schedule (criteria 1 & 2): registered shifts vs real activity
  const scheduleColl = adminDb().collection("workSchedules")
  const weekIds = weekIdsForDates(dates)
  const weekSnaps = weekIds.length
    ? await adminDb()
        .getAll(...weekIds.map((id) => scheduleColl.doc(id)))
        .catch(() => [])
    : []
  const weeks = weekSnaps.map((snap) =>
    mapScheduleWeek(snap.id, snap.exists ? snap.data() : undefined)
  )

  // per staff → date → shift-bucket activity, merged across both pages
  const activity: ActivityMap = {}
  for (const doc of docs) {
    for (const byStaff of Object.values(mergeDayDoc(doc))) {
      for (const [staffKey, byShift] of Object.entries(byStaff)) {
        for (const sid of SHIFT_IDS) {
          const cell = byShift[sid]
          if (!cell || !cell.activityHits || !cell.firstActivityMs) continue
          const perStaff = (activity[staffKey] ??= {})
          const perDate = (perStaff[doc.date] ??= {})
          const prev = perDate[sid]
          perDate[sid] = {
            firstMs: prev
              ? Math.min(prev.firstMs, cell.firstActivityMs)
              : cell.firstActivityMs,
            lastMs: Math.max(prev?.lastMs ?? 0, cell.lastActivityMs),
            hits: (prev?.hits ?? 0) + cell.activityHits,
          }
        }
      }
    }
  }
  const scheduleEval = evaluateSchedule(
    weeks,
    activity,
    dates[0] ?? "",
    dates[dates.length - 1] ?? "",
    Math.min(toMs, Date.now())
  )

  // ---- fold day docs into one bucket per staff
  const totals = new Map<string, AgentDayBucket>()
  for (const member of STAFF) totals.set(member.key, emptyBucket())

  for (const doc of docs) {
    for (const [shopId, byStaff] of Object.entries(mergeDayDoc(doc))) {
      if (wantShops && !wantShops.has(shopId)) continue
      for (const [staffKey, byShift] of Object.entries(byStaff)) {
        const acc = totals.get(staffKey)
        if (!acc) continue
        for (const sb of wantBuckets) {
          const cell = byShift[sb]
          if (cell) addBucket(acc, cell)
        }
      }
    }
  }

  // ---- demo figures: each person's own Pancake tags. One shift has to be read
  // live; if Pancake fails, only this criterion is left unscored.
  let shiftDemo: Map<string, Record<string, DemoTally>> | null = null
  let shiftDemoFailed = false
  const demoDates = dates.filter((date) => date >= DEMO_TAGS_FROM)
  if (shift !== "all" && demoDates.length > 0) {
    try {
      shiftDemo = await shiftDemoTally(
        shift,
        allPages
          .map((p) => p.fbPageId)
          .filter((id) => id && (!wantShops || wantShops.has(id))),
        demoDates
      )
    } catch {
      shiftDemoFailed = true
    }
  }
  const demoTallyOf = (staffKey: string): DemoTally => {
    if (!shiftDemo) return sumStoredDemoTally(docs, staffKey, wantShops)
    const tally = { viewed: 0, closed: 0 }
    for (const perStaff of shiftDemo.values()) {
      tally.viewed += perStaff[staffKey]?.viewed ?? 0
      tally.closed += perStaff[staffKey]?.closed ?? 0
    }
    return tally
  }

  // ---- evaluate
  const staff: StaffEvaluation[] = STAFF.map((member) => {
    const b = totals.get(member.key)!
    const onTimeRate = b.replied > 0 ? (b.onTime / b.replied) * 100 : null
    const closeRate =
      b.convHandled > 0 ? (b.ordersClosed / b.convHandled) * 100 : null
    const demo = demoTallyOf(member.key)
    const demoRate = shiftDemoFailed ? null : demoTallyRate(demo)

    const byTime = (events: ScoreEvent[]) =>
      events.slice().sort((a, c) => a.atMs - c.atMs)
    const tagRate =
      b.tagChecked > 0 ? (b.tagCorrect / b.tagChecked) * 100 : null

    const sched = scheduleEval[member.key]
    const hasSchedule = Boolean(sched?.hasSchedule)
    // a registered shift is only judged once it has ended (and swaps are
    // skipped), so with nothing judged there's no score, not a free 5
    const scheduleJudged = Boolean(sched && sched.countedShifts > 0)
    const schedulePending = !sched?.hasSchedule
      ? undefined
      : sched.registeredShifts - sched.excludedShifts > 0
        ? "Ca đăng ký trong khoảng này chưa kết thúc — hết ca mới chấm"
        : "Ca trong khoảng này là ca đổi — không chấm"
    const demoPending = shiftDemoFailed
      ? "Không đọc được thẻ demo theo ca từ Pancake"
      : demo.viewed < 0
        ? `Thẻ xem demo trong kỳ đang âm (${demo.viewed}) — gỡ thẻ nhiều hơn gắn`
        : undefined

    const criteria = [
      evaluateCriterion(
        "hours",
        scheduleJudged ? sched!.hoursShort : null,
        byTime(sched?.shortOffenders ?? []),
        schedulePending
      ),
      evaluateCriterion(
        "attendance",
        scheduleJudged ? sched!.attendanceValue : null,
        byTime(sched?.attendanceOffenders ?? []),
        schedulePending
      ),
      evaluateCriterion("report", null),
      evaluateCriterion("replyOnTime", onTimeRate, byTime(b.slowEvents)),
      evaluateCriterion(
        "missed",
        b.replied > 0 ? b.missed : null,
        byTime(b.missedEvents)
      ),
      evaluateCriterion("tagging", tagRate, byTime(b.tagWrongEvents)),
      evaluateCriterion("closeRate", closeRate),
      evaluateCriterion("demoCloseRate", demoRate, [], demoPending),
    ]
    const { total, outOf, rating } = totalScore(criteria)

    return {
      key: member.key,
      name: member.name,
      unconfirmed: Boolean(member.unconfirmed),
      criteria,
      total,
      outOf,
      rating,
      detail: {
        ordersTotal: b.ordersTotal,
        ordersClosed: b.ordersClosed,
        revenue: b.revenue,
        convHandled: b.convHandled,
        replies: b.replied,
        onTime: b.onTime,
        slow: b.slow,
        missed: b.missed,
        sampled: b.replied,
        demoConversations: demo.viewed,
        demoClosed: demo.closed,
        schedule: hasSchedule
          ? {
              registeredShifts: sched!.registeredShifts,
              expectedHours: sched!.expectedHours,
              workedHours: sched!.workedHours,
              hoursShort: sched!.hoursShort,
              lateCount: sched!.lateCount,
              noShowCount: sched!.noShowCount,
            }
          : undefined,
      },
    }
  })

  const warnings: string[] = []
  if (shiftDemoFailed) {
    warnings.push(
      "Không đọc được thẻ demo theo ca từ Pancake — tiêu chí Chốt demo tạm chưa chấm, thử tải lại."
    )
  }
  if (dates.length > 0 && dates[0] < DEMO_TAGS_FROM) {
    warnings.push(
      "Chốt demo chỉ tính từ 01/10/2026 — trước đó nhân viên chưa dùng thẻ chốt trên Pancake đầy đủ."
    )
  }
  if (missingDays.length) {
    warnings.push(
      `Chưa đồng bộ ${missingDays.length} ngày: ${missingDays
        .slice(0, 6)
        .join(", ")}${missingDays.length > 6 ? "…" : ""}. Bấm “Đồng bộ ngay”.`
    )
  }
  const partialDays = docs.filter((doc) => doc.partial).map((doc) => doc.date)
  if (partialDays.length) {
    warnings.push(
      `${partialDays.length} ngày còn hội thoại chưa quét hết: ${partialDays
        .slice(0, 6)
        .join(", ")}${
        partialDays.length > 6 ? "…" : ""
      } — số liệu các ngày này chưa đủ. Bấm “Đồng bộ ngay” để quét tiếp.`
    )
  }
  for (const doc of docs) {
    for (const w of doc.warnings ?? []) {
      if (!warnings.includes(`${doc.date}: ${w}`)) warnings.push(`${doc.date}: ${w}`)
    }
  }

  const payload: WorkReport = {
    fromMs,
    toMs,
    generatedAtMs: Date.now(),
    range,
    shift,
    page,
    pages: allPages.map((p) => ({ id: p.fbPageId, name: p.name })),
    staff,
    responseSampleSize: staff.reduce((sum, s) => sum + s.detail.replies, 0),
    lastSyncedAtMs,
    missingDays,
    warnings,
  }
  return NextResponse.json(payload)
}
