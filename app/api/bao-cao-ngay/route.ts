import { createHash, timingSafeEqual } from "node:crypto"

import { NextResponse } from "next/server"

import { adminDb } from "@/lib/firebase-admin"
import { pancakePages } from "@/lib/pancake"
import { storedDemoTally } from "@/lib/pancake-demo-tally"
import { STAFF } from "@/features/pancake/staff"
import type { AgentDayDoc } from "@/features/pancake/types"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 30

/**
 * Daily sales summary for an AI assistant that writes the 6am report:
 * `GET /api/bao-cao-ngay?key=…&date=YYYY-MM-DD` (date defaults to yesterday,
 * Vietnam time). Aggregates only, no customer data.
 *
 * Reads the same synced `pancakeAgentDaily/{date}` docs as /thong-ke-trang,
 * summed the same way:
 *  - mess / don_chot = the "Hội thoại & đơn chốt" tab for one full day
 *    (`/api/pancake/dashboard`): Pancake's own `newInboxCount` / `orderCount`
 *    per page (`pancakeStats`), falling back to our crawl (`pageHourly`).
 *  - demo_da_xem / demo_da_chot = the "Demo" tab (`/api/pancake/demo-dashboard`):
 *    each person's own "{X}Demo" / "{X} Chốt" tag counts (`pancakeDemoStats`,
 *    falling back to `demoFunnel`). Net counts, so a day can be negative.
 */

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/
/** Staff keys in the order the report lists them. */
const MEMBER_ORDER = ["ha", "quyen", "thuong", "duy"]
const VN_OFFSET_MS = 7 * 3_600_000

type DayTotals = {
  mess: number
  don_chot: number
  ti_le_chot: number
  demo_da_xem: number
  demo_da_chot: number
  ti_le_chot_demo: number
}

type Member = {
  ten: string
  demo_da_xem: number
  demo_da_chot: number
  ti_le_chot_demo: number
}

function keyMatches(given: string, expected: string): boolean {
  const a = createHash("sha256").update(given).digest()
  const b = createHash("sha256").update(expected).digest()
  return timingSafeEqual(a, b)
}

/** `YYYY-MM-DD` moved by `days`; also normalises, so an impossible date changes. */
function shiftDay(iso: string, days: number): string {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86_400_000)
    .toISOString()
    .slice(0, 10)
}

/** A 0–1 ratio to 4 decimals; 0 when there is nothing to divide by. */
function ratio(numerator: number, denominator: number): number {
  return denominator > 0
    ? Math.round((numerator / denominator) * 10_000) / 10_000
    : 0
}

const sum = (values: number[] | undefined) =>
  (values ?? []).reduce((total, v) => total + v, 0)

/** ISO time in Vietnam's offset, e.g. 2026-11-08T05:30:12+07:00. */
function vnIso(ms: number): string {
  return `${new Date(ms + VN_OFFSET_MS).toISOString().slice(0, 19)}+07:00`
}

function summarize(doc: AgentDayDoc): { tong: DayTotals; members: Member[] } {
  let mess = 0
  let donChot = 0
  for (const { fbPageId } of pancakePages()) {
    const stat = doc.pancakeStats?.[fbPageId]
    const hourly = doc.pageHourly?.[fbPageId]
    mess += stat ? stat.newInboxCount : sum(hourly?.newConversations)
    donChot +=
      stat?.orderCount != null ? stat.orderCount : sum(hourly?.ordersClosed)
  }

  const members = MEMBER_ORDER.map((key) => {
    const member = STAFF.find((s) => s.key === key)!
    const demo = storedDemoTally(doc, key, null)
    return {
      ten: member.name,
      demo_da_xem: demo.viewed,
      demo_da_chot: demo.closed,
      ti_le_chot_demo: ratio(demo.closed, demo.viewed),
    }
  })
  const demoXem = members.reduce((n, m) => n + m.demo_da_xem, 0)
  const demoChot = members.reduce((n, m) => n + m.demo_da_chot, 0)

  return {
    tong: {
      mess,
      don_chot: donChot,
      ti_le_chot: ratio(donChot, mess),
      demo_da_xem: demoXem,
      demo_da_chot: demoChot,
      ti_le_chot_demo: ratio(demoChot, demoXem),
    },
    members,
  }
}

export async function GET(request: Request) {
  const expected = process.env.REPORT_API_KEY ?? ""
  if (!expected) {
    return NextResponse.json(
      { error: "Máy chủ chưa cấu hình REPORT_API_KEY" },
      { status: 500 }
    )
  }
  const url = new URL(request.url)
  const given = url.searchParams.get("key") ?? ""
  if (!given || !keyMatches(given, expected)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 })
  }

  const today = new Date(Date.now() + VN_OFFSET_MS).toISOString().slice(0, 10)
  const rawDate = url.searchParams.get("date")
  const date = rawDate ?? shiftDay(today, -1)
  if (!ISO_DATE.test(date) || shiftDay(date, 0) !== date) {
    return NextResponse.json(
      { error: "Tham số date phải có dạng YYYY-MM-DD" },
      { status: 400 }
    )
  }
  if (date > today) {
    return NextResponse.json(
      { error: `Ngày ${date} chưa tới` },
      { status: 400 }
    )
  }
  const previous = shiftDay(date, -1)

  try {
    const collection = adminDb().collection("pancakeAgentDaily")
    const [snap, prevSnap] = await adminDb().getAll(
      collection.doc(date),
      collection.doc(previous)
    )
    const missing = [snap, prevSnap].filter((s) => !s.exists).map((s) => s.id)
    if (missing.length) {
      return NextResponse.json(
        { error: `Chưa có dữ liệu đồng bộ cho ngày ${missing.join(", ")}` },
        { status: 500 }
      )
    }
    const doc = snap.data() as AgentDayDoc
    const day = summarize(doc)
    const prev = summarize(prevSnap.data() as AgentDayDoc)

    return NextResponse.json(
      {
        date,
        tong: day.tong,
        theo_thanh_vien: day.members,
        hom_truoc: prev.tong,
        cap_nhat_luc: vnIso(doc.syncedAtMs || Date.now()),
      },
      { headers: { "Cache-Control": "no-store" } }
    )
  } catch (error) {
    return NextResponse.json(
      { error: `Không đọc được dữ liệu: ${(error as Error).message}` },
      { status: 500 }
    )
  }
}
