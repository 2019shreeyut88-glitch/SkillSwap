const test = require("node:test");
const assert = require("node:assert/strict");

// Mock localStorage so storage.js + engine.js run cleanly and persist across re-init
const storageMap = new Map();
globalThis.localStorage = {
  getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
  setItem: (k, v) => storageMap.set(k, String(v)),
  removeItem: (k) => storageMap.delete(k),
  clear: () => storageMap.clear()
};

const Engine = require("./engine.js");
const Storage = require("./storage.js");

function assertStrictConservation() {
  const audit = Engine.getSystemConservationAudit();
  assert.equal(audit.isConserved, true, "Total circulating credits must equal authorized supply");
  assert.equal(audit.totalCirculating, audit.authorizedSupply);
  for (const mb of audit.memberBalances) {
    assert.ok(mb.balance >= 0, `Negative member balance for ${mb.id}`);
  }
  assert.ok(audit.escrow >= 0);
  assert.ok(audit.treasury >= 0);
}

// ============================================================================
// PHASE 14A — BOOKING TESTS
// ============================================================================
test("14A: Book 3-credit session with 10 credits -> balance 7, escrow +3, ledger & slot updated", async () => {
  const now = Date.now();
  await Engine.resetDemoData(now);

  assert.equal(Engine.getAccountBalance("alice"), 10);
  const res = Engine.bookSlot(
    { learnerId: "alice", offerId: "OFF-101", slotId: "SL-101-3", idempotencyKey: "k-book-1" },
    now
  );
  assert.equal(res.ok, true);
  assert.equal(res.newBalance, 7);
  assert.equal(Engine.getAccountBalance("alice"), 7);
  assert.equal(Engine.getAccountBalance(Engine.ESCROW_ID), 15); // 12 seeded + 3
  assert.equal(Engine.getAccountBalance("bob"), 10); // Mentor NOT credited yet!
  assertStrictConservation();
});

test("14A: Book 5-credit session with 4 credits -> rejected, no balance/ledger change", async () => {
  const now = Date.now();
  await Engine.resetDemoData(now);

  // Diana has 4 credits; OFF-107 costs 5 credits
  const ledgerBefore = Engine.getState().ledger.length;
  const res = Engine.bookSlot(
    { learnerId: "diana", offerId: "OFF-107", slotId: "SL-107-1" },
    now
  );
  assert.equal(res.ok, false);
  assert.equal(res.code, "INSUFFICIENT_CREDITS");
  assert.equal(Engine.getAccountBalance("diana"), 4);
  assert.equal(Engine.getState().ledger.length, ledgerBefore);
  assertStrictConservation();
});

test("14A: Book own offer -> rejected (SELF_BOOKING)", async () => {
  const now = Date.now();
  await Engine.resetDemoData(now);

  const res = Engine.bookSlot(
    { learnerId: "alice", offerId: "OFF-103", slotId: "SL-103-1" },
    now
  );
  assert.equal(res.ok, false);
  assert.equal(res.code, "SELF_BOOKING");
});

test("14A: Book slot occupied by another learner -> rejected (SLOT_UNAVAILABLE)", async () => {
  const now = Date.now();
  await Engine.resetDemoData(now);

  const res = Engine.bookSlot(
    { learnerId: "alice", offerId: "OFF-101", slotId: "SL-101-1" },
    now
  );
  assert.equal(res.ok, false);
  assert.equal(res.code, "SLOT_UNAVAILABLE");
});

test("14A: Hold 3 active bookings and attempt a 4th -> rejected (MAX_ACTIVE_BOOKINGS)", async () => {
  const now = Date.now();
  await Engine.resetDemoData(now);

  // Charlie has 3 active bookings and 4 credits; tries 1-credit OFF-109
  const res = Engine.bookSlot(
    { learnerId: "charlie", offerId: "OFF-109", slotId: "SL-109-1" },
    now
  );
  assert.equal(res.ok, false);
  assert.equal(res.code, "MAX_ACTIVE_BOOKINGS");
});

test("14A: Overlapping sessions rejected, back-to-back touching sessions allowed", async () => {
  const now = Date.now();
  await Engine.resetDemoData(now);

  // Alice books OFF-104 SL-104-3 (days(3, 2) .. days(3,2)+60m) -> Wait: let's book OFF-114 SL-114-1 (hrs(5)..hrs(6), Bob)
  // Diana already has SL-101-1 (hrs(5)..hrs(6.5)) -> let's test on Alice!
  // Alice books OFF-108 SL-108-1 (days(1,6)..days(1,7.5))? Even cleaner: Alice books OFF-114 SL-114-1 (hrs(5)..hrs(6))
  // and OFF-101 SL-101-3 is days(2,2). Create two offers with touching & overlapping slots!
  const startA = now + 10 * Engine.HOUR_MS;
  const endA = startA + 60 * Engine.MINUTE_MS;
  const startOverlap = startA + 30 * Engine.MINUTE_MS;
  const startBackToBack = endA; // Touches endA exactly!

  const offA = Engine.createOffer(
    {
      mentorId: "bob",
      title: "Touch & Overlap Clinic A",
      description: "Slot A",
      category: "Mathematics",
      creditCost: 1,
      durationMinutes: 60,
      slotRanges: [{ startMs: startA, endMs: endA }]
    },
    now
  );
  const offB = Engine.createOffer(
    {
      mentorId: "diana",
      title: "Touch & Overlap Clinic B",
      description: "Slot Overlap + Slot BackToBack",
      category: "Speaking Skills",
      creditCost: 1,
      durationMinutes: 60,
      slotRanges: [
        { startMs: startOverlap, endMs: startOverlap + 60 * Engine.MINUTE_MS },
        { startMs: startBackToBack, endMs: startBackToBack + 60 * Engine.MINUTE_MS }
      ]
    },
    now
  );

  const b1 = Engine.bookSlot(
    { learnerId: "alice", offerId: offA.offer.id, slotId: offA.slots[0].id },
    now
  );
  assert.equal(b1.ok, true);

  // Overlapping -> rejected
  const bOverlap = Engine.bookSlot(
    { learnerId: "alice", offerId: offB.offer.id, slotId: offB.slots[0].id },
    now
  );
  assert.equal(bOverlap.ok, false);
  assert.equal(bOverlap.code, "TIME_OVERLAP");

  // Back-to-back touching -> allowed!
  const bBack = Engine.bookSlot(
    { learnerId: "alice", offerId: offB.offer.id, slotId: offB.slots[1].id },
    now
  );
  assert.equal(bBack.ok, true);
  assertStrictConservation();
});

test("14A: Fully booked, past slot, and duplicate idempotent click checks", async () => {
  const now = Date.now();
  await Engine.resetDemoData(now);

  // Fully booked OFF-102
  const availFull = Engine.getOfferAvailability("OFF-102", now);
  assert.equal(availFull.state, "Fully Booked");
  const fullBook = Engine.bookSlot(
    { learnerId: "alice", offerId: "OFF-102", slotId: "SL-102-1" },
    now
  );
  assert.equal(fullBook.ok, false);

  // No Upcoming Slots (Past slot) OFF-112
  const availPast = Engine.getOfferAvailability("OFF-112", now);
  assert.equal(availPast.state, "No Upcoming Slots");
  const pastBook = Engine.bookSlot(
    { learnerId: "alice", offerId: "OFF-112", slotId: "SL-112-1" },
    now
  );
  assert.equal(pastBook.ok, false);
  assert.equal(pastBook.code, "PAST_SLOT");

  // Repeated click with same idempotencyKey creates ONLY ONE booking and transaction group
  const first = Engine.bookSlot(
    { learnerId: "alice", offerId: "OFF-110", slotId: "SL-110-1", idempotencyKey: "dbl-click-1" },
    now
  );
  const second = Engine.bookSlot(
    { learnerId: "alice", offerId: "OFF-110", slotId: "SL-110-1", idempotencyKey: "dbl-click-1" },
    now
  );
  assert.equal(first.ok, true);
  assert.equal(second.ok, true);
  assert.equal(second.idempotentReplay, true);
  assert.equal(Engine.getAccountBalance("alice"), 9);
  assertStrictConservation();
});

// ============================================================================
// PHASE 14B — CANCELLATION BOUNDARY & TREASURY TESTS
// ============================================================================
test("14B: Exact 2-hour boundary (5h->100%, 2h->100%, 1h->floor 50% + treasury) and blocked states", async () => {
  const now = Date.now();
  await Engine.resetDemoData(now);

  // Create 3-credit, 5-credit, and 1-credit sessions for testing exact boundary & floor math
  const s5h = now + 5 * Engine.HOUR_MS;
  const s2h = now + 2 * Engine.HOUR_MS; // Exactly 2h -> inclusive full refund!
  const s1h = now + 1 * Engine.HOUR_MS;

  const off3 = Engine.createOffer(
    {
      mentorId: "bob",
      title: "3-Cr Boundary Test",
      description: "Test",
      category: "Mathematics",
      creditCost: 3,
      durationMinutes: 60,
      slotRanges: [
        { startMs: s5h, endMs: s5h + Engine.HOUR_MS },
        { startMs: s2h, endMs: s2h + Engine.HOUR_MS },
        { startMs: s1h, endMs: s1h + Engine.HOUR_MS }
      ]
    },
    now
  );

  const bk5h = Engine.bookSlot({ learnerId: "alice", offerId: off3.offer.id, slotId: off3.slots[0].id }, now);
  const c5h = Engine.cancelBooking({ actorId: "alice", bookingId: bk5h.booking.bookingId }, now);
  assert.equal(c5h.refundAmount, 3);
  assert.equal(c5h.forfeitedAmount, 0);

  const bk2h = Engine.bookSlot({ learnerId: "alice", offerId: off3.offer.id, slotId: off3.slots[1].id }, now);
  const c2h = Engine.cancelBooking({ actorId: "alice", bookingId: bk2h.booking.bookingId }, now);
  assert.equal(c2h.refundAmount, 3);
  assert.equal(c2h.isFullRefund, true);

  const bk1h = Engine.bookSlot({ learnerId: "alice", offerId: off3.offer.id, slotId: off3.slots[2].id }, now);
  const c1h = Engine.cancelBooking({ actorId: "alice", bookingId: bk1h.booking.bookingId }, now);
  assert.equal(c1h.refundAmount, 1); // floor(3 * 0.5) = 1
  assert.equal(c1h.forfeitedAmount, 2); // Remaining 2 moves to Treasury!
  assert.equal(Engine.getAccountBalance(Engine.TREASURY_ID), 2);

  // Double cancel rejected
  const cDouble = Engine.cancelBooking({ actorId: "alice", bookingId: bk1h.booking.bookingId }, now);
  assert.equal(cDouble.ok, false);
  assert.equal(cDouble.code, "INVALID_STATUS");

  // Reopened slot can be booked by another learner (e.g. Bob has 0 active bookings and 10 credits; use Diana-owned offer or let Bob book Diana's reopened slot!)
  const offDiana = Engine.createOffer(
    {
      mentorId: "diana",
      title: "Reopen Test Session",
      description: "Test slot reopening",
      category: "Speaking Skills",
      creditCost: 2,
      durationMinutes: 60,
      slotRanges: [{ startMs: s5h + 2 * Engine.HOUR_MS, endMs: s5h + 3 * Engine.HOUR_MS }]
    },
    now
  );
  const bkReopen1 = Engine.bookSlot({ learnerId: "alice", offerId: offDiana.offer.id, slotId: offDiana.slots[0].id }, now);
  assert.equal(bkReopen1.ok, true);
  Engine.cancelBooking({ actorId: "alice", bookingId: bkReopen1.booking.bookingId }, now);
  const rebook = Engine.bookSlot({ learnerId: "bob", offerId: offDiana.offer.id, slotId: offDiana.slots[0].id }, now);
  assert.equal(rebook.ok, true);

  // 5-credit session 1h before start -> floor(5 * 0.5) = 2 refund, 3 treasury
  const off5 = Engine.createOffer(
    {
      mentorId: "diana",
      title: "5-Cr Late Test",
      description: "Test",
      category: "Speaking Skills",
      creditCost: 5,
      durationMinutes: 60,
      slotRanges: [{ startMs: s1h + 30 * Engine.MINUTE_MS, endMs: s1h + 90 * Engine.MINUTE_MS }]
    },
    now
  );
  const bk5 = Engine.bookSlot({ learnerId: "alice", offerId: off5.offer.id, slotId: off5.slots[0].id }, now);
  const c5 = Engine.cancelBooking({ actorId: "alice", bookingId: bk5.booking.bookingId }, now);
  assert.equal(c5.refundAmount, 2);
  assert.equal(c5.forfeitedAmount, 3);

  // 1-credit session 1h before start -> floor(1 * 0.5) = 0 refund, 1 treasury
  const off1 = Engine.createOffer(
    {
      mentorId: "diana",
      title: "1-Cr Late Test",
      description: "Test",
      category: "Art & Craft",
      creditCost: 1,
      durationMinutes: 30,
      slotRanges: [{ startMs: s1h + 40 * Engine.MINUTE_MS, endMs: s1h + 70 * Engine.MINUTE_MS }]
    },
    now
  );
  const bk1 = Engine.bookSlot({ learnerId: "alice", offerId: off1.offer.id, slotId: off1.slots[0].id }, now);
  const c1 = Engine.cancelBooking({ actorId: "alice", bookingId: bk1.booking.bookingId }, now);
  assert.equal(c1.refundAmount, 0);
  assert.equal(c1.forfeitedAmount, 1);

  // Cancel after session start time -> rejected
  const cAfterStart = Engine.cancelBooking({ actorId: "charlie", bookingId: "BK-2026-B104" }, now);
  assert.equal(cAfterStart.ok, false);
  assert.equal(cAfterStart.code, "ALREADY_STARTED");

  // Cancel Completed session -> rejected
  const cComp = Engine.cancelBooking({ actorId: "alice", bookingId: "BK-2026-H001" }, now);
  assert.equal(cComp.ok, false);
  assert.equal(cComp.code, "INVALID_STATUS");

  assertStrictConservation();
});

// ============================================================================
// PHASE 14C & 14D — MENTOR COMPLETION, EDIT SNAPSHOTS & RATINGS
// ============================================================================
test("14C & 14D: Offer validation, snapshot preservation, completion guards, and rating recalculation", async () => {
  const now = Date.now();
  await Engine.resetDemoData(now);

  // Reject missing slot & invalid cost
  assert.equal(
    Engine.createOffer({
      mentorId: "alice",
      title: "No Slots",
      description: "Desc",
      category: "Python",
      creditCost: 2,
      durationMinutes: 60,
      slotRanges: []
    }, now).ok,
    false
  );
  assert.equal(
    Engine.createOffer({
      mentorId: "alice",
      title: "Bad Cost",
      description: "Desc",
      category: "Python",
      creditCost: 0,
      durationMinutes: 60,
      slotRanges: [{ startMs: now + Engine.HOUR_MS, endMs: now + 2 * Engine.HOUR_MS }]
    }, now).ok,
    false
  );

  // Complete before start time -> rejected
  const early = Engine.completeBooking({ mentorId: "bob", bookingId: "BK-2026-B101" }, now);
  assert.equal(early.ok, false);
  assert.equal(early.code, "NOT_STARTED");

  // Edit offer preserves existing booking snapshot cost
  const editRes = Engine.updateOffer(
    {
      mentorId: "bob",
      offerId: "OFF-104",
      title: "Python Scientific Computing v2",
      description: "Updated syllabus",
      category: "Python",
      creditCost: 5,
      durationMinutes: 60
    },
    now
  );
  assert.equal(editRes.ok, true);
  const existingBooking = Engine.getState().bookings.find((b) => b.bookingId === "BK-2026-B104");
  assert.equal(existingBooking.creditCost, 2); // Preserved original 2-credit snapshot!

  // Complete started session BK-2026-B104 -> Bob earns original 2 credits
  const comp = Engine.completeBooking({ mentorId: "bob", bookingId: "BK-2026-B104" }, now);
  assert.equal(comp.ok, true);
  assert.equal(comp.earnedCredits, 2);
  assert.equal(Engine.getAccountBalance("bob"), 12);

  // Repeat completion -> rejected, no extra credits
  const compDup = Engine.completeBooking({ mentorId: "bob", bookingId: "BK-2026-B104" }, now);
  assert.equal(compDup.ok, false);
  assert.equal(Engine.getAccountBalance("bob"), 12);

  // Cancel BK-2026-B101 then confirm completing Cancelled session fails
  Engine.cancelBooking({ actorId: "charlie", bookingId: "BK-2026-B101" }, now);
  const compCancelled = Engine.completeBooking(
    { mentorId: "bob", bookingId: "BK-2026-B101" },
    now + 10 * Engine.HOUR_MS
  );
  assert.equal(compCancelled.ok, false);
  assert.equal(compCancelled.code, "CANCELLED_SESSION");

  // Ratings validation
  assert.equal(
    Engine.rateBooking({ learnerId: "diana", bookingId: "BK-2026-B102", rating: 5 }, now).ok,
    false
  ); // Booked cannot be rated
  assert.equal(
    Engine.rateBooking({ learnerId: "charlie", bookingId: "BK-2026-B101", rating: 5 }, now).ok,
    false
  ); // Cancelled cannot be rated
  assert.equal(
    Engine.rateBooking({ learnerId: "alice", bookingId: "BK-2026-H001", rating: 6 }, now).ok,
    false
  ); // Outside 1-5 rejected

  // Valid rating updates Diana's average
  const rateOk = Engine.rateBooking(
    { learnerId: "alice", bookingId: "BK-2026-H001", rating: 4, review: "Great session" },
    now
  );
  assert.equal(rateOk.ok, true);
  assert.equal(rateOk.mentorStats.average, 4);

  // Second rating for same booking rejected
  const rateDup = Engine.rateBooking(
    { learnerId: "alice", bookingId: "BK-2026-H001", rating: 5 },
    now
  );
  assert.equal(rateDup.ok, false);
  assert.equal(rateDup.code, "DUPLICATE_RATING");
  assertStrictConservation();
});

// ============================================================================
// PHASE 14E & 14F — PERSISTENCE, MARKETPLACE & ALL 5 ENHANCEMENTS
// ============================================================================
test("14E & 14F: Persistence across re-init, combined filters/sort, recommendations, calendar, CSV, leaderboard", async () => {
  const now = Date.now();
  await Engine.resetDemoData(now);

  Engine.setTheme("dark");
  const bk = Engine.bookSlot(
    { learnerId: "alice", offerId: "OFF-101", slotId: "SL-101-3" },
    now
  );
  assert.equal(bk.ok, true);

  // Re-hydrate from persisted storage mirror
  await Engine.init(now);
  assert.equal(Engine.getTheme(), "dark");
  assert.equal(Engine.getAccountBalance("alice"), 7);
  assert.ok(Engine.getState().bookings.some((b) => b.bookingId === bk.booking.bookingId));

  // Combined search + category + creditRange + level + sort
  const results = Engine.queryMarketplace(
    { search: "  python ", category: "Python", creditRange: "1-2", level: "Intermediate", sort: "cost-asc" },
    now
  );
  assert.equal(results.length, 1);
  assert.equal(results[0].id, "OFF-103");

  // Recommendations reflect Alice's booking history (Art & Craft + Mathematics)
  const rec = Engine.getRecommendationsForMember("alice", now);
  assert.equal(rec.mode, "personalized");
  assert.ok(rec.offers.length > 0);

  // Calendar excludes Cancelled sessions
  Engine.cancelBooking({ actorId: "alice", bookingId: bk.booking.bookingId }, now);
  const cal = Engine.getCalendarSessionsForMember("alice");
  assert.equal(cal.some((c) => c.bookingId === bk.booking.bookingId), false);

  // CSV Export contains valid header & escaped rows
  const csv = Engine.exportMemberLedgerCSV("alice");
  assert.match(csv, /^Transaction ID,Transaction Group ID,Date and Time,Transaction Type,Description,Credit Amount,Booking ID/);
  assert.match(csv, /Initial Grant/);
  assert.match(csv, /Refund/);

  // Leaderboard ranks by completed sessions descending
  const board = Engine.getMentorLeaderboard();
  assert.ok(board.length === 4);
  assert.ok(board[0].completedCount >= board[1].completedCount);

  // Reset restores clean 10-credit Alice & clears dark/bookings cleanly
  await Engine.resetDemoData(now);
  assert.equal(Engine.getAccountBalance("alice"), 10);
  assertStrictConservation();
});
