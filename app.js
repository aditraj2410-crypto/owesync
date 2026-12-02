const SUPABASE_URL = "https://syifxxxvnzmrkxiuashx.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_D4DrzxdYpCmdqlxkyyg6ew_egOiaiBi";
const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

const state = {
  theme: localStorage.getItem("owesync_theme") || "dark",
  authMode: "signin",
  authError: "",
  user: null,
  profile: null,
  screen: "home",
  connections: [],
  debts: [],
  personalExpenses: [],
  confirmModal: { open: false, step: 1, debtId: null },
  qrPreviewTarget: null
};

function normalizeHandle(raw) {
  const cleaned = raw.trim().toLowerCase().replace(/\s+/g, "");
  if (!cleaned) return "";
  return cleaned.startsWith("@") ? cleaned : `@${cleaned}`;
}

function handleToEmail(handle) {
  return `${handle.replace("@", "")}@owesync.app`;
}

function applyTheme() {
  document.body.className = state.theme === "light" ? "light" : "dark";
}

async function initApp() {
  applyTheme();
  const { data } = await sb.auth.getSession();
  if (data?.session?.user) {
    state.user = data.session.user;
    await loadAllUserData();
  }
  render();
}

async function loadAllUserData() {
  if (!state.user) return;
  const { data: prof } = await sb
    .from("profiles")
    .select("*")
    .eq("id", state.user.id)
    .single();
  state.profile = prof;

  if (!prof) return;

  const [{ data: conns }, { data: debts }, { data: personal }] = await Promise.all([
    sb.from("connections").select("*").eq("user_id", state.user.id),
    sb
      .from("debts")
      .select("*")
      .or(`lender_username.eq.${prof.username},borrower_username.eq.${prof.username}`)
      .neq("status", "settled")
      .order("created_at", { ascending: false }),
    sb
      .from("personal_expenses")
      .select("*")
      .eq("user_id", state.user.id)
      .order("created_at", { ascending: false })
  ]);

  state.connections = conns || [];
  state.debts = debts || [];
  state.personalExpenses = personal || [];
}

function renderAuthScreen() {
  const isSignup = state.authMode === "signup";
  return `
    <div class="topbar">
      <span class="brand">OweSync</span>
      <button class="ghost" onclick="toggleTheme()">${state.theme === "dark" ? "Light" : "Dark"}</button>
    </div>

    <div class="card">
      <h2>${isSignup ? "Create OweSync Account" : "Sign In to OweSync"}</h2>
      <p class="muted">Every @username is unique. Once signed in, your session stays active until Sign Out.</p>

      <div class="row-actions">
        <button class="${!isSignup ? "" : "ghost"}" onclick="switchAuthMode('signin')">Sign In</button>
        <button class="${isSignup ? "" : "ghost"}" onclick="switchAuthMode('signup')">Create Account</button>
      </div>

      <input id="auth-username" placeholder="@username (unique, e.g. @aditya)" />
      <input id="auth-password" type="password" placeholder="Password (min 6 chars)" />
      ${
        isSignup
          ? `
        <input id="auth-name" placeholder="Full Name (e.g. Aditya Raj)" />
        <input id="auth-upi" placeholder="PhonePe / GPay UPI ID (e.g. aditya@okicici)" />
      `
          : ""
      }
      ${state.authError ? `<div class="error-text">${state.authError}</div>` : ""}
      <button onclick="submitAuth()">${isSignup ? "Register & Enter OweSync" : "Sign In"}</button>
    </div>
  `;
}

function renderHome() {
  const me = state.profile.username;
  const iOweList = state.debts.filter((d) => d.borrower_username === me);
  const owedToMeList = state.debts.filter((d) => d.lender_username === me);

  const iOweTotal = iOweList.reduce((sum, d) => sum + Number(d.amount), 0);
  const owedToMeTotal = owedToMeList.reduce((sum, d) => sum + Number(d.amount), 0);
  const personalTotal = state.personalExpenses.reduce((sum, e) => sum + Number(e.amount), 0);

  const incomingApprovals = state.debts.filter(
    (d) => d.status === "awaiting_confirmation" && d.requested_by !== me
  );

  return `
    <div class="topbar">
      <div>
        <div class="brand">OweSync</div>
        <div class="muted">${me}</div>
      </div>
      <div class="row-actions">
        <button class="ghost" onclick="toggleTheme()">${state.theme === "dark" ? "Light" : "Dark"}</button>
        <button onclick="openScreen('profile')">Profile (${incomingApprovals.length})</button>
      </div>
    </div>

    <div class="squares-grid">
      <button class="square-btn" onclick="openScreen('owe')">
        <span class="square-title">Money I Owe</span>
        <span class="square-total">₹${iOweTotal}</span>
      </button>

      <button class="square-btn" onclick="openScreen('owedToMe')">
        <span class="square-title">Money People Owe Me</span>
        <span class="square-total">₹${owedToMeTotal}</span>
      </button>

      <button class="square-btn wide" onclick="openScreen('personal')">
        <span class="square-title">Personal Expenses</span>
        <span class="square-total">₹${personalTotal}</span>
      </button>
    </div>
  `;
}

function renderProfile() {
  const me = state.profile.username;
  const incomingApprovals = state.debts.filter(
    (d) => d.status === "awaiting_confirmation" && d.requested_by !== me
  );

  return `
    <div class="topbar">
      <button class="ghost" onclick="openScreen('home')">← Back</button>
      <span class="brand">Profile & QR</span>
      <button class="ghost" onclick="signOutUser()">Sign Out</button>
    </div>

    <div class="card">
      <h3>${state.profile.display_name} (${me})</h3>
      <input id="prof-name" value="${state.profile.display_name}" placeholder="Display Name" />
      <button onclick="updateDisplayName()">Update Name</button>
    </div>

    <div class="card">
      <h3>Add / Edit My QR (PhonePe & GPay)</h3>
      <select id="prof-qr-app">
        <option value="GPay" ${state.profile.qr_app === "GPay" ? "selected" : ""}>GPay</option>
        <option value="PhonePe" ${state.profile.qr_app === "PhonePe" ? "selected" : ""}>PhonePe</option>
        <option value="UPI QR" ${state.profile.qr_app === "UPI QR" ? "selected" : ""}>UPI QR</option>
      </select>
      <input id="prof-upi" value="${state.profile.upi_id || ""}" placeholder="Your UPI ID (e.g. aditya@okicici)" />
      <label class="muted">Upload QR Code Screenshot</label>
      <input type="file" accept="image/*" onchange="uploadQrImage(event)" />
      ${
        state.profile.qr_image
          ? `<img class="qr-img" src="${state.profile.qr_image}" alt="My Payment QR" />`
          : `<div class="muted">No QR image uploaded yet. UPI ID: <strong>${state.profile.upi_id || "Not set"}</strong></div>`
      }
      <button onclick="saveQrProfile()">Save QR & UPI ID</button>
    </div>

    <div class="card">
      <h3>Link Connected User</h3>
      <div class="row-actions">
        <input id="link-username" placeholder="@friend_username" />
        <button onclick="linkNewUser()">Link</button>
      </div>
      <div class="muted">Linked: ${state.connections.map((c) => c.linked_username).join(", ") || "None yet"}</div>
    </div>

    <div class="card">
      <h3>Confirm Debt Managed (${incomingApprovals.length})</h3>
      ${
        incomingApprovals.length === 0
          ? `<div class="muted">No pending confirmation requests from friends.</div>`
          : incomingApprovals
              .map(
                (d) => `
            <div class="item-row">
              <div>
                <div><strong>${d.requested_by}</strong> · ₹${d.amount}</div>
                <div class="muted">${d.note}</div>
              </div>
              <button onclick="confirmDebtCleared('${d.id}')">Confirm Cleared</button>
            </div>
          `
              )
              .join("")
      }
    </div>
  `;
}

function renderOweScreen() {
  const me = state.profile.username;
  const list = state.debts.filter((d) => d.borrower_username === me);
  const total = list.reduce((sum, d) => sum + Number(d.amount), 0);

  return `
    <div class="topbar">
      <button class="ghost" onclick="openScreen('home')">← Back</button>
      <span class="brand">Money I Owe</span>
      <span></span>
    </div>

    <div class="card">
      <div class="muted">Total Money I Owe</div>
      <div class="square-total">₹${total}</div>
    </div>

    <div class="card">
      <h3>Log Money I Owe</h3>
      <input id="owe-lender" placeholder="@username of person you owe" />
      <input id="owe-amount" type="number" placeholder="Amount in ₹" />
      <input id="owe-note" placeholder="Note (e.g. Cab split)" />
      <button onclick="addDebtEntry('owe')">Add Entry</button>
    </div>

    <div class="card">
      ${
        list.length === 0
          ? `<div class="muted">You owe ₹0 right now.</div>`
          : list
              .map(
                (d) => `
            <div class="item-row">
              <div>
                <div><strong>${d.lender_username}</strong> — ₹${d.amount}</div>
                <div class="muted">${d.note} · ${d.status === "awaiting_confirmation" ? "Awaiting Confirmation" : "Active"}</div>
              </div>
              <div class="row-actions">
                <button class="ghost" onclick="viewUserQr('${d.lender_username}')">Pay QR</button>
                ${
                  d.status === "active"
                    ? `<button onclick="openConfirmModal('${d.id}')">Debt Managed</button>`
                    : `<span class="muted">Sent</span>`
                }
              </div>
            </div>
          `
              )
              .join("")
      }
    </div>
  `;
}

function renderOwedToMeScreen() {
  const me = state.profile.username;
  const list = state.debts.filter((d) => d.lender_username === me);
  const total = list.reduce((sum, d) => sum + Number(d.amount), 0);

  return `
    <div class="topbar">
      <button class="ghost" onclick="openScreen('home')">← Back</button>
      <span class="brand">Money People Owe Me</span>
      <button class="ghost" onclick="viewMyQr()">My QR</button>
    </div>

    <div class="card">
      <div class="muted">Total Money People Owe Me</div>
      <div class="square-total">₹${total}</div>
    </div>

    <div class="card">
      <h3>Add Member Who Owes Me</h3>
      <input id="owed-borrower" placeholder="@username of member who owes you" />
      <input id="owed-amount" type="number" placeholder="Amount in ₹" />
      <input id="owed-note" placeholder="Note (e.g. Mess snacks)" />
      <button onclick="addDebtEntry('owed_to_me')">Add Member & Sync</button>
    </div>

    <div class="card">
      ${
        list.length === 0
          ? `<div class="muted">Nobody owes you money yet.</div>`
          : list
              .map(
                (d) => `
            <div class="item-row">
              <div>
                <div><strong>${d.borrower_username}</strong> — ₹${d.amount}</div>
                <div class="muted">${d.note} · ${d.status === "awaiting_confirmation" ? "Awaiting Confirmation" : "Active"}</div>
              </div>
              <div class="row-actions">
                <button class="ghost" onclick="viewMyQr()">Show QR</button>
                ${
                  d.status === "active"
                    ? `<button onclick="openConfirmModal('${d.id}')">Debt Managed</button>`
                    : `<span class="muted">Sent</span>`
                }
              </div>
            </div>
          `
              )
              .join("")
      }
    </div>
  `;
}

function renderPersonalScreen() {
  const total = state.personalExpenses.reduce((sum, e) => sum + Number(e.amount), 0);
  return `
    <div class="topbar">
      <button class="ghost" onclick="openScreen('home')">← Back</button>
      <span class="brand">Personal Expenses</span>
      <span></span>
    </div>

    <div class="card">
      <div class="muted">Total Personal Spend (Separate from Debts)</div>
      <div class="square-total">₹${total}</div>
    </div>

    <div class="card">
      <h3>Add Personal Expense</h3>
      <input id="pers-title" placeholder="What did you spend on?" />
      <input id="pers-cat" placeholder="Category (Food, Travel, Study)" value="Food" />
      <input id="pers-amount" type="number" placeholder="Amount in ₹" />
      <button onclick="addPersonalItem()">Add Personal Expense</button>
    </div>

    <div class="card">
      ${
        state.personalExpenses.length === 0
          ? `<div class="muted">No personal expenses logged yet.</div>`
          : state.personalExpenses
              .map(
                (e) => `
            <div class="item-row">
              <div>
                <div><strong>${e.title}</strong> — ₹${e.amount}</div>
                <div class="muted">${e.category}</div>
              </div>
            </div>
          `
              )
              .join("")
      }
    </div>
  `;
}

function renderModals() {
  let html = "";
  if (state.confirmModal.open) {
    const step = state.confirmModal.step;
    html += `
      <div class="modal-card">
        <strong>Confirm Debt Managed (Step ${step} of 2)</strong>
        <div class="muted">${
          step === 1
            ? "First confirmation: Are you sure this debt is settled?"
            : "Second confirmation: Send a confirmation notification to the other person to clear it?"
        }</div>
        <div class="row-actions">
          <button onclick="nextConfirmStep()">Yes, Confirm</button>
          <button class="ghost" onclick="closeConfirmModal()">Cancel</button>
        </div>
      </div>
    `;
  }
  if (state.qrPreviewTarget) {
    const q = state.qrPreviewTarget;
    html += `
      <div class="modal-card">
        <strong>${q.title} · ${q.qrApp}</strong>
        <div class="muted">UPI ID: <strong>${q.upiId || "Not added yet"}</strong></div>
        ${q.qrImage ? `<img class="qr-img" src="${q.qrImage}" alt="UPI QR" />` : `<div class="muted">No QR screenshot uploaded in Profile yet.</div>`}
        <button class="ghost" onclick="closeQrPreview()">Close QR</button>
      </div>
    `;
  }
  return html;
}

function render() {
  const root = document.getElementById("app");
  if (!state.user || !state.profile) {
    root.innerHTML = renderAuthScreen();
    return;
  }

  let view = "";
  if (state.screen === "home") view = renderHome();
  else if (state.screen === "profile") view = renderProfile();
  else if (state.screen === "owe") view = renderOweScreen();
  else if (state.screen === "owedToMe") view = renderOwedToMeScreen();
  else if (state.screen === "personal") view = renderPersonalScreen();

  root.innerHTML = view + renderModals();
}

window.toggleTheme = () => {
  state.theme = state.theme === "dark" ? "light" : "dark";
  localStorage.setItem("owesync_theme", state.theme);
  applyTheme();
  render();
};

window.switchAuthMode = (mode) => {
  state.authMode = mode;
  state.authError = "";
  render();
};

window.submitAuth = async () => {
  state.authError = "";
  const handle = normalizeHandle(document.getElementById("auth-username").value);
  const password = document.getElementById("auth-password").value;
  if (!handle || password.length < 6) {
    state.authError = "Enter a valid @username and a password of at least 6 characters.";
    render();
    return;
  }

  const email = handleToEmail(handle);

  if (state.authMode === "signup") {
    const displayName = document.getElementById("auth-name").value.trim() || handle;
    const upiId = document.getElementById("auth-upi").value.trim();

    const { data: existing } = await sb
      .from("profiles")
      .select("username")
      .eq("username", handle)
      .maybeSingle();

    if (existing) {
      state.authError = `Username ${handle} is already taken by another user.`;
      render();
      return;
    }

    const { data, error } = await sb.auth.signUp({ email, password });
    if (error) {
      state.authError = error.message;
      render();
      return;
    }

    const { error: profErr } = await sb.from("profiles").insert({
      id: data.user.id,
      username: handle,
      display_name: displayName,
      upi_id: upiId
    });

    if (profErr) {
      state.authError = "That @username is already taken. Choose a different one.";
      render();
      return;
    }

    state.user = data.user;
  } else {
    const { data, error } = await sb.auth.signInWithPassword({ email, password });
    if (error) {
      state.authError = "Invalid @username or password.";
      render();
      return;
    }
    state.user = data.user;
  }

  await loadAllUserData();
  state.screen = "home";
  render();
};

window.signOutUser = async () => {
  await sb.auth.signOut();
  state.user = null;
  state.profile = null;
  state.screen = "home";
  render();
};

window.openScreen = (screen) => {
  state.screen = screen;
  state.qrPreviewTarget = null;
  render();
};

window.updateDisplayName = async () => {
  const name = document.getElementById("prof-name").value.trim();
  if (!name) return;
  await sb.from("profiles").update({ display_name: name }).eq("id", state.user.id);
  await loadAllUserData();
  render();
};

window.uploadQrImage = (event) => {
  const file = event.target.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async () => {
    await sb.from("profiles").update({ qr_image: reader.result }).eq("id", state.user.id);
    await loadAllUserData();
    render();
  };
  reader.readAsDataURL(file);
};

window.saveQrProfile = async () => {
  const qrApp = document.getElementById("prof-qr-app").value;
  const upiId = document.getElementById("prof-upi").value.trim();
  await sb.from("profiles").update({ qr_app: qrApp, upi_id: upiId }).eq("id", state.user.id);
  await loadAllUserData();
  render();
};

window.linkNewUser = async () => {
  const target = normalizeHandle(document.getElementById("link-username").value);
  if (!target || target === state.profile.username) return;
  await sb.from("connections").upsert({ user_id: state.user.id, linked_username: target });
  await loadAllUserData();
  render();
};

window.addDebtEntry = async (mode) => {
  const me = state.profile.username;
  if (mode === "owe") {
    const lender = normalizeHandle(document.getElementById("owe-lender").value);
    const amount = Number(document.getElementById("owe-amount").value);
    const note = document.getElementById("owe-note").value.trim() || "Shared expense";
    if (!lender || !amount || lender === me) return;
    await sb.from("debts").insert({
      lender_username: lender,
      borrower_username: me,
      amount,
      note
    });
  } else {
    const borrower = normalizeHandle(document.getElementById("owed-borrower").value);
    const amount = Number(document.getElementById("owed-amount").value);
    const note = document.getElementById("owed-note").value.trim() || "Owed amount";
    if (!borrower || !amount || borrower === me) return;
    await sb.from("connections").upsert({ user_id: state.user.id, linked_username: borrower });
    await sb.from("debts").insert({
      lender_username: me,
      borrower_username: borrower,
      amount,
      note
    });
  }
  await loadAllUserData();
  render();
};

window.addPersonalItem = async () => {
  const title = document.getElementById("pers-title").value.trim();
  const category = document.getElementById("pers-cat").value.trim() || "General";
  const amount = Number(document.getElementById("pers-amount").value);
  if (!title || !amount) return;
  await sb.from("personal_expenses").insert({
    user_id: state.user.id,
    title,
    category,
    amount
  });
  await loadAllUserData();
  render();
};

window.openConfirmModal = (debtId) => {
  state.confirmModal = { open: true, step: 1, debtId };
  render();
};

window.closeConfirmModal = () => {
  state.confirmModal = { open: false, step: 1, debtId: null };
  render();
};

window.nextConfirmStep = async () => {
  if (state.confirmModal.step === 1) {
    state.confirmModal.step = 2;
    render();
    return;
  }
  await sb
    .from("debts")
    .update({ status: "awaiting_confirmation", requested_by: state.profile.username })
    .eq("id", state.confirmModal.debtId);
  state.confirmModal = { open: false, step: 1, debtId: null };
  await loadAllUserData();
  render();
};

window.confirmDebtCleared = async (debtId) => {
  await sb.from("debts").update({ status: "settled" }).eq("id", debtId);
  await loadAllUserData();
  render();
};

window.viewMyQr = () => {
  state.qrPreviewTarget = {
    title: `${state.profile.username} (My QR)`,
    upiId: state.profile.upi_id,
    qrApp: state.profile.qr_app,
    qrImage: state.profile.qr_image
  };
  render();
};

window.viewUserQr = async (username) => {
  const { data } = await sb
    .from("profiles")
    .select("username, upi_id, qr_app, qr_image")
    .eq("username", username)
    .maybeSingle();
  state.qrPreviewTarget = data
    ? {
        title: `${data.username}'s QR`,
        upiId: data.upi_id,
        qrApp: data.qr_app,
        qrImage: data.qr_image
      }
    : { title: username, upiId: "User has not registered yet", qrApp: "UPI", qrImage: "" };
  render();
};

window.closeQrPreview = () => {
  state.qrPreviewTarget = null;
  render();
};

initApp();