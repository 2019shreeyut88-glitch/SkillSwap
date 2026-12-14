/* ==========================================================================
   SkillSwap — Double-Entry Credit Engine, Escrow/Treasury & Booking Core
   ========================================================================== */

((root, factory) => {
  const storage =
    typeof module === "object" && module.exports
      ? require("./storage.js")
      : root.SkillSwapStorage;
  const api = factory(storage);
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  } else {
    root.SkillSwapEngine = api;
  }
})(typeof window !== "undefined" ? window : globalThis, (Storage) => {
  const INITIAL_MEMBER_CREDITS = 10;
  const ESCROW_ID = "SYS-ESCROW";
  const TREASURY_ID = "SYS-TREASURY";
  const MINUTE_MS = 60 * 1000;
  const HOUR_MS = 60 * MINUTE_MS;
  const TWO_HOURS_MS = 2 * HOUR_MS;
  const DAY_MS = 24 * HOUR_MS;
  const MAX_ACTIVE_BOOKINGS = 3;

  const CATEGORY_THEMES = {
    "Mathematics": {
      cssClass: "cat-mathematics",
      swatch: "#162A45",
      motifSvg: `
        <svg class="skill-card-motif" viewBox="0 0 360 260" fill="none" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="xMaxYMid slice">
          <g stroke="#C9A227" stroke-opacity="0.16" stroke-width="1">
            <path d="M220 20V240M260 20V240M300 20V240M340 20V240"/>
            <path d="M190 50H350M190 90H350M190 130H350M190 170H350M190 210H350"/>
          </g>
          <polygon points="295,44 338,69 338,119 295,144 252,119 252,69" stroke="#C9A227" stroke-opacity="0.22" stroke-width="1"/>
          <circle cx="295" cy="94" r="54" stroke="#C9A227" stroke-opacity="0.24" stroke-width="1.2" stroke-dasharray="4 4"/>
          <path d="M235 160C258 75 302 75 338 155" stroke="#C9A227" stroke-opacity="0.32" stroke-width="1.4"/>
        </svg>`
    },
    "Python": {
      cssClass: "cat-python",
      swatch: "#264B3B",
      motifSvg: `
        <svg class="skill-card-motif" viewBox="0 0 360 260" fill="none" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="xMaxYMid slice">
          <g stroke="#264B3B" stroke-opacity="0.16" stroke-width="1.2" stroke-linecap="round">
            <path d="M248 44H328M264 62H334M264 80H312M248 98H322M264 116H332"/>
            <path d="M234 40C226 40 226 48 226 56V72C226 78 221 82 216 82C221 82 226 86 226 92V108C226 116 226 124 234 124"/>
            <polygon points="295,146 328,165 328,203 295,222 262,203 262,165" stroke-dasharray="3 4"/>
          </g>
        </svg>`
    },
    "Java": {
      cssClass: "cat-java",
      swatch: "#2D313A",
      motifSvg: `
        <svg class="skill-card-motif" viewBox="0 0 360 260" fill="none" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="xMaxYMid slice">
          <g stroke="#C9A227" stroke-opacity="0.18" stroke-width="1">
            <rect x="228" y="34" width="108" height="68" rx="4"/>
            <path d="M228 54H336M228 76H336"/>
            <rect x="252" y="128" width="84" height="58" rx="4"/>
            <path d="M252 148H336"/>
            <path d="M282 102V128" stroke-dasharray="3 3"/>
          </g>
        </svg>`
    },
    "Speaking Skills": {
      cssClass: "cat-speaking",
      swatch: "#A55942",
      motifSvg: `
        <svg class="skill-card-motif" viewBox="0 0 360 260" fill="none" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="xMaxYMid slice">
          <g stroke="#A55942" stroke-opacity="0.2" stroke-width="1.35" stroke-linecap="round">
            <path d="M200 120C224 78 250 162 274 120C298 78 324 162 348 120"/>
            <path d="M200 138C224 108 250 168 274 138C298 108 324 168 348 138" stroke-opacity="0.13"/>
            <path d="M200 102C224 132 250 72 274 102C298 132 324 72 348 102" stroke-opacity="0.13"/>
          </g>
        </svg>`
    },
    "Musical Instruments": {
      cssClass: "cat-music",
      swatch: "#541E2B",
      motifSvg: `
        <svg class="skill-card-motif" viewBox="0 0 360 260" fill="none" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="xMaxYMid slice">
          <g stroke="#C9A227" stroke-opacity="0.2" stroke-width="1">
            <path d="M185 68H352M185 80H352M185 92H352M185 104H352M185 116H352"/>
            <path d="M294 52C282 70 282 114 298 124C308 130 314 116 306 106C298 96 280 106 286 122C292 138 298 148 292 162" stroke-width="1.4" stroke-opacity="0.32"/>
            <circle cx="250" cy="104" r="5" fill="#C9A227" fill-opacity="0.22"/>
            <path d="M255 104V64"/>
          </g>
        </svg>`
    },
    "Art & Craft": {
      cssClass: "cat-art",
      swatch: "#785E47",
      motifSvg: `
        <svg class="skill-card-motif" viewBox="0 0 360 260" fill="none" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="xMaxYMid slice">
          <ellipse cx="305" cy="96" rx="54" ry="38" fill="#785E47" fill-opacity="0.08"/>
          <ellipse cx="268" cy="142" rx="44" ry="26" fill="#C9A227" fill-opacity="0.08"/>
          <path d="M224 148C258 118 286 78 334 62" stroke="#785E47" stroke-opacity="0.24" stroke-width="2" stroke-linecap="round"/>
          <path d="M242 168C272 146 304 128 338 124" stroke="#785E47" stroke-opacity="0.16" stroke-width="1.4" stroke-linecap="round" stroke-dasharray="6 4"/>
        </svg>`
    }
  };

  // --- Utilities ---
  function clone(val) {
    return JSON.parse(JSON.stringify(val));
  }

  function snapMinute(ms) {
    return Math.floor(ms / MINUTE_MS) * MINUTE_MS;
  }

  function makeIds(state, prefix) {
    const num = state.nextSeq++;
    return `${prefix}-${num}`;
  }

  function generateUniqueBookingId(existingBookings) {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    const used = new Set(existingBookings.map((b) => b.bookingId));
    for (let attempt = 0; attempt < 60; attempt++) {
      let code = "";
      for (let i = 0; i < 4; i++) {
        code += chars[Math.floor(Math.random() * chars.length)];
      }
      const id = `BK-2026-${code}`;
      if (!used.has(id)) return id;
    }
    return `BK-2026-${Date.now().toString(36).toUpperCase().slice(-4)}`;
  }

  // --- Seed Factory (Exact 40-Credit Conservation) ---
  function createSeedState(nowMs = Date.now()) {
    const base = snapMinute(nowMs);
    const mins = (m) => base + m * MINUTE_MS;
    const hrs = (h) => base + h * HOUR_MS;
    const days = (d, h = 0) => base + d * DAY_MS + h * HOUR_MS;

    const members = [
      {
        id: "alice",
        displayName: "Alice Chen (Learner & Mentor)",
        firstName: "Alice",
        fullName: "Alice Chen",
        role: "Learner & Mentor",
        department: "B.Tech Computer Science",
        bio: "Algorithms TA and distributed systems enthusiast.",
        rollNumber: "",
        capabilities: ["learn", "teach"]
      },
      {
        id: "bob",
        displayName: "Bob Patel (Mentor)",
        firstName: "Bob",
        fullName: "Bob Patel",
        role: "Mentor",
        department: "M.Sc Applied Mathematics & Robotics",
        bio: "Graduate researcher in control systems, linear algebra, and Rust/Python.",
        rollNumber: "22MA041",
        capabilities: ["learn", "teach"]
      },
      {
        id: "charlie",
        displayName: "Charlie Brooks (Learner)",
        firstName: "Charlie",
        fullName: "Charlie Brooks",
        role: "Learner",
        department: "B.Tech Mechanical Engineering",
        bio: "Building full-stack tools and preparing for robotics internships.",
        rollNumber: "23ME089",
        capabilities: ["learn", "teach"]
      },
      {
        id: "diana",
        displayName: "Diana Reyes (Mentor & Learner)",
        firstName: "Diana",
        fullName: "Diana Reyes",
        role: "Mentor & Learner",
        department: "B.Des Interaction & Systems",
        bio: "Design systems lead and technical portfolio advisor.",
        rollNumber: "22AR017",
        capabilities: ["learn", "teach"]
      }
    ];

    const systemAccounts = [
      { id: ESCROW_ID, name: "SkillSwap Escrow Vault" },
      { id: TREASURY_ID, name: "SkillSwap System Treasury" }
    ];

    // 14 diverse offers across the 6 requested classic categories (covering 1-5 credits, levels, Fully Booked, No Upcoming Slots)
    const offers = [
      {
        id: "OFF-101",
        mentorId: "bob",
        mentorName: "Bob Patel",
        mentorDept: "Applied Mathematics",
        title: "Linear Algebra Proofs & Eigenbases",
        description: "Rigorous proof strategies for diagonalization, spectral theorems, and orthogonality.",
        keywords: ["algebra", "eigenvalues", "proofs", "matrices"],
        category: "Mathematics",
        level: "Intermediate",
        creditCost: 3,
        durationMinutes: 60,
        published: true,
        createdAtMs: days(-7)
      },
      {
        id: "OFF-102",
        mentorId: "bob",
        mentorName: "Bob Patel",
        mentorDept: "Applied Mathematics",
        title: "Real Analysis & Epsilon-Delta Mastery",
        description: "Uniform convergence, metric spaces, and structured proof writing.",
        keywords: ["mathematics", "analysis", "proofs", "calculus"],
        category: "Mathematics",
        level: "Advanced",
        creditCost: 2,
        durationMinutes: 60,
        published: true,
        createdAtMs: days(-6)
      },
      {
        id: "OFF-103",
        mentorId: "alice",
        mentorName: "Alice Chen",
        mentorDept: "Computer Science",
        title: "Pythonic Data Structures & Dynamic Programming",
        description: "State transitions, memoization vs tabulation, and graph shortest-path clinics.",
        keywords: ["python", "programming", "algorithms", "dp"],
        category: "Python",
        level: "Intermediate",
        creditCost: 2,
        durationMinutes: 60,
        published: true,
        createdAtMs: days(-6)
      },
      {
        id: "OFF-104",
        mentorId: "bob",
        mentorName: "Bob Patel",
        mentorDept: "Applied Mathematics",
        title: "Python Scientific Computing & Pandas",
        description: "Vectorized linear solvers, DataFrame aggregation, and profiling numerical code.",
        keywords: ["python", "programming", "numpy", "pandas", "data"],
        category: "Python",
        level: "Beginner",
        creditCost: 2,
        durationMinutes: 60,
        published: true,
        createdAtMs: days(-5)
      },
      {
        id: "OFF-105",
        mentorId: "alice",
        mentorName: "Alice Chen",
        mentorDept: "Computer Science",
        title: "Java Object-Oriented Design Patterns",
        description: "Strategy, Builder, Factory, and clean immutable domain modeling in modern Java.",
        keywords: ["java", "oop", "patterns", "architecture"],
        category: "Java",
        level: "Intermediate",
        creditCost: 2,
        durationMinutes: 60,
        published: true,
        createdAtMs: days(-5)
      },
      {
        id: "OFF-106",
        mentorId: "diana",
        mentorName: "Diana Reyes",
        mentorDept: "Fine Arts & Design",
        title: "Botanical Watercolor & Pen Ink Wash",
        description: "Wet-on-wet glazing, pigment mixing, and fine archival nib linework.",
        keywords: ["art", "craft", "watercolor", "sketching", "ink"],
        category: "Art & Craft",
        level: "Beginner",
        creditCost: 2,
        durationMinutes: 60,
        published: true,
        createdAtMs: days(-4)
      },
      {
        id: "OFF-107",
        mentorId: "bob",
        mentorName: "Bob Patel",
        mentorDept: "Computing Society",
        title: "Java Concurrency & Virtual Threads",
        description: "Thread-safe structures, CompletableFuture pipelines, and lock-free design.",
        keywords: ["java", "concurrency", "threads", "streams"],
        category: "Java",
        level: "Advanced",
        creditCost: 5,
        durationMinutes: 60,
        published: true,
        createdAtMs: days(-4)
      },
      {
        id: "OFF-108",
        mentorId: "diana",
        mentorName: "Diana Reyes",
        mentorDept: "Liberal Arts & Rhetoric",
        title: "Executive Rhetoric & Parliamentary Debate",
        description: "Argument framing, rebuttal cadence, and composure under questioning.",
        keywords: ["speaking", "debate", "rhetoric", "communication"],
        category: "Speaking Skills",
        level: "Intermediate",
        creditCost: 3,
        durationMinutes: 60,
        published: true,
        createdAtMs: days(-3)
      },
      {
        id: "OFF-109",
        mentorId: "alice",
        mentorName: "Alice Chen",
        mentorDept: "Computer Science",
        title: "Discrete Mathematics & Graph Theory",
        description: "Induction, recurrence relations, and planar graph invariants.",
        keywords: ["mathematics", "graphs", "discrete", "induction"],
        category: "Mathematics",
        level: "Beginner",
        creditCost: 1,
        durationMinutes: 30,
        published: true,
        createdAtMs: days(-3)
      },
      {
        id: "OFF-110",
        mentorId: "diana",
        mentorName: "Diana Reyes",
        mentorDept: "Fine Arts & Design",
        title: "Architectural Charcoal & Perspective Study",
        description: "Two-point perspective, chiaroscuro shading, and tonal value scales.",
        keywords: ["art", "craft", "charcoal", "drawing", "perspective"],
        category: "Art & Craft",
        level: "Intermediate",
        creditCost: 1,
        durationMinutes: 30,
        published: true,
        createdAtMs: days(-2)
      },
      {
        id: "OFF-111",
        mentorId: "bob",
        mentorName: "Bob Patel",
        mentorDept: "Conservatory Circle",
        title: "Piano Harmony & Sight-Reading Etudes",
        description: "Four-part voice leading, Chopin preludes, and rhythmic sight-reading.",
        keywords: ["music", "piano", "harmony", "instruments"],
        category: "Musical Instruments",
        level: "Advanced",
        creditCost: 5,
        durationMinutes: 60,
        published: true,
        createdAtMs: days(-2)
      },
      {
        id: "OFF-112",
        mentorId: "diana",
        mentorName: "Diana Reyes",
        mentorDept: "Liberal Arts & Rhetoric",
        title: "Academic Seminar & Viva Voce Presence",
        description: "Vocal projection, pacing research talks, and concise Q&A delivery.",
        keywords: ["speaking", "seminar", "viva", "presentation"],
        category: "Speaking Skills",
        level: "Beginner",
        creditCost: 1,
        durationMinutes: 30,
        published: true,
        createdAtMs: days(-5)
      },
      {
        id: "OFF-113",
        mentorId: "alice",
        mentorName: "Alice Chen",
        mentorDept: "Computer Science",
        title: "Python AsyncIO & Web Scraping Pipelines",
        description: "Event loops, structured concurrency, and resilient rate-limited parsers.",
        keywords: ["python", "asyncio", "programming", "automation"],
        category: "Python",
        level: "Advanced",
        creditCost: 3,
        durationMinutes: 60,
        published: true,
        createdAtMs: days(-1)
      },
      {
        id: "OFF-114",
        mentorId: "bob",
        mentorName: "Bob Patel",
        mentorDept: "Conservatory Circle",
        title: "Classical Acoustic Guitar Fingerpicking",
        description: "Right-hand arpeggio balance, chord voicing, and etudes in C and A minor.",
        keywords: ["music", "guitar", "instruments", "acoustic"],
        category: "Musical Instruments",
        level: "Beginner",
        creditCost: 2,
        durationMinutes: 60,
        published: true,
        createdAtMs: days(-1)
      }
    ];

    const durMap = Object.fromEntries(offers.map((o) => [o.id, o.durationMinutes]));
    const slotWithDur = (id, offerId, startMs) => ({
      id,
      offerId,
      startMs,
      endMs: startMs + durMap[offerId] * MINUTE_MS
    });

    const slots = [
      // OFF-101 (Bob, 3cr, 60m): has Diana's +5h (BK-2026-B102), +1h (BK-2026-B103), + open slots
      slotWithDur("SL-101-1", "OFF-101", hrs(5)),
      slotWithDur("SL-101-2", "OFF-101", hrs(1)),
      slotWithDur("SL-101-3", "OFF-101", days(2, 2)),
      slotWithDur("SL-101-4", "OFF-101", days(4, 1)),

      // OFF-102 (Bob, Mathematics, 2cr, 60m): ALL future slots occupied -> Fully Booked!
      slotWithDur("SL-102-1", "OFF-102", days(1, 3)),

      // OFF-103 (Alice, Python, 2cr, 60m): open future slots + back-to-back compatible slots
      slotWithDur("SL-103-1", "OFF-103", hrs(3)),
      slotWithDur("SL-103-2", "OFF-103", hrs(4)),
      slotWithDur("SL-103-3", "OFF-103", days(2, 4)),

      // OFF-104 (Bob, Python, 2cr, 60m): Charlie's past-started session (-45m) + Charlie's +6h + open
      slotWithDur("SL-104-1", "OFF-104", mins(-45)),
      slotWithDur("SL-104-2", "OFF-104", hrs(6)),
      slotWithDur("SL-104-3", "OFF-104", days(3, 2)),

      // OFF-105 (Alice, Java, 2cr, 60m)
      slotWithDur("SL-105-1", "OFF-105", days(1, 1)),
      slotWithDur("SL-105-2", "OFF-105", days(3, 5)),

      // OFF-106 (Diana, Art & Craft, 2cr, 60m)
      slotWithDur("SL-106-1", "OFF-106", days(1, 4)),
      slotWithDur("SL-106-2", "OFF-106", days(4, 2)),

      // OFF-107 (Bob, Java, 5cr, 60m): tests 5-credit Insufficient Credits!
      slotWithDur("SL-107-1", "OFF-107", days(2, 0)),
      slotWithDur("SL-107-2", "OFF-107", days(5, 2)),

      // OFF-108 (Diana, Speaking Skills, 3cr, 60m)
      slotWithDur("SL-108-1", "OFF-108", days(1, 6)),
      slotWithDur("SL-108-2", "OFF-108", days(5, 0)),

      // OFF-109 (Alice, Mathematics, 1cr, 30m)
      slotWithDur("SL-109-1", "OFF-109", hrs(2)),
      slotWithDur("SL-109-2", "OFF-109", days(2, 6)),

      // OFF-110 (Diana, Art & Craft, 1cr, 30m)
      slotWithDur("SL-110-1", "OFF-110", days(1, 0)),
      slotWithDur("SL-110-2", "OFF-110", days(6, 1)),

      // OFF-111 (Bob, Musical Instruments, 5cr, 60m)
      slotWithDur("SL-111-1", "OFF-111", days(3, 0)),
      slotWithDur("SL-111-2", "OFF-111", days(6, 3)),

      // OFF-112 (Diana, Speaking Skills, 1cr, 30m): ONLY past slots -> No Upcoming Slots!
      slotWithDur("SL-112-1", "OFF-112", days(-1)),

      // OFF-113 (Alice, Python, 3cr, 60m)
      slotWithDur("SL-113-1", "OFF-113", days(2, 1)),
      slotWithDur("SL-113-2", "OFF-113", days(5, 4)),

      // OFF-114 (Bob, Musical Instruments, 2cr, 60m)
      slotWithDur("SL-114-1", "OFF-114", hrs(5)),
      slotWithDur("SL-114-2", "OFF-114", days(3, 3))
    ];

    // Seeded historical Completed + active Booked sessions
    const bookings = [
      // Completed historical sessions (Alice->Diana, Bob->Alice, Diana->Bob)
      {
        bookingId: "BK-2026-H001",
        learnerId: "alice",
        learnerName: "Alice Chen",
        mentorId: "diana",
        mentorName: "Diana Reyes",
        offerId: "OFF-106",
        offerTitle: "Botanical Watercolor & Pen Ink Wash",
        category: "Art & Craft",
        slotId: "SL-HIST-1",
        creditCost: 2,
        durationMinutes: 60,
        startMs: days(-3),
        endMs: days(-3) + HOUR_MS,
        status: "Completed",
        createdAtMs: days(-4),
        completedAtMs: days(-3) + HOUR_MS
      },
      {
        bookingId: "BK-2026-H002",
        learnerId: "bob",
        learnerName: "Bob Patel",
        mentorId: "alice",
        mentorName: "Alice Chen",
        offerId: "OFF-103",
        offerTitle: "Pythonic Data Structures & Dynamic Programming",
        category: "Python",
        slotId: "SL-HIST-2",
        creditCost: 2,
        durationMinutes: 60,
        startMs: days(-2),
        endMs: days(-2) + HOUR_MS,
        status: "Completed",
        createdAtMs: days(-3),
        completedAtMs: days(-2) + HOUR_MS
      },
      {
        bookingId: "BK-2026-H003",
        learnerId: "diana",
        learnerName: "Diana Reyes",
        mentorId: "bob",
        mentorName: "Bob Patel",
        offerId: "OFF-104",
        offerTitle: "Python Scientific Computing & Pandas",
        category: "Python",
        slotId: "SL-HIST-3",
        creditCost: 2,
        durationMinutes: 60,
        startMs: days(-2, 2),
        endMs: days(-2, 3),
        status: "Completed",
        createdAtMs: days(-3),
        completedAtMs: days(-2, 3)
      },
      // Active Booked sessions (held in SYS-ESCROW = 2 + 2 + 2 + 3 + 3 = 12)
      {
        bookingId: "BK-2026-B104",
        learnerId: "charlie",
        learnerName: "Charlie Brooks",
        mentorId: "bob",
        mentorName: "Bob Patel",
        offerId: "OFF-104",
        offerTitle: "Python Scientific Computing & Pandas",
        category: "Python",
        slotId: "SL-104-1",
        creditCost: 2,
        durationMinutes: 60,
        startMs: mins(-45), // Started 45m ago -> Bob can mark Completed!
        endMs: mins(15),
        status: "Booked",
        createdAtMs: days(-1)
      },
      {
        bookingId: "BK-2026-B101",
        learnerId: "charlie",
        learnerName: "Charlie Brooks",
        mentorId: "bob",
        mentorName: "Bob Patel",
        offerId: "OFF-104",
        offerTitle: "Python Scientific Computing & Pandas",
        category: "Python",
        slotId: "SL-104-2",
        creditCost: 2,
        durationMinutes: 60,
        startMs: hrs(6),
        endMs: hrs(7),
        status: "Booked",
        createdAtMs: hrs(-10)
      },
      {
        bookingId: "BK-2026-C102",
        learnerId: "charlie",
        learnerName: "Charlie Brooks",
        mentorId: "diana",
        mentorName: "Diana Reyes",
        offerId: "OFF-106",
        offerTitle: "Botanical Watercolor & Pen Ink Wash",
        category: "Art & Craft",
        slotId: "SL-106-1",
        creditCost: 2,
        durationMinutes: 60,
        startMs: days(1, 4),
        endMs: days(1, 5),
        status: "Booked",
        createdAtMs: hrs(-8)
      },
      {
        bookingId: "BK-2026-B102",
        learnerId: "diana",
        learnerName: "Diana Reyes",
        mentorId: "bob",
        mentorName: "Bob Patel",
        offerId: "OFF-101",
        offerTitle: "Linear Algebra Proofs & Eigenbases",
        category: "Mathematics",
        slotId: "SL-101-1",
        creditCost: 3,
        durationMinutes: 60,
        startMs: hrs(5), // >= 2h -> 100% refund testable
        endMs: hrs(5) + 60 * MINUTE_MS,
        status: "Booked",
        createdAtMs: hrs(-7)
      },
      {
        bookingId: "BK-2026-B103",
        learnerId: "diana",
        learnerName: "Diana Reyes",
        mentorId: "bob",
        mentorName: "Bob Patel",
        offerId: "OFF-101",
        offerTitle: "Linear Algebra Proofs & Eigenbases",
        category: "Mathematics",
        slotId: "SL-101-2",
        creditCost: 3,
        durationMinutes: 60,
        startMs: hrs(1), // < 2h -> floor(3*0.5)=1 refund + 2 treasury testable
        endMs: hrs(1) + 60 * MINUTE_MS,
        status: "Booked",
        createdAtMs: hrs(-6)
      },
      // Occupies OFF-102's only future slot so OFF-102 is Fully Booked (Alice isn't booked; let's assign a completed-slot? No, we need OFF-102 Fully Booked without breaking Alice's 0 active or Charlie's 3 active! Wait: Diana has 2 active bookings; let's check Diana's balance: 10 - 3 - 3 = 4. If we make OFF-102 4 credits and Diana has 10-3-3=4 -> Diana would have 0 left. Or let's have Bob NOT book OFF-102, OR let's make Charlie's 3rd booking OFF-102 SL-102-1 instead of OFF-106 SL-106-1! Let's check Charlie's credits: 10 - 2 - 2 - 4 = 2 credits! Wait: then Charlie has 2 credits AND 3 active bookings AND OFF-102 is Fully Booked!)
    ];

    // Update Charlie's 3rd active booking to OFF-102 (4 credits -> wait: we want Charlie at 4 credits for "5-credit session with 4 credits" test!).
    // Solution: Make OFF-102 creditCost = 2 credits (60 min) so Charlie's 3 active bookings are 2 + 2 + 2 = 6 -> 4 credits remaining, AND OFF-102 is Fully Booked!
    offers[1].creditCost = 2;
    offers[1].durationMinutes = 60;
    slots[4].endMs = slots[4].startMs + 60 * MINUTE_MS; // SL-102-1
    bookings[5] = {
      bookingId: "BK-2026-C102",
      learnerId: "charlie",
      learnerName: "Charlie Brooks",
      mentorId: "bob",
      mentorName: "Bob Patel",
      offerId: "OFF-102",
      offerTitle: "Real Analysis & Epsilon-Delta Mastery",
      category: "Mathematics",
      slotId: "SL-102-1",
      creditCost: 2,
      durationMinutes: 60,
      startMs: days(1, 3),
      endMs: days(1, 4),
      status: "Booked",
      createdAtMs: hrs(-8)
    };

    const ratings = [
      {
        ratingId: "RAT-1",
        bookingId: "BK-2026-H002",
        learnerId: "bob",
        mentorId: "alice",
        offerId: "OFF-103",
        rating: 5,
        review: "Clear DP state transitions and clean derivations.",
        createdAtMs: days(-2) + 2 * HOUR_MS
      },
      {
        ratingId: "RAT-2",
        bookingId: "BK-2026-H003",
        learnerId: "diana",
        mentorId: "bob",
        offerId: "OFF-104",
        rating: 5,
        review: "Concise vectorization examples.",
        createdAtMs: days(-2, 4)
      }
      // Note: BK-2026-H001 (Alice -> Diana) is intentionally unrated so Alice can test rating immediately!
    ];

    // Build explicit double-entry ledger matching every seeded transaction
    const ledger = [];
    let txSeq = 1000;
    const addTx = ({ groupId, accountId, bookingId = null, type, amount, description, timestampMs, idempotencyKey }) => {
      ledger.push({
        transactionId: `TX-${txSeq++}`,
        transactionGroupId: groupId,
        accountId,
        bookingId,
        type,
        amount,
        description,
        timestampMs,
        idempotencyKey
      });
    };

    // 1. Explicit Initial Credit Issuance (+10 per demo member)
    for (const m of members) {
      addTx({
        groupId: `GRP-INIT-${m.id}`,
        accountId: m.id,
        type: "Initial Grant",
        amount: INITIAL_MEMBER_CREDITS,
        description: `Initial demo member credit allocation (+${INITIAL_MEMBER_CREDITS} credits)`,
        timestampMs: days(-10),
        idempotencyKey: `init-grant:${m.id}`
      });
    }

    // 2. Historical Completed Bookings (Debit Learner -> Escrow -> Mentor Earning)
    const completedSeed = bookings.filter((b) => b.status === "Completed");
    for (const b of completedSeed) {
      addTx({
        groupId: `GRP-BOOK-${b.bookingId}`,
        accountId: b.learnerId,
        bookingId: b.bookingId,
        type: "Booking",
        amount: -b.creditCost,
        description: `Booked "${b.offerTitle}" with ${b.mentorName}`,
        timestampMs: b.createdAtMs,
        idempotencyKey: `book:learner:${b.bookingId}`
      });
      addTx({
        groupId: `GRP-BOOK-${b.bookingId}`,
        accountId: ESCROW_ID,
        bookingId: b.bookingId,
        type: "Escrow Hold",
        amount: b.creditCost,
        description: `Escrow hold for ${b.bookingId}`,
        timestampMs: b.createdAtMs,
        idempotencyKey: `book:escrow:${b.bookingId}`
      });
      addTx({
        groupId: `GRP-COMP-${b.bookingId}`,
        accountId: ESCROW_ID,
        bookingId: b.bookingId,
        type: "Escrow Release",
        amount: -b.creditCost,
        description: `Escrow released on completion of ${b.bookingId}`,
        timestampMs: b.completedAtMs,
        idempotencyKey: `complete:escrow:${b.bookingId}`
      });
      addTx({
        groupId: `GRP-COMP-${b.bookingId}`,
        accountId: b.mentorId,
        bookingId: b.bookingId,
        type: "Earning",
        amount: b.creditCost,
        description: `Mentor payout for completing "${b.offerTitle}"`,
        timestampMs: b.completedAtMs,
        idempotencyKey: `complete:mentor:${b.bookingId}`
      });
    }

    // 3. Active Booked Sessions (Debit Learner -> Escrow Hold)
    const activeSeed = bookings.filter((b) => b.status === "Booked");
    for (const b of activeSeed) {
      addTx({
        groupId: `GRP-BOOK-${b.bookingId}`,
        accountId: b.learnerId,
        bookingId: b.bookingId,
        type: "Booking",
        amount: -b.creditCost,
        description: `Booked "${b.offerTitle}" with ${b.mentorName}`,
        timestampMs: b.createdAtMs,
        idempotencyKey: `book:learner:${b.bookingId}`
      });
      addTx({
        groupId: `GRP-BOOK-${b.bookingId}`,
        accountId: ESCROW_ID,
        bookingId: b.bookingId,
        type: "Escrow Hold",
        amount: b.creditCost,
        description: `Escrow hold for ${b.bookingId}`,
        timestampMs: b.createdAtMs,
        idempotencyKey: `book:escrow:${b.bookingId}`
      });
    }

    return {
      schemaVersion: 4,
      activeMemberId: "alice",
      members,
      systemAccounts,
      offers,
      slots,
      bookings,
      ledger,
      ratings,
      nextSeq: 2000
    };
  }

  // --- Authoritative In-Memory Cache + Persistent Hydrate/Commit ---
  let cachedState = null;
  let cachedTheme = "light";

  async function init(nowMs = Date.now()) {
    const persisted = await Storage.loadPersistedState();
    if (persisted) {
      cachedState = persisted;
    } else {
      cachedState = createSeedState(nowMs);
      await Storage.persistStateAsync(cachedState);
    }
    cachedTheme = await Storage.loadTheme();
    return cachedState;
  }

  function ensureState(nowMs = Date.now()) {
    if (!cachedState) {
      cachedState = createSeedState(nowMs);
      Storage.persistStateSyncAndAsync(cachedState);
    }
    return cachedState;
  }

  function getState() {
    return ensureState();
  }

  function getTheme() {
    return cachedTheme;
  }

  function setTheme(theme) {
    cachedTheme = theme === "dark" ? "dark" : "light";
    Storage.persistTheme(cachedTheme);
    return cachedTheme;
  }

  async function resetDemoData(nowMs = Date.now()) {
    cachedState = createSeedState(nowMs);
    await Storage.persistStateAsync(cachedState);
    return cachedState;
  }

  // --- Atomic Transaction Commit with Rollback & Conservation Invariant ---
  function getAccountBalanceFromState(state, accountId) {
    let sum = 0;
    for (const tx of state.ledger) {
      if (tx.accountId === accountId) {
        sum += tx.amount;
      }
    }
    return sum;
  }

  function assertConservationAndIntegrity(state) {
    const seenTxIds = new Set();
    const seenIdemKeys = new Set();
    let authorizedSupply = 0;

    for (const tx of state.ledger) {
      if (!Number.isInteger(tx.amount)) {
        throw new Error(`Non-integer ledger amount detected: ${tx.amount}`);
      }
      if (seenTxIds.has(tx.transactionId)) {
        throw new Error(`Duplicate transactionId: ${tx.transactionId}`);
      }
      seenTxIds.add(tx.transactionId);
      if (tx.idempotencyKey) {
        if (seenIdemKeys.has(tx.idempotencyKey)) {
          throw new Error(`Duplicate idempotencyKey: ${tx.idempotencyKey}`);
        }
        seenIdemKeys.add(tx.idempotencyKey);
      }
      if (tx.type === "Initial Grant") {
        authorizedSupply += tx.amount;
      }
    }

    let membersTotal = 0;
    for (const m of state.members) {
      const bal = getAccountBalanceFromState(state, m.id);
      if (bal < 0) {
        throw new Error(`Negative balance invariant violated for ${m.id}: ${bal}`);
      }
      membersTotal += bal;
    }

    const escrowBal = getAccountBalanceFromState(state, ESCROW_ID);
    const treasuryBal = getAccountBalanceFromState(state, TREASURY_ID);
    if (escrowBal < 0 || treasuryBal < 0) {
      throw new Error(`Negative system account balance: escrow=${escrowBal}, treasury=${treasuryBal}`);
    }

    const totalCirculating = membersTotal + escrowBal + treasuryBal;
    if (totalCirculating !== authorizedSupply) {
      throw new Error(
        `Conservation invariant violated: circulating=${totalCirculating} != authorized=${authorizedSupply}`
      );
    }
  }

  function runAtomic(mutator) {
    const base = ensureState();
    const draft = clone(base);
    const outcome = mutator(draft);
    if (!outcome || !outcome.ok) {
      return outcome;
    }
    try {
      assertConservationAndIntegrity(draft);
      cachedState = draft;
      Storage.persistStateSyncAndAsync(cachedState);
      return outcome;
    } catch (err) {
      // Automatic rollback: cachedState remains untouched
      return {
        ok: false,
        code: "INTEGRITY_ROLLBACK",
        error: `Transaction rolled back: ${err.message}`
      };
    }
  }

  // --- Read Queries ---
  function getMember(memberId) {
    return ensureState().members.find((m) => m.id === memberId) || null;
  }

  function getActiveMember() {
    const s = ensureState();
    return getMember(s.activeMemberId) || s.members[0];
  }

  function setActiveMember(memberId) {
    const s = ensureState();
    if (!s.members.some((m) => m.id === memberId)) {
      return { ok: false, error: "Member not found." };
    }
    s.activeMemberId = memberId;
    Storage.persistStateSyncAndAsync(s);
    return { ok: true, member: getMember(memberId) };
  }

  function updateRollNumber(memberId, rollNumber) {
    const clean = String(rollNumber || "").trim().toUpperCase();
    if (!clean) return { ok: false, error: "Please enter a Roll Number before saving." };
    return runAtomic((draft) => {
      const m = draft.members.find((x) => x.id === memberId);
      if (!m) return { ok: false, error: "Member not found." };
      m.rollNumber = clean;
      return { ok: true, rollNumber: clean };
    });
  }

  function getAccountBalance(accountId) {
    return getAccountBalanceFromState(ensureState(), accountId);
  }

  function getMemberLedger(memberId) {
    const s = ensureState();
    const entries = s.ledger
      .filter((tx) => tx.accountId === memberId)
      .sort((a, b) => a.timestampMs - b.timestampMs);

    let running = 0;
    return entries.map((tx) => {
      running += tx.amount;
      return { ...tx, balanceAfter: running };
    });
  }

  function getMemberWalletSummary(memberId) {
    const entries = getMemberLedger(memberId);
    let initialGrant = 0;
    let spent = 0;
    let earned = 0;
    let refunded = 0;

    for (const tx of entries) {
      if (tx.type === "Initial Grant") initialGrant += tx.amount;
      else if (tx.type === "Booking") spent += Math.abs(tx.amount);
      else if (tx.type === "Earning") earned += tx.amount;
      else if (tx.type === "Refund") refunded += tx.amount;
    }

    const balance = entries.reduce((sum, tx) => sum + tx.amount, 0);
    return {
      initialGrant,
      spent,
      earned,
      refunded,
      balance,
      entries
    };
  }

  function getSystemConservationAudit() {
    const s = ensureState();
    let membersTotal = 0;
    const memberBalances = s.members.map((m) => {
      const bal = getAccountBalanceFromState(s, m.id);
      membersTotal += bal;
      return { id: m.id, name: m.fullName, balance: bal };
    });
    const escrow = getAccountBalanceFromState(s, ESCROW_ID);
    const treasury = getAccountBalanceFromState(s, TREASURY_ID);
    const authorizedSupply = s.ledger
      .filter((tx) => tx.type === "Initial Grant")
      .reduce((acc, tx) => acc + tx.amount, 0);
    const totalCirculating = membersTotal + escrow + treasury;
    return {
      memberBalances,
      membersTotal,
      escrow,
      treasury,
      authorizedSupply,
      totalCirculating,
      isConserved: totalCirculating === authorizedSupply
    };
  }

  function getMentorRatingStats(mentorId) {
    const s = ensureState();
    const mentorRatings = s.ratings.filter((r) => r.mentorId === mentorId);
    if (mentorRatings.length === 0) {
      return { average: 0, count: 0 };
    }
    const total = mentorRatings.reduce((acc, r) => acc + r.rating, 0);
    return {
      average: Math.round((total / mentorRatings.length) * 100) / 100,
      count: mentorRatings.length
    };
  }

  function isSlotOccupiedInState(state, slotId) {
    return state.bookings.some((b) => b.slotId === slotId && b.status === "Booked");
  }

  function getOfferSlotsWithStatus(offerId, nowMs = Date.now()) {
    const s = ensureState();
    return s.slots
      .filter((sl) => sl.offerId === offerId)
      .sort((a, b) => a.startMs - b.startMs)
      .map((sl) => {
        const occupied = isSlotOccupiedInState(s, sl.id);
        const isPast = sl.startMs <= nowMs;
        let status = "Available";
        if (occupied) status = "Booked";
        else if (isPast) status = "Past";
        return { ...sl, occupied, isPast, status };
      });
  }

  function getOfferAvailability(offerId, nowMs = Date.now()) {
    const slots = getOfferSlotsWithStatus(offerId, nowMs);
    const futureSlots = slots.filter((sl) => sl.startMs > nowMs);
    const openFutureSlots = futureSlots.filter((sl) => !sl.occupied);

    if (futureSlots.length === 0) {
      return {
        state: "No Upcoming Slots",
        openFutureCount: 0,
        totalFutureCount: 0,
        earliestOpenMs: null
      };
    }
    if (openFutureSlots.length === 0) {
      return {
        state: "Fully Booked",
        openFutureCount: 0,
        totalFutureCount: futureSlots.length,
        earliestOpenMs: null
      };
    }
    return {
      state: "Available",
      openFutureCount: openFutureSlots.length,
      totalFutureCount: futureSlots.length,
      earliestOpenMs: openFutureSlots[0].startMs
    };
  }

  // --- Marketplace Search + Two Filters (+ Optional Level) + Sort Pipeline ---
  function queryMarketplace({ search = "", category = "All", creditRange = "All", level = "All", sort = "rating-desc" } = {}, nowMs = Date.now()) {
    const s = ensureState();
    const q = String(search || "").trim().toLowerCase();

    const enriched = s.offers
      .filter((o) => o.published)
      .map((offer) => {
        const availability = getOfferAvailability(offer.id, nowMs);
        const mentorStats = getMentorRatingStats(offer.mentorId);
        const slots = getOfferSlotsWithStatus(offer.id, nowMs);
        return {
          ...offer,
          availabilityState: availability.state,
          openFutureCount: availability.openFutureCount,
          earliestOpenMs: availability.earliestOpenMs,
          mentorRatingAvg: mentorStats.average,
          mentorRatingCount: mentorStats.count,
          slots
        };
      });

    const filtered = enriched.filter((offer) => {
      const catOk = category === "All" || offer.category === category;
      const lvlOk = level === "All" || offer.level === level;

      let rangeOk = true;
      if (creditRange === "1-2") rangeOk = offer.creditCost >= 1 && offer.creditCost <= 2;
      else if (creditRange === "3-4") rangeOk = offer.creditCost >= 3 && offer.creditCost <= 4;
      else if (creditRange === "5+") rangeOk = offer.creditCost >= 5;

      const qOk =
        !q ||
        offer.title.toLowerCase().includes(q) ||
        offer.mentorName.toLowerCase().includes(q) ||
        offer.description.toLowerCase().includes(q) ||
        offer.category.toLowerCase().includes(q) ||
        (offer.keywords || []).some((kw) => kw.toLowerCase().includes(q));

      return catOk && lvlOk && rangeOk && qOk;
    });

    filtered.sort((a, b) => {
      if (sort === "cost-asc") return a.creditCost - b.creditCost || b.mentorRatingAvg - a.mentorRatingAvg;
      if (sort === "cost-desc") return b.creditCost - a.creditCost || b.mentorRatingAvg - a.mentorRatingAvg;
      if (sort === "earliest") {
        const ae = a.earliestOpenMs ?? Number.MAX_SAFE_INTEGER;
        const be = b.earliestOpenMs ?? Number.MAX_SAFE_INTEGER;
        return ae - be || a.creditCost - b.creditCost;
      }
      // default: rating-desc
      return (
        b.mentorRatingAvg - a.mentorRatingAvg ||
        b.mentorRatingCount - a.mentorRatingCount ||
        a.creditCost - b.creditCost
      );
    });

    return filtered;
  }

  // --- Booking Engine (All 5 Restrictions + Atomic Double-Entry Escrow) ---
  function bookSlot({ learnerId, offerId, slotId, idempotencyKey = null }, nowMs = Date.now()) {
    return runAtomic((draft) => {
      if (idempotencyKey) {
        const existingTx = draft.ledger.find((tx) => tx.idempotencyKey === idempotencyKey);
        if (existingTx) {
          const existingBooking = draft.bookings.find((b) => b.bookingId === existingTx.bookingId);
          return {
            ok: true,
            idempotentReplay: true,
            booking: existingBooking,
            newBalance: getAccountBalanceFromState(draft, learnerId)
          };
        }
      }

      const learner = draft.members.find((m) => m.id === learnerId);
      if (!learner) return { ok: false, code: "UNKNOWN_MEMBER", error: "Learner account not found." };

      const offer = draft.offers.find((o) => o.id === offerId && o.published);
      if (!offer) return { ok: false, code: "OFFER_NOT_FOUND", error: "Mentorship offer not found." };

      const slot = draft.slots.find((sl) => sl.id === slotId && sl.offerId === offer.id);
      if (!slot) return { ok: false, code: "SLOT_NOT_FOUND", error: "Selected time slot does not exist." };

      // Restriction 2: No self-booking
      if (offer.mentorId === learnerId) {
        return {
          ok: false,
          code: "SELF_BOOKING",
          error: "You cannot book your own offer."
        };
      }

      // Restriction 3 & Past Slot check: One learner per time slot + must be future
      if (isSlotOccupiedInState(draft, slot.id)) {
        return {
          ok: false,
          code: "SLOT_UNAVAILABLE",
          error: "Slot Unavailable: this time slot is already occupied by another learner."
        };
      }
      if (slot.startMs <= nowMs) {
        return {
          ok: false,
          code: "PAST_SLOT",
          error: "Slot Unavailable: past time slots cannot be booked."
        };
      }

      // Restriction 1: Insufficient credits
      const learnerBalance = getAccountBalanceFromState(draft, learnerId);
      if (learnerBalance < offer.creditCost) {
        return {
          ok: false,
          code: "INSUFFICIENT_CREDITS",
          error: `Insufficient credits: requires ${offer.creditCost} credit(s), but your available balance is ${learnerBalance} credit(s).`
        };
      }

      // Restriction 4: Maximum three active (Booked) sessions
      const activeBookings = draft.bookings.filter(
        (b) => b.learnerId === learnerId && b.status === "Booked"
      );
      if (activeBookings.length >= MAX_ACTIVE_BOOKINGS) {
        return {
          ok: false,
          code: "MAX_ACTIVE_BOOKINGS",
          error: "You already have the maximum of three active bookings."
        };
      }

      // Restriction 5: No overlapping sessions (New start < Existing end && New end > Existing start)
      const newStart = slot.startMs;
      const newEnd = slot.endMs;
      const overlap = activeBookings.find(
        (b) => newStart < b.endMs && newEnd > b.startMs
      );
      if (overlap) {
        return {
          ok: false,
          code: "TIME_OVERLAP",
          error: `This session overlaps with another booking (${overlap.bookingId}: "${overlap.offerTitle}").`
        };
      }

      // Atomic Commit: Create booking + Debit learner + Credit Escrow
      const bookingId = generateUniqueBookingId(draft.bookings);
      const groupId = `GRP-BOOK-${bookingId}`;
      const booking = {
        bookingId,
        learnerId: learner.id,
        learnerName: learner.fullName,
        mentorId: offer.mentorId,
        mentorName: offer.mentorName,
        offerId: offer.id,
        offerTitle: offer.title,
        category: offer.category,
        slotId: slot.id,
        creditCost: offer.creditCost,
        durationMinutes: offer.durationMinutes,
        startMs: newStart,
        endMs: newEnd,
        status: "Booked",
        createdAtMs: nowMs
      };
      draft.bookings.push(booking);

      const learnerKey = idempotencyKey || `book:learner:${bookingId}`;
      const escrowKey = idempotencyKey ? `${idempotencyKey}:escrow` : `book:escrow:${bookingId}`;

      draft.ledger.push(
        {
          transactionId: makeIds(draft, "TX"),
          transactionGroupId: groupId,
          accountId: learner.id,
          bookingId,
          type: "Booking",
          amount: -offer.creditCost,
          description: `Booked "${offer.title}" with ${offer.mentorName}`,
          timestampMs: nowMs,
          idempotencyKey: learnerKey
        },
        {
          transactionId: makeIds(draft, "TX"),
          transactionGroupId: groupId,
          accountId: ESCROW_ID,
          bookingId,
          type: "Escrow Hold",
          amount: offer.creditCost,
          description: `Escrow hold for ${bookingId}`,
          timestampMs: nowMs,
          idempotencyKey: escrowKey
        }
      );

      return {
        ok: true,
        booking,
        newBalance: getAccountBalanceFromState(draft, learner.id)
      };
    });
  }

  // --- Cancellation Policy (Exact 2h Boundary + Floor 50% + Treasury Remainder) ---
  function cancelBooking({ actorId, bookingId }, nowMs = Date.now()) {
    return runAtomic((draft) => {
      const booking = draft.bookings.find((b) => b.bookingId === bookingId);
      if (!booking) return { ok: false, code: "NOT_FOUND", error: `Booking ${bookingId} not found.` };
      if (booking.learnerId !== actorId) {
        return { ok: false, code: "UNAUTHORIZED", error: "Only the learner who booked this session may cancel it." };
      }
      if (booking.status !== "Booked") {
        return {
          ok: false,
          code: "INVALID_STATUS",
          error: `Cannot cancel ${bookingId}: session is already ${booking.status}.`
        };
      }

      // Reject cancellation at or after actual session start time
      const msUntilStart = booking.startMs - nowMs;
      if (msUntilStart <= 0) {
        return {
          ok: false,
          code: "ALREADY_STARTED",
          error: "Cancellation rejected: sessions cannot be cancelled at or after their scheduled start time."
        };
      }

      const isFullRefund = msUntilStart >= TWO_HOURS_MS;
      const refundAmount = isFullRefund
        ? booking.creditCost
        : Math.floor(booking.creditCost * 0.5);
      const forfeitedAmount = booking.creditCost - refundAmount;

      booking.status = "Cancelled";
      booking.cancelledAtMs = nowMs;
      booking.refundAmount = refundAmount;
      booking.forfeitedAmount = forfeitedAmount;

      const groupId = `GRP-CANC-${bookingId}`;

      // Release full booking cost from Escrow
      draft.ledger.push({
        transactionId: makeIds(draft, "TX"),
        transactionGroupId: groupId,
        accountId: ESCROW_ID,
        bookingId,
        type: "Escrow Release",
        amount: -booking.creditCost,
        description: `Escrow released on cancellation of ${bookingId}`,
        timestampMs: nowMs,
        idempotencyKey: `cancel:escrow:${bookingId}`
      });

      // Refund learner (record explicit entry even if 0 for 1-credit <2h audit clarity)
      draft.ledger.push({
        transactionId: makeIds(draft, "TX"),
        transactionGroupId: groupId,
        accountId: booking.learnerId,
        bookingId,
        type: "Refund",
        amount: refundAmount,
        description: isFullRefund
          ? `Full refund (≥ 2h before start) for "${booking.offerTitle}"`
          : `Partial 50% floored refund (< 2h before start) for "${booking.offerTitle}"`,
        timestampMs: nowMs,
        idempotencyKey: `cancel:refund:${bookingId}`
      });

      // Move any non-refundable remainder to System Treasury
      if (forfeitedAmount > 0) {
        draft.ledger.push({
          transactionId: makeIds(draft, "TX"),
          transactionGroupId: groupId,
          accountId: TREASURY_ID,
          bookingId,
          type: "Treasury Fee",
          amount: forfeitedAmount,
          description: `Late cancellation remainder from ${bookingId} (< 2h rule)`,
          timestampMs: nowMs,
          idempotencyKey: `cancel:treasury:${bookingId}`
        });
      }

      return {
        ok: true,
        booking,
        refundAmount,
        forfeitedAmount,
        isFullRefund,
        newBalance: getAccountBalanceFromState(draft, booking.learnerId)
      };
    });
  }

  // --- Mentor Desk: Create & Edit Offers + Complete Sessions ---
  function createOffer(
    { mentorId, title, description, category, level = "Intermediate", creditCost, durationMinutes, slotRanges },
    nowMs = Date.now()
  ) {
    return runAtomic((draft) => {
      const mentor = draft.members.find((m) => m.id === mentorId);
      if (!mentor) return { ok: false, error: "Mentor account not found." };

      const cleanTitle = String(title || "").trim();
      const cleanDesc = String(description || "").trim();
      const costInt = Number(creditCost);
      const durInt = Number(durationMinutes);

      if (!cleanTitle) return { ok: false, error: "Offer title is required." };
      if (!cleanDesc) return { ok: false, error: "Offer description is required." };
      if (!CATEGORY_THEMES[category]) return { ok: false, error: "Please choose a valid category." };
      if (!Number.isInteger(costInt) || costInt <= 0) {
        return { ok: false, error: "Credit cost must be a positive integer (at least 1 credit)." };
      }
      if (!Number.isInteger(durInt) || durInt < 15 || durInt > 480) {
        return { ok: false, error: "Duration must be an integer between 15 and 480 minutes." };
      }
      if (!Array.isArray(slotRanges) || slotRanges.length === 0) {
        return { ok: false, error: "Offer requires at least one valid future time slot." };
      }

      const offerId = makeIds(draft, "OFF");
      const newSlots = [];
      for (const range of slotRanges) {
        const startMs = Number(range.startMs);
        const endMs = Number(range.endMs || startMs + durInt * MINUTE_MS);
        if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
          return { ok: false, error: "Invalid slot start/end time combination." };
        }
        if (startMs <= nowMs) {
          return { ok: false, error: "Past time slots are not allowed when creating an offer." };
        }
        newSlots.push({
          id: makeIds(draft, "SL"),
          offerId,
          startMs,
          endMs
        });
      }

      const offer = {
        id: offerId,
        mentorId: mentor.id,
        mentorName: mentor.fullName,
        mentorDept: mentor.department,
        title: cleanTitle,
        description: cleanDesc,
        keywords: cleanTitle.toLowerCase().split(/\s+/).filter(Boolean),
        category,
        level: level || "Intermediate",
        creditCost: costInt,
        durationMinutes: durInt,
        published: true,
        createdAtMs: nowMs
      };

      draft.offers.unshift(offer);
      draft.slots.push(...newSlots);
      return { ok: true, offer, slots: newSlots };
    });
  }

  function updateOffer(
    { mentorId, offerId, title, description, category, creditCost, durationMinutes, addedSlotStartMsList = [] },
    nowMs = Date.now()
  ) {
    return runAtomic((draft) => {
      const offer = draft.offers.find((o) => o.id === offerId);
      if (!offer) return { ok: false, error: "Offer not found." };
      if (offer.mentorId !== mentorId) {
        return { ok: false, error: "You can only edit your own mentorship offers." };
      }

      const cleanTitle = String(title || "").trim();
      const cleanDesc = String(description || "").trim();
      const costInt = Number(creditCost);
      const durInt = Number(durationMinutes);

      if (!cleanTitle) return { ok: false, error: "Offer title is required." };
      if (!cleanDesc) return { ok: false, error: "Offer description is required." };
      if (!CATEGORY_THEMES[category]) return { ok: false, error: "Please select a valid category." };
      if (!Number.isInteger(costInt) || costInt <= 0) {
        return { ok: false, error: "Credit cost must be a positive integer." };
      }
      if (!Number.isInteger(durInt) || durInt < 15 || durInt > 480) {
        return { ok: false, error: "Duration must be between 15 and 480 minutes." };
      }

      for (const rawStart of addedSlotStartMsList) {
        const startMs = Number(rawStart);
        if (!Number.isFinite(startMs) || startMs <= nowMs) {
          return { ok: false, error: "New added slots must be in the future." };
        }
        draft.slots.push({
          id: makeIds(draft, "SL"),
          offerId: offer.id,
          startMs,
          endMs: startMs + durInt * MINUTE_MS
        });
      }

      // Update offer metadata; historical bookings keep their immutable snapshot fields!
      offer.title = cleanTitle;
      offer.description = cleanDesc;
      offer.category = category;
      offer.creditCost = costInt;
      offer.durationMinutes = durInt;
      offer.keywords = cleanTitle.toLowerCase().split(/\s+/).filter(Boolean);

      // Align unbooked future slots with updated duration
      for (const sl of draft.slots) {
        if (sl.offerId === offer.id && sl.startMs > nowMs && !isSlotOccupiedInState(draft, sl.id)) {
          sl.endMs = sl.startMs + durInt * MINUTE_MS;
        }
      }

      return { ok: true, offer };
    });
  }

  function completeBooking({ mentorId, bookingId }, nowMs = Date.now()) {
    return runAtomic((draft) => {
      const booking = draft.bookings.find((b) => b.bookingId === bookingId);
      if (!booking) return { ok: false, code: "NOT_FOUND", error: `Booking ${bookingId} not found.` };
      if (booking.mentorId !== mentorId) {
        return { ok: false, code: "UNAUTHORIZED", error: "Only the assigned mentor can complete this session." };
      }
      if (booking.status === "Cancelled") {
        return {
          ok: false,
          code: "CANCELLED_SESSION",
          error: "Cancelled sessions cannot be marked Completed."
        };
      }
      if (booking.status === "Completed") {
        return {
          ok: false,
          code: "ALREADY_COMPLETED",
          error: "This session has already been marked Completed."
        };
      }
      if (nowMs < booking.startMs) {
        return {
          ok: false,
          code: "NOT_STARTED",
          error: "Session cannot be completed before its scheduled start time."
        };
      }

      booking.status = "Completed";
      booking.completedAtMs = nowMs;

      const groupId = `GRP-COMP-${bookingId}`;
      draft.ledger.push(
        {
          transactionId: makeIds(draft, "TX"),
          transactionGroupId: groupId,
          accountId: ESCROW_ID,
          bookingId,
          type: "Escrow Release",
          amount: -booking.creditCost,
          description: `Escrow released for completed ${bookingId}`,
          timestampMs: nowMs,
          idempotencyKey: `complete:escrow:${bookingId}`
        },
        {
          transactionId: makeIds(draft, "TX"),
          transactionGroupId: groupId,
          accountId: booking.mentorId,
          bookingId,
          type: "Earning",
          amount: booking.creditCost,
          description: `Mentor payout for completing "${booking.offerTitle}"`,
          timestampMs: nowMs,
          idempotencyKey: `complete:mentor:${bookingId}`
        }
      );

      return {
        ok: true,
        booking,
        earnedCredits: booking.creditCost,
        newBalance: getAccountBalanceFromState(draft, booking.mentorId)
      };
    });
  }

  // --- Ratings & Reviews ---
  function rateBooking({ learnerId, bookingId, rating, review = "" }, nowMs = Date.now()) {
    return runAtomic((draft) => {
      const booking = draft.bookings.find((b) => b.bookingId === bookingId);
      if (!booking) return { ok: false, code: "NOT_FOUND", error: "Booking not found." };
      if (booking.learnerId !== learnerId) {
        return { ok: false, code: "UNAUTHORIZED", error: "Only the learner of this session can submit a rating." };
      }
      if (booking.status !== "Completed") {
        return {
          ok: false,
          code: "NOT_COMPLETED",
          error: `Only Completed sessions can be rated (current status: ${booking.status}).`
        };
      }
      const already = draft.ratings.find((r) => r.bookingId === bookingId);
      if (already) {
        return {
          ok: false,
          code: "DUPLICATE_RATING",
          error: "You have already rated this session."
        };
      }
      const intVal = Number(rating);
      if (!Number.isInteger(intVal) || intVal < 1 || intVal > 5) {
        return {
          ok: false,
          code: "INVALID_RATING",
          error: "Rating must be an integer between 1 and 5."
        };
      }

      const ratingRecord = {
        ratingId: makeIds(draft, "RAT"),
        bookingId,
        learnerId,
        mentorId: booking.mentorId,
        offerId: booking.offerId,
        rating: intVal,
        review: String(review || "").trim(),
        createdAtMs: nowMs
      };
      draft.ratings.push(ratingRecord);
      return {
        ok: true,
        ratingRecord,
        mentorStats: getMentorRatingStatsFromDraft(draft, booking.mentorId)
      };
    });
  }

  function getMentorRatingStatsFromDraft(draft, mentorId) {
    const list = draft.ratings.filter((r) => r.mentorId === mentorId);
    if (!list.length) return { average: 0, count: 0 };
    const sum = list.reduce((a, r) => a + r.rating, 0);
    return { average: Math.round((sum / list.length) * 100) / 100, count: list.length };
  }

  // --- Phase 12 Enhancements ---
  // A. Intelligent Recommendations based on actual booking history
  function getRecommendationsForMember(memberId, nowMs = Date.now()) {
    const s = ensureState();
    const memberBookings = s.bookings.filter((b) => b.learnerId === memberId && b.status !== "Cancelled");
    const bookedOfferIds = new Set(memberBookings.map((b) => b.offerId));
    const available = queryMarketplace({ sort: "rating-desc" }, nowMs).filter(
      (o) => o.mentorId !== memberId && o.availabilityState === "Available"
    );

    if (memberBookings.length === 0) {
      return {
        mode: "featured",
        reason: "Popular featured mentorship offers across the university",
        offers: available.slice(0, 3)
      };
    }

    const catCounts = {};
    for (const b of memberBookings) {
      catCounts[b.category] = (catCounts[b.category] || 0) + 1;
    }
    const preferredCats = Object.entries(catCounts)
      .sort((a, b) => b[1] - a[1])
      .map(([cat]) => cat);

    const matched = available.filter(
      (o) => preferredCats.includes(o.category) && !bookedOfferIds.has(o.id)
    );

    if (matched.length > 0) {
      return {
        mode: "personalized",
        preferredCategories: preferredCats,
        reason: `Personalized from your ${preferredCats.join(" & ")} booking history`,
        offers: matched.slice(0, 3)
      };
    }

    // Fallback to other offers in preferred categories even if previously booked
    const catFallback = available.filter((o) => preferredCats.includes(o.category));
    return {
      mode: catFallback.length > 0 ? "personalized" : "featured",
      preferredCategories: preferredCats,
      reason:
        catFallback.length > 0
          ? `Based on your ${preferredCats.join(" & ")} sessions`
          : "Popular featured offers across disciplines",
      offers: (catFallback.length > 0 ? catFallback : available).slice(0, 3)
    };
  }

  // B. Calendar Sessions Query (excludes Cancelled from upcoming active sessions)
  function getCalendarSessionsForMember(memberId) {
    const s = ensureState();
    return s.bookings
      .filter((b) => (b.learnerId === memberId || b.mentorId === memberId) && b.status !== "Cancelled")
      .sort((a, b) => a.startMs - b.startMs)
      .map((b) => ({
        ...b,
        memberRoleInSession: b.mentorId === memberId ? "Mentor" : "Learner"
      }));
  }

  // C. CSV Ledger Export (RFC 4180 escaping)
  function csvCell(val) {
    const str = String(val ?? "");
    if (/[",\n\r]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  }

  function exportMemberLedgerCSV(memberId) {
    const entries = getMemberLedger(memberId);
    const header = [
      "Transaction ID",
      "Transaction Group ID",
      "Date and Time",
      "Transaction Type",
      "Description",
      "Credit Amount",
      "Booking ID"
    ];
    const rows = entries.map((tx) => [
      tx.transactionId,
      tx.transactionGroupId,
      new Date(tx.timestampMs).toISOString(),
      tx.type,
      tx.description,
      tx.amount,
      tx.bookingId || ""
    ]);
    return [header, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n");
  }

  // D. Mentor Leaderboard (Completed bookings descending, tie-break rating avg, then name)
  function getMentorLeaderboard() {
    const s = ensureState();
    return s.members
      .map((m) => {
        const completedCount = s.bookings.filter(
          (b) => b.mentorId === m.id && b.status === "Completed"
        ).length;
        const stats = getMentorRatingStats(m.id);
        return {
          mentorId: m.id,
          mentorName: m.fullName,
          department: m.department,
          completedCount,
          averageRating: stats.average,
          ratingCount: stats.count
        };
      })
      .sort((a, b) => {
        if (b.completedCount !== a.completedCount) return b.completedCount - a.completedCount;
        if (b.averageRating !== a.averageRating) return b.averageRating - a.averageRating;
        return a.mentorName.localeCompare(b.mentorName);
      });
  }

  return {
    INITIAL_MEMBER_CREDITS,
    ESCROW_ID,
    TREASURY_ID,
    MINUTE_MS,
    HOUR_MS,
    TWO_HOURS_MS,
    DAY_MS,
    MAX_ACTIVE_BOOKINGS,
    CATEGORY_THEMES,
    init,
    getState,
    getTheme,
    setTheme,
    resetDemoData,
    getMember,
    getActiveMember,
    setActiveMember,
    updateRollNumber,
    getAccountBalance,
    getMemberLedger,
    getMemberWalletSummary,
    getSystemConservationAudit,
    getMentorRatingStats,
    getOfferSlotsWithStatus,
    getOfferAvailability,
    queryMarketplace,
    bookSlot,
    cancelBooking,
    createOffer,
    updateOffer,
    completeBooking,
    rateBooking,
    getRecommendationsForMember,
    getCalendarSessionsForMember,
    exportMemberLedgerCSV,
    getMentorLeaderboard
  };
});
