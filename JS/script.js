"use strict";

/* ===== Data loading, calculations and LocalStorage ===== */
(function () {
  const paths = {
    transactions: "Data/transactions.json",
    budgets: "Data/budgets.json",
    savings: "Data/savings.json",
    user: "Data/user.json"
  };
  const currencies = ["INR", "USD", "EUR", "GBP"];
  const storageKey = "lune-personal-finance-v1";
  const expenseCategories = [
    "Food",
    "Shopping",
    "Transportation",
    "Entertainment",
    "Education",
    "Bills & utilities",
    "Health",
    "Other"
  ];
  let state = null;

  function copy(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function requireAmount(value, label) {
    const amount = Number(value);
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new Error(label + " must be greater than zero.");
    }
    return amount;
  }

  function requireState() {
    if (!state) {
      throw new Error("Finance data has not loaded yet.");
    }
    return state;
  }

  function validateData(data) {
    if (!data || !Array.isArray(data.transactions) || !Array.isArray(data.budgets) ||
      !Array.isArray(data.savings) || !data.user || typeof data.user !== "object") {
      throw new Error("Saved finance data is incomplete or invalid.");
    }
    if (!currencies.includes(data.user.currency)) {
      throw new Error("The profile data has an unsupported currency.");
    }
    data.transactions.forEach((transaction) => {
      if (!transaction.id || !["income", "expense"].includes(transaction.type) ||
        !Number.isFinite(Number(transaction.amount)) || Number(transaction.amount) <= 0 ||
        !transaction.title || !transaction.category || !transaction.date) {
        throw new Error("Saved transaction data contains an invalid entry.");
      }
    });
    data.budgets.forEach((budget) => {
      if (!budget.id || !budget.category || !Number.isFinite(Number(budget.limit)) || Number(budget.limit) <= 0) {
        throw new Error("Saved budget data contains an invalid entry.");
      }
    });
    data.savings.forEach((goal) => {
      if (!goal.id || !goal.name || !Number.isFinite(Number(goal.target)) || Number(goal.target) <= 0 ||
        !Number.isFinite(Number(goal.saved)) || Number(goal.saved) < 0 || !goal.targetDate) {
        throw new Error("Saved savings data contains an invalid entry.");
      }
    });
  }

  function persist(nextState) {
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(nextState));
    } catch (error) {
      throw new Error("Could not save changes to browser LocalStorage: " + error.message);
    }
    state = nextState;
  }

  function migrateDefaultUser(currentState) {
    if (!["Aarav Mehta", "Arya Mehta"].includes(currentState.user.name)) {
      return null;
    }

    const nextState = copy(currentState);
    nextState.user.name = "Arya Wangi";
    if (["aarav.mehta@example.com", "arya.mehta@example.com"].includes(nextState.user.email)) {
      nextState.user.email = "arya.wangi@example.com";
    }
    return nextState;
  }

  function commit(change) {
    const nextState = copy(requireState());
    change(nextState);
    validateData(nextState);
    persist(nextState);
  }

  async function fetchJson(path) {
    const response = await fetch(path);
    if (!response.ok) {
      throw new Error("Could not load " + path + " (" + response.status + ").");
    }
    return response.json();
  }

  function makeId(prefix) {
    if (window.crypto && typeof window.crypto.randomUUID === "function") {
      return prefix + "-" + window.crypto.randomUUID();
    }
    return prefix + "-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);
  }

  function monthKey(date) {
    const parsed = new Date(date);
    if (Number.isNaN(parsed.getTime())) {
      throw new Error("A valid date is required.");
    }
    return parsed.getFullYear() + "-" + String(parsed.getMonth() + 1).padStart(2, "0");
  }

  function currentMonthKey() {
    return monthKey(new Date());
  }

  function selectMonth(entries, key) {
    return entries.filter((entry) => typeof entry.date === "string" && entry.date.slice(0, 7) === key);
  }

  function sum(entries, type) {
    return entries
      .filter((entry) => !type || entry.type === type)
      .reduce((total, entry) => total + Number(entry.amount || 0), 0);
  }

  async function load() {
    if (state) {
      return getSnapshot();
    }

    const saved = window.localStorage.getItem(storageKey);
    if (saved !== null) {
      try {
        state = JSON.parse(saved);
      } catch (error) {
        throw new Error("Saved LUNÉ data could not be read from LocalStorage: " + error.message);
      }
      validateData(state);
      const migratedState = migrateDefaultUser(state);
      if (migratedState) {
        persist(migratedState);
      }
      return getSnapshot();
    }

    const [transactions, budgets, savings, user] = await Promise.all([
      fetchJson(paths.transactions),
      fetchJson(paths.budgets),
      fetchJson(paths.savings),
      fetchJson(paths.user)
    ]);

    const initialData = { transactions, budgets, savings, user };
    validateData(initialData);
    persist(initialData);
    return getSnapshot();
  }

  function getSnapshot() {
    const current = requireState();
    return copy(current);
  }

  function getTransactions() {
    return requireState().transactions
      .slice()
      .sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
  }

  function getBudgets() {
    return copy(requireState().budgets);
  }

  function getSavings() {
    return copy(requireState().savings);
  }

  function getUser() {
    return copy(requireState().user);
  }

  function formatCurrency(amount) {
    const user = requireState().user;
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: user.currency,
      maximumFractionDigits: 0
    }).format(Number(amount) || 0);
  }

  function getMonthlyTransactions(key) {
    return selectMonth(requireState().transactions, key || currentMonthKey());
  }

  function getSummary(key) {
    const current = requireState();
    const monthTransactions = selectMonth(current.transactions, key || currentMonthKey());
    const income = sum(monthTransactions, "income");
    const expenses = sum(monthTransactions, "expense");
    const allTimeNet = current.transactions.reduce((total, transaction) => {
      const amount = Number(transaction.amount) || 0;
      return total + (transaction.type === "income" ? amount : -amount);
    }, 0);

    return {
      balance: Number(current.user.openingBalance || 0) + allTimeNet,
      income,
      expenses,
      savings: current.savings.reduce((total, goal) => total + Number(goal.saved || 0), 0),
      monthlyNet: income - expenses,
      transactionCount: monthTransactions.length
    };
  }

  function getCategoryExpenses(key) {
    const totals = new Map();
    getMonthlyTransactions(key).forEach((transaction) => {
      if (transaction.type !== "expense") {
        return;
      }
      totals.set(transaction.category, (totals.get(transaction.category) || 0) + Number(transaction.amount));
    });
    return Array.from(totals, ([category, amount]) => ({ category, amount }))
      .sort((a, b) => b.amount - a.amount);
  }

  function getMonthlyTrend(count) {
    const months = [];
    const now = new Date();
    const monthCount = Math.max(1, Math.min(24, Number(count) || 6));

    for (let offset = monthCount - 1; offset >= 0; offset -= 1) {
      const date = new Date(now.getFullYear(), now.getMonth() - offset, 1);
      const key = monthKey(date);
      const entries = selectMonth(requireState().transactions, key);
      months.push({
        key,
        label: new Intl.DateTimeFormat("en-IN", { month: "short" }).format(date),
        income: sum(entries, "income"),
        expenses: sum(entries, "expense")
      });
    }
    return months;
  }

  function addTransaction(details) {
    requireState();
    if (!details || !["income", "expense"].includes(details.type)) {
      throw new Error("Choose income or expense for the transaction.");
    }
    if (!String(details.title || "").trim() || !String(details.category || "").trim()) {
      throw new Error("Transaction title and category are required.");
    }
    const date = String(details.date || "");
    monthKey(date);
    const transaction = {
      id: makeId("tx"),
      title: String(details.title).trim(),
      type: details.type,
      amount: requireAmount(details.amount, "Amount"),
      category: String(details.category).trim(),
      date,
      method: String(details.method || "Other"),
      description: String(details.description || "").trim()
    };
    commit((nextState) => {
      nextState.transactions.push(transaction);
    });
    return copy(transaction);
  }

  function updateTransaction(id, details) {
    const current = requireState();
    const index = current.transactions.findIndex((entry) => entry.id === id);
    if (index < 0) {
      throw new Error("The transaction could not be found.");
    }
    const previous = current.transactions[index];
    const updated = {
      ...previous,
      ...details,
      title: String(details.title || "").trim(),
      amount: requireAmount(details.amount, "Amount"),
      category: String(details.category || "").trim(),
      date: String(details.date || ""),
      description: String(details.description || "").trim()
    };
    if (!updated.title || !updated.category || !["income", "expense"].includes(updated.type)) {
      throw new Error("Complete the required transaction details.");
    }
    monthKey(updated.date);
    commit((nextState) => {
      nextState.transactions[index] = updated;
    });
    return copy(updated);
  }

  function deleteTransaction(id) {
    const current = requireState();
    const index = current.transactions.findIndex((entry) => entry.id === id);
    if (index < 0) {
      throw new Error("The transaction could not be found.");
    }
    commit((nextState) => {
      nextState.transactions.splice(index, 1);
    });
  }

  function saveBudget(category, limit) {
    const current = requireState();
    const normalizedCategory = String(category || "").trim();
    if (!expenseCategories.includes(normalizedCategory)) {
      throw new Error("Choose a supported budget category.");
    }
    const amount = requireAmount(limit, "Budget limit");
    const existing = current.budgets.find((budget) => budget.category === normalizedCategory);
    const budget = existing
      ? { ...existing, limit: amount }
      : { id: makeId("budget"), category: normalizedCategory, limit: amount };
    commit((nextState) => {
      const index = nextState.budgets.findIndex((item) => item.category === normalizedCategory);
      if (index >= 0) {
        nextState.budgets[index] = budget;
      } else {
        nextState.budgets.push(budget);
      }
    });
    return copy(budget);
  }

  function deleteBudget(id) {
    const current = requireState();
    const index = current.budgets.findIndex((budget) => budget.id === id);
    if (index < 0) {
      throw new Error("The budget could not be found.");
    }
    commit((nextState) => {
      nextState.budgets.splice(index, 1);
    });
  }

  function addSavingsGoal(details) {
    requireState();
    const name = String(details.name || "").trim();
    const targetDate = String(details.targetDate || "");
    monthKey(targetDate);
    if (!name) {
      throw new Error("Give your savings goal a name.");
    }
    const goal = {
      id: makeId("goal"),
      name,
      target: requireAmount(details.target, "Target amount"),
      saved: Math.max(0, Number(details.saved) || 0),
      targetDate
    };
    commit((nextState) => {
      nextState.savings.push(goal);
    });
    return copy(goal);
  }

  function addToSavingsGoal(id, amount) {
    const current = requireState();
    const goal = current.savings.find((entry) => entry.id === id);
    if (!goal) {
      throw new Error("The savings goal could not be found.");
    }
    const contribution = requireAmount(amount, "Contribution");
    if (Number(goal.saved) + contribution > Number(goal.target)) {
      throw new Error("That contribution is larger than the amount remaining for this goal.");
    }
    const updated = { ...goal, saved: Number(goal.saved) + contribution };
    commit((nextState) => {
      const index = nextState.savings.findIndex((entry) => entry.id === id);
      nextState.savings[index] = updated;
    });
    return copy(updated);
  }

  function deleteSavingsGoal(id) {
    const current = requireState();
    const index = current.savings.findIndex((entry) => entry.id === id);
    if (index < 0) {
      throw new Error("The savings goal could not be found.");
    }
    commit((nextState) => {
      nextState.savings.splice(index, 1);
    });
  }

  function updateUser(updates) {
    const current = requireState();
    const next = { ...current.user, ...updates };
    if (!String(next.name || "").trim()) {
      throw new Error("Your name is required.");
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(next.email || ""))) {
      throw new Error("Enter a valid email address.");
    }
    if (!currencies.includes(next.currency)) {
      throw new Error("Choose a supported currency.");
    }
    next.monthlyIncome = requireAmount(next.monthlyIncome, "Monthly income");
    if (!["light", "dark"].includes(next.theme)) {
      throw new Error("Choose a supported theme.");
    }
    commit((nextState) => {
      nextState.user = next;
    });
    return getUser();
  }

  window.LuneStore = {
    expenseCategories: expenseCategories.slice(),
    currencies: currencies.slice(),
    load,
    getSnapshot,
    getTransactions,
    getBudgets,
    getSavings,
    getUser,
    getSummary,
    getMonthlyTransactions,
    getCategoryExpenses,
    getMonthlyTrend,
    formatCurrency,
    currentMonthKey,
    addTransaction,
    updateTransaction,
    deleteTransaction,
    saveBudget,
    deleteBudget,
    addSavingsGoal,
    addToSavingsGoal,
    deleteSavingsGoal,
    updateUser
  };
})();

/* ===== Canvas charts ===== */
(function () {
  const palette = ["#A78BCB", "#D8C6E9", "#8EA892", "#D7A88E", "#8E9DB5", "#D6C277", "#A9A1B2"];

  function prepare(canvas) {
    if (!(canvas instanceof HTMLCanvasElement)) {
      throw new Error("A chart canvas is required.");
    }
    const bounds = canvas.getBoundingClientRect();
    const width = Math.max(1, bounds.width);
    const height = Math.max(1, bounds.height);
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    const context = canvas.getContext("2d");
    if (!context) {
      throw new Error("This browser could not create a chart canvas.");
    }
    context.scale(ratio, ratio);
    context.clearRect(0, 0, width, height);
    return { context, width, height };
  }

  function drawDonut(canvas, items, formatter) {
    const { context, width, height } = prepare(canvas);
    const positiveItems = items.filter((item) => item.amount > 0);
    const total = positiveItems.reduce((sum, item) => sum + item.amount, 0);
    const centerX = width / 2;
    const centerY = height / 2;
    const radius = Math.min(width, height) * 0.39;
    const lineWidth = Math.max(13, radius * 0.28);

    if (!total) {
      context.beginPath();
      context.arc(centerX, centerY, radius, 0, Math.PI * 2);
      context.strokeStyle = "#EEEAF2";
      context.lineWidth = lineWidth;
      context.stroke();
    } else {
      let angle = -Math.PI / 2;
      positiveItems.forEach((item, index) => {
        const nextAngle = angle + (item.amount / total) * Math.PI * 2;
        context.beginPath();
        context.arc(centerX, centerY, radius, angle, nextAngle);
        context.strokeStyle = palette[index % palette.length];
        context.lineWidth = lineWidth;
        context.lineCap = "butt";
        context.stroke();
        angle = nextAngle;
      });
    }

    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillStyle = "#827A8E";
    context.font = "11px Inter, sans-serif";
    context.fillText("Total spent", centerX, centerY - 9);
    context.fillStyle = "#514263";
    context.font = "600 16px Inter, sans-serif";
    context.fillText(formatter(total), centerX, centerY + 13);
  }

  function drawCashflow(canvas, months, formatter) {
    const { context, width, height } = prepare(canvas);
    const pad = { top: 16, right: 12, bottom: 32, left: 12 };
    const graphWidth = width - pad.left - pad.right;
    const graphHeight = height - pad.top - pad.bottom;
    const maxValue = Math.max(1, ...months.flatMap((month) => [month.income, month.expenses]));
    const groupWidth = graphWidth / Math.max(1, months.length);
    const barWidth = Math.max(5, Math.min(17, groupWidth * 0.25));

    context.font = "10px Inter, sans-serif";
    context.textAlign = "center";
    context.textBaseline = "top";
    context.strokeStyle = "#EEEAF2";
    context.lineWidth = 1;
    for (let row = 0; row <= 3; row += 1) {
      const y = pad.top + (graphHeight / 3) * row;
      context.beginPath();
      context.moveTo(pad.left, y);
      context.lineTo(width - pad.right, y);
      context.stroke();
    }

    months.forEach((month, index) => {
      const center = pad.left + groupWidth * index + groupWidth / 2;
      const incomeHeight = (month.income / maxValue) * graphHeight;
      const expenseHeight = (month.expenses / maxValue) * graphHeight;
      context.fillStyle = "#A78BCB";
      context.fillRect(center - barWidth - 2, pad.top + graphHeight - incomeHeight, barWidth, incomeHeight);
      context.fillStyle = "#D8C6E9";
      context.fillRect(center + 2, pad.top + graphHeight - expenseHeight, barWidth, expenseHeight);
      context.fillStyle = "#827A8E";
      context.fillText(month.label, center, height - pad.bottom + 10);
    });

    canvas.setAttribute(
      "aria-label",
      "Income and expenses by month. " +
        months.map((month) => month.label + ": income " + formatter(month.income) + ", expenses " + formatter(month.expenses)).join("; ")
    );
  }

  window.LuneCharts = { drawDonut, drawCashflow };
})();

/* ===== Shared navigation and interface ===== */
const menuCheckbox = document.querySelector(".menu-check");
const navigation = document.querySelector(".nav-links");
const menuToggle = document.querySelector(".menu-toggle");

if (menuCheckbox && navigation && menuToggle) {
  const setMenuOpen = (isOpen) => {
    menuCheckbox.checked = isOpen;
    menuCheckbox.setAttribute("aria-expanded", String(isOpen));
  };

  menuCheckbox.addEventListener("change", () => {
    setMenuOpen(menuCheckbox.checked);
  });

  navigation.addEventListener("click", (event) => {
    if (event.target instanceof Element && event.target.closest("a")) {
      setMenuOpen(false);
    }
  });

  document.addEventListener("click", (event) => {
    if (
      menuCheckbox.checked &&
      event.target instanceof Node &&
      !navigation.contains(event.target) &&
      !menuToggle.contains(event.target) &&
      event.target !== menuCheckbox
    ) {
      setMenuOpen(false);
    }
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && menuCheckbox.checked) {
      setMenuOpen(false);
      menuCheckbox.focus();
    }
  });

  window.addEventListener("resize", () => {
    if (window.matchMedia("(min-width: 761px)").matches) {
      setMenuOpen(false);
    }
  });
}

const toastRegion = document.getElementById("toast-region");
const liveToastRegion = toastRegion || document.createElement("div");
if (!toastRegion) {
  liveToastRegion.id = "toast-region";
  liveToastRegion.className = "toast-region";
  liveToastRegion.setAttribute("aria-live", "polite");
  liveToastRegion.setAttribute("aria-atomic", "false");
  document.body.append(liveToastRegion);
}

function notify(message, type) {
  const toast = document.createElement("div");
  toast.className = type === "error" ? "toast is-error" : "toast";
  toast.setAttribute("role", type === "error" ? "alert" : "status");
  toast.textContent = message;
  liveToastRegion.append(toast);
  window.setTimeout(() => toast.remove(), 3800);
}

function updateShellUser(user) {
  if (!user) {
    return;
  }
  const displayName = String(user.name || "").trim() || "there";
  const greeting = document.getElementById("user-greeting");
  const chip = document.getElementById("profile-chip");
  if (greeting) {
    greeting.textContent = "Welcome back, " + displayName;
  }
  if (chip) {
    chip.textContent = String(user.name || "L").trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
    chip.setAttribute("aria-label", "Profile and settings for " + user.name);
  }
}

function setTheme(theme) {
  document.documentElement.dataset.theme = theme === "dark" ? "dark" : "light";
}

const dateElement = document.getElementById("current-date");
if (dateElement) {
  const now = new Date();
  dateElement.textContent = new Intl.DateTimeFormat("en-IN", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric"
  }).format(now);
  dateElement.dateTime = now.toISOString().slice(0, 10);
}

window.LuneUI = { notify, updateShellUser, setTheme };

/* ===== Dashboard ===== */
document.addEventListener("DOMContentLoaded", () => {
  if (document.getElementById("balance-total")) {
    initializeDashboard();
  }
});

async function initializeDashboard() {
  try {
    const data = await LuneStore.load();
    LuneUI.updateShellUser(data.user);
    LuneUI.setTheme(data.user.theme);
    renderDashboard();
  } catch (error) {
    console.error("Could not load the dashboard.", error);
    LuneUI.notify(error.message, "error");
  }
}

function renderDashboard() {
  const summary = LuneStore.getSummary();
  const categories = LuneStore.getCategoryExpenses();
  const transactions = LuneStore.getTransactions();
  const goals = LuneStore.getSavings();

  document.getElementById("balance-total").textContent = LuneStore.formatCurrency(summary.balance);
  document.getElementById("income-total").textContent = LuneStore.formatCurrency(summary.income);
  document.getElementById("expenses-total").textContent = LuneStore.formatCurrency(summary.expenses);
  document.getElementById("savings-total").textContent = LuneStore.formatCurrency(summary.savings);

  const trend = LuneStore.getMonthlyTrend(6);
  LuneCharts.drawCashflow(document.getElementById("cashflow-chart"), trend, LuneStore.formatCurrency);
  LuneCharts.drawDonut(document.getElementById("spending-chart"), categories, LuneStore.formatCurrency);
  renderSpendingLegend(categories);
  renderRecentTransactions(transactions.slice(0, 5));
  renderDashboardGoals(goals.filter((goal) => Number(goal.saved) < Number(goal.target)).slice(0, 3));

  const monthLabel = new Intl.DateTimeFormat("en-IN", { month: "long" }).format(new Date());
  const net = summary.monthlyNet;
  const message = net >= 0
    ? "You’re " + LuneStore.formatCurrency(net) + " ahead this month. Keep making space for the things that matter."
    : "Spending is " + LuneStore.formatCurrency(Math.abs(net)) + " above recorded income this month. Take a gentle look at the categories below.";
  document.getElementById("monthly-summary").textContent = monthLabel + ": " + message;
}

function renderSpendingLegend(categories) {
  const legend = document.getElementById("spending-legend");
  legend.replaceChildren();
  const colors = ["legend-color-0", "legend-color-1", "legend-color-2", "legend-color-3", "legend-color-4", "legend-color-5", "legend-color-6"];
  if (!categories.length) {
    const note = document.createElement("span");
    note.className = "legend-item";
    note.textContent = "No expenses recorded this month";
    legend.append(note);
    return;
  }
  categories.slice(0, 5).forEach((item, index) => {
    const entry = document.createElement("span");
    entry.className = "legend-item";
    const swatch = document.createElement("i");
    swatch.className = "legend-swatch " + colors[index % colors.length];
    const label = document.createElement("span");
    label.textContent = item.category + " · " + LuneStore.formatCurrency(item.amount);
    entry.append(swatch, label);
    legend.append(entry);
  });
}

function renderRecentTransactions(transactions) {
  const list = document.getElementById("recent-transactions");
  list.replaceChildren();
  if (!transactions.length) {
    const empty = document.createElement("p");
    empty.className = "empty-state";
    empty.textContent = "Your recent transactions will appear here.";
    list.append(empty);
    return;
  }
  transactions.forEach((transaction) => {
    const row = document.createElement("div");
    row.className = "transaction-row";
    const primary = document.createElement("div");
    primary.className = "transaction-primary";
    const mark = document.createElement("span");
    mark.className = "transaction-mark";
    mark.setAttribute("aria-hidden", "true");
    mark.textContent = transaction.type === "income" ? "↗" : "↘";
    const text = document.createElement("span");
    const title = document.createElement("strong");
    title.className = "transaction-name";
    title.textContent = transaction.title;
    const meta = document.createElement("small");
    meta.className = "transaction-meta";
    meta.textContent = transaction.category + " · " + formatDate(transaction.date);
    text.append(title, meta);
    primary.append(mark, text);
    const amount = document.createElement("strong");
    amount.className = "transaction-amount " + (transaction.type === "income" ? "is-income" : "is-expense");
    amount.textContent = (transaction.type === "income" ? "+" : "−") + LuneStore.formatCurrency(transaction.amount);
    row.append(primary, amount);
    list.append(row);
  });
}

function renderDashboardGoals(goals) {
  const list = document.getElementById("dashboard-goals");
  list.replaceChildren();
  if (!goals.length) {
    const note = document.createElement("p");
    note.className = "empty-state";
    note.textContent = "All your current goals are complete. Add another when you’re ready.";
    list.append(note);
    return;
  }
  goals.forEach((goal) => {
    const wrapper = document.createElement("div");
    wrapper.className = "goal-mini";
    const top = document.createElement("div");
    top.className = "goal-mini-top";
    const name = document.createElement("strong");
    name.textContent = goal.name;
    const numbers = document.createElement("span");
    numbers.textContent = LuneStore.formatCurrency(goal.saved) + " / " + LuneStore.formatCurrency(goal.target);
    top.append(name, numbers);
    const track = document.createElement("div");
    track.className = "progress-track";
    const fill = document.createElement("div");
    fill.className = "progress-fill";
    fill.style.width = Math.min(100, (Number(goal.saved) / Number(goal.target)) * 100) + "%";
    track.append(fill);
    wrapper.append(top, track);
    list.append(wrapper);
  });
}

function formatDate(value) {
  return new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short" })
    .format(new Date(value + "T12:00:00"));
}

/* ===== Transactions ===== */
document.addEventListener("DOMContentLoaded", () => {
  if (document.getElementById("transaction-form")) {
    initializeTransactions();
  }
});

async function initializeTransactions() {
  try {
    const data = await LuneStore.load();
    LuneUI.updateShellUser(data.user);
    LuneUI.setTheme(data.user.theme);
    populateTransactionCategories();
    setTodayIfEmpty();
    bindTransactionEvents();
    renderTransactionsPage();
    if (window.location.hash === "#transaction-form") {
      document.getElementById("transaction-title").focus({ preventScroll: true });
    }
  } catch (error) {
    console.error("Could not load transactions.", error);
    LuneUI.notify(error.message, "error");
  }
}

function bindTransactionEvents() {
  document.getElementById("transaction-type").addEventListener("change", populateTransactionCategories);
  document.getElementById("transaction-form").addEventListener("submit", saveTransaction);
  document.getElementById("transaction-cancel-edit").addEventListener("click", resetTransactionForm);
  document.getElementById("transaction-search").addEventListener("input", renderTransactionsPage);
  document.getElementById("transaction-filter-type").addEventListener("change", renderTransactionsPage);
  document.getElementById("transaction-filter-category").addEventListener("change", renderTransactionsPage);
  document.getElementById("transaction-rows").addEventListener("click", handleTransactionAction);
}

function populateTransactionCategories(selected) {
  const type = document.getElementById("transaction-type").value;
  const select = document.getElementById("transaction-category");
  const options = type === "income"
    ? ["Salary", "Freelance", "Other income"]
    : LuneStore.expenseCategories;
  select.replaceChildren();
  options.forEach((category) => {
    const option = document.createElement("option");
    option.value = category;
    option.textContent = category;
    select.append(option);
  });
  if (selected && options.includes(selected)) {
    select.value = selected;
  }
}

function setTodayIfEmpty() {
  const input = document.getElementById("transaction-date");
  if (!input.value) {
    const today = new Date();
    input.value = [today.getFullYear(), String(today.getMonth() + 1).padStart(2, "0"), String(today.getDate()).padStart(2, "0")].join("-");
  }
}

function saveTransaction(event) {
  event.preventDefault();
  const form = event.currentTarget;
  if (!form.reportValidity()) {
    return;
  }
  const details = {
    title: document.getElementById("transaction-title").value,
    type: document.getElementById("transaction-type").value,
    amount: document.getElementById("transaction-amount").value,
    category: document.getElementById("transaction-category").value,
    date: document.getElementById("transaction-date").value,
    method: document.getElementById("transaction-method").value,
    description: document.getElementById("transaction-description").value
  };
  const id = document.getElementById("transaction-id").value;
  try {
    if (id) {
      LuneStore.updateTransaction(id, details);
      LuneUI.notify("Transaction updated.");
    } else {
      LuneStore.addTransaction(details);
      LuneUI.notify("Transaction added.");
    }
    resetTransactionForm();
    renderTransactionsPage();
  } catch (error) {
    document.getElementById("transaction-form-message").textContent = error.message;
    LuneUI.notify(error.message, "error");
  }
}

function resetTransactionForm() {
  const form = document.getElementById("transaction-form");
  form.reset();
  document.getElementById("transaction-id").value = "";
  document.getElementById("transaction-form-title").textContent = "Add a transaction";
  document.getElementById("transaction-submit").textContent = "Add transaction";
  document.getElementById("transaction-cancel-edit").hidden = true;
  document.getElementById("transaction-form-message").textContent = "";
  document.getElementById("transaction-type").value = "expense";
  populateTransactionCategories();
  setTodayIfEmpty();
}

function handleTransactionAction(event) {
  const button = event.target instanceof Element ? event.target.closest("button[data-action]") : null;
  if (!button) {
    return;
  }
  const transaction = LuneStore.getTransactions().find((item) => item.id === button.dataset.id);
  if (!transaction) {
    LuneUI.notify("That transaction is no longer available.", "error");
    return;
  }
  if (button.dataset.action === "edit") {
    beginTransactionEdit(transaction);
    return;
  }
  if (button.dataset.action === "delete" && window.confirm("Delete this transaction from this browser’s saved data?")) {
    try {
      LuneStore.deleteTransaction(transaction.id);
      renderTransactionsPage();
      LuneUI.notify("Transaction deleted.");
    } catch (error) {
      LuneUI.notify(error.message, "error");
    }
  }
}

function beginTransactionEdit(transaction) {
  document.getElementById("transaction-id").value = transaction.id;
  document.getElementById("transaction-title").value = transaction.title;
  document.getElementById("transaction-type").value = transaction.type;
  populateTransactionCategories(transaction.category);
  document.getElementById("transaction-amount").value = transaction.amount;
  document.getElementById("transaction-date").value = transaction.date;
  document.getElementById("transaction-method").value = transaction.method;
  document.getElementById("transaction-description").value = transaction.description;
  document.getElementById("transaction-form-title").textContent = "Edit transaction";
  document.getElementById("transaction-submit").textContent = "Save changes";
  document.getElementById("transaction-cancel-edit").hidden = false;
  document.getElementById("transaction-form-message").textContent = "";
  document.getElementById("transaction-form-section").scrollIntoView({ behavior: "smooth" });
  document.getElementById("transaction-title").focus({ preventScroll: true });
}

function renderTransactionsPage() {
  const allTransactions = LuneStore.getTransactions();
  const monthTransactions = LuneStore.getMonthlyTransactions();
  const income = monthTransactions.filter((item) => item.type === "income").reduce((sum, item) => sum + Number(item.amount), 0);
  const expenses = monthTransactions.filter((item) => item.type === "expense").reduce((sum, item) => sum + Number(item.amount), 0);
  document.getElementById("transaction-income-total").textContent = LuneStore.formatCurrency(income);
  document.getElementById("transaction-expense-total").textContent = LuneStore.formatCurrency(expenses);
  document.getElementById("transaction-net-total").textContent = LuneStore.formatCurrency(income - expenses);

  populateCategoryFilter(allTransactions);
  const search = document.getElementById("transaction-search").value.trim().toLowerCase();
  const type = document.getElementById("transaction-filter-type").value;
  const category = document.getElementById("transaction-filter-category").value;
  const filtered = allTransactions.filter((item) => {
    const text = [item.title, item.category, item.description, item.method].join(" ").toLowerCase();
    return (!search || text.includes(search)) &&
      (type === "all" || item.type === type) &&
      (category === "all" || item.category === category);
  });
  renderTransactionRows(filtered);
}

function populateCategoryFilter(transactions) {
  const select = document.getElementById("transaction-filter-category");
  const selected = select.value;
  const categories = Array.from(new Set(transactions.map((transaction) => transaction.category))).sort((a, b) => a.localeCompare(b));
  select.replaceChildren(new Option("All categories", "all"));
  categories.forEach((category) => select.add(new Option(category, category)));
  if (categories.includes(selected)) {
    select.value = selected;
  }
}

function renderTransactionRows(transactions) {
  const body = document.getElementById("transaction-rows");
  const empty = document.getElementById("transaction-empty");
  body.replaceChildren();
  empty.hidden = transactions.length > 0;
  transactions.forEach((transaction) => {
    const row = document.createElement("tr");
    appendCell(row, formatTransactionDate(transaction.date));
    const titleCell = document.createElement("td");
    const title = document.createElement("strong");
    title.textContent = transaction.title;
    titleCell.append(title);
    if (transaction.description) {
      const description = document.createElement("small");
      description.className = "transaction-meta";
      description.textContent = transaction.description;
      titleCell.append(document.createElement("br"), description);
    }
    row.append(titleCell);
    appendCell(row, transaction.category);
    appendCell(row, transaction.method);
    const amountCell = document.createElement("td");
    amountCell.className = "transaction-table-amount " + (transaction.type === "income" ? "is-income" : "");
    amountCell.textContent = (transaction.type === "income" ? "+" : "−") + LuneStore.formatCurrency(transaction.amount);
    row.append(amountCell);
    const actions = document.createElement("td");
    const actionWrap = document.createElement("div");
    actionWrap.className = "table-actions";
    actionWrap.append(actionButton("edit", transaction.id, "Edit"), actionButton("delete", transaction.id, "Delete", true));
    actions.append(actionWrap);
    row.append(actions);
    body.append(row);
  });
}

function actionButton(action, id, label, danger) {
  const button = document.createElement("button");
  button.type = "button";
  button.dataset.action = action;
  button.dataset.id = id;
  button.className = danger ? "button-danger" : "button-quiet";
  button.textContent = label;
  return button;
}

function appendCell(row, text) {
  const cell = document.createElement("td");
  cell.textContent = text;
  row.append(cell);
}

function formatTransactionDate(value) {
  return new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "numeric" })
    .format(new Date(value + "T12:00:00"));
}

/* ===== Budgets ===== */
document.addEventListener("DOMContentLoaded", () => {
  if (document.getElementById("budget-form")) {
    initializeBudget();
  }
});

async function initializeBudget() {
  try {
    const data = await LuneStore.load();
    LuneUI.updateShellUser(data.user);
    LuneUI.setTheme(data.user.theme);
    const month = LuneStore.currentMonthKey();
    document.getElementById("budget-month").value = month;
    document.getElementById("budget-month-title").textContent = new Intl.DateTimeFormat("en-IN", {
      month: "long",
      year: "numeric"
    }).format(new Date(month + "-01T12:00:00")) + " budget";
    populateBudgetCategories();
    document.getElementById("budget-form").addEventListener("submit", saveBudget);
    document.getElementById("budget-list").addEventListener("click", handleBudgetAction);
    renderBudgets();
  } catch (error) {
    console.error("Could not load budgets.", error);
    LuneUI.notify(error.message, "error");
  }
}

function populateBudgetCategories() {
  const select = document.getElementById("budget-category");
  select.replaceChildren(new Option("Choose a category", ""));
  LuneStore.expenseCategories.forEach((category) => select.add(new Option(category, category)));
}

function saveBudget(event) {
  event.preventDefault();
  const form = event.currentTarget;
  if (!form.reportValidity()) {
    return;
  }
  try {
    LuneStore.saveBudget(
      document.getElementById("budget-category").value,
      document.getElementById("budget-limit").value
    );
    form.reset();
    document.getElementById("budget-form-message").textContent = "";
    renderBudgets();
    LuneUI.notify("Budget limit saved in this browser.");
  } catch (error) {
    document.getElementById("budget-form-message").textContent = error.message;
    LuneUI.notify(error.message, "error");
  }
}

function handleBudgetAction(event) {
  const button = event.target instanceof Element ? event.target.closest("button[data-action]") : null;
  if (!button) {
    return;
  }
  const budget = LuneStore.getBudgets().find((item) => item.id === button.dataset.id);
  if (!budget) {
    LuneUI.notify("That budget is no longer available.", "error");
    return;
  }
  if (button.dataset.action === "edit") {
    document.getElementById("budget-category").value = budget.category;
    document.getElementById("budget-limit").value = budget.limit;
    document.getElementById("budget-limit").focus();
    document.getElementById("budget-form").scrollIntoView({ behavior: "smooth" });
    return;
  }
  if (button.dataset.action === "delete" && window.confirm("Remove this category budget?")) {
    try {
      LuneStore.deleteBudget(budget.id);
      renderBudgets();
      LuneUI.notify("Budget removed.");
    } catch (error) {
      LuneUI.notify(error.message, "error");
    }
  }
}

function renderBudgets() {
  const budgets = LuneStore.getBudgets();
  const spentByCategory = new Map(LuneStore.getCategoryExpenses().map((entry) => [entry.category, entry.amount]));
  const spentTotal = budgets.reduce((sum, budget) => sum + (spentByCategory.get(budget.category) || 0), 0);
  const limitTotal = budgets.reduce((sum, budget) => sum + Number(budget.limit), 0);
  document.getElementById("budget-overview-value").textContent = LuneStore.formatCurrency(spentTotal) + " / " + LuneStore.formatCurrency(limitTotal);
  document.getElementById("budget-overview-note").textContent =
    LuneStore.formatCurrency(Math.max(0, limitTotal - spentTotal)) + " remaining across " + budgets.length + " category budgets.";

  const list = document.getElementById("budget-list");
  list.replaceChildren();
  document.getElementById("budget-empty").hidden = budgets.length > 0;
  budgets.forEach((budget) => {
    const spent = spentByCategory.get(budget.category) || 0;
    const limit = Number(budget.limit);
    const percent = limit > 0 ? (spent / limit) * 100 : 0;
    const card = document.createElement("article");
    card.className = "budget-item";

    const header = document.createElement("div");
    header.className = "budget-item-header";
    const title = document.createElement("h3");
    title.textContent = budget.category;
    const actions = document.createElement("div");
    actions.className = "table-actions";
    actions.append(budgetActionButton("edit", budget.id, "Edit"), budgetActionButton("delete", budget.id, "Remove", true));
    header.append(title, actions);

    const numbers = document.createElement("div");
    numbers.className = "budget-numbers";
    numbers.append(
      textSpan("Spent " + LuneStore.formatCurrency(spent)),
      textSpan("Limit " + LuneStore.formatCurrency(limit))
    );
    const track = document.createElement("div");
    track.className = "progress-track";
    const fill = document.createElement("div");
    fill.className = "progress-fill" + (percent >= 100 ? " is-over" : percent >= 75 ? " is-warning" : "");
    fill.style.width = Math.min(100, percent) + "%";
    track.append(fill);
    const warning = document.createElement("p");
    warning.className = "budget-warning" + (percent >= 100 ? " is-danger" : "");
    warning.textContent = percent >= 100
      ? "Over budget by " + LuneStore.formatCurrency(spent - limit) + "."
      : percent >= 75
        ? Math.round(percent) + "% used — consider a small check-in."
        : LuneStore.formatCurrency(limit - spent) + " left in this category.";

    card.append(header, numbers, track, warning);
    list.append(card);
  });
}

function budgetActionButton(action, id, label, danger) {
  const button = document.createElement("button");
  button.type = "button";
  button.dataset.action = action;
  button.dataset.id = id;
  button.className = danger ? "button-danger" : "button-quiet";
  button.textContent = label;
  return button;
}

function textSpan(text) {
  const span = document.createElement("span");
  span.textContent = text;
  return span;
}

/* ===== Savings goals ===== */
document.addEventListener("DOMContentLoaded", () => {
  if (document.getElementById("savings-form")) {
    initializeSavings();
  }
});

async function initializeSavings() {
  try {
    const data = await LuneStore.load();
    LuneUI.updateShellUser(data.user);
    LuneUI.setTheme(data.user.theme);
    document.getElementById("savings-form").addEventListener("submit", createSavingsGoal);
    document.getElementById("goal-list").addEventListener("click", handleGoalAction);
    document.getElementById("completed-goals").addEventListener("click", handleGoalAction);
    document.getElementById("contribution-form").addEventListener("submit", submitContribution);
    document.getElementById("contribution-close").addEventListener("click", closeContributionDialog);
    document.getElementById("contribution-modal").addEventListener("click", closeDialogOnBackdrop);
    renderSavingsGoals();
  } catch (error) {
    console.error("Could not load savings goals.", error);
    LuneUI.notify(error.message, "error");
  }
}

function createSavingsGoal(event) {
  event.preventDefault();
  const form = event.currentTarget;
  if (!form.reportValidity()) {
    return;
  }
  try {
    LuneStore.addSavingsGoal({
      name: document.getElementById("goal-name").value,
      target: document.getElementById("goal-target").value,
      targetDate: document.getElementById("goal-date").value
    });
    form.reset();
    document.getElementById("savings-form-message").textContent = "";
    renderSavingsGoals();
    LuneUI.notify("Savings goal created.");
  } catch (error) {
    document.getElementById("savings-form-message").textContent = error.message;
    LuneUI.notify(error.message, "error");
  }
}

function handleGoalAction(event) {
  const button = event.target instanceof Element ? event.target.closest("button[data-action]") : null;
  if (!button) {
    return;
  }
  if (button.dataset.action === "contribute") {
    document.getElementById("contribution-goal-id").value = button.dataset.id;
    document.getElementById("contribution-amount").value = "";
    document.getElementById("contribution-message").textContent = "";
    document.getElementById("contribution-modal").showModal();
    document.getElementById("contribution-amount").focus();
    return;
  }
  if (button.dataset.action === "delete" && window.confirm("Remove this savings goal?")) {
    try {
      LuneStore.deleteSavingsGoal(button.dataset.id);
      renderSavingsGoals();
      LuneUI.notify("Savings goal removed.");
    } catch (error) {
      LuneUI.notify(error.message, "error");
    }
  }
}

function submitContribution(event) {
  event.preventDefault();
  if (!event.currentTarget.reportValidity()) {
    return;
  }
  try {
    LuneStore.addToSavingsGoal(
      document.getElementById("contribution-goal-id").value,
      document.getElementById("contribution-amount").value
    );
    closeContributionDialog();
    renderSavingsGoals();
    LuneUI.notify("Contribution added to your goal.");
  } catch (error) {
    document.getElementById("contribution-message").textContent = error.message;
    LuneUI.notify(error.message, "error");
  }
}

function closeContributionDialog() {
  document.getElementById("contribution-modal").close();
}

function closeDialogOnBackdrop(event) {
  if (event.target === event.currentTarget) {
    closeContributionDialog();
  }
}

function renderSavingsGoals() {
  const goals = LuneStore.getSavings();
  const savedTotal = goals.reduce((sum, goal) => sum + Number(goal.saved), 0);
  const targetTotal = goals.reduce((sum, goal) => sum + Number(goal.target), 0);
  const remainingTotal = goals.reduce((sum, goal) => sum + Math.max(0, Number(goal.target) - Number(goal.saved)), 0);
  document.getElementById("savings-saved-total").textContent = LuneStore.formatCurrency(savedTotal);
  document.getElementById("savings-target-total").textContent = LuneStore.formatCurrency(targetTotal);
  document.getElementById("savings-remaining-total").textContent = LuneStore.formatCurrency(remainingTotal);

  const active = goals.filter((goal) => Number(goal.saved) < Number(goal.target));
  const complete = goals.filter((goal) => Number(goal.saved) >= Number(goal.target));
  renderGoalList(document.getElementById("goal-list"), active, false);
  renderGoalList(document.getElementById("completed-goals"), complete, true);
  document.getElementById("goal-empty").hidden = active.length > 0;
  document.getElementById("completed-empty").hidden = complete.length > 0;
}

function renderGoalList(container, goals, isComplete) {
  container.replaceChildren();
  goals.forEach((goal) => {
    const target = Number(goal.target);
    const saved = Number(goal.saved);
    const percent = target > 0 ? Math.min(100, Math.round((saved / target) * 100)) : 0;
    const card = document.createElement("article");
    card.className = "goal-item" + (isComplete ? " goal-complete" : "");

    const header = document.createElement("div");
    header.className = "goal-item-header";
    const name = document.createElement("h3");
    name.textContent = goal.name;
    const tag = document.createElement("span");
    tag.className = "tag";
    tag.textContent = isComplete ? "Complete" : "In progress";
    header.append(name, tag);

    const date = document.createElement("p");
    date.className = "goal-date";
    date.textContent = "Target date · " + formatGoalDate(goal.targetDate);

    const numbers = document.createElement("div");
    numbers.className = "goal-numbers";
    numbers.append(textNode("Saved " + LuneStore.formatCurrency(saved)), textNode("Target " + LuneStore.formatCurrency(target)));

    const progressRow = document.createElement("div");
    progressRow.className = "goal-progress-row";
    const track = document.createElement("div");
    track.className = "progress-track";
    const fill = document.createElement("div");
    fill.className = "progress-fill";
    fill.style.width = percent + "%";
    track.append(fill);
    const percentage = document.createElement("span");
    percentage.className = "goal-percent";
    percentage.textContent = percent + "%";
    progressRow.append(track, percentage);

    const actions = document.createElement("div");
    actions.className = "goal-actions";
    if (!isComplete) {
      actions.append(goalButton("contribute", goal.id, "＋ Add money"));
    }
    actions.append(goalButton("delete", goal.id, "Remove", true));
    card.append(header, date, numbers, progressRow, actions);
    container.append(card);
  });
}

function goalButton(action, id, label, danger) {
  const button = document.createElement("button");
  button.type = "button";
  button.dataset.action = action;
  button.dataset.id = id;
  button.className = danger ? "button-danger" : "button-secondary";
  button.textContent = label;
  return button;
}

function textNode(text) {
  const node = document.createElement("span");
  node.textContent = text;
  return node;
}

function formatGoalDate(value) {
  return new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric" })
    .format(new Date(value + "T12:00:00"));
}

/* ===== Reports and CSV export ===== */
document.addEventListener("DOMContentLoaded", () => {
  if (document.getElementById("report-month")) {
    initializeReports();
  }
});

async function initializeReports() {
  try {
    const data = await LuneStore.load();
    LuneUI.updateShellUser(data.user);
    LuneUI.setTheme(data.user.theme);
    const monthInput = document.getElementById("report-month");
    monthInput.value = LuneStore.currentMonthKey();
    monthInput.addEventListener("change", renderReports);
    document.getElementById("export-report").addEventListener("click", downloadReport);
    renderReports();
  } catch (error) {
    console.error("Could not load reports.", error);
    LuneUI.notify(error.message, "error");
  }
}

function renderReports() {
  const key = document.getElementById("report-month").value || LuneStore.currentMonthKey();
  const selectedTransactions = LuneStore.getMonthlyTransactions(key);
  const income = selectedTransactions.filter((item) => item.type === "income").reduce((sum, item) => sum + Number(item.amount), 0);
  const expenses = selectedTransactions.filter((item) => item.type === "expense").reduce((sum, item) => sum + Number(item.amount), 0);
  const categories = LuneStore.getCategoryExpenses(key);
  document.getElementById("report-income").textContent = LuneStore.formatCurrency(income);
  document.getElementById("report-expenses").textContent = LuneStore.formatCurrency(expenses);
  document.getElementById("report-net").textContent = LuneStore.formatCurrency(income - expenses);

  LuneCharts.drawCashflow(document.getElementById("report-cashflow"), LuneStore.getMonthlyTrend(6), LuneStore.formatCurrency);
  LuneCharts.drawDonut(document.getElementById("report-donut"), categories, LuneStore.formatCurrency);
  renderReportCategories(categories);
  renderReportLegend(categories);
  renderSavingsAnalysis();
}

function renderReportCategories(categories) {
  const container = document.getElementById("report-categories");
  const empty = document.getElementById("report-empty");
  container.replaceChildren();
  empty.hidden = categories.length > 0;
  const highest = categories[0];
  if (!highest) {
    return;
  }
  const highlight = document.createElement("div");
  highlight.className = "report-highlight";
  highlight.innerHTML = "<span>Highest spending category</span><strong></strong>";
  highlight.querySelector("strong").textContent = highest.category + " · " + LuneStore.formatCurrency(highest.amount);
  container.append(highlight);

  categories.forEach((item) => {
    const row = document.createElement("div");
    row.className = "report-category";
    const label = document.createElement("span");
    label.textContent = item.category;
    const track = document.createElement("div");
    track.className = "progress-track";
    const fill = document.createElement("div");
    fill.className = "progress-fill";
    fill.style.width = Math.min(100, (item.amount / highest.amount) * 100) + "%";
    track.append(fill);
    const amount = document.createElement("strong");
    amount.textContent = LuneStore.formatCurrency(item.amount);
    row.append(label, track, amount);
    container.append(row);
  });
}

function renderReportLegend(categories) {
  const container = document.getElementById("report-donut-legend");
  const colors = ["legend-color-0", "legend-color-1", "legend-color-2", "legend-color-3", "legend-color-4", "legend-color-5", "legend-color-6"];
  container.replaceChildren();
  if (!categories.length) {
    const note = document.createElement("span");
    note.className = "legend-item";
    note.textContent = "No expenses in this month";
    container.append(note);
    return;
  }
  categories.slice(0, 5).forEach((item, index) => {
    const entry = document.createElement("span");
    entry.className = "legend-item";
    const swatch = document.createElement("i");
    swatch.className = "legend-swatch " + colors[index % colors.length];
    const label = document.createElement("span");
    label.textContent = item.category + " · " + LuneStore.formatCurrency(item.amount);
    entry.append(swatch, label);
    container.append(entry);
  });
}

function renderSavingsAnalysis() {
  const container = document.getElementById("report-savings");
  const goals = LuneStore.getSavings();
  const saved = goals.reduce((sum, goal) => sum + Number(goal.saved), 0);
  const target = goals.reduce((sum, goal) => sum + Number(goal.target), 0);
  const percent = target ? Math.min(100, Math.round((saved / target) * 100)) : 0;
  container.replaceChildren();
  const summary = document.createElement("p");
  summary.className = "panel-subtitle";
  summary.textContent = LuneStore.formatCurrency(saved) + " saved toward " + LuneStore.formatCurrency(target) + " in total goals.";
  const track = document.createElement("div");
  track.className = "progress-track";
  const fill = document.createElement("div");
  fill.className = "progress-fill";
  fill.style.width = percent + "%";
  track.append(fill);
  const label = document.createElement("p");
  label.className = "panel-subtitle";
  label.textContent = percent + "% of your combined goal targets";
  container.append(summary, track, label);
  if (!goals.length) {
    summary.textContent = "Create a savings goal to see your progress here.";
    track.hidden = true;
    label.hidden = true;
  }
}

function downloadReport() {
  const month = document.getElementById("report-month").value || LuneStore.currentMonthKey();
  const transactions = LuneStore.getMonthlyTransactions(month);
  const header = ["Date", "Type", "Title", "Category", "Amount", "Payment method", "Description"];
  const rows = transactions.map((item) => [
    item.date,
    item.type,
    item.title,
    item.category,
    Number(item.amount).toFixed(2),
    item.method,
    item.description
  ]);
  const csv = [header, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n");
  const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "lune-report-" + month + ".csv";
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  LuneUI.notify("Your CSV report is ready.");
}

function csvCell(value) {
  return '"' + String(value == null ? "" : value).replace(/"/g, '""') + '"';
}

/* ===== Financial tips ===== */
const financialTips = [
  { category: "saving", title: "Give saving a day", text: "Choose a regular day to review your money and move a planned amount toward a goal. A repeatable habit can be easier to maintain than waiting for the perfect month." },
  { category: "saving", title: "Name the reason", text: "A specific goal can make saving feel more connected to your life. Give it a name, a target and a date that feels realistic." },
  { category: "saving", title: "Start with a small buffer", text: "If a large emergency fund feels distant, choose a first milestone that fits your current budget and build from there." },
  { category: "budgeting", title: "Make room for irregular costs", text: "Annual renewals, gifts and repairs can surprise a monthly plan. Listing them ahead of time can help you prepare gradually." },
  { category: "budgeting", title: "Review, don't punish", text: "A budget is a guide, not a scorecard. If one category runs high, look at what changed and adjust the plan to fit real life." },
  { category: "budgeting", title: "Try a weekly check-in", text: "A brief weekly review can help you notice patterns early, before the end of the month feels rushed." },
  { category: "spending", title: "Pause before a purchase", text: "For non-urgent purchases, take a short pause and ask whether it supports a priority you care about. There is no single waiting period that suits everyone." },
  { category: "spending", title: "Notice recurring charges", text: "Review subscriptions every few months. Keep the ones you use and decide intentionally about the rest." },
  { category: "spending", title: "Compare the full cost", text: "For a larger purchase, include delivery, maintenance or financing charges in your comparison—not only the displayed price." },
  { category: "wellbeing", title: "Money conversations can help", text: "If you share costs with someone, a calm conversation about priorities and responsibilities may reduce misunderstandings." },
  { category: "wellbeing", title: "Use trusted information", text: "Be cautious with offers promising guaranteed returns or urgent action. Verify details with reliable, independent sources before making a decision." },
  { category: "wellbeing", title: "Progress can be uneven", text: "Income and expenses change. Revisiting your goals and plan when life changes is part of managing money, not a sign of failure." }
];

const financialFacts = [
  "An emergency fund is a personal buffer for unexpected costs. Build toward an amount that fits your life and obligations.",
  "A budget can be as simple as a list of expected income, essential costs, flexible spending and goals.",
  "Reviewing transaction descriptions can help spot charges you do not recognize or no longer need.",
  "A savings goal becomes easier to track when its amount and intended date are visible."
];

document.addEventListener("DOMContentLoaded", () => {
  if (document.getElementById("tips-grid")) {
    initializeTips();
  }
});

async function initializeTips() {
  try {
    const data = await LuneStore.load();
    LuneUI.updateShellUser(data.user);
    LuneUI.setTheme(data.user.theme);
  } catch (error) {
    console.error("Could not load preferences.", error);
    LuneUI.notify(error.message, "error");
  }
  const day = new Date().getDate();
  document.getElementById("daily-tip-copy").textContent = financialTips[day % financialTips.length].text;
  document.getElementById("money-fact").textContent = financialFacts[day % financialFacts.length];
  document.querySelectorAll("[data-tip-filter]").forEach((button) => {
    button.addEventListener("click", () => {
      document.querySelectorAll("[data-tip-filter]").forEach((filter) => {
        filter.setAttribute("aria-pressed", String(filter === button));
      });
      renderTips(button.dataset.tipFilter);
    });
  });
  renderTips("all");
}

function renderTips(category) {
  const grid = document.getElementById("tips-grid");
  const tips = category === "all" ? financialTips : financialTips.filter((tip) => tip.category === category);
  grid.replaceChildren();
  tips.forEach((tip) => {
    const card = document.createElement("article");
    card.className = "tip-card";
    const label = document.createElement("span");
    label.className = "tip-category";
    label.textContent = tip.category === "wellbeing" ? "Financial wellbeing" : tip.category;
    const title = document.createElement("h3");
    title.textContent = tip.title;
    const text = document.createElement("p");
    text.textContent = tip.text;
    card.append(label, title, text);
    grid.append(card);
  });
}

/* ===== Profile and settings ===== */
document.addEventListener("DOMContentLoaded", () => {
  if (document.getElementById("profile-form")) {
    initializeProfile();
  }
});

async function initializeProfile() {
  try {
    const data = await LuneStore.load();
    fillProfile(data.user);
    LuneUI.updateShellUser(data.user);
    LuneUI.setTheme(data.user.theme);
    document.getElementById("profile-form").addEventListener("submit", saveProfile);
    document.getElementById("profile-notifications").addEventListener("change", saveNotificationPreference);
    document.getElementById("profile-theme").addEventListener("change", saveThemePreference);
  } catch (error) {
    console.error("Could not load profile settings.", error);
    LuneUI.notify(error.message, "error");
  }
}

function fillProfile(user) {
  document.getElementById("profile-name").value = user.name;
  document.getElementById("profile-email").value = user.email;
  document.getElementById("profile-currency").value = user.currency;
  document.getElementById("profile-income").value = user.monthlyIncome;
  document.getElementById("profile-notifications").checked = Boolean(user.notifications);
  document.getElementById("profile-theme").value = user.theme;
  updateProfileAvatar(user.name);
  document.querySelector('label[for="profile-income"]').textContent = "Monthly income preference (" + user.currency + ")";
  document.getElementById("profile-currency").addEventListener("change", (event) => {
    document.querySelector('label[for="profile-income"]').textContent = "Monthly income preference (" + event.target.value + ")";
  });
}

function saveProfile(event) {
  event.preventDefault();
  const form = event.currentTarget;
  if (!form.reportValidity()) {
    return;
  }
  try {
    const user = LuneStore.updateUser({
      name: document.getElementById("profile-name").value,
      email: document.getElementById("profile-email").value,
      currency: document.getElementById("profile-currency").value,
      monthlyIncome: Number(document.getElementById("profile-income").value)
    });
    LuneUI.updateShellUser(user);
    updateProfileAvatar(user.name);
    LuneUI.notify("Profile saved in this browser.");
    document.getElementById("profile-form-message").textContent = "";
  } catch (error) {
    document.getElementById("profile-form-message").textContent = error.message;
    LuneUI.notify(error.message, "error");
  }
}

function saveNotificationPreference(event) {
  try {
    LuneStore.updateUser({ notifications: event.currentTarget.checked });
    LuneUI.notify("Reminder preference saved in this browser.");
  } catch (error) {
    event.currentTarget.checked = !event.currentTarget.checked;
    LuneUI.notify(error.message, "error");
  }
}

function saveThemePreference(event) {
  try {
    const user = LuneStore.updateUser({ theme: event.currentTarget.value });
    LuneUI.setTheme(user.theme);
    LuneUI.notify("Theme saved in this browser.");
  } catch (error) {
    LuneUI.notify(error.message, "error");
  }
}

function updateProfileAvatar(name) {
  const initials = String(name || "L")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();
  document.getElementById("profile-avatar").textContent = initials;
}