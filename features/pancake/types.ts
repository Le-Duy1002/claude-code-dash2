/**
 * Work-tracking domain types + pure helpers. No React, no Firebase, no
 * server-only imports — shared by the API route and the client.
 *
 * The shapes here are what `/api/pancake/work-tracking` returns: one evaluated
 * row per tracked staff member, already aggregated across the selected pages.
 */

import type { CriterionResult, Rating } from "./scoring"

export type { CriterionResult, Rating, Score, ScoreEvent } from "./scoring"
export {
  CRITERIA,
  GROUP_LABEL,
  RATING_ORDER,
  SCORE_LABEL,
  ratingFor,
} from "./scoring"

// ---------------------------------------------------------------- filters

export type RangeKey =
  | "today"
  | "yesterday"
  | "thisWeek"
  | "lastWeek"
  | "7d"
  | "thisMonth"
  | "lastMonth"
  | "30d"
  | "60d"
  | "90d"
  | "custom"

export const RANGE_LABELS: Record<RangeKey, string> = {
  today: "Hôm nay",
  yesterday: "Hôm qua",
  thisWeek: "Tuần này",
  lastWeek: "Tuần trước",
  "7d": "7 ngày trước",
  thisMonth: "Tháng này",
  lastMonth: "Tháng trước",
  "30d": "30 ngày trước",
  "60d": "60 ngày trước",
  "90d": "90 ngày trước",
  custom: "Tùy chọn",
}

/** Preset picks for the date-range picker, grouped like the Pancake picker. */
export const RANGE_PRESET_GROUPS: { label: string; keys: RangeKey[] }[] = [
  { label: "Theo ngày", keys: ["today", "yesterday"] },
  { label: "Theo tuần", keys: ["thisWeek", "lastWeek", "7d"] },
  {
    label: "Theo tháng",
    keys: ["thisMonth", "lastMonth", "30d", "60d", "90d"],
  },
]

export const RANGE_OPTIONS = (Object.keys(RANGE_LABELS) as RangeKey[])
  .filter((value) => value !== "custom")
  .map((value) => ({ value, label: RANGE_LABELS[value] }))

export type ShiftKey = "all" | "sang" | "chieu" | "toi"

/** Shift windows in Vietnam local hours: [startHour, endHour). */
export const SHIFTS: Record<
  Exclude<ShiftKey, "all">,
  { label: string; start: number; end: number }
> = {
  sang: { label: "Sáng (8–13h)", start: 8, end: 13 },
  chieu: { label: "Chiều (13–19h)", start: 13, end: 19 },
  toi: { label: "Tối (19–24h)", start: 19, end: 24 },
}

export const SHIFT_OPTIONS: { value: ShiftKey; label: string }[] = [
  { value: "all", label: "Cả ngày" },
  { value: "sang", label: SHIFTS.sang.label },
  { value: "chieu", label: SHIFTS.chieu.label },
  { value: "toi", label: SHIFTS.toi.label },
]

export type PageKey = "all" | string // "all" or a shop id

// -------------------------------------------------- page dashboard (gộp trang)

export type PageDashboardTotal = {
  newConversations: number
  ordersTotal: number
  ordersClosed: number
  /** % of new conversations that closed an order, or null with zero conversations */
  closeRate: number | null
}

/** `GET /api/pancake/dashboard` response — new conversations / orders / close
 * rate per page (and combined), filterable by date range AND Vietnam
 * hour-of-day. Built from the already-synced daily aggregates, so it's fast
 * but depends on `pageHourly` having been synced for the range (see `warnings`). */
export type PageDashboardReport = {
  fromMs: number
  toMs: number
  range: RangeKey
  hourFrom: number
  hourTo: number
  pages: (PageDashboardTotal & { id: string; name: string })[]
  combined: PageDashboardTotal
  daily: {
    date: string
    byPage: Record<
      string,
      Pick<PageDashboardTotal, "newConversations" | "ordersTotal" | "ordersClosed">
    >
  }[]
  lastSyncedAtMs: number | null
  missingDays: string[]
  /**
   * Dates where the metric is OUR OWN crawl-derived estimate, not Pancake's
   * own number (an hour filter is active — Pancake has no hourly breakdown
   * — or Pancake has no figure for that date yet: before `ORDER_COUNT_FLOOR`
   * for orders, or simply never synced since `pancakeStats` was added).
   * Tracked separately per metric since a date can have one without the
   * other. Surfaced so the UI can caveat the number instead of presenting
   * it as Pancake-exact.
   */
  estimatedDays: { newConversations: string[]; ordersClosed: string[] }
  warnings: string[]
}

// -------------------------------------------------------------- demo funnel

export type DemoStaffTotal = {
  key: string
  name: string
  viewed: number
  closed: number
  /** % of viewed demos that closed, or null with zero viewed */
  closeRate: number | null
}

/** `GET /api/pancake/demo-dashboard` response — demo funnel (nhắn đến → cá
 * nhân xem → cá nhân chốt), summed across both pages. Built from the
 * already-synced daily aggregates (see `warnings` when a day predates
 * `demoFunnel` or isn't synced yet). */
export type DemoDashboardReport = {
  fromMs: number
  toMs: number
  range: RangeKey
  /** demos tagged "demo" (sent, team-wide — not yet attributed to anyone) */
  sent: number
  staff: DemoStaffTotal[]
  team: {
    sent: number
    viewed: number
    closed: number
    /** đơn chốt / demo đã xem */
    teamCloseRate: number | null
    /** đơn chốt / demo đã gửi */
    sentCloseRate: number | null
    /** demo đã xem / demo đã gửi */
    responseRate: number | null
  }
  daily: {
    date: string
    sent: number
    byStaff: Record<string, { viewed: number; closed: number }>
  }[]
  missingDays: string[]
  /** dates using our own tag-crawl count instead of Pancake's own tag-event number — see `AgentDayDoc.pancakeDemoStats` */
  estimatedDays: string[]
  warnings: string[]
}

// ---------------------------------------------------------------- report

export type StaffEvaluation = {
  key: string
  name: string
  unconfirmed: boolean
  criteria: CriterionResult[]
  total: number | null
  outOf: number
  rating: Rating
  /** raw numbers behind the criteria, for the detail tabs */
  detail: {
    ordersTotal: number
    ordersClosed: number
    revenue: number
    convHandled: number
    replies: number
    onTime: number
    slow: number
    missed: number
    sampled: number
    demoConversations: number
    demoClosed: number
    /** schedule-derived (criteria 1 & 2) — absent when no schedule registered */
    schedule?: {
      registeredShifts: number
      expectedHours: number
      workedHours: number
      hoursShort: number
      lateCount: number
      noShowCount: number
    }
  }
}

export type WorkReport = {
  fromMs: number
  toMs: number
  generatedAtMs: number
  range: RangeKey
  shift: ShiftKey
  page: PageKey
  pages: { id: string; name: string }[]
  staff: StaffEvaluation[]
  /** how many conversations were message-crawled for response times */
  responseSampleSize: number
  /** epoch ms of the most recent day-sync feeding this report, or null */
  lastSyncedAtMs: number | null
  /** ISO dates in the range with no synced data yet */
  missingDays: string[]
  warnings: string[]
}

// ------------------------------------------------ daily sync aggregate (Firestore)

export type ShiftBucketKey = "sang" | "chieu" | "toi" | "ngoai"

export const SHIFT_BUCKET_KEYS: ShiftBucketKey[] = [
  "sang",
  "chieu",
  "toi",
  "ngoai",
]

/** Which shift bucket a Vietnam-local hour falls in. */
export function shiftBucketOf(ms: number): ShiftBucketKey {
  const h = vnHour(ms)
  if (h >= 8 && h < 13) return "sang"
  if (h >= 13 && h < 19) return "chieu"
  if (h >= 19 && h < 24) return "toi"
  return "ngoai"
}

/** Which buckets a ShiftKey filter selects. */
export function bucketsForShift(shift: ShiftKey): ShiftBucketKey[] {
  return shift === "all" ? SHIFT_BUCKET_KEYS : [shift]
}

export type ScoreEventLite = {
  atMs: number
  /** customer name */
  label: string
  detail?: string
  /** Pancake customer uuid */
  customerId?: string
  /** fb page id the conversation belongs to */
  pageId?: string
  /** Pancake conversation id (`{pageId}_{psid}`) */
  conversationId?: string
}

/**
 * Direct link to a conversation in the Pancake web inbox.
 *
 * `conversationId` is Pancake's `{pageId}_{psid}` id. The web inbox opens a
 * single conversation via the per-page route with a `c_id` query param.
 */
export function pancakeConvLink(
  pageId: string | undefined | null,
  conversationId: string | undefined | null
): string | undefined {
  if (!pageId || !conversationId) return undefined
  return `https://pancake.vn/${pageId}?c_id=${encodeURIComponent(conversationId)}`
}

/** One (shop × staff × shift) cell for one day. */
export type AgentDayBucket = {
  ordersTotal: number
  ordersClosed: number
  revenue: number
  demoClosed: number
  convHandled: number
  demoConversations: number
  replied: number
  onTime: number
  slow: number
  missed: number
  slowEvents: ScoreEventLite[]
  missedEvents: ScoreEventLite[]
  /** activity signals (staff messages + "seen") in this shift */
  activityHits: number
  /** earliest / latest activity ms in this shift (0 = none) */
  firstActivityMs: number
  lastActivityMs: number
  /** tag rule check (criterion 6) */
  tagChecked: number
  tagCorrect: number
  tagWrong: number
  tagWrongEvents: ScoreEventLite[]
}

export function emptyBucket(): AgentDayBucket {
  return {
    ordersTotal: 0,
    ordersClosed: 0,
    revenue: 0,
    demoClosed: 0,
    convHandled: 0,
    demoConversations: 0,
    replied: 0,
    onTime: 0,
    slow: 0,
    missed: 0,
    slowEvents: [],
    missedEvents: [],
    activityHits: 0,
    firstActivityMs: 0,
    lastActivityMs: 0,
    tagChecked: 0,
    tagCorrect: 0,
    tagWrong: 0,
    tagWrongEvents: [],
  }
}

function mergeFirst(a: number, b: number) {
  if (!a) return b
  if (!b) return a
  return Math.min(a, b)
}

export function addBucket(into: AgentDayBucket, from: AgentDayBucket) {
  into.ordersTotal += from.ordersTotal
  into.ordersClosed += from.ordersClosed
  into.revenue += from.revenue
  into.demoClosed += from.demoClosed
  into.convHandled += from.convHandled
  into.demoConversations += from.demoConversations
  into.replied += from.replied
  into.onTime += from.onTime
  into.slow += from.slow
  into.missed += from.missed
  into.slowEvents.push(...from.slowEvents)
  into.missedEvents.push(...from.missedEvents)
  into.activityHits += from.activityHits
  into.firstActivityMs = mergeFirst(into.firstActivityMs, from.firstActivityMs)
  into.lastActivityMs = Math.max(into.lastActivityMs, from.lastActivityMs)
  into.tagChecked += from.tagChecked
  into.tagCorrect += from.tagCorrect
  into.tagWrong += from.tagWrong
  into.tagWrongEvents.push(...from.tagWrongEvents)
}

/** Register an activity instant into a bucket. */
export function markActivity(bucket: AgentDayBucket, atMs: number) {
  if (!atMs) return
  bucket.activityHits += 1
  bucket.firstActivityMs = mergeFirst(bucket.firstActivityMs, atMs)
  bucket.lastActivityMs = Math.max(bucket.lastActivityMs, atMs)
}

/**
 * Standard tags used by the scoring rules. Match Pancake tag text
 * case-insensitively. (User rules, 04–05/09/2026.)
 *
 * - `tiemNang` / `daChot` / `demo` — criterion 6 (tag đúng & đầy đủ).
 * - `demo` / `thongDiep` / `hen` / `khachRac` — a conversation carrying any of
 *   these does NOT need a timely reply, so it is EXCLUDED from criteria 4 & 5
 *   only (khách nói vu vơ, hẹn lần sau, cảm ơn dịch vụ, broadcast…). It still
 *   counts toward "Tổng hội thoại" and criterion 7.
 */
export const TAG_NAMES = {
  tiemNang: "tiềm năng",
  daChot: "đã chốt",
  demo: "demo",
  thongDiep: "thông điệp",
  hen: "hẹn",
  khachRac: "khách rác",
} as const

/** Tag names whose presence excludes a conversation from criteria 4 & 5. */
export const NO_REPLY_NEEDED_TAGS: string[] = [
  TAG_NAMES.demo,
  TAG_NAMES.thongDiep,
  TAG_NAMES.hen,
  TAG_NAMES.khachRac,
]

/**
 * Per-person demo tags (confirmed against the real Pancake tag catalog,
 * 09/10/2026 — both pages use the same text, different ids). Separate from
 * `TAG_NAMES.demo`, which only means "this conversation got a demo at all",
 * not "assigned to / viewed by this specific person" — that distinction is
 * what the demo funnel dashboard needs (nhắn đến → xem → chốt) and the
 * existing payroll demo-bonus matching (loose `includes("demo")`) does not
 * make. Lowercased to match the `.trim().toLowerCase()` tags are compared
 * with elsewhere.
 */
export const DEMO_VIEWED_TAG_BY_STAFF: Record<string, string> = {
  ha: "hdemo",
  duy: "ddemo",
  thuong: "tdemo",
  quyen: "qdemo",
}
/** The tag staff apply by hand to mark a demo as having closed an order. */
export const DEMO_CLOSED_TAG_BY_STAFF: Record<string, string> = {
  ha: "hà chốt",
  duy: "duy chốt",
  thuong: "thương chốt",
  quyen: "qchốt",
}

export const SHIFT_BUCKET_LABEL: Record<ShiftBucketKey, string> = {
  sang: "Sáng",
  chieu: "Chiều",
  toi: "Tối",
  ngoai: "Ngoài ca",
}

/** shopId -> staffKey -> shiftBucket -> metrics */
export type BucketTree = Record<
  string,
  Record<string, Partial<Record<ShiftBucketKey, AgentDayBucket>>>
>

/**
 * Firestore doc at `pancakeAgentDaily/{date}` (date = `YYYY-MM-DD`, VN).
 *
 * `orderData` is recomputed from scratch on every sync (orders are cheap and
 * their status changes). `inboxData` is ACCUMULATED — each sync only crawls
 * conversations not already in `processedConvIds`, adds them to
 * `convRecords`, and re-scores all of those with their current tags — so
 * re-syncing a busy day never drops what an earlier run captured.
 * Read code merges the two trees per cell.
 */
export type AgentDayDoc = {
  date: string
  syncedAtMs: number
  convsCrawled: number
  partial: boolean
  shops: { id: string; name: string }[]
  orderData: BucketTree
  inboxData: BucketTree
  processedConvIds: string[]
  /**
   * By page: the day's graded conversations as a JSON string (server-only
   * sync state — see `ConvRecord` in `pancake-sync.ts`). Absent before
   * rules version 3.
   */
  convRecords?: Record<string, string>
  warnings: string[]
  /** scoring-rules version the inbox grading was built with (absent = 1) */
  rulesVersion?: number
  /**
   * Raw per-page totals (NOT staff-attributed, unlike `orderData`/`inboxData`
   * — every conversation/order on the page counts, whether or not a tracked
   * staff member ever touched it), bucketed by Vietnam local hour (index
   * 0–23) for the dashboard's time-of-day filter. Absent on days synced
   * before this was added.
   */
  pageHourly?: Record<string, PageHourlyStats>
  /**
   * Demo funnel for this day, by page — "demo" tag (sent) team-wide, plus
   * per-staff "assigned/viewed" and "closed" tag counts (see
   * `DEMO_VIEWED_TAG_BY_STAFF`/`DEMO_CLOSED_TAG_BY_STAFF`). Absent on days
   * synced before this was added.
   */
  demoFunnel?: Record<string, DemoFunnelStats>
  /**
   * Pancake's OWN per-day figures for this day, by page — fetched from
   * `pancake.vn/api/v1/statistics/page` (see `fetchWebPageStatistics`)
   * whenever this date was part of a `syncDays` call's range. Absent for a
   * date never synced since this was added; the dashboard then falls back
   * to `pageHourly` and flags it as an estimate. Once present, never
   * recomputed — it IS Pancake's number for that day, not something to
   * re-derive.
   */
  pancakeStats?: Record<string, PancakeDayStat>
  /**
   * Pancake's OWN per-day demo-tag figures for this day, by page — fetched
   * from `pancake.vn/api/v1/statistics/tags` (see `fetchWebTagStatistics`
   * and `syncPancakeTagStatistics`) whenever this date was part of a
   * `syncDays` call's range. Same shape as `demoFunnel`, but each number is
   * Pancake's own net tag-event count for the day rather than our
   * conversation-crawl count — the two can legitimately differ (see
   * `fetchWebTagStatistics`'s doc comment). Absent for a date never synced
   * since this was added; the dashboard then falls back to `demoFunnel`.
   */
  pancakeDemoStats?: Record<string, DemoFunnelStats>
}

/** Pancake's own per-day figures for one page — see `fetchWebPageStatistics`. */
export type PancakeDayStat = {
  newInboxCount: number
  /** null when Pancake hadn't computed this yet for the date (see `ORDER_COUNT_FLOOR`) */
  orderCount: number | null
}

/** 24-element arrays, index = Vietnam local hour (0–23). */
export type PageHourlyStats = {
  newConversations: number[]
  ordersTotal: number[]
  ordersClosed: number[]
}

export function emptyPageHourlyStats(): PageHourlyStats {
  return {
    newConversations: Array(24).fill(0),
    ordersTotal: Array(24).fill(0),
    ordersClosed: Array(24).fill(0),
  }
}

export type DemoFunnelStats = {
  /** conversations tagged `demo` (team-wide — not yet attributed to anyone) */
  sent: number
  /** staffKey -> { viewed: tagged "assigned to them", closed: tagged "they closed it" } */
  byStaff: Record<string, { viewed: number; closed: number }>
}

export function emptyDemoFunnelStats(): DemoFunnelStats {
  return { sent: 0, byStaff: {} }
}

/** Merge every cell of `orderData` + `inboxData` into one bucket tree. */
export function mergeDayDoc(doc: AgentDayDoc): BucketTree {
  const out: BucketTree = {}
  for (const tree of [doc.orderData, doc.inboxData]) {
    for (const [shopId, byStaff] of Object.entries(tree ?? {})) {
      const outShop = (out[shopId] ??= {})
      for (const [staffKey, byShift] of Object.entries(byStaff)) {
        const outStaff = (outShop[staffKey] ??= {})
        for (const [sb, cell] of Object.entries(byShift) as [
          ShiftBucketKey,
          AgentDayBucket,
        ][]) {
          const target = (outStaff[sb] ??= emptyBucket())
          addBucket(target, { ...emptyBucket(), ...cell })
        }
      }
    }
  }
  return out
}

/** `YYYY-MM-DD` for each Vietnam calendar day overlapping [fromMs, toMs). */
export function vnDatesInRange(fromMs: number, toMs: number): string[] {
  const out: string[] = []
  let cursor = Math.floor((fromMs + VN_OFFSET_MS) / DAY) * DAY - VN_OFFSET_MS
  while (cursor < toMs) {
    const d = new Date(cursor + VN_OFFSET_MS)
    out.push(
      `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(
        d.getUTCDate()
      ).padStart(2, "0")}`
    )
    cursor += DAY
  }
  return out
}

/** Today's Vietnam calendar day, `YYYY-MM-DD`. */
export function vnTodayISO(nowMs: number = Date.now()): string {
  return new Date(nowMs + VN_OFFSET_MS).toISOString().slice(0, 10)
}

/** [fromMs, toMs) for a `YYYY-MM-DD` Vietnam calendar day. */
export function vnDayRange(dateISO: string): { fromMs: number; toMs: number } {
  const [y, m, d] = dateISO.split("-").map(Number)
  const fromMs = Date.UTC(y, m - 1, d) - VN_OFFSET_MS
  return { fromMs, toMs: fromMs + DAY }
}

// ---------------------------------------------- daily log (view 2, sheet style)

/** One row of the "Nhật ký AI rà soát theo ngày" table, for one staff member. */
export type DailyLogRow = {
  date: string
  /** shifts the person had activity in that day, e.g. "Sáng, Chiều" or "—" */
  shift: string
  /** hours from first to last activity that day, or null if no activity */
  hoursWorked: number | null
  totalConversations: number
  replyOnTime: number
  replySlow: number
  missed: number
  tagCorrect: number
  tagWrong: number
  demoCustomers: number
  demoClosed: number
  ordersClosed: number
  note: string
  synced: boolean
  partial: boolean
  /** conversations behind the error counts, for the row drill-down */
  slowEvents: ScoreEventLite[]
  missedEvents: ScoreEventLite[]
  tagWrongEvents: ScoreEventLite[]
}

export type DailyLogTotals = {
  daysWorked: number
  hoursWorked: number
  totalConversations: number
  replyOnTime: number
  replySlow: number
  missed: number
  tagCorrect: number
  tagWrong: number
  demoCustomers: number
  demoClosed: number
  ordersClosed: number
}

export type DailyLogResponse = {
  staffKey: string
  staffName: string
  range: RangeKey
  fromMs: number
  toMs: number
  shift: ShiftKey
  page: PageKey
  pages: { id: string; name: string }[]
  rows: DailyLogRow[]
  totals: DailyLogTotals
  missingDays: string[]
  lastSyncedAtMs: number | null
}

// ---------------------------------------------------------------- date ranges

const VN_OFFSET_MS = 7 * 60 * 60 * 1000
const DAY = 86_400_000

function vnParts(ms: number) {
  const d = new Date(ms + VN_OFFSET_MS)
  return {
    y: d.getUTCFullYear(),
    m: d.getUTCMonth(),
    day: d.getUTCDate(),
    weekday: d.getUTCDay(), // 0 = Sun
    hour: d.getUTCHours(),
  }
}

/** Vietnam-local hour (0–23) of an instant. */
export function vnHour(ms: number): number {
  return vnParts(ms).hour
}

/** epoch ms of Vietnam-local midnight `daysAgo` days back. */
function vnMidnight(daysAgo: number): number {
  const today = Math.floor((Date.now() + VN_OFFSET_MS) / DAY) * DAY - VN_OFFSET_MS
  return today - daysAgo * DAY
}

export function resolveRange(
  key: Exclude<RangeKey, "custom">
): { fromMs: number; toMs: number } {
  const now = Date.now()
  switch (key) {
    case "today":
      return { fromMs: vnMidnight(0), toMs: now }
    case "yesterday":
      return { fromMs: vnMidnight(1), toMs: vnMidnight(0) }
    case "7d":
      return { fromMs: vnMidnight(6), toMs: now }
    case "30d":
      return { fromMs: vnMidnight(29), toMs: now }
    case "60d":
      return { fromMs: vnMidnight(59), toMs: now }
    case "90d":
      return { fromMs: vnMidnight(89), toMs: now }
    case "thisWeek": {
      const wd = (vnParts(now).weekday + 6) % 7 // Mon = 0
      return { fromMs: vnMidnight(wd), toMs: now }
    }
    case "lastWeek": {
      const wd = (vnParts(now).weekday + 6) % 7
      const startThis = vnMidnight(wd)
      return { fromMs: startThis - 7 * DAY, toMs: startThis }
    }
    case "thisMonth":
      return { fromMs: vnMidnight(vnParts(now).day - 1), toMs: now }
    case "lastMonth": {
      const firstThis = vnMidnight(vnParts(now).day - 1)
      const dayInLast = new Date(firstThis + VN_OFFSET_MS - DAY)
      const daysInLast = new Date(
        Date.UTC(dayInLast.getUTCFullYear(), dayInLast.getUTCMonth() + 1, 0)
      ).getUTCDate()
      return { fromMs: firstThis - daysInLast * DAY, toMs: firstThis }
    }
  }
}

/**
 * Resolve a range for a report request. `custom` needs `fromISO`/`toISO`
 * (`YYYY-MM-DD`, Vietnam days, inclusive); anything else ignores them.
 */
export function resolveReportRange(
  key: RangeKey,
  fromISO?: string | null,
  toISO?: string | null
): { fromMs: number; toMs: number } {
  if (key !== "custom") return resolveRange(key)
  if (!fromISO || !toISO) return resolveRange("today")
  const a = vnDayRange(fromISO)
  const b = vnDayRange(toISO)
  return a.fromMs <= b.fromMs
    ? { fromMs: a.fromMs, toMs: b.toMs }
    : { fromMs: b.fromMs, toMs: a.toMs }
}

/** Is this instant inside the selected shift (Vietnam local)? */
export function inShift(ms: number, shift: ShiftKey): boolean {
  if (shift === "all") return true
  const { start, end } = SHIFTS[shift]
  const h = vnHour(ms)
  return h >= start && h < end
}

// ---------------------------------------------------------------- formatting

export function formatVnd(amount: number): string {
  return new Intl.NumberFormat("vi-VN", {
    style: "currency",
    currency: "VND",
    maximumFractionDigits: 0,
  }).format(amount || 0)
}

export function formatDate(ms: number): string {
  if (!ms) return "—"
  return new Intl.DateTimeFormat("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(new Date(ms))
}

export function formatDateTime(ms: number): string {
  if (!ms) return "—"
  return new Intl.DateTimeFormat("vi-VN", {
    hour: "2-digit",
    minute: "2-digit",
    day: "2-digit",
    month: "2-digit",
  }).format(new Date(ms))
}

export function formatPercent(value: number | null): string {
  return value == null ? "—" : `${Math.round(value)}%`
}
