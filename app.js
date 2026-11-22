// ==========================================
// 1. SUPABASE CONFIGURATION
// ==========================================
// Paste your existing Supabase project's URL and Anon Key below:
const SUPABASE_URL = "https://zgkqexzaplzdyuilmhoj.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_M_0gphmqtXHzfMCvPQplrg_G9x74TC7";

const supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

// ==========================================
// 2. STATE & FIRM SPECIFICATIONS
// ==========================================
const USD_TO_INR = 84.5;
let showINR = false;
let accounts = [];
let logs = [];
let activeTabFirm = "TakeProfitTrader";

const [nyInitYear, nyInitMonth] = getTodayISO().split("-").map(Number);
let calYear = nyInitYear;
let calMonth = nyInitMonth - 1; // 0-indexed

// Firm Rules & Fee Cuts:
// - TakeProfitTrader: 25K start, $1,500 mandatory buffer, $2,000 personal buffer, 20% firm fee (80% trader)
// - Lucid: 50K start, $2,000 buffer, 10% firm fee (90% trader)
// - Tradeify: 50K start, $2,100 buffer, 10% firm fee (90% trader)
const FIRM_CONFIG = {
  TakeProfitTrader: {
    size: 25000,
    firmBuffer: 1500,
    personalBuffer: 2000,
    firmCutPct: 0.20,
    defaultPrefix: "TPT-25K-"
  },
  Lucid: {
    size: 50000,
    firmBuffer: 2000,
    personalBuffer: 2000,
    firmCutPct: 0.10,
    defaultPrefix: "LUCID-50K-"
  },
  Tradeify: {
    size: 50000,
    firmBuffer: 2100,
    personalBuffer: 2100,
    firmCutPct: 0.10,
    defaultPrefix: "TRADEIFY-50K-"
  }
};

// ==========================================
// 3. HELPERS (NEW YORK EST/EDT TRADING DATE)
// ==========================================
function formatMoney(amount, showPlus = false) {
  const val = showINR ? Number(amount) * USD_TO_INR : Number(amount);
  const symbol = showINR ? "₹" : "$";
  const formatted = Math.abs(val).toLocaleString("en-US", {
    minimumFractionDigits: showINR ? 0 : 2,
    maximumFractionDigits: showINR ? 0 : 2
  });

  if (val < 0) return `-${symbol}${formatted}`;
  if (showPlus && val > 0) return `+${symbol}${formatted}`;
  return `${symbol}${formatted}`;
}

// Returns YYYY-MM-DD in America/New_York (handles EST & EDT automatically)
function getTodayISO() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(new Date());

  const year = parts.find((p) => p.type === "year").value;
  const month = parts.find((p) => p.type === "month").value;
  const day = parts.find((p) => p.type === "day").value;
  return `${year}-${month}-${day}`;
}

// Displays formatted NY trading date on the top 3 firm cards (e.g., "21 NOV 2026 (NY)")
function getFormattedHeaderDate() {
  const formatted = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    day: "2-digit",
    month: "short",
    year: "numeric"
  }).format(new Date()).toUpperCase();

  return `${formatted} (NY)`;
}

// ==========================================
// 4. LOAD DATA FROM SUPABASE
// ==========================================
async function loadData() {
  const { data: accData, error: accErr } = await supabaseClient
    .from("prop_accounts")
    .select("*")
    .order("slot_index", { ascending: true });

  const { data: logData, error: logErr } = await supabaseClient
    .from("prop_logs")
    .select("*")
    .order("trade_date", { ascending: false })
    .order("created_at", { ascending: false });

  if (accErr) console.error("Accounts fetch error:", accErr.message);
  if (logErr) console.error("Logs fetch error:", logErr.message);

  accounts = accData || [];
  logs = logData || [];

  if (accounts.length === 0) {
    openSetupWizard(true);
  } else {
    renderAll();
  }
}

// ==========================================
// 5. ONBOARDING / 15-ACCOUNT SETUP WIZARD
// ==========================================
function openSetupWizard(isMandatory = false) {
  const closeBtn = document.getElementById("closeSetupBtn");
  if (isMandatory) {
    closeBtn.classList.add("hidden");
  } else {
    closeBtn.classList.remove("hidden");
  }

  renderSetupInputs("TakeProfitTrader", "setupInputsTPT");
  renderSetupInputs("Lucid", "setupInputsLucid");
  renderSetupInputs("Tradeify", "setupInputsTradeify");

  document.getElementById("setupModal").classList.remove("hidden");
}

function renderSetupInputs(firm, containerId) {
  const container = document.getElementById(containerId);
  container.innerHTML = "";
  const existing = accounts.filter((a) => a.firm === firm).sort((a, b) => a.slot_index - b.slot_index);

  for (let i = 1; i <= 5; i++) {
    const match = existing.find((a) => a.slot_index === i);
    const val = match ? match.name : `${FIRM_CONFIG[firm].defaultPrefix}0${i}`;
    const input = document.createElement("input");
    input.type = "text";
    input.required = true;
    input.dataset.firm = firm;
    input.dataset.slot = i;
    input.dataset.id = match ? match.id : "";
    input.value = val;
    input.placeholder = `Account #${i} Name / ID`;
    container.appendChild(input);
  }
}

document.getElementById("setupForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const inputs = document.querySelectorAll("#setupForm input[data-firm]");

  for (const inp of inputs) {
    const firm = inp.dataset.firm;
    const slot = parseInt(inp.dataset.slot, 10);
    const existingId = inp.dataset.id;
    const name = inp.value.trim();
    const cfg = FIRM_CONFIG[firm];

    if (existingId) {
      await supabaseClient.from("prop_accounts").update({ name }).eq("id", existingId);
    } else {
      await supabaseClient.from("prop_accounts").insert([
        {
          slot_index: slot,
          name,
          firm,
          account_size: cfg.size,
          starting_balance: cfg.size,
          current_balance: cfg.size,
          firm_buffer: cfg.firmBuffer,
          personal_buffer: cfg.personalBuffer,
          profit_split: 1 - cfg.firmCutPct
        }
      ]);
    }
  }

  document.getElementById("setupModal").classList.add("hidden");
  await loadData();
});

// ==========================================
// 6. RENDER TOP 3 FIRM SUMMARY CARDS
// ==========================================
function renderFirmSummaryCards() {
  const today = getTodayISO();
  const formattedDate = getFormattedHeaderDate();

  document.querySelectorAll(".js-header-date").forEach((el) => {
    el.textContent = formattedDate;
  });

  renderSingleFirmSummary("TakeProfitTrader", "summaryListTPT", "summaryTotalTPT", today);
  renderSingleFirmSummary("Lucid", "summaryListLucid", "summaryTotalLucid", today);
  renderSingleFirmSummary("Tradeify", "summaryListTradeify", "summaryTotalTradeify", today);
}

function renderSingleFirmSummary(firm, listId, totalId, today) {
  const listEl = document.getElementById(listId);
  const totalEl = document.getElementById(totalId);
  listEl.innerHTML = "";

  const firmAccs = accounts
    .filter((a) => a.firm === firm)
    .sort((a, b) => a.slot_index - b.slot_index);

  let firmTodayTotal = 0;

  firmAccs.forEach((acc) => {
    const todayLogs = logs.filter(
      (l) => l.account_id === acc.id && l.trade_date === today && l.status !== "Withdrawn"
    );
    const accTodayPnl = todayLogs.reduce((sum, l) => sum + Number(l.pnl), 0);
    firmTodayTotal += accTodayPnl;

    const dotClass = todayLogs.length > 0 ? "dot-deposited" : "dot-idle";

    const row = document.createElement("div");
    row.className = "summary-row";
    row.innerHTML = `
      <div class="summary-row-left">
        <span class="status-dot ${dotClass}"></span>
        <span>${acc.name}</span>
      </div>
      <strong class="${accTodayPnl > 0 ? "text-green" : accTodayPnl < 0 ? "text-red" : ""}">
        ${formatMoney(accTodayPnl, true)}
      </strong>
    `;
    listEl.appendChild(row);
  });

  totalEl.textContent = formatMoney(firmTodayTotal, true);
  totalEl.className = firmTodayTotal > 0 ? "text-green" : firmTodayTotal < 0 ? "text-red" : "";
}

// ==========================================
// 7. RENDER FIRM TABS & 5 ACCOUNT CARDS
// ==========================================
function renderActiveFirmTab() {
  const grid = document.getElementById("tabAccountsGrid");
  const aggPill = document.getElementById("tabAggregateInfo");
  grid.innerHTML = "";

  const firmAccs = accounts
    .filter((a) => a.firm === activeTabFirm)
    .sort((a, b) => a.slot_index - b.slot_index);

  let totalFirmEquity = 0;
  let totalFirmNetWithdrawable = 0;

  let fillClass = "fill-tpt";
  if (activeTabFirm === "Lucid") fillClass = "fill-lucid";
  if (activeTabFirm === "Tradeify") fillClass = "fill-tradeify";

  const firmCutPct = FIRM_CONFIG[activeTabFirm]?.firmCutPct ?? 0.10;
  const firmCutLabel = Math.round(firmCutPct * 100);

  firmAccs.forEach((acc) => {
    const startBal = Number(acc.starting_balance);
    const currBal = Number(acc.current_balance);
    const targetBuf = Number(acc.personal_buffer);
    const firmBuf = Number(acc.firm_buffer);

    const totalProfit = currBal - startBal;
    const currentBuffer = Math.max(0, totalProfit);
    const bufferLeft = Math.max(0, targetBuf - currentBuffer);
    const pct = Math.min(100, Math.round((currentBuffer / targetBuf) * 100));

    // Gross withdrawable profit above target buffer
    const grossWithdrawable = Math.max(0, totalProfit - targetBuf);
    // Firm percentage cut (20% TPT, 10% Lucid, 10% Tradeify)
    const firmShare = grossWithdrawable * firmCutPct;
    // Trader net payout after firm split
    const netWithdrawable = grossWithdrawable - firmShare;

    totalFirmEquity += currBal;
    totalFirmNetWithdrawable += netWithdrawable;

    const bufferNote =
      acc.firm === "TakeProfitTrader"
        ? `Firm Min: ${formatMoney(firmBuf)} • Target: ${formatMoney(targetBuf)}`
        : `Required Buffer: ${formatMoney(targetBuf)}`;

    const card = document.createElement("div");
    card.className = "account-detail-card";
    card.innerHTML = `
      <div class="acc-card-top">
        <span class="acc-name">${acc.name}</span>
        <button class="acc-edit-btn" onclick="openEditAccount('${acc.id}')">Edit</button>
      </div>

      <div class="metric-pair">
        <div class="metric-item">
          <span>Current Equity</span>
          <strong>${formatMoney(currBal)}</strong>
        </div>
        <div class="metric-item">
          <span>Total Profit</span>
          <strong class="${totalProfit > 0 ? "text-green" : totalProfit < 0 ? "text-red" : ""}">
            ${formatMoney(totalProfit, true)}
          </strong>
        </div>
      </div>

      <div class="buffer-section">
        <div class="buffer-top-row">
          <span>Buffer: <strong>${formatMoney(currentBuffer)}</strong> / ${formatMoney(targetBuf)}</span>
          <span>${bufferLeft > 0 ? `${formatMoney(bufferLeft)} left` : "Filled ✓"}</span>
        </div>
        <div class="progress-bar-bg">
          <div class="progress-bar-fill ${pct >= 100 ? "fill-complete" : fillClass}" style="width: ${pct}%"></div>
        </div>
        <div class="buffer-sub-row">
          <span>${bufferNote}</span>
          <span>${pct}%</span>
        </div>
      </div>

      <div class="split-breakdown-box">
        <span>Firm Cut (${firmCutLabel}%): <strong>${formatMoney(firmShare)}</strong></span>
        <span>Gross Excess: <strong>${formatMoney(grossWithdrawable)}</strong></span>
      </div>

      <div class="withdraw-banner ${grossWithdrawable > 0 ? "withdraw-ready" : "withdraw-locked"}">
        <div>
          <div style="font-size:0.7rem; opacity:0.85;">Your Payout (${100 - firmCutLabel}%)</div>
          <strong style="font-size:1rem;">${formatMoney(netWithdrawable)}</strong>
        </div>
        ${
          grossWithdrawable > 0
            ? `<button class="btn-withdraw" onclick="openWithdrawModal('${acc.id}')">Withdraw</button>`
            : `<span style="font-size:0.75rem;">Buffer Locked</span>`
        }
      </div>
    `;
    grid.appendChild(card);
  });

  aggPill.innerHTML = `
    <span>Combined Equity: <strong>${formatMoney(totalFirmEquity)}</strong></span>
    <span>Net Withdrawable: <strong class="text-green">${formatMoney(totalFirmNetWithdrawable)}</strong></span>
  `;
}

// ==========================================
// 8. WITHDRAW PROFIT ACTION (NET AFTER FIRM CUT)
// ==========================================
window.openWithdrawModal = function (accId) {
  const acc = accounts.find((a) => a.id === accId);
  if (!acc) return;

  const totalProfit = Number(acc.current_balance) - Number(acc.starting_balance);
  const maxGrossWithdrawable = Math.max(0, totalProfit - Number(acc.personal_buffer));
  const firmCutPct = FIRM_CONFIG[acc.firm]?.firmCutPct ?? 0.10;
  const traderKeepPct = 1 - firmCutPct;
  const maxNetPayout = maxGrossWithdrawable * traderKeepPct;

  document.getElementById("withdrawModalTitle").textContent = `Withdraw — ${acc.name}`;
  document.getElementById("withdrawAccId").value = acc.id;

  const amountInput = document.getElementById("withdrawAmount");
  amountInput.value = maxNetPayout.toFixed(2);
  amountInput.max = maxNetPayout.toFixed(2);

  document.getElementById("withdrawHelperText").textContent =
    `Max Net Payout (${Math.round(traderKeepPct * 100)}% after ${Math.round(firmCutPct * 100)}% firm cut): $${maxNetPayout.toFixed(2)}`;

  const updateGrossPreview = () => {
    const netVal = parseFloat(amountInput.value) || 0;
    const grossToDeduct = netVal / traderKeepPct;
    document.getElementById("withdrawGrossPreview").textContent =
      `Gross equity deducted from account: $${grossToDeduct.toFixed(2)}`;
  };

  amountInput.oninput = updateGrossPreview;
  updateGrossPreview();

  document.getElementById("withdrawModal").classList.remove("hidden");
};

document.getElementById("withdrawForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const accId = document.getElementById("withdrawAccId").value;
  const netPayoutEntered = parseFloat(document.getElementById("withdrawAmount").value);
  const acc = accounts.find((a) => a.id === accId);

  if (!acc || isNaN(netPayoutEntered) || netPayoutEntered <= 0) return;

  const firmCutPct = FIRM_CONFIG[acc.firm]?.firmCutPct ?? 0.10;
  const traderKeepPct = 1 - firmCutPct;

  const grossDeduction = Number((netPayoutEntered / traderKeepPct).toFixed(2));
  const newEquity = Number((Number(acc.current_balance) - grossDeduction).toFixed(2));
  const newWithdrawnTotal = Number((Number(acc.total_withdrawn || 0) + netPayoutEntered).toFixed(2));

  // 1. Update account equity and cumulative withdrawn total
  await supabaseClient
    .from("prop_accounts")
    .update({
      current_balance: newEquity,
      total_withdrawn: newWithdrawnTotal
    })
    .eq("id", accId);

  // 2. Record withdrawal in prop_logs so it appears on the calendar date
  await supabaseClient.from("prop_logs").insert([
    {
      account_id: accId,
      trade_date: getTodayISO(),
      pnl: netPayoutEntered,
      status: "Withdrawn"
    }
  ]);

  document.getElementById("withdrawModal").classList.add("hidden");
  await loadData();
});

// ==========================================
// 9. RENDER MONTHLY DAILY PROFIT CALENDAR (BEFORE CUT, AFTER CUT & WITHDRAWN)
// ==========================================
function renderCalendar() {
  const grid = document.getElementById("calendarGrid");
  const label = document.getElementById("calendarMonthLabel");
  grid.innerHTML = "";

  const monthNames = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December"
  ];
  label.textContent = `${monthNames[calMonth]} ${calYear}`;

  const firstDayOfWeek = new Date(calYear, calMonth, 1).getDay();
  const daysInMonth = new Date(calYear, calMonth + 1, 0).getDate();
  const todayStr = getTodayISO();

  let monthGross = 0;
  let monthNet = 0;
  let monthWithdrawn = 0;

  for (let i = 0; i < firstDayOfWeek; i++) {
    const empty = document.createElement("div");
    empty.className = "cal-day empty";
    grid.appendChild(empty);
  }

  for (let day = 1; day <= daysInMonth; day++) {
    const mm = String(calMonth + 1).padStart(2, "0");
    const dd = String(day).padStart(2, "0");
    const dateStr = `${calYear}-${mm}-${dd}`;

    const dayLogs = logs.filter((l) => l.trade_date === dateStr);
    const tradeLogs = dayLogs.filter((l) => l.status !== "Withdrawn");
    const withdrawLogs = dayLogs.filter((l) => l.status === "Withdrawn");

    // Calculate Before Cut (Gross) and After Cut (Net using each account's firm split)
    let dayGross = 0;
    let dayNet = 0;
    tradeLogs.forEach((l) => {
      const pnl = Number(l.pnl);
      const acc = accounts.find((a) => a.id === l.account_id);
      const keepPct = acc ? 1 - (FIRM_CONFIG[acc.firm]?.firmCutPct ?? 0.10) : 0.90;
      dayGross += pnl;
      dayNet += pnl > 0 ? pnl * keepPct : pnl; // Full loss applies if negative
    });

    const dayWithdrawn = withdrawLogs.reduce((sum, l) => sum + Number(l.pnl), 0);

    monthGross += dayGross;
    monthNet += dayNet;
    monthWithdrawn += dayWithdrawn;

    const cell = document.createElement("div");
    cell.className = "cal-day";
    if (dateStr === todayStr) cell.classList.add("today-cell");
    if (tradeLogs.length > 0 && dayGross > 0) cell.classList.add("profit-day");
    if (tradeLogs.length > 0 && dayGross < 0) cell.classList.add("loss-day");

    let metricsHtml = `<span class="cal-meta" style="opacity:0.35">—</span>`;
    if (tradeLogs.length > 0 || dayWithdrawn > 0) {
      metricsHtml = `<div class="cal-metrics">`;
      if (tradeLogs.length > 0) {
        const cls = dayGross >= 0 ? "text-green" : "text-red";
        metricsHtml += `
          <div class="cal-line">
            <span>Gross</span>
            <strong class="${cls}">${formatMoney(dayGross, true)}</strong>
          </div>
          <div class="cal-line">
            <span>Net</span>
            <strong class="${cls}">${formatMoney(dayNet, true)}</strong>
          </div>
        `;
      }
      if (dayWithdrawn > 0) {
        metricsHtml += `<div class="cal-withdrawn-tag">Out: ${formatMoney(dayWithdrawn)}</div>`;
      }
      metricsHtml += `</div>`;
    }

    cell.innerHTML = `
      <span class="cal-date-num">${day}</span>
      ${metricsHtml}
    `;

    cell.addEventListener("click", () => openDayDetails(dateStr));
    grid.appendChild(cell);
  }

  // Update Monthly Header Totals
  const grossEl = document.getElementById("calMonthGross");
  grossEl.textContent = formatMoney(monthGross, true);
  grossEl.className = monthGross >= 0 ? "text-green" : "text-red";

  const netEl = document.getElementById("calMonthNet");
  netEl.textContent = formatMoney(monthNet, true);
  netEl.className = monthNet >= 0 ? "text-green" : "text-red";

  document.getElementById("calMonthWithdrawn").textContent = formatMoney(monthWithdrawn);
}

function openDayDetails(dateStr) {
  const dayLogs = logs.filter((l) => l.trade_date === dateStr);
  document.getElementById("dayModalTitle").textContent = `Activity on ${dateStr}`;
  const body = document.getElementById("dayModalBody");
  body.innerHTML = "";

  if (dayLogs.length === 0) {
    body.innerHTML = `<p class="subtitle">No trades or withdrawals logged on this date.</p>`;
  } else {
    dayLogs.forEach((log) => {
      const acc = accounts.find((a) => a.id === log.account_id);
      const isWithdrawal = log.status === "Withdrawn";
      const pnl = Number(log.pnl);
      const keepPct = acc ? 1 - (FIRM_CONFIG[acc.firm]?.firmCutPct ?? 0.10) : 0.90;
      const netVal = pnl > 0 ? pnl * keepPct : pnl;

      const item = document.createElement("div");
      item.className = "day-log-item";
      item.innerHTML = `
        <div>
          <strong>${acc ? acc.name : "Account"}</strong>
          <div style="font-size:0.75rem; color:var(--text-muted)">
            ${isWithdrawal ? "Payout Withdrawn (Net)" : `Net After Cut: ${formatMoney(netVal, true)}`}
          </div>
        </div>
        <div style="display:flex; align-items:center; gap:0.75rem;">
          <strong class="${isWithdrawal || pnl >= 0 ? "text-green" : "text-red"}">
            ${isWithdrawal ? `Out: ${formatMoney(pnl)}` : `Gross: ${formatMoney(pnl, true)}`}
          </strong>
          <button class="acc-edit-btn" style="color:var(--red)" onclick="deleteLogEntry('${log.id}', '${dateStr}')">Delete</button>
        </div>
      `;
      body.appendChild(item);
    });
  }

  document.getElementById("dayModal").classList.remove("hidden");
}

window.deleteLogEntry = async function (logId, dateStr) {
  const log = logs.find((l) => l.id === logId);
  if (!log || !confirm("Delete this entry and revert account balance?")) return;

  const acc = accounts.find((a) => a.id === log.account_id);
  if (acc) {
    if (log.status === "Withdrawn") {
      const firmCutPct = FIRM_CONFIG[acc.firm]?.firmCutPct ?? 0.10;
      const grossRestore = Number((Number(log.pnl) / (1 - firmCutPct)).toFixed(2));
      await supabaseClient
        .from("prop_accounts")
        .update({
          current_balance: Number((Number(acc.current_balance) + grossRestore).toFixed(2)),
          total_withdrawn: Math.max(0, Number((Number(acc.total_withdrawn || 0) - Number(log.pnl)).toFixed(2)))
        })
        .eq("id", acc.id);
    } else {
      const revertedBal = Number(acc.current_balance) - Number(log.pnl);
      await supabaseClient.from("prop_accounts").update({ current_balance: revertedBal }).eq("id", acc.id);
    }
  }

  await supabaseClient.from("prop_logs").delete().eq("id", logId);
  await loadData();
  openDayDetails(dateStr);
};


// ==========================================
// 10. LOG PROFIT MODAL & EDIT ACCOUNT MODAL
// ==========================================
function populateLogCheckboxes() {
  const box = document.getElementById("logAccountCheckboxes");
  box.innerHTML = "";

  const ordered = [...accounts].sort((a, b) => {
    if (a.firm === b.firm) return a.slot_index - b.slot_index;
    return a.firm.localeCompare(b.firm);
  });

  ordered.forEach((acc) => {
    const lbl = document.createElement("label");
    lbl.className = "cb-label";
    lbl.innerHTML = `
      <input type="checkbox" name="logAcc" value="${acc.id}" data-firm="${acc.firm}" />
      <span>${acc.name}</span>
    `;
    box.appendChild(lbl);
  });
}

window.selectFirmAccounts = function (firm) {
  document.querySelectorAll('input[name="logAcc"]').forEach((cb) => {
    if (cb.dataset.firm === firm) cb.checked = true;
  });
};

window.clearSelectedAccounts = function () {
  document.querySelectorAll('input[name="logAcc"]').forEach((cb) => (cb.checked = false));
};

document.getElementById("logForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const checked = Array.from(document.querySelectorAll('input[name="logAcc"]:checked')).map((cb) => cb.value);

  if (checked.length === 0) {
    alert("Please select at least one account.");
    return;
  }

  const tradeDate = document.getElementById("logDate").value;
  const pnl = parseFloat(document.getElementById("logPnl").value);

  for (const accId of checked) {
    const acc = accounts.find((a) => a.id === accId);
    if (!acc) continue;

    await supabaseClient.from("prop_logs").insert([
      { account_id: accId, trade_date: tradeDate, pnl }
    ]);

    const updatedEquity = Number(acc.current_balance) + pnl;
    await supabaseClient
      .from("prop_accounts")
      .update({ current_balance: updatedEquity })
      .eq("id", accId);
  }

  document.getElementById("logModal").classList.add("hidden");
  document.getElementById("logForm").reset();
  await loadData();
});

window.openEditAccount = function (accId) {
  const acc = accounts.find((a) => a.id === accId);
  if (!acc) return;

  document.getElementById("editTitle").textContent = `Edit ${acc.name}`;
  document.getElementById("editAccId").value = acc.id;
  document.getElementById("editAccName").value = acc.name;
  document.getElementById("editCurrBal").value = acc.current_balance;
  document.getElementById("editTargetBuf").value = acc.personal_buffer;

  document.getElementById("editModal").classList.remove("hidden");
};

document.getElementById("editForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const id = document.getElementById("editAccId").value;
  const name = document.getElementById("editAccName").value.trim();
  const current_balance = parseFloat(document.getElementById("editCurrBal").value);
  const personal_buffer = parseFloat(document.getElementById("editTargetBuf").value);

  await supabaseClient
    .from("prop_accounts")
    .update({ name, current_balance, personal_buffer })
    .eq("id", id);

  document.getElementById("editModal").classList.add("hidden");
  await loadData();
});

// ==========================================
// 11. RENDER ALL & UI EVENT LISTENERS
// ==========================================
function renderAll() {
  renderMasterOverview();
  renderFirmSummaryCards();
  renderActiveFirmTab();
  renderCalendar();
  populateLogCheckboxes();
}

document.querySelectorAll(".tab-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    activeTabFirm = btn.dataset.firm;
    document.querySelectorAll(".tab-btn").forEach((b) => {
      b.classList.remove("active-tpt", "active-lucid", "active-tradeify");
    });

    if (activeTabFirm === "TakeProfitTrader") btn.classList.add("active-tpt");
    if (activeTabFirm === "Lucid") btn.classList.add("active-lucid");
    if (activeTabFirm === "Tradeify") btn.classList.add("active-tradeify");

    renderActiveFirmTab();
  });
});

document.getElementById("prevMonthBtn").addEventListener("click", () => {
  calMonth--;
  if (calMonth < 0) {
    calMonth = 11;
    calYear--;
  }
  renderCalendar();
});

document.getElementById("nextMonthBtn").addEventListener("click", () => {
  calMonth++;
  if (calMonth > 11) {
    calMonth = 0;
    calYear++;
  }
  renderCalendar();
});

document.getElementById("currencyToggle").addEventListener("click", (e) => {
  showINR = !showINR;
  e.target.textContent = showINR ? "INR (₹)" : "USD ($)";
  renderAll();
});

document.getElementById("openSetupBtn").addEventListener("click", () => openSetupWizard(false));
document.getElementById("closeSetupBtn").addEventListener("click", () => {
  document.getElementById("setupModal").classList.add("hidden");
});

document.getElementById("openLogModalBtn").addEventListener("click", () => {
  document.getElementById("logDate").value = getTodayISO();
  document.getElementById("logModal").classList.remove("hidden");
});
document.getElementById("closeLogModal").addEventListener("click", () => {
  document.getElementById("logModal").classList.add("hidden");
});
document.getElementById("cancelLogModal").addEventListener("click", () => {
  document.getElementById("logModal").classList.add("hidden");
});

document.getElementById("closeWithdrawModal").addEventListener("click", () => {
  document.getElementById("withdrawModal").classList.add("hidden");
});
document.getElementById("cancelWithdrawModal").addEventListener("click", () => {
  document.getElementById("withdrawModal").classList.add("hidden");
});

document.getElementById("closeEditModal").addEventListener("click", () => {
  document.getElementById("editModal").classList.add("hidden");
});
document.getElementById("cancelEditModal").addEventListener("click", () => {
  document.getElementById("editModal").classList.add("hidden");
});

document.getElementById("closeDayModal").addEventListener("click", () => {
  document.getElementById("dayModal").classList.add("hidden");
});

// ==========================================
// DELETE ALL DATA (RE-AUTHENTICATE WITH PASSWORD)
// ==========================================
const resetDataModal = document.getElementById("resetDataModal");
const resetErrorText = document.getElementById("resetErrorText");

document.getElementById("openResetModalBtn").addEventListener("click", () => {
  resetErrorText.textContent = "";
  document.getElementById("resetDataForm").reset();
  resetDataModal.classList.remove("hidden");
});

document.getElementById("closeResetModal").addEventListener("click", () => {
  resetDataModal.classList.add("hidden");
});

document.getElementById("cancelResetModal").addEventListener("click", () => {
  resetDataModal.classList.add("hidden");
});

document.getElementById("resetDataForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  resetErrorText.textContent = "";

  const password = document.getElementById("resetConfirmPassword").value;
  const confirmBtn = document.getElementById("confirmResetBtn");
  confirmBtn.disabled = true;
  confirmBtn.textContent = "Verifying...";

  try {
    // 1. Get current logged-in user's email
    const { data: { user }, error: userErr } = await supabaseClient.auth.getUser();
    if (userErr || !user || !user.email) {
      throw new Error("Session expired. Please log out and log back in.");
    }

    // 2. Re-authenticate password against Supabase Auth
    const { error: authErr } = await supabaseClient.auth.signInWithPassword({
      email: user.email,
      password
    });

    if (authErr) {
      throw new Error("Incorrect password. Data was not deleted.");
    }

    confirmBtn.textContent = "Deleting Data...";

    // 3. Delete all rows from prop_logs first, then prop_accounts
    const { error: logsDelErr } = await supabaseClient
      .from("prop_logs")
      .delete()
      .not("id", "is", null);

    if (logsDelErr) throw new Error(logsDelErr.message);

    const { error: accDelErr } = await supabaseClient
      .from("prop_accounts")
      .delete()
      .not("id", "is", null);

    if (accDelErr) throw new Error(accDelErr.message);

    // 4. Reset local state & launch fresh 15-account setup wizard
    accounts = [];
    logs = [];
    resetDataModal.classList.add("hidden");
    openSetupWizard(true);
  } catch (err) {
    resetErrorText.textContent = err.message;
  } finally {
    confirmBtn.disabled = false;
    confirmBtn.textContent = "Verify & Delete Everything";
  }
});

// ==========================================
// 12. SUPABASE AUTH SESSION CHECK
// ==========================================
const authGate = document.getElementById("authGate");
const authError = document.getElementById("authError");

document.getElementById("loginForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  authError.textContent = "";
  const email = document.getElementById("loginEmail").value.trim();
  const password = document.getElementById("loginPassword").value;

  const { error } = await supabaseClient.auth.signInWithPassword({ email, password });
  if (error) {
    authError.textContent = error.message;
  } else {
    authGate.classList.add("hidden");
    await loadData();
  }
});

document.getElementById("logoutBtn").addEventListener("click", async () => {
  await supabaseClient.auth.signOut();
  location.reload();
});

async function init() {
  const { data: { session } } = await supabaseClient.auth.getSession();
  if (session) {
    authGate.classList.add("hidden");
    await loadData();
  } else {
    authGate.classList.remove("hidden");
  }
}

// ==========================================
// MASTER EXECUTIVE SUMMARY & DONUT CHART
// ==========================================
// ==========================================
// MASTER EXECUTIVE SUMMARY & DONUT CHART (REAL CASH ONLY)
// ==========================================
function renderMasterOverview() {
  const firms = [
    { key: "TakeProfitTrader", label: "Take Profit Trader", color: "#7c3aed" },
    { key: "Lucid", label: "Lucid Trading", color: "#059669" },
    { key: "Tradeify", label: "Tradeify", color: "#2563eb" }
  ];

  let grandRealNetProfit = 0;
  let grandWithdrawn = 0;
  let grandReady = 0;
  let grandGrossBuffer = 0;

  const firmStats = firms.map((f) => {
    const firmAccs = accounts.filter((a) => a.firm === f.key);
    const firmCutPct = FIRM_CONFIG[f.key]?.firmCutPct ?? 0.10;
    const keepPct = 1 - firmCutPct;

    let withdrawnNet = 0;
    let readyNet = 0;
    let grossBufferLocked = 0;

    firmAccs.forEach((acc) => {
      const startBal = Number(acc.starting_balance);
      const currBal = Number(acc.current_balance);
      const targetBuf = Number(acc.personal_buffer);

      const activeGrossProfit = Math.max(0, currBal - startBal);
      const grossReady = Math.max(0, activeGrossProfit - targetBuf);
      const grossBuffer = Math.min(activeGrossProfit, targetBuf);

      withdrawnNet += Number(acc.total_withdrawn || 0);
      readyNet += grossReady * keepPct;
      grossBufferLocked += grossBuffer;
    });

    // Only count real cash (Already Withdrawn + Ready to Withdraw Now)
    const realNetProfit = withdrawnNet + readyNet;

    grandRealNetProfit += realNetProfit;
    grandWithdrawn += withdrawnNet;
    grandReady += readyNet;
    grandGrossBuffer += grossBufferLocked;

    return {
      ...f,
      realNetProfit,
      withdrawnNet,
      readyNet,
      grossBufferLocked
    };
  });

  // 1. Update Top 4 Master KPI Cards
  document.getElementById("masterTotalNetProfit").textContent = formatMoney(grandRealNetProfit);
  document.getElementById("masterTotalWithdrawn").textContent = formatMoney(grandWithdrawn);
  document.getElementById("masterTotalReady").textContent = formatMoney(grandReady);
  document.getElementById("masterBufferLocked").textContent = formatMoney(grandGrossBuffer);

  // 2. Render SVG Donut Chart (Real Net Profit by Firm)
  const donutContainer = document.getElementById("firmDonutContainer");
  const legendContainer = document.getElementById("firmDonutLegend");
  const radius = 64;
  const circumference = 2 * Math.PI * radius;
  let cumulativeOffset = 0;

  let circlesSvg = "";
  firmStats.forEach((stat) => {
    const share = grandRealNetProfit > 0 ? Math.max(0, stat.realNetProfit) / grandRealNetProfit : 0;
    const dashLength = share * circumference;
    circlesSvg += `
      <circle
        cx="84" cy="84" r="${radius}"
        fill="transparent"
        stroke="${stat.color}"
        stroke-width="22"
        stroke-dasharray="${dashLength} ${circumference}"
        stroke-dashoffset="${-cumulativeOffset}"
        transform="rotate(-90 84 84)"
      />
    `;
    cumulativeOffset += dashLength;
  });

  donutContainer.innerHTML = `
    <svg width="168" height="168" viewBox="0 0 168 168">
      <circle cx="84" cy="84" r="${radius}" fill="transparent" stroke="#e2e8f0" stroke-width="22" />
      ${circlesSvg}
    </svg>
    <div class="donut-center-text">
      <span>REAL NET</span>
      <strong>${formatMoney(grandRealNetProfit)}</strong>
    </div>
  `;

  legendContainer.innerHTML = firmStats
    .map((stat) => {
      const pct = grandRealNetProfit > 0 ? Math.round((stat.realNetProfit / grandRealNetProfit) * 100) : 0;
      return `
        <div class="legend-item">
          <div class="legend-left">
            <span class="legend-dot" style="background:${stat.color}"></span>
            <span>${stat.label}</span>
          </div>
          <div>
            <strong>${formatMoney(stat.realNetProfit)}</strong>
            <small style="color:var(--text-muted)">(${pct}%)</small>
          </div>
        </div>
      `;
    })
    .join("");

  // 3. Render Firm-by-Firm Payout Breakdown Bars (Withdrawn vs Ready to Withdraw)
  const barsContainer = document.getElementById("firmMasterBreakdownList");
  barsContainer.innerHTML = firmStats
    .map((stat) => {
      const total = stat.realNetProfit || 1;
      const wPct = stat.realNetProfit > 0 ? (stat.withdrawnNet / total) * 100 : 0;
      const rPct = stat.realNetProfit > 0 ? (stat.readyNet / total) * 100 : 0;

      return `
        <div class="firm-bar-row">
          <div class="firm-bar-header">
            <strong style="color:${stat.color}">${stat.label}</strong>
            <strong>Real Net Profit: ${formatMoney(stat.realNetProfit)}</strong>
          </div>
          <div class="stacked-track" title="Green: Withdrawn | Blue: Ready to Withdraw">
            <div class="stack-withdrawn" style="width:${wPct}%"></div>
            <div class="stack-ready" style="width:${rPct}%"></div>
          </div>
          <div class="firm-bar-metrics" style="margin-top:0.45rem;">
            <span style="color:#15803d;">● Withdrawn: <strong>${formatMoney(stat.withdrawnNet)}</strong></span>
            <span style="color:#0369a1;">● Left to Withdraw: <strong>${formatMoney(stat.readyNet)}</strong></span>
            <span style="color:#64748b;">🛡️ Locked Buffer: <strong>${formatMoney(stat.grossBufferLocked)}</strong></span>
          </div>
        </div>
      `;
    })
    .join("");
}

init();