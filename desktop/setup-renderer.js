const form = document.querySelector("#settings-form");
const fields = document.querySelector("#settings-fields");
const storageInput = document.querySelector("#storage-mode");
const databaseFields = document.querySelector("#database-fields");
const databaseInput = document.querySelector("#database-url");
const databaseTarget = document.querySelector("#database-target");
const storageHelp = document.querySelector("#storage-help");
const baseInput = document.querySelector("#base-url");
const modelInput = document.querySelector("#model");
const keyInput = document.querySelector("#api-key");
const headersInput = document.querySelector("#headers");
const timeoutInput = document.querySelector("#timeout");
const message = document.querySelector("#form-message");
const saveButton = document.querySelector("#connect-button");
const testButton = document.querySelector("#test-button");
const testDatabaseButton = document.querySelector("#test-database-button");
let busy = true;
let hasSavedDatabase = false;

function showMessage(text, state = "") {
  message.textContent = text;
  message.className = `message ${state}`.trim();
}

function setBusy(value, action) {
  busy = value;
  fields.disabled = value;
  form.setAttribute("aria-busy", String(value));
  saveButton.textContent = value && action === "save" ? "Đang mở ứng dụng…" : "Lưu và mở ứng dụng";
  testButton.textContent = value && action === "test" ? "Đang kiểm tra…" : "Kiểm tra API";
  testDatabaseButton.textContent = value && action === "database" ? "Đang kiểm tra…" : "Kiểm tra PostgreSQL";
}

function updateStorage() {
  const postgres = storageInput.value === "postgres";
  databaseFields.hidden = !postgres;
  databaseInput.disabled = !postgres;
  databaseInput.required = postgres && !hasSavedDatabase;
  storageHelp.textContent = postgres
    ? "Dữ liệu được lưu trong PostgreSQL đã chọn. Kho local và PostgreSQL tách biệt, không tự đồng bộ."
    : "Bài học và tiến độ được lưu trên máy. Dữ liệu có thể mất khi xóa dữ liệu ứng dụng.";
}

function applySavedSettings(settings) {
  hasSavedDatabase = Boolean(settings.hasDatabaseUrl);
  databaseInput.placeholder = hasSavedDatabase
    ? "Đã lưu URL — để trống để giữ nguyên"
    : "postgresql://user:password@host:5432/database";
  const target = settings.databaseTarget;
  databaseTarget.hidden = !target;
  databaseTarget.textContent = target
    ? `Đã lưu: ${target.host}:${target.port} / ${target.database} · schema ${target.schema}`
    : "";
  keyInput.required = !settings.hasApiKey;
  keyInput.placeholder = settings.hasApiKey ? "Đã lưu key — để trống để giữ nguyên" : "";
  document.querySelector("#key-help").textContent = settings.hasApiKey
    ? "Đã có key được mã hóa trên máy này. Nhập key mới nếu muốn thay đổi."
    : "Key được mã hóa và lưu riêng trên máy tính này.";
  updateStorage();
}

function invalidField(input, text) {
  input.setAttribute("aria-invalid", "true");
  if (input.closest("details")) input.closest("details").open = true;
  input.focus();
  throw new Error(text);
}

function readForm(action) {
  for (const input of form.querySelectorAll("[aria-invalid]")) input.removeAttribute("aria-invalid");
  const database = { storageMode: storageInput.value, databaseUrl: databaseInput.value.trim() };
  if (action !== "test" && !databaseInput.reportValidity()) return null;
  if (action === "database") return database;
  for (const input of [baseInput, modelInput, keyInput, timeoutInput]) {
    if (!input.reportValidity()) return null;
  }
  let headers;
  try { headers = JSON.parse(headersInput.value.trim() || "{}"); }
  catch { invalidField(headersInput, "Header bổ sung phải là một đối tượng JSON hợp lệ."); }
  if (!headers || typeof headers !== "object" || Array.isArray(headers) ||
      Object.values(headers).some((value) => typeof value !== "string")) {
    invalidField(headersInput, 'Header phải có dạng { "tên-header": "giá trị" }.');
  }
  const timeoutSeconds = Number(timeoutInput.value);
  if (!Number.isSafeInteger(timeoutSeconds) || timeoutSeconds < 10 || timeoutSeconds > 600) {
    invalidField(timeoutInput, "Thời gian chờ phải từ 10 đến 600 giây.");
  }
  return {
    ...database,
    baseUrl: baseInput.value.trim(),
    model: modelInput.value.trim(),
    apiKey: keyInput.value.trim(),
    headers,
    timeoutMs: timeoutSeconds * 1000,
  };
}

async function perform(action) {
  if (busy) return;
  try {
    const settings = readForm(action);
    if (!settings) return;
    setBusy(true, action);
    if (action === "database") {
      showMessage("Đang kiểm tra kết nối PostgreSQL…");
      await window.desktopSetup.testDatabase(settings);
      showMessage("Đã kết nối PostgreSQL. Dữ liệu và thiết lập chưa thay đổi.", "success");
    } else if (action === "test") {
      showMessage("Đang gửi yêu cầu thử tới API…");
      await window.desktopSetup.testSettings(settings);
      showMessage("API đã trả lời thành công. Thiết lập chưa được lưu; bấm Lưu và mở ứng dụng để sử dụng.", "success");
    } else {
      showMessage(settings.storageMode === "postgres"
        ? "Đang lưu và chuẩn bị schema PostgreSQL riêng cho ứng dụng…"
        : "Đang lưu thiết lập và mở dữ liệu trên máy…");
      const saved = await window.desktopSetup.saveSettings(settings);
      keyInput.value = "";
      databaseInput.value = "";
      applySavedSettings(saved);
      showMessage("Đã lưu thiết lập.", "success");
    }
  } catch (error) {
    showMessage(error instanceof Error ? error.message : "Không hoàn tất được yêu cầu. Vui lòng thử lại.", "error");
  } finally {
    setBusy(false);
  }
}

window.desktopSetup.getSettings().then((settings) => {
  storageInput.value = settings.storageMode || "local";
  baseInput.value = settings.baseUrl || "";
  modelInput.value = settings.model || "";
  headersInput.value = JSON.stringify(settings.headers || {}, null, 2);
  timeoutInput.value = String(settings.timeoutMs / 1000);
  applySavedSettings(settings);
  setBusy(false);
  showMessage("Thiết lập chỉ được lưu khi bấm Lưu và mở ứng dụng.");
}).catch(() => {
  showMessage("Không đọc được thiết lập. Đóng và mở lại cửa sổ này để thử lại.", "error");
});

form.addEventListener("submit", (event) => {
  event.preventDefault();
  void perform("save");
});
testButton.addEventListener("click", () => { void perform("test"); });
testDatabaseButton.addEventListener("click", () => { void perform("database"); });
storageInput.addEventListener("change", updateStorage);
