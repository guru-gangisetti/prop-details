// ==========================================
// 1. SUPABASE CONFIGURATION
// ==========================================
const SUPABASE_URL = "https://zgkqexzaplzdyuilmhoj.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_M_0gphmqtXHzfMCvPQplrg_G9x74TC7";

const supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

// Firm funded defaults when promoting an eval to funded
const FUNDED_FIRM_CONFIG = {
  TakeProfitTrader: { size: 50000, buffer: 2000, split: 0.80 },
  Lucid: { size: 50000, buffer: 2000, split: 0.90 },
  Tradeify: { size: 50000, buffer: 2100, split: 0.90 }
};

let evalAccounts = [];
let evalLogs = [];
let activeFirmFilter = "ALL";

// ==========================================
// 2. HELPERS (NEW YORK EST/EDT TRADING DATE)
// ==========================================
function formatMoney(amount, showPlus = false) {
  const val = Number(amount);
  const formatted = Math.abs(val).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
  if (val < 0) return `-$${formatted}`;
  if (showPlus && val > 0) return `+$${formatted}`;
  return `$${formatted}`;
}

function getTodayISO() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(new Date());
  const y = parts.find((p) => p.type === "year").value;
  const m = parts.find((p) => p.type === "month").value;
  const d = parts.find((p) => p.type === "day").value;
  return `${y}-${m}-${d}`;
}

function getFormattedHeaderDate() {
  const formatted = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    day: "2-digit",
    month: "short",
    year: "numeric"
  }).format(new Date()).toUpperCase();
  return `${formatted} (NY)`;
}

// Calculates 40% Consistency Rule & Target Eligibility
function evaluateAccountMetrics(acc) {
  const startBal = Number(acc.starting_balance);
  const currBal = Number(acc.current_balance);
  const baseTarget = Number(acc.profit_target); // $3,000
  const consistencyPct = Number(acc.consistency_pct); // 0.40
  const dll = Number(acc.daily_loss_limit); // $1,000

  const totalProfit = currBal - startBal;
  const logsForAcc = evalLogs.filter((l) => l.eval_id === acc.id);

  // Aggregate P&L by NY trading date
  const dailyMap = {};
  logsForAcc.forEach((l) => {
    dailyMap[l.trade_date] = (dailyMap[l.trade_date] || 0) + Number(l.pnl);
  });

  const dailyTotals = Object.values(dailyMap);
  const biggestDay = dailyTotals.length > 0 ? Math.max(0, ...dailyTotals) : 0;

  // Consistency rule: biggest single day cannot exceed 40% of total profit
  const maxAllowedDayAtBase = baseTarget * consistencyPct; // $1,200
  const currentConsistencyPct =
    totalProfit > 0 ? (biggestDay / totalProfit) * 100 : 0;

  // If biggestDay > $1,200, adjusted target increases so biggestDay = 40% of target
  const requiredTarget =
    biggestDay > maxAllowedDayAtBase
      ? biggestDay / consistencyPct
      : baseTarget;

  const remainingToTarget = Math.max(0, requiredTarget - totalProfit);
  const consistencyPassed = biggestDay <= requiredTarget * consistencyPct + 0.01;
  const targetReached = totalProfit >= requiredTarget && consistencyPassed;

  // Today's NY session P&L & DLL room
  const today = getTodayISO();
  const todayPnl = dailyMap[today] || 0;
  const dllUsed = todayPnl < 0 ? Math.abs(todayPnl) : 0;
  const remainingDll = Math.max(0, dll - dllUsed);
  const dllHit = remainingDll <= 0;

  return {
    totalProfit,
    biggestDay,
    currentConsistencyPct,
    requiredTarget,
    remainingToTarget,
    consistencyBroken: biggestDay > maxAllowedDayAtBase,
    targetReached,
    todayPnl,
    remainingDll,
    dllHit
  };
}

// ==========================================
// 3. LOAD & RENDER
// ==========================================
async function loadData() {
  const { data: accData } = await supabaseClient
    .from("eval_accounts")
    .select("*")
    .order("created_at", { ascending: true });

  const { data: logData } = await supabaseClient
    .from("eval_logs")
    .select("*")
    .order("trade_date", { ascending: false });

  evalAccounts = accData || [];
  evalLogs = logData || [];
  renderAll();
}

function renderAll() {
  document.querySelectorAll(".js-header-date").forEach((el) => {
    el.textContent = getFormattedHeaderDate();
  });

  const activeList = evalAccounts.filter((a) => a.status === "Active");
  let readyCount = 0;
  let todayTotalPnl = 0;
  let warningCount = 0;

  activeList.forEach((acc) => {
    const m = evaluateAccountMetrics(acc);
    if (m.targetReached) readyCount++;
    if (m.consistencyBroken) warningCount++;
    todayTotalPnl += m.todayPnl;
  });

  document.getElementById("kpiActiveEvals").textContent = activeList.length;
  document.getElementById("kpiReadyToFund").textContent = readyCount;
  const pnlEl = document.getElementById("kpiEvalTodayPnl");
  pnlEl.textContent = formatMoney(todayTotalPnl, true);
  pnlEl.className = `kpi-num ${todayTotalPnl > 0 ? "text-green" : todayTotalPnl < 0 ? "text-red" : ""}`;
  document.getElementById("kpiConsistencyWarnings").textContent = warningCount;

  renderEvalCards();
  populateLogCheckboxes();
}

function renderEvalCards() {
  const grid = document.getElementById("evalAccountsGrid");
  grid.innerHTML = "";

  const filtered = evalAccounts.filter(
    (a) => a.status === "Active" && (activeFirmFilter === "ALL" || a.firm === activeFirmFilter)
  );

  if (filtered.length === 0) {
    grid.innerHTML = `<div style="grid-column:1/-1; text-align:center; padding:3rem; color:var(--text-muted); background:#fff; border-radius:16px; border:1px solid var(--border-subtle);">
      No active evaluation accounts yet. Click <strong>+ Add Eval Account</strong> to start tracking.
    </div>`;
    return;
  }

  filtered.forEach((acc) => {
    const m = evaluateAccountMetrics(acc);
    const pct = Math.min(100, Math.max(0, Math.round((m.totalProfit / m.requiredTarget) * 100)));

    let fillClass = "fill-tpt";
    if (acc.firm === "Lucid") fillClass = "fill-lucid";
    if (acc.firm === "Tradeify") fillClass = "fill-tradeify";

    const card = document.createElement("div");
    card.className = "account-detail-card";
    card.innerHTML = `
      <div class="acc-card-top">
        <div>
          <span class="firm-tag ${acc.firm === "TakeProfitTrader" ? "tag-tpt" : acc.firm === "Lucid" ? "tag-lucid" : "tag-tradeify"}">${acc.firm}</span>
          <div class="acc-name" style="margin-top:0.25rem;">${acc.name}</div>
        </div>
        <button class="acc-edit-btn" style="color:var(--red);" onclick="deleteEval('${acc.id}')">Delete</button>
      </div>

      <div class="metric-pair">
        <div class="metric-item">
          <span>Current Equity</span>
          <strong>${formatMoney(acc.current_balance)}</strong>
        </div>
        <div class="metric-item">
          <span>Total Profit</span>
          <strong class="${m.totalProfit > 0 ? "text-green" : m.totalProfit < 0 ? "text-red" : ""}">
            ${formatMoney(m.totalProfit, true)}
          </strong>
        </div>
      </div>

      <div class="buffer-section">
        <div class="buffer-top-row">
          <span>Target: <strong>${formatMoney(Math.max(0, m.totalProfit))}</strong> / ${formatMoney(m.requiredTarget)}</span>
          <span>${m.remainingToTarget > 0 ? `${formatMoney(m.remainingToTarget)} left` : "Target Hit ✓"}</span>
        </div>
        <div class="progress-bar-bg">
          <div class="progress-bar-fill ${m.targetReached ? "fill-complete" : fillClass}" style="width:${pct}%"></div>
        </div>
        <div class="buffer-sub-row">
          <span>Today: <strong class="${m.todayPnl >= 0 ? "text-green" : "text-red"}">${formatMoney(m.todayPnl, true)}</strong></span>
          <span>${pct}%</span>
        </div>
      </div>

      <div class="risk-guardrail-box ${m.dllHit ? "risk-box-danger" : m.consistencyBroken ? "risk-box-caution" : "risk-box-ready"}">
        <div class="risk-top-line">
          <span class="risk-pill-tag">${m.dllHit ? "DLL HIT" : m.consistencyBroken ? "CONSISTENCY ALERT" : "40% RULE OK"}</span>
          <span>DLL Left: <strong>${formatMoney(m.remainingDll)}</strong></span>
        </div>
        <div class="risk-sub-line">
          <span>Best Day: <strong>${formatMoney(m.biggestDay)}</strong></span>
          <span>${m.totalProfit > 0 ? `${m.currentConsistencyPct.toFixed(1)}% of total` : "0.0%"}</span>
        </div>
      </div>

      <div class="withdraw-banner ${m.targetReached ? "withdraw-ready" : "withdraw-locked"}">
        <span>${m.targetReached ? "Target Reached!" : "Keep Trading"}</span>
        ${
          m.targetReached
            ? `<button class="btn-withdraw" onclick="openMoveToFunded('${acc.id}')">Move to Funded &rarr;</button>`
            : `<span style="font-size:0.74rem;">$1,200 max/day ideal</span>`
        }
      </div>
    `;
    grid.appendChild(card);
  });
}

function populateLogCheckboxes() {
  const box = document.getElementById("evalAccountCheckboxes");
  box.innerHTML = "";
  const active = evalAccounts.filter((a) => a.status === "Active");

  active.forEach((acc) => {
    const lbl = document.createElement("label");
    lbl.className = "cb-label";
    lbl.innerHTML = `
      <input type="checkbox" name="evalLogAcc" value="${acc.id}" />
      <span>${acc.name} (${acc.firm})</span>
    `;
    box.appendChild(lbl);
  });
}

window.selectAllActiveEvals = function () {
  document.querySelectorAll('input[name="evalLogAcc"]').forEach((cb) => (cb.checked = true));
};

window.clearEvalChecks = function () {
  document.querySelectorAll('input[name="evalLogAcc"]').forEach((cb) => (cb.checked = false));
};

// ==========================================
// 4. ACTIONS (ADD EVAL, LOG P&L, MOVE TO FUNDED)
// ==========================================
document.getElementById("addEvalForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const firm = document.getElementById("evalFirm").value;
  const name = document.getElementById("evalName").value.trim();

  await supabaseClient.from("eval_accounts").insert([
    {
      name,
      firm,
      account_size: 50000,
      starting_balance: 50000,
      current_balance: 50000,
      profit_target: 3000,
      daily_loss_limit: 1000,
      consistency_pct: 0.40,
      status: "Active"
    }
  ]);

  document.getElementById("addEvalModal").classList.add("hidden");
  document.getElementById("addEvalForm").reset();
  await loadData();
});

document.getElementById("logEvalForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const checked = Array.from(document.querySelectorAll('input[name="evalLogAcc"]:checked')).map((cb) => cb.value);
  if (checked.length === 0) {
    alert("Select at least one evaluation account.");
    return;
  }

  const tradeDate = document.getElementById("evalLogDate").value;
  const pnl = parseFloat(document.getElementById("evalLogPnl").value);

  for (const evalId of checked) {
    const acc = evalAccounts.find((a) => a.id === evalId);
    if (!acc) continue;

    await supabaseClient.from("eval_logs").insert([{ eval_id: evalId, trade_date: tradeDate, pnl }]);
    await supabaseClient
      .from("eval_accounts")
      .update({ current_balance: Number(acc.current_balance) + pnl })
      .eq("id", evalId);
  }

  document.getElementById("logEvalModal").classList.add("hidden");
  document.getElementById("logEvalForm").reset();
  await loadData();
});

window.openMoveToFunded = function (evalId) {
  const acc = evalAccounts.find((a) => a.id === evalId);
  if (!acc) return;

  document.getElementById("moveEvalId").value = acc.id;
  document.getElementById("moveFundedTitle").textContent = `Promote ${acc.name} to Funded`;
  document.getElementById("newFundedName").value = acc.name.replace(/eval[-_]?/i, "").trim() || `${acc.firm}-50K`;
  document.getElementById("moveFundedModal").classList.remove("hidden");
};

document.getElementById("moveFundedForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const evalId = document.getElementById("moveEvalId").value;
  const newFundedName = document.getElementById("newFundedName").value.trim();
  const acc = evalAccounts.find((a) => a.id === evalId);
  if (!acc) return;

  const cfg = FUNDED_FIRM_CONFIG[acc.firm] || { size: 50000, buffer: 2000, split: 0.90 };

  // Find next slot_index in prop_accounts for this firm
  const { data: existingFunded } = await supabaseClient
    .from("prop_accounts")
    .select("slot_index")
    .eq("firm", acc.firm);

  const nextSlot = existingFunded && existingFunded.length > 0
    ? Math.max(...existingFunded.map((r) => r.slot_index)) + 1
    : 1;

  // 1. Insert new 50K funded account into main prop_accounts table
  await supabaseClient.from("prop_accounts").insert([
    {
      slot_index: nextSlot,
      name: newFundedName,
      firm: acc.firm,
      account_size: cfg.size,
      starting_balance: cfg.size,
      current_balance: cfg.size,
      firm_buffer: cfg.buffer,
      personal_buffer: cfg.buffer,
      profit_split: cfg.split
    }
  ]);

  // 2. Mark evaluation as Passed so it leaves the active eval board
  await supabaseClient
    .from("eval_accounts")
    .update({ status: "Passed" })
    .eq("id", evalId);

  document.getElementById("moveFundedModal").classList.add("hidden");
  alert(`${newFundedName} has been moved to your Funded Dashboard!`);
  await loadData();
});

window.deleteEval = async function (evalId) {
  if (!confirm("Delete this evaluation account and all its logs?")) return;
  await supabaseClient.from("eval_accounts").delete().eq("id", evalId);
  await loadData();
};

// ==========================================
// 5. UI & AUTH LISTENERS
// ==========================================
document.querySelectorAll(".tab-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    activeFirmFilter = btn.dataset.firm;
    document.querySelectorAll(".tab-btn").forEach((b) => {
      b.classList.remove("active-tpt", "active-lucid", "active-tradeify");
    });
    if (activeFirmFilter === "Lucid") btn.classList.add("active-lucid");
    else if (activeFirmFilter === "Tradeify") btn.classList.add("active-tradeify");
    else btn.classList.add("active-tpt");
    renderEvalCards();
  });
});

document.getElementById("openAddEvalBtn").addEventListener("click", () => {
  document.getElementById("addEvalModal").classList.remove("hidden");
});
document.getElementById("closeAddEvalModal").addEventListener("click", () => {
  document.getElementById("addEvalModal").classList.add("hidden");
});
document.getElementById("cancelAddEvalModal").addEventListener("click", () => {
  document.getElementById("addEvalModal").classList.add("hidden");
});

document.getElementById("openLogEvalBtn").addEventListener("click", () => {
  document.getElementById("evalLogDate").value = getTodayISO();
  document.getElementById("logEvalModal").classList.remove("hidden");
});
document.getElementById("closeLogEvalModal").addEventListener("click", () => {
  document.getElementById("logEvalModal").classList.add("hidden");
});
document.getElementById("cancelLogEvalModal").addEventListener("click", () => {
  document.getElementById("logEvalModal").classList.add("hidden");
});

document.getElementById("closeMoveModal").addEventListener("click", () => {
  document.getElementById("moveFundedModal").classList.add("hidden");
});
document.getElementById("cancelMoveModal").addEventListener("click", () => {
  document.getElementById("moveFundedModal").classList.add("hidden");
});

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

init();