/* ==========================================================================
   SkillSwap — Full-Stack Client Controller (IndexedDB + Double-Entry Engine)
   ========================================================================== */

(() => {
  const Engine = window.SkillSwapEngine;
  const { CATEGORY_THEMES, HOUR_MS, TWO_HOURS_MS, MINUTE_MS } = Engine;

  const ui = {
    activeTab: "marketplace",
    viewMode: "tabs",
    sessionsView: "list", // "list" | "calendar"
    calendarDate: new Date(),
    filters: {
      category: "All",
      search: "",
      creditRange: "All",
      level: "All",
      sort: "rating-desc",
      walletType: "All",
      sessionStatus: "All"
    },
    draftSlots: [],
    bookingModal: { offerId: null, selectedSlotId: null, pendingKey: null, isSubmitting: false },
    ratingModal: { bookingId: null, stars: 5 },
    editOfferModal: { offerId: null }
  };

  // --- Formatting & Escaping ---
  function escapeHtml(val) {
    return String(val ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function getInitials(name) {
    return String(name || "")
      .split(" ")
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0].toUpperCase())
      .join("");
  }

  function formatDateTime(ms) {
    const d = new Date(ms);
    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    const hh = String(d.getHours()).padStart(2, "0");
    const mm = String(d.getMinutes()).padStart(2, "0");
    return `${days[d.getDay()]} ${months[d.getMonth()]} ${d.getDate()} • ${hh}:${mm}`;
  }

  function formatTimeRange(startMs, endMs) {
    const s = new Date(startMs);
    const e = new Date(endMs);
    const eh = String(e.getHours()).padStart(2, "0");
    const em = String(e.getMinutes()).padStart(2, "0");
    return `${formatDateTime(s.getTime())}–${eh}:${em}`;
  }

  function formatFullTimestamp(ms) {
    const d = new Date(ms);
    const yyyy = d.getFullYear();
    const mo = String(d.getMonth() + 1).padStart(2, "0");
    const dd = String(d.getDate()).padStart(2, "0");
    const hh = String(d.getHours()).padStart(2, "0");
    const mi = String(d.getMinutes()).padStart(2, "0");
    const ss = String(d.getSeconds()).padStart(2, "0");
    return `${yyyy}-${mo}-${dd} ${hh}:${mi}:${ss}`;
  }

  // --- Theme Management ---
  function applyTheme(theme) {
    const clean = theme === "dark" ? "dark" : "light";
    document.documentElement.setAttribute("data-theme", clean);
    const icon = document.getElementById("themeToggleIcon");
    const label = document.getElementById("themeToggleLabel");
    if (icon) icon.innerHTML = clean === "dark" ? "&#9728;" : "&#9790;";
    if (label) label.textContent = clean === "dark" ? "Light" : "Dark";
  }

  // --- Feedback Helpers ---
  function showToast(message, isError = false) {
    const region = document.getElementById("toastRegion");
    const toast = document.createElement("div");
    toast.className = `toast ${isError ? "is-error" : ""}`;
    toast.textContent = message;
    region.appendChild(toast);
    setTimeout(() => toast.remove(), 4500);
  }

  function showInlineAlert(elementId, message, variant = "success") {
    const el = document.getElementById(elementId);
    if (!el) return;
    el.textContent = message;
    el.className = `inline-alert is-${variant}`;
    clearTimeout(el._timer);
    el._timer = setTimeout(() => el.classList.add("is-hidden"), 6500);
  }

  // --- Navigation ---
  function switchTab(tabName) {
    ui.activeTab = tabName;
    document.querySelectorAll(".nav-tab").forEach((btn) => {
      btn.classList.toggle("is-active", btn.dataset.tab === tabName);
    });

    if (ui.viewMode === "tabs") {
      document.querySelectorAll(".screen-section").forEach((sec) => {
        sec.classList.toggle("is-active", sec.dataset.screen === tabName);
      });
    } else {
      const target = document.getElementById(`screen-${tabName}`);
      if (target) target.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }

  function setViewMode(mode) {
    ui.viewMode = mode;
    document.body.setAttribute("data-view-mode", mode);
    const banner = document.getElementById("showcaseBanner");
    const lbl = document.getElementById("toggleAllScreensLabel");
    if (mode === "showcase") {
      banner.classList.remove("is-hidden");
      lbl.textContent = "Tabbed View";
    } else {
      banner.classList.add("is-hidden");
      lbl.textContent = "All Views";
      switchTab(ui.activeTab);
    }
  }

  function toLocalDateInputValue(ms) {
    const d = new Date(ms);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const dd = String(d.getDate()).padStart(2, "0");
    return `${yyyy}-${mm}-${dd}`;
  }

  // --- Draft Slots Helper for Create Offer ---
  function resetDraftSlots() {
    const d1 = new Date(Date.now() + 24 * HOUR_MS);
    d1.setHours(16, 0, 0, 0);
    const d2 = new Date(Date.now() + 48 * HOUR_MS);
    d2.setHours(14, 0, 0, 0);
    ui.draftSlots = [d1.getTime(), d2.getTime()];

    const dateInput = document.getElementById("slotDateInput");
    if (dateInput) dateInput.value = toLocalDateInputValue(d1.getTime());
  }

  // --- Render: Header & Member Overview ---
  function renderHeaderAndOverview() {
    const state = Engine.getState();
    const member = Engine.getActiveMember();
    const balance = Engine.getAccountBalance(member.id);
    const mentorStats = Engine.getMentorRatingStats(member.id);
    const nowMs = Date.now();

    const select = document.getElementById("memberSelect");
    select.innerHTML = state.members
      .map(
        (m) =>
          `<option value="${escapeHtml(m.id)}" ${m.id === member.id ? "selected" : ""}>${escapeHtml(m.displayName)}</option>`
      )
      .join("");

    document.getElementById("headerWalletBalance").textContent = balance;
    document.getElementById("heroMemberFirstName").textContent = member.firstName;
    document.getElementById("heroMemberBio").textContent = member.bio;
    document.getElementById("heroMemberRole").textContent = member.role;
    document.getElementById("heroMemberDept").textContent = member.department;
    document.getElementById("heroMemberRating").textContent =
      mentorStats.count > 0 ? `${mentorStats.average.toFixed(1)} ★ (${mentorStats.count})` : "No ratings yet";

    const rollInput = document.getElementById("rollNumberInput");
    const rollHint = document.getElementById("rollStatusHint");
    if (document.activeElement !== rollInput) {
      rollInput.value = member.rollNumber || "";
    }
    rollHint.textContent = member.rollNumber
      ? `Verified campus roll number: ${member.rollNumber}`
      : "Placeholder active — enter campus roll number";

    const activeLearnerBookings = state.bookings
      .filter((b) => b.learnerId === member.id && b.status === "Booked")
      .sort((a, b) => a.startMs - b.startMs);

    const activeMentorBookings = state.bookings
      .filter((b) => b.mentorId === member.id && b.status === "Booked")
      .sort((a, b) => a.startMs - b.startMs);

    document.getElementById("overviewCredits").textContent = balance;
    document.getElementById("overviewActiveBookings").textContent = activeLearnerBookings.length;

    const upcomingBody = document.getElementById("overviewUpcomingBody");
    const upcomingMeta = document.getElementById("overviewUpcomingMeta");
    const nextLearner = activeLearnerBookings.find((b) => b.startMs >= nowMs) || activeLearnerBookings[0];

    if (nextLearner) {
      upcomingBody.innerHTML = `
        <div class="overview-upcoming-title">${escapeHtml(nextLearner.offerTitle)}</div>
        <div class="overview-upcoming-time">${escapeHtml(formatDateTime(nextLearner.startMs))} &bull; ${escapeHtml(nextLearner.mentorName)}</div>
      `;
      upcomingMeta.textContent = `${activeLearnerBookings.length} active booking(s) →`;
    } else if (activeMentorBookings.length > 0) {
      const nextTeach = activeMentorBookings[0];
      upcomingBody.innerHTML = `
        <div class="overview-upcoming-title">Teaching: ${escapeHtml(nextTeach.offerTitle)}</div>
        <div class="overview-upcoming-time">${escapeHtml(formatDateTime(nextTeach.startMs))} &bull; ${escapeHtml(nextTeach.learnerName)}</div>
      `;
      upcomingMeta.textContent = "Incoming mentor session →";
    } else {
      upcomingBody.innerHTML = `
        <div class="overview-upcoming-title">No active sessions</div>
        <div class="overview-upcoming-time">Browse Marketplace to book a mentor</div>
      `;
      upcomingMeta.textContent = "Open slots available →";
    }

    document.getElementById("navSessionsCount").textContent = state.bookings.filter(
      (b) => b.learnerId === member.id
    ).length;
    document.getElementById("navMentorCount").textContent = state.bookings.filter(
      (b) => b.mentorId === member.id
    ).length;

    const footerClock = document.getElementById("footerLiveClock");
    if (footerClock) footerClock.textContent = formatFullTimestamp(nowMs);
  }

  // --- Render: Marketplace + Recommendations + Leaderboard ---
  function renderRecommendations() {
    const member = Engine.getActiveMember();
    const rec = Engine.getRecommendationsForMember(member.id, Date.now());
    document.getElementById("recKicker").textContent =
      rec.mode === "personalized" ? "Personalized Recommendations" : "Featured Mentorship Offers";
    document.getElementById("recReason").textContent = rec.reason;
    document.getElementById("recModeBadge").textContent =
      rec.mode === "personalized" ? "History-Driven" : "Featured";

    const grid = document.getElementById("recommendationsGrid");
    if (rec.offers.length === 0) {
      grid.innerHTML = `<div class="rec-meta">No open recommendations available right now.</div>`;
      return;
    }

    grid.innerHTML = rec.offers
      .map((o) => {
        const ratingTxt =
          o.mentorRatingCount > 0 ? `${o.mentorRatingAvg.toFixed(1)} ★ (${o.mentorRatingCount})` : "New Mentor";
        return `
          <article class="rec-card" data-offer-id="${escapeHtml(o.id)}" tabindex="0" role="button">
            <div>
              <span class="subtle-badge">${escapeHtml(o.category)}</span>
              <h4>${escapeHtml(o.title)}</h4>
              <div class="rec-meta">Mentor: ${escapeHtml(o.mentorName)} &bull; ${o.durationMinutes} min</div>
            </div>
            <div class="rec-foot">
              <span>${o.creditCost} ${o.creditCost === 1 ? "Credit" : "Credits"}</span>
              <span>${ratingTxt}</span>
            </div>
          </article>
        `;
      })
      .join("");
  }

  function renderCategoryRibbon() {
    const state = Engine.getState();
    const bar = document.getElementById("categoryFilterBar");
    const categories = ["All", ...Object.keys(CATEGORY_THEMES)];

    bar.innerHTML = categories
      .map((cat) => {
        const isActive = ui.filters.category === cat;
        const swatch = cat === "All" ? "#C9A227" : CATEGORY_THEMES[cat].swatch;
        const count =
          cat === "All"
            ? state.offers.length
            : state.offers.filter((o) => o.category === cat).length;
        return `
          <button
            type="button"
            class="cat-pill ${isActive ? "is-active" : ""}"
            data-category="${escapeHtml(cat)}"
            role="tab"
            aria-selected="${isActive}"
          >
            <span class="cat-swatch" style="background:${swatch}"></span>
            <span>${escapeHtml(cat)}</span>
            <span style="opacity:0.65;font-size:0.76rem">(${count})</span>
          </button>
        `;
      })
      .join("");
  }

  function renderMarketplace() {
    const member = Engine.getActiveMember();
    const nowMs = Date.now();
    document.body.setAttribute("data-ambient-category", ui.filters.category);
    renderRecommendations();
    renderCategoryRibbon();

    const offers = Engine.queryMarketplace(
      {
        search: ui.filters.search,
        category: ui.filters.category,
        creditRange: ui.filters.creditRange,
        level: ui.filters.level,
        sort: ui.filters.sort
      },
      nowMs
    );

    document.getElementById("marketplaceCountBadge").textContent = `${offers.length} ${
      offers.length === 1 ? "Offer" : "Offers"
    }`;

    const grid = document.getElementById("marketplaceGrid");
    const emptyEl = document.getElementById("marketplaceEmpty");

    if (offers.length === 0) {
      grid.innerHTML = "";
      emptyEl.classList.remove("is-hidden");
    } else {
      emptyEl.classList.add("is-hidden");
      grid.innerHTML = offers
        .map((offer) => {
          const theme = CATEGORY_THEMES[offer.category] || CATEGORY_THEMES["Mathematics"];
          const isUnavailable = offer.availabilityState !== "Available";
          const isOwn = offer.mentorId === member.id;

          let availHtml = "";
          if (offer.availabilityState === "Fully Booked") {
            availHtml = `<span class="fully-booked-ribbon">Fully Booked</span>`;
          } else if (offer.availabilityState === "No Upcoming Slots") {
            availHtml = `<span class="fully-booked-ribbon">No Upcoming Slots</span>`;
          } else {
            availHtml = `<span class="slot-meta">${offer.openFutureCount} open slot(s) &bull; Next: ${escapeHtml(
              formatDateTime(offer.earliestOpenMs)
            )}</span>`;
          }

          const ctaLabel =
            offer.availabilityState === "Fully Booked"
              ? "Fully Booked"
              : offer.availabilityState === "No Upcoming Slots"
              ? "No Upcoming Slots"
              : isOwn
              ? "Your Offer"
              : "Book Session";

          const ratingDisplay =
            offer.mentorRatingCount > 0
              ? `${offer.mentorRatingAvg.toFixed(2).replace(/\.00$/, ".0")} (${offer.mentorRatingCount})`
              : "New Mentor";

          return `
            <article
              class="skill-card ${theme.cssClass} ${isUnavailable ? "is-fully-booked" : ""}"
              data-offer-id="${escapeHtml(offer.id)}"
              aria-disabled="${isUnavailable ? "true" : "false"}"
              ${isUnavailable ? "" : 'tabindex="0" role="button"'}
            >
              ${theme.motifSvg}
              <div class="skill-card-content">
                <div class="skill-card-top">
                  <span class="skill-cat-tag">${escapeHtml(offer.category)}</span>
                  <span class="level-tag">${escapeHtml(offer.level || "Intermediate")}</span>
                </div>

                <h3 class="skill-title">${escapeHtml(offer.title)}</h3>
                <p class="skill-summary">${escapeHtml(offer.description)}</p>

                <div class="mentor-row">
                  <div class="mentor-monogram" aria-hidden="true">${escapeHtml(getInitials(offer.mentorName))}</div>
                  <div>
                    <div class="mentor-name">${escapeHtml(offer.mentorName)}</div>
                    <div class="mentor-dept">${escapeHtml(offer.mentorDept)}</div>
                  </div>
                </div>

                <div class="skill-metrics-row">
                  <span class="metric-chip">${offer.durationMinutes} min</span>
                  <span class="metric-chip">
                    <span class="star-gold" aria-hidden="true">&#9733;</span>
                    ${ratingDisplay}
                  </span>
                </div>
              </div>

              <div class="skill-card-footer">
                <div>
                  <span class="credit-badge">${offer.creditCost} ${offer.creditCost === 1 ? "Credit" : "Credits"}</span>
                  <div style="margin-top:6px">${availHtml}</div>
                </div>
                <button
                  type="button"
                  class="card-cta"
                  data-book-offer="${escapeHtml(offer.id)}"
                  ${isUnavailable ? 'disabled aria-disabled="true" tabindex="-1"' : ""}
                >
                  ${ctaLabel}
                </button>
              </div>
            </article>
          `;
        })
        .join("");
    }

    renderLeaderboard();
  }

  function renderLeaderboard() {
    const board = Engine.getMentorLeaderboard();
    const tbody = document.getElementById("leaderboardBody");
    tbody.innerHTML = board
      .map((row, idx) => {
        const rank = idx + 1;
        const avgDisplay = row.ratingCount > 0 ? `${row.averageRating.toFixed(2).replace(/\.00$/, ".0")} ★` : "—";
        return `
          <tr>
            <td><span class="rank-pill ${rank === 1 ? "rank-1" : ""}">${rank}</span></td>
            <td><strong>${escapeHtml(row.mentorName)}</strong></td>
            <td>${escapeHtml(row.department)}</td>
            <td class="text-right mono">${row.completedCount}</td>
            <td class="text-right mono">${avgDisplay}</td>
            <td class="text-right mono">${row.ratingCount}</td>
          </tr>
        `;
      })
      .join("");
  }

  // --- Render: Wallet & Conservation Audit ---
  function renderWallet() {
    const member = Engine.getActiveMember();
    const summary = Engine.getMemberWalletSummary(member.id);
    const audit = Engine.getSystemConservationAudit();

    document.getElementById("walletBalanceNumber").textContent = summary.balance;
    document.getElementById("walletEarnedNumber").textContent = summary.earned;
    document.getElementById("walletSpentNumber").textContent = summary.spent;
    document.getElementById("walletRefundNumber").textContent = summary.refunded;

    document.getElementById("reconMatchBadge").textContent = audit.isConserved
      ? "Conserved • Δ 0 Credits"
      : "Conservation Mismatch";

    document.getElementById("systemAuditGrid").innerHTML = `
      <div class="audit-chip">
        <span>Member Wallets Sum</span>
        <strong>${audit.membersTotal} Cr</strong>
      </div>
      <div class="audit-chip">
        <span>Escrow Vault</span>
        <strong>${audit.escrow} Cr</strong>
      </div>
      <div class="audit-chip">
        <span>System Treasury</span>
        <strong>${audit.treasury} Cr</strong>
      </div>
      <div class="audit-chip">
        <span>Total / Authorized</span>
        <strong>${audit.totalCirculating} / ${audit.authorizedSupply} Cr</strong>
      </div>
    `;

    const typeFilter = ui.filters.walletType;
    const rows = [...summary.entries]
      .reverse()
      .filter((tx) => typeFilter === "All" || tx.type === typeFilter);

    const tbody = document.getElementById("walletLedgerBody");
    const emptyEl = document.getElementById("walletEmptyState");

    if (rows.length === 0) {
      tbody.innerHTML = "";
      emptyEl.classList.remove("is-hidden");
      return;
    }

    emptyEl.classList.add("is-hidden");
    tbody.innerHTML = rows
      .map((tx) => {
        const sign = tx.amount > 0 ? "+" : "";
        const amtClass = tx.amount >= 0 ? "amount-pos" : "amount-neg";
        return `
          <tr>
            <td>
              <div class="mono" style="font-size:0.8rem">${escapeHtml(tx.transactionId)}</div>
              <div class="mono" style="font-size:0.7rem;color:var(--ink-muted)">${escapeHtml(tx.transactionGroupId)}</div>
            </td>
            <td class="mono" style="font-size:0.8rem">${escapeHtml(formatFullTimestamp(tx.timestampMs))}</td>
            <td><span class="ledger-type-badge ledger-type-${escapeHtml(tx.type)}">${escapeHtml(tx.type)}</span></td>
            <td>${escapeHtml(tx.description)}</td>
            <td class="mono">${escapeHtml(tx.bookingId || "—")}</td>
            <td class="text-right ${amtClass}">${sign}${tx.amount}</td>
            <td class="text-right mono">${tx.balanceAfter}</td>
          </tr>
        `;
      })
      .join("");
  }

  // --- Render: My Sessions + Calendar View ---
  function renderSessions() {
    const state = Engine.getState();
    const member = Engine.getActiveMember();
    const nowMs = Date.now();

    const listWrap = document.getElementById("sessionsListWrap");
    const calWrap = document.getElementById("sessionsCalendarWrap");
    listWrap.classList.toggle("is-hidden", ui.sessionsView !== "list");
    calWrap.classList.toggle("is-hidden", ui.sessionsView !== "calendar");

    if (ui.sessionsView === "calendar") {
      renderCalendar();
      return;
    }

    const mySessions = state.bookings
      .filter((b) => b.learnerId === member.id)
      .filter((b) => ui.filters.sessionStatus === "All" || b.status === ui.filters.sessionStatus)
      .sort((a, b) => a.startMs - b.startMs);

    const listEl = document.getElementById("sessionsList");
    const emptyEl = document.getElementById("sessionsEmptyState");

    if (mySessions.length === 0) {
      listEl.innerHTML = "";
      emptyEl.classList.remove("is-hidden");
      return;
    }

    emptyEl.classList.add("is-hidden");
    listEl.innerHTML = mySessions
      .map((booking) => {
        const existingRating = state.ratings.find((r) => r.bookingId === booking.bookingId);
        let actionHtml = "";

        if (booking.status === "Booked") {
          const msUntilStart = booking.startMs - nowMs;
          const started = msUntilStart <= 0;
          const isFull = msUntilStart >= TWO_HOURS_MS;
          const previewRefund = started ? 0 : isFull ? booking.creditCost : Math.floor(booking.creditCost * 0.5);

          actionHtml = `
            <button
              type="button"
              class="btn-danger-outline"
              data-cancel-booking="${escapeHtml(booking.bookingId)}"
            >
              ${started ? "Cancel (Locked — Started)" : `Cancel (${isFull ? "100%" : "50%"} Refund: +${previewRefund})`}
            </button>
            <span class="action-hint">
              ${
                started
                  ? "Start time passed — cancellation rejected"
                  : `<span class="refund-tag ${isFull ? "refund-tag-full" : "refund-tag-half"}">${
                      isFull ? "≥ 2h: 100% refund" : "< 2h: floor(50%) refund"
                    }</span> • ${(msUntilStart / HOUR_MS).toFixed(1)}h left`
              }
            </span>
          `;
        } else if (booking.status === "Completed") {
          if (existingRating) {
            const starsStr = "★".repeat(existingRating.rating) + "☆".repeat(5 - existingRating.rating);
            actionHtml = `
              <div class="rated-display" title="${escapeHtml(existingRating.review || "Rated")}">
                <span class="star-gold">${starsStr}</span>
                <span>Rated ${existingRating.rating}/5</span>
              </div>
            `;
          } else {
            actionHtml = `
              <button type="button" class="btn-gold" data-rate-booking="${escapeHtml(booking.bookingId)}">
                Rate Session (1–5 ★)
              </button>
              <span class="action-hint">Completed &bull; Submit review</span>
            `;
          }
        } else {
          actionHtml = `
            <span class="action-hint">
              Refunded <strong>+${booking.refundAmount ?? 0}</strong> Cr
              ${booking.forfeitedAmount ? `• Treasury: ${booking.forfeitedAmount} Cr` : ""}
            </span>
          `;
        }

        return `
          <article class="session-row-card">
            <div>
              <div class="session-id-row">
                <span class="booking-id-pill">${escapeHtml(booking.bookingId)}</span>
                <span class="status-badge status-${escapeHtml(booking.status)}">${escapeHtml(booking.status)}</span>
                <span class="subtle-badge">${escapeHtml(booking.category)}</span>
              </div>
              <h3 class="session-skill-title">${escapeHtml(booking.offerTitle)}</h3>
              <div class="session-subline">
                Mentor: <strong>${escapeHtml(booking.mentorName)}</strong> &bull; Learner: ${escapeHtml(booking.learnerName)} &bull; ${booking.durationMinutes} min
              </div>
            </div>

            <div class="session-time-box">
              <span class="session-time-main">${escapeHtml(formatTimeRange(booking.startMs, booking.endMs))}</span>
              <span class="session-credits-line">${booking.creditCost} ${booking.creditCost === 1 ? "Credit" : "Credits"}</span>
            </div>

            <div class="session-actions">
              ${actionHtml}
            </div>
          </article>
        `;
      })
      .join("");
  }

  function renderCalendar() {
    const member = Engine.getActiveMember();
    const sessions = Engine.getCalendarSessionsForMember(member.id);
    const viewDate = ui.calendarDate;
    const year = viewDate.getFullYear();
    const month = viewDate.getMonth();

    const months = [
      "January", "February", "March", "April", "May", "June",
      "July", "August", "September", "October", "November", "December"
    ];
    document.getElementById("calMonthTitle").textContent = `${months[month]} ${year}`;

    const firstDay = new Date(year, month, 1);
    const startWeekday = firstDay.getDay();
    const gridStart = new Date(year, month, 1 - startWeekday);

    const today = new Date();
    const todayKey = `${today.getFullYear()}-${today.getMonth()}-${today.getDate()}`;

    const cells = [];
    for (let i = 0; i < 42; i++) {
      const cellDate = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + i);
      const isOutside = cellDate.getMonth() !== month;
      const cellKey = `${cellDate.getFullYear()}-${cellDate.getMonth()}-${cellDate.getDate()}`;
      const isToday = cellKey === todayKey;

      const dayStartMs = new Date(cellDate.getFullYear(), cellDate.getMonth(), cellDate.getDate()).getTime();
      const dayEndMs = dayStartMs + 24 * HOUR_MS;

      const dayEvents = sessions.filter((s) => s.startMs >= dayStartMs && s.startMs < dayEndMs);
      const eventsHtml = dayEvents
        .map((ev) => {
          const st = new Date(ev.startMs);
          const timeStr = `${String(st.getHours()).padStart(2, "0")}:${String(st.getMinutes()).padStart(2, "0")}`;
          return `
            <button
              type="button"
              class="calendar-event ${ev.status === "Completed" ? "is-completed" : ""}"
              data-cal-booking="${escapeHtml(ev.bookingId)}"
            >
              ${timeStr} • ${escapeHtml(ev.offerTitle)}
            </button>
          `;
        })
        .join("");

      cells.push(`
        <div class="calendar-cell ${isOutside ? "is-outside" : ""} ${isToday ? "is-today" : ""}">
          <span class="calendar-day-num">${cellDate.getDate()}</span>
          ${eventsHtml}
        </div>
      `);
    }

    document.getElementById("calendarGrid").innerHTML = cells.join("");
  }

  // --- Render: Mentor Desk ---
  function renderDraftSlots() {
    const container = document.getElementById("draftSlotsList");
    if (ui.draftSlots.length === 0) {
      container.innerHTML = `<span class="roll-status-hint">No slots added. Add at least one valid future time slot.</span>`;
      return;
    }
    container.innerHTML = ui.draftSlots
      .map(
        (ms, idx) => `
          <span class="slot-chip">
            ${escapeHtml(formatDateTime(ms))}
            <button type="button" data-remove-draft-slot="${idx}" aria-label="Remove slot">&times;</button>
          </span>
        `
      )
      .join("");
  }

  function renderMentorDesk() {
    renderDraftSlots();
    const state = Engine.getState();
    const mentor = Engine.getActiveMember();
    const nowMs = Date.now();

    const incoming = state.bookings
      .filter((b) => b.mentorId === mentor.id)
      .sort((a, b) => a.startMs - b.startMs);

    document.getElementById("incomingCountPill").textContent = `${incoming.length} ${
      incoming.length === 1 ? "Booking" : "Bookings"
    }`;

    const listEl = document.getElementById("incomingBookingsList");
    const emptyEl = document.getElementById("mentorEmptyState");

    if (incoming.length === 0) {
      listEl.innerHTML = "";
      emptyEl.classList.remove("is-hidden");
    } else {
      emptyEl.classList.add("is-hidden");
      listEl.innerHTML = incoming
        .map((booking) => {
          const started = nowMs >= booking.startMs;
          let actionHtml = "";
          if (booking.status === "Booked") {
            actionHtml = `
              <button
                type="button"
                class="${started ? "btn-gold" : "btn-secondary"}"
                data-complete-booking="${escapeHtml(booking.bookingId)}"
              >
                ${started ? "Mark as Completed" : "Locked Until Start Time"}
              </button>
              <span class="action-hint">
                ${
                  started
                    ? `Session started • Payout: +${booking.creditCost} Cr`
                    : `Starts ${escapeHtml(formatDateTime(booking.startMs))}`
                }
              </span>
            `;
          } else if (booking.status === "Completed") {
            actionHtml = `<span class="status-badge status-Completed">Completed (+${booking.creditCost} Cr)</span>`;
          } else {
            actionHtml = `<span class="status-badge status-Cancelled">Cancelled</span>`;
          }

          return `
            <article class="incoming-item">
              <div>
                <div class="session-id-row">
                  <span class="booking-id-pill">${escapeHtml(booking.bookingId)}</span>
                  <span class="status-badge status-${escapeHtml(booking.status)}">${escapeHtml(booking.status)}</span>
                </div>
                <h4 class="incoming-title">${escapeHtml(booking.offerTitle)}</h4>
                <div class="incoming-meta">
                  Learner: <strong>${escapeHtml(booking.learnerName)}</strong>
                  &bull; ${escapeHtml(formatTimeRange(booking.startMs, booking.endMs))}
                  &bull; ${booking.creditCost} Cr
                </div>
              </div>
              <div class="incoming-action">
                ${actionHtml}
              </div>
            </article>
          `;
        })
        .join("");
    }

    // My Offers List
    const myOffers = state.offers.filter((o) => o.mentorId === mentor.id);
    document.getElementById("myOffersCountPill").textContent = `${myOffers.length} Offers`;
    const offersList = document.getElementById("myOffersList");
    if (myOffers.length === 0) {
      offersList.innerHTML = `<div class="roll-status-hint">You have not published any offers yet.</div>`;
    } else {
      offersList.innerHTML = myOffers
        .map((o) => {
          const avail = Engine.getOfferAvailability(o.id, nowMs);
          return `
            <article class="incoming-item">
              <div>
                <div class="session-id-row">
                  <span class="booking-id-pill">${escapeHtml(o.id)}</span>
                  <span class="subtle-badge">${escapeHtml(o.category)}</span>
                  <span class="subtle-badge">${escapeHtml(avail.state)} (${avail.openFutureCount} open)</span>
                </div>
                <h4 class="incoming-title">${escapeHtml(o.title)}</h4>
                <div class="incoming-meta">${o.creditCost} Credit(s) &bull; ${o.durationMinutes} min</div>
              </div>
              <div class="incoming-action">
                <button type="button" class="btn-secondary btn-sm" data-edit-offer="${escapeHtml(o.id)}">
                  Edit / Add Slot
                </button>
              </div>
            </article>
          `;
        })
        .join("");
    }
  }

  function renderAll() {
    renderHeaderAndOverview();
    renderMarketplace();
    renderWallet();
    renderSessions();
    renderMentorDesk();
  }

  // --- Booking Modal ---
  function openBookingModal(offerId) {
    const state = Engine.getState();
    const offer = state.offers.find((o) => o.id === offerId);
    if (!offer) return;

    const nowMs = Date.now();
    const slots = Engine.getOfferSlotsWithStatus(offerId, nowMs);
    const openSlot = slots.find((s) => s.status === "Available");

    ui.bookingModal.offerId = offerId;
    ui.bookingModal.selectedSlotId = openSlot ? openSlot.id : slots[0]?.id || null;
    ui.bookingModal.pendingKey = `ui-book:${state.activeMemberId}:${offerId}:${Date.now()}:${Math.random()
      .toString(36)
      .slice(2, 6)}`;
    ui.bookingModal.isSubmitting = false;

    const balance = Engine.getAccountBalance(state.activeMemberId);
    const stats = Engine.getMentorRatingStats(offer.mentorId);
    document.getElementById("bookingModalCategory").textContent = offer.category;
    document.getElementById("bookingModalTitle").textContent = offer.title;
    document.getElementById("bookingModalMeta").textContent = `Mentor: ${offer.mentorName} (${
      stats.count > 0 ? `${stats.average.toFixed(1)} ★` : "New"
    }) • ${offer.durationMinutes} min`;

    document.getElementById("bookingCreditSummary").innerHTML = `
      <div><strong>Session Cost:</strong> ${offer.creditCost} Credit(s)</div>
      <div><strong>Your Balance:</strong> <span class="mono">${balance} Credit(s)</span></div>
    `;

    document.getElementById("bookingModalError").classList.add("is-hidden");
    document.getElementById("confirmBookingBtn").disabled = false;
    renderBookingModalSlots(offer, slots);
    document.getElementById("bookingModal").classList.remove("is-hidden");
  }

  function renderBookingModalSlots(offer, slots) {
    const grid = document.getElementById("bookingSlotsGrid");
    if (!slots.length) {
      grid.innerHTML = `<div class="roll-status-hint">No slots scheduled for this offer.</div>`;
      return;
    }
    grid.innerHTML = slots
      .map((slot) => {
        const isSelected = slot.id === ui.bookingModal.selectedSlotId;
        const cls = [
          "slot-choice",
          isSelected ? "is-selected" : "",
          slot.occupied ? "is-taken" : "",
          slot.isPast ? "is-past" : ""
        ]
          .filter(Boolean)
          .join(" ");
        const tag = slot.occupied ? "Slot Unavailable (Booked)" : slot.isPast ? "Past Slot" : "Available";
        return `
          <button type="button" class="${cls}" data-pick-slot="${escapeHtml(slot.id)}">
            <span>${escapeHtml(formatTimeRange(slot.startMs, slot.endMs))}</span>
            <span class="slot-tag-mini">${tag}</span>
          </button>
        `;
      })
      .join("");
  }

  function closeBookingModal() {
    document.getElementById("bookingModal").classList.add("is-hidden");
    ui.bookingModal.offerId = null;
    ui.bookingModal.selectedSlotId = null;
    ui.bookingModal.isSubmitting = false;
  }

  function handleConfirmBooking() {
    if (ui.bookingModal.isSubmitting) return;
    ui.bookingModal.isSubmitting = true;
    const confirmBtn = document.getElementById("confirmBookingBtn");
    confirmBtn.disabled = true;

    const member = Engine.getActiveMember();
    const res = Engine.bookSlot(
      {
        learnerId: member.id,
        offerId: ui.bookingModal.offerId,
        slotId: ui.bookingModal.selectedSlotId,
        idempotencyKey: ui.bookingModal.pendingKey
      },
      Date.now()
    );

    if (!res.ok) {
      ui.bookingModal.isSubmitting = false;
      confirmBtn.disabled = false;
      const errEl = document.getElementById("bookingModalError");
      errEl.textContent = res.error;
      errEl.classList.remove("is-hidden");
      showToast(res.error, true);
      return;
    }

    closeBookingModal();
    renderAll();

    const { booking, newBalance } = res;
    document.getElementById("confirmBookingId").textContent = booking.bookingId;
    document.getElementById(
      "confirmModalDetails"
    ).textContent = `Booked "${booking.offerTitle}" with ${booking.mentorName} (${formatTimeRange(
      booking.startMs,
      booking.endMs
    )}). ${booking.creditCost} credit(s) transferred to escrow; your new balance is ${newBalance} credit(s).`;
    document.getElementById("confirmationModal").classList.remove("is-hidden");

    showInlineAlert(
      "marketplaceAlert",
      `Booking successful! ${booking.bookingId} confirmed — ${booking.creditCost} credit(s) placed in escrow.`,
      "success"
    );
  }

  // --- Cancellation, Completion, Rating, Edit Offer, Calendar Detail ---
  function handleCancelBooking(bookingId) {
    const member = Engine.getActiveMember();
    const res = Engine.cancelBooking({ actorId: member.id, bookingId }, Date.now());
    if (!res.ok) {
      showInlineAlert("sessionsAlert", res.error, "error");
      showToast(res.error, true);
      return;
    }

    renderAll();
    const policyMsg = res.isFullRefund
      ? "100% refund (≥ 2h before start)"
      : `50% rounded-down refund (< 2h before start; ${res.forfeitedAmount} credit(s) moved to Treasury)`;
    const msg = `Cancellation successful for ${res.booking.bookingId}. Refund processed: +${res.refundAmount} credit(s) [${policyMsg}]. Slot reopened.`;
    showInlineAlert("sessionsAlert", msg, "success");
    showToast(`Refunded +${res.refundAmount} credit(s)`);
  }

  function handleCompleteBooking(bookingId) {
    const mentor = Engine.getActiveMember();
    const res = Engine.completeBooking({ mentorId: mentor.id, bookingId }, Date.now());
    if (!res.ok) {
      showInlineAlert("mentorAlert", res.error, "error");
      showToast(res.error, true);
      return;
    }

    renderAll();
    const msg = `Session ${res.booking.bookingId} completed successfully. Released +${res.earnedCredits} credit(s) from escrow to your wallet.`;
    showInlineAlert("mentorAlert", msg, "success");
    showToast(`Earned +${res.earnedCredits} credit(s)`);
  }

  function openRatingModal(bookingId) {
    const state = Engine.getState();
    const booking = state.bookings.find((b) => b.bookingId === bookingId);
    if (!booking) return;

    ui.ratingModal.bookingId = bookingId;
    document.getElementById("ratingModalTitle").textContent = `Rate ${booking.mentorName}`;
    document.getElementById("ratingModalMeta").textContent = `${booking.bookingId} • ${booking.offerTitle}`;
    document.getElementById("ratingComment").value = "";
    document.getElementById("ratingModalError").classList.add("is-hidden");
    updateStarPickerUI(5);
    document.getElementById("ratingModal").classList.remove("is-hidden");
  }

  function updateStarPickerUI(stars) {
    ui.ratingModal.stars = stars;
    const labels = ["Select", "Poor", "Fair", "Good", "Very good", "Outstanding"];
    document.querySelectorAll("#starPicker .star-btn").forEach((btn) => {
      btn.classList.toggle("is-lit", Number(btn.dataset.star) <= stars);
    });
    document.getElementById("starCaption").textContent = `${stars}/5 — ${labels[stars] || ""}`;
  }

  function handleSubmitRating() {
    const member = Engine.getActiveMember();
    const res = Engine.rateBooking(
      {
        learnerId: member.id,
        bookingId: ui.ratingModal.bookingId,
        rating: ui.ratingModal.stars,
        review: document.getElementById("ratingComment").value
      },
      Date.now()
    );

    if (!res.ok) {
      const err = document.getElementById("ratingModalError");
      err.textContent = res.error;
      err.classList.remove("is-hidden");
      return;
    }

    document.getElementById("ratingModal").classList.add("is-hidden");
    renderAll();
    showInlineAlert("sessionsAlert", `Rating (${res.ratingRecord.rating}★) saved and mentor average recalculated.`, "success");
    showToast("Thank you — review saved!");
  }

  function openEditOfferModal(offerId) {
    const offer = Engine.getState().offers.find((o) => o.id === offerId);
    if (!offer) return;
    ui.editOfferModal.offerId = offerId;
    document.getElementById("editOfferTitle").value = offer.title;
    document.getElementById("editOfferDescription").value = offer.description;
    document.getElementById("editOfferCategory").value = offer.category;
    document.getElementById("editOfferCredits").value = offer.creditCost;
    document.getElementById("editOfferDuration").value = offer.durationMinutes;
    document.getElementById("editAddSlotDate").value = "";
    document.getElementById("editOfferError").classList.add("is-hidden");
    document.getElementById("editOfferModal").classList.remove("is-hidden");
  }

  function openSessionDetailModal(bookingId) {
    const state = Engine.getState();
    const b = state.bookings.find((x) => x.bookingId === bookingId);
    if (!b) return;
    document.getElementById("sessionDetailEyebrow").textContent = `${b.bookingId} • ${b.status}`;
    document.getElementById("sessionDetailTitle").textContent = b.offerTitle;
    document.getElementById("sessionDetailBody").innerHTML = `
      <div><strong>Category:</strong> ${escapeHtml(b.category)}</div>
      <div><strong>Mentor:</strong> ${escapeHtml(b.mentorName)}</div>
      <div><strong>Learner:</strong> ${escapeHtml(b.learnerName)}</div>
      <div><strong>Schedule:</strong> ${escapeHtml(formatTimeRange(b.startMs, b.endMs))} (${b.durationMinutes} min)</div>
      <div><strong>Credit Cost:</strong> ${b.creditCost} Credit(s)</div>
      <div><strong>Status:</strong> ${escapeHtml(b.status)}</div>
    `;
    document.getElementById("sessionDetailModal").classList.remove("is-hidden");
  }

  function handleExportCsv() {
    const member = Engine.getActiveMember();
    const csv = Engine.exportMemberLedgerCSV(member.id);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${member.id}-wallet-ledger.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    showToast(`Exported ${member.id}-wallet-ledger.csv`);
  }

  // --- Event Listeners ---
  function bindEvents() {
    document.querySelectorAll(".nav-tab").forEach((btn) => {
      btn.addEventListener("click", () => switchTab(btn.dataset.tab));
    });

    document.addEventListener("click", (e) => {
      const jumpEl = e.target.closest("[data-jump-tab]");
      if (jumpEl) {
        switchTab(jumpEl.dataset.jumpTab);
        return;
      }

      const catPill = e.target.closest(".cat-pill[data-category]");
      if (catPill) {
        ui.filters.category = catPill.dataset.category;
        renderMarketplace();
        return;
      }

      const offerTarget = e.target.closest("[data-book-offer], .skill-card[data-offer-id], .rec-card[data-offer-id]");
      if (offerTarget) {
        const card = offerTarget.closest(".skill-card");
        if (card && card.classList.contains("is-fully-booked")) return;
        const offerId = offerTarget.dataset.bookOffer || offerTarget.dataset.offerId;
        if (offerId) openBookingModal(offerId);
        return;
      }

      const slotChoice = e.target.closest("[data-pick-slot]");
      if (slotChoice) {
        ui.bookingModal.selectedSlotId = slotChoice.dataset.pickSlot;
        document.getElementById("bookingModalError").classList.add("is-hidden");
        const offer = Engine.getState().offers.find((o) => o.id === ui.bookingModal.offerId);
        if (offer) {
          const slots = Engine.getOfferSlotsWithStatus(offer.id, Date.now());
          renderBookingModalSlots(offer, slots);
        }
        return;
      }

      const cancelBtn = e.target.closest("[data-cancel-booking]");
      if (cancelBtn) {
        handleCancelBooking(cancelBtn.dataset.cancelBooking);
        return;
      }

      const rateBtn = e.target.closest("[data-rate-booking]");
      if (rateBtn) {
        openRatingModal(rateBtn.dataset.rateBooking);
        return;
      }

      const completeBtn = e.target.closest("[data-complete-booking]");
      if (completeBtn) {
        handleCompleteBooking(completeBtn.dataset.completeBooking);
        return;
      }

      const editOfferBtn = e.target.closest("[data-edit-offer]");
      if (editOfferBtn) {
        openEditOfferModal(editOfferBtn.dataset.editOffer);
        return;
      }

      const calEvBtn = e.target.closest("[data-cal-booking]");
      if (calEvBtn) {
        openSessionDetailModal(calEvBtn.dataset.calBooking);
        return;
      }

      const removeDraftBtn = e.target.closest("[data-remove-draft-slot]");
      if (removeDraftBtn) {
        ui.draftSlots.splice(Number(removeDraftBtn.dataset.removeDraftSlot), 1);
        renderDraftSlots();
      }
    });

    // Demo Member Switcher
    document.getElementById("memberSelect").addEventListener("change", (e) => {
      const res = Engine.setActiveMember(e.target.value);
      if (res.ok) {
        renderAll();
        showInlineAlert(
          "landingInlineAlert",
          `Switched to ${res.member.displayName}. Wallet, Marketplace, Sessions, Calendar, and Mentor Desk updated.`,
          "success"
        );
      }
    });

    // Dark Mode Toggle
    document.getElementById("themeToggleBtn").addEventListener("click", () => {
      const next = Engine.getTheme() === "dark" ? "light" : "dark";
      Engine.setTheme(next);
      applyTheme(next);
    });

    // Reset Demo Confirmation Flow
    document.getElementById("resetDemoBtn").addEventListener("click", () => {
      document.getElementById("resetConfirmModal").classList.remove("is-hidden");
    });
    const closeResetModal = () => document.getElementById("resetConfirmModal").classList.add("is-hidden");
    document.getElementById("closeResetModal").addEventListener("click", closeResetModal);
    document.getElementById("cancelResetBtn").addEventListener("click", closeResetModal);
    document.getElementById("confirmResetBtn").addEventListener("click", async () => {
      await Engine.resetDemoData(Date.now());
      resetDraftSlots();
      closeResetModal();
      renderAll();
      showToast("Demo data reset to initial 10-credit state.");
      showInlineAlert("landingInlineAlert", "All demo members, offers, bookings, and ledgers restored.", "success");
    });

    // All Views Showcase Toggle
    document.getElementById("toggleAllScreensBtn").addEventListener("click", () => {
      setViewMode(ui.viewMode === "tabs" ? "showcase" : "tabs");
    });
    document.getElementById("exitShowcaseBtn").addEventListener("click", () => setViewMode("tabs"));

    // Roll Number Form
    document.getElementById("rollNumberForm").addEventListener("submit", (e) => {
      e.preventDefault();
      const member = Engine.getActiveMember();
      const res = Engine.updateRollNumber(member.id, document.getElementById("rollNumberInput").value);
      if (!res.ok) {
        showInlineAlert("landingInlineAlert", res.error, "error");
        return;
      }
      renderAll();
      showInlineAlert("landingInlineAlert", `Roll Number ${res.rollNumber} saved to database.`, "success");
    });

    // Marketplace Search, Credit Range, Sort, Reset
    document.getElementById("marketplaceSearch").addEventListener("input", (e) => {
      ui.filters.search = e.target.value;
      renderMarketplace();
    });
    document.getElementById("creditRangeFilter").addEventListener("change", (e) => {
      ui.filters.creditRange = e.target.value;
      renderMarketplace();
    });
    document.getElementById("levelFilter").addEventListener("change", (e) => {
      ui.filters.level = e.target.value;
      renderMarketplace();
    });
    document.getElementById("sortFilter").addEventListener("change", (e) => {
      ui.filters.sort = e.target.value;
      renderMarketplace();
    });

    const resetFilters = () => {
      ui.filters.category = "All";
      ui.filters.search = "";
      ui.filters.creditRange = "All";
      ui.filters.level = "All";
      ui.filters.sort = "rating-desc";
      document.getElementById("marketplaceSearch").value = "";
      document.getElementById("creditRangeFilter").value = "All";
      document.getElementById("levelFilter").value = "All";
      document.getElementById("sortFilter").value = "rating-desc";
      renderMarketplace();
    };
    document.getElementById("resetMarketplaceFilters").addEventListener("click", resetFilters);
    document.getElementById("emptyResetBtn").addEventListener("click", resetFilters);

    // Wallet Export & Filters
    document.getElementById("exportLedgerCsvBtn").addEventListener("click", handleExportCsv);
    document.getElementById("walletTypeFilters").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-ledger-type]");
      if (!btn) return;
      ui.filters.walletType = btn.dataset.ledgerType;
      document.querySelectorAll("#walletTypeFilters .pill-filter").forEach((b) => {
        b.classList.toggle("is-active", b === btn);
      });
      renderWallet();
    });

    // Sessions View & Status Filters + Calendar Navigation
    document.getElementById("sessionsViewToggle").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-sessions-view]");
      if (!btn) return;
      ui.sessionsView = btn.dataset.sessionsView;
      document.querySelectorAll("#sessionsViewToggle .pill-filter").forEach((b) => {
        b.classList.toggle("is-active", b === btn);
      });
      renderSessions();
    });

    document.getElementById("sessionStatusFilters").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-session-status]");
      if (!btn) return;
      ui.filters.sessionStatus = btn.dataset.sessionStatus;
      document.querySelectorAll("#sessionStatusFilters .pill-filter").forEach((b) => {
        b.classList.toggle("is-active", b === btn);
      });
      renderSessions();
    });

    document.getElementById("calPrevMonthBtn").addEventListener("click", () => {
      ui.calendarDate = new Date(ui.calendarDate.getFullYear(), ui.calendarDate.getMonth() - 1, 1);
      renderCalendar();
    });
    document.getElementById("calNextMonthBtn").addEventListener("click", () => {
      ui.calendarDate = new Date(ui.calendarDate.getFullYear(), ui.calendarDate.getMonth() + 1, 1);
      renderCalendar();
    });

    // Mentor Desk: Add Slot & Create Offer
    document.getElementById("addSlotDraftBtn").addEventListener("click", () => {
      const dateStr = document.getElementById("slotDateInput").value;
      const timeStr = document.getElementById("slotTimeInput").value;
      const errEl = document.getElementById("createOfferError");
      if (!dateStr || !timeStr) {
        errEl.textContent = "Please choose both a date and start time.";
        errEl.classList.remove("is-hidden");
        return;
      }
      const ms = new Date(`${dateStr}T${timeStr}:00`).getTime();
      if (!Number.isFinite(ms) || ms <= Date.now()) {
        errEl.textContent = "Past time slots are not allowed. Choose a future date and time.";
        errEl.classList.remove("is-hidden");
        return;
      }
      if (ui.draftSlots.includes(ms)) {
        showToast("That slot is already in the list.", true);
        return;
      }
      errEl.classList.add("is-hidden");
      ui.draftSlots.push(ms);
      ui.draftSlots.sort((a, b) => a - b);
      renderDraftSlots();
    });

    document.getElementById("createOfferForm").addEventListener("submit", (e) => {
      e.preventDefault();
      const mentor = Engine.getActiveMember();
      const durMins = Number(document.getElementById("offerDuration").value);
      const slotRanges = ui.draftSlots.map((startMs) => ({
        startMs,
        endMs: startMs + durMins * MINUTE_MS
      }));

      const res = Engine.createOffer(
        {
          mentorId: mentor.id,
          title: document.getElementById("offerTitle").value,
          description: document.getElementById("offerDescription").value,
          category: document.getElementById("offerCategory").value,
          level: document.getElementById("offerLevel").value,
          creditCost: Number(document.getElementById("offerCredits").value),
          durationMinutes: durMins,
          slotRanges
        },
        Date.now()
      );

      const errEl = document.getElementById("createOfferError");
      if (!res.ok) {
        errEl.textContent = res.error;
        errEl.classList.remove("is-hidden");
        return;
      }

      errEl.classList.add("is-hidden");
      document.getElementById("offerTitle").value = "";
      document.getElementById("offerDescription").value = "";
      resetDraftSlots();
      renderAll();
      showInlineAlert(
        "mentorAlert",
        `Offer "${res.offer.title}" published (${res.offer.creditCost} credits, ${res.slots.length} slot(s)).`,
        "success"
      );
      showToast(`Published: ${res.offer.title}`);
    });

    // Edit Offer Modal Submit
    document.getElementById("editOfferForm").addEventListener("submit", (e) => {
      e.preventDefault();
      const mentor = Engine.getActiveMember();
      const addDate = document.getElementById("editAddSlotDate").value;
      const addTime = document.getElementById("editAddSlotTime").value;
      const errEl = document.getElementById("editOfferError");
      const addedList = [];
      if (addDate && !addTime) {
        errEl.textContent = "Please provide both a date and time for the new slot.";
        errEl.classList.remove("is-hidden");
        return;
      }
      if (!addDate && addTime && document.getElementById("editAddSlotDate").dataset.touched === "true") {
        errEl.textContent = "Please choose a valid date for the new slot.";
        errEl.classList.remove("is-hidden");
        return;
      }
      if (addDate && addTime) {
        const parsedMs = new Date(`${addDate}T${addTime}:00`).getTime();
        if (!Number.isFinite(parsedMs)) {
          errEl.textContent = "Invalid date or time format.";
          errEl.classList.remove("is-hidden");
          return;
        }
        addedList.push(parsedMs);
      }

      const res = Engine.updateOffer(
        {
          mentorId: mentor.id,
          offerId: ui.editOfferModal.offerId,
          title: document.getElementById("editOfferTitle").value,
          description: document.getElementById("editOfferDescription").value,
          category: document.getElementById("editOfferCategory").value,
          creditCost: Number(document.getElementById("editOfferCredits").value),
          durationMinutes: Number(document.getElementById("editOfferDuration").value),
          addedSlotStartMsList: addedList
        },
        Date.now()
      );

      if (!res.ok) {
        errEl.textContent = res.error;
        errEl.classList.remove("is-hidden");
        return;
      }

      document.getElementById("editOfferModal").classList.add("is-hidden");
      renderAll();
      showInlineAlert("mentorAlert", `Updated "${res.offer.title}". Existing bookings kept original snapshots.`, "success");
    });

    // Modal Closes
    document.getElementById("closeBookingModal").addEventListener("click", closeBookingModal);
    document.getElementById("cancelBookingModal").addEventListener("click", closeBookingModal);
    document.getElementById("confirmBookingBtn").addEventListener("click", handleConfirmBooking);

    document.getElementById("closeConfirmModal").addEventListener("click", () => {
      document.getElementById("confirmationModal").classList.add("is-hidden");
    });
    document.getElementById("confirmDoneBtn").addEventListener("click", () => {
      document.getElementById("confirmationModal").classList.add("is-hidden");
    });
    document.getElementById("confirmGoSessionsBtn").addEventListener("click", () => {
      document.getElementById("confirmationModal").classList.add("is-hidden");
      switchTab("sessions");
    });

    document.getElementById("closeRatingModal").addEventListener("click", () => {
      document.getElementById("ratingModal").classList.add("is-hidden");
    });
    document.getElementById("cancelRatingModal").addEventListener("click", () => {
      document.getElementById("ratingModal").classList.add("is-hidden");
    });
    document.querySelectorAll("#starPicker .star-btn").forEach((btn) => {
      btn.addEventListener("click", () => updateStarPickerUI(Number(btn.dataset.star)));
    });
    document.getElementById("submitRatingBtn").addEventListener("click", handleSubmitRating);

    document.getElementById("closeEditOfferModal").addEventListener("click", () => {
      document.getElementById("editOfferModal").classList.add("is-hidden");
    });
    document.getElementById("cancelEditOfferModal").addEventListener("click", () => {
      document.getElementById("editOfferModal").classList.add("is-hidden");
    });

    document.getElementById("closeSessionDetailModal").addEventListener("click", () => {
      document.getElementById("sessionDetailModal").classList.add("is-hidden");
    });
    document.getElementById("closeSessionDetailBtn").addEventListener("click", () => {
      document.getElementById("sessionDetailModal").classList.add("is-hidden");
    });
    document.getElementById("sessionDetailGoListBtn").addEventListener("click", () => {
      document.getElementById("sessionDetailModal").classList.add("is-hidden");
      ui.sessionsView = "list";
      document.querySelectorAll("#sessionsViewToggle .pill-filter").forEach((b) => {
        b.classList.toggle("is-active", b.dataset.sessionsView === "list");
      });
      switchTab("sessions");
      renderSessions();
    });

    // Backdrop click closes any open modal
    document.querySelectorAll(".modal-backdrop").forEach((backdrop) => {
      backdrop.addEventListener("click", (e) => {
        if (e.target !== backdrop) return;
        if (backdrop.id === "bookingModal") closeBookingModal();
        else backdrop.classList.add("is-hidden");
      });
    });

    // Keyboard activation for accessible role="button" cards
    document.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        const active = document.activeElement;
        if (active && active.matches('.overview-card[data-jump-tab], .skill-card[data-offer-id]:not(.is-fully-booked), .rec-card[data-offer-id]')) {
          e.preventDefault();
          active.click();
          return;
        }
      }
      if (e.key === "Escape") {
        closeBookingModal();
        closeResetModal();
        document.getElementById("confirmationModal").classList.add("is-hidden");
        document.getElementById("ratingModal").classList.add("is-hidden");
        document.getElementById("editOfferModal").classList.add("is-hidden");
        document.getElementById("sessionDetailModal").classList.add("is-hidden");
      }
    });
  }

  // --- Boot Async with IndexedDB Hydration ---
  async function boot() {
    await Engine.init(Date.now());
    const params = new URLSearchParams(window.location.search);
    const paramMember = params.get("member");
    if (paramMember) Engine.setActiveMember(paramMember);

    const paramTheme = params.get("theme");
    if (paramTheme === "dark" || paramTheme === "light") {
      Engine.setTheme(paramTheme);
    }
    applyTheme(Engine.getTheme());

    resetDraftSlots();
    bindEvents();
    renderAll();

    const paramScreen = params.get("screen");
    if (paramScreen && ["marketplace", "wallet", "sessions", "mentor"].includes(paramScreen)) {
      switchTab(paramScreen);
    }
    if (params.get("view") === "calendar") {
      ui.sessionsView = "calendar";
      document.querySelectorAll("#sessionsViewToggle .pill-filter").forEach((b) => {
        b.classList.toggle("is-active", b.dataset.sessionsView === "calendar");
      });
      renderSessions();
    }
    if (params.get("mode") === "showcase") {
      setViewMode("showcase");
    }

    setInterval(() => {
      renderHeaderAndOverview();
      renderSessions();
      renderMentorDesk();
    }, 30000);
  }

  boot();
})();
