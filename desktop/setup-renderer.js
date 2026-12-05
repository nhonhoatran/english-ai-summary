const form = document.querySelector("#settings-form");
const fields = document.querySelector("#settings-fields");
const serverInput = document.querySelector("#server-url");
const baseInput = document.querySelector("#base-url");
const modelInput = document.querySelector("#model");
const keyInput = document.querySelector("#api-key");
const headersInput = document.querySelector("#headers");
const timeoutInput = document.querySelector("#timeout");
const message = document.querySelector("#form-message");
const saveButton = document.querySelector("#connect-button");
const testButton = document.querySelector("#test-button");
let busy = true;

function showMessage(text, state = "") {
  message.textContent = text;
  message.className = `message ${state}`.trim();
}

function setBusy(value, action) {
  busy = value;
  fields.disabled = value;
  form.setAttribute("aria-busy", String(value));
  saveButton.textContent = value && action === "save" ? "Đang lưu…" : "Lưu và kết nối";
  testButton.textContent = value && action === "test" ? "Đang kiểm tra…" : "Kiểm tra API";
}

function invalidField(input, text) {
  input.setAttribute("aria-invalid", "true");
  if (input.closest("details")) input.closest("details").open = true;
  input.focus();
  throw new Error(text);
}

function readForm() {
  for (const input of form.querySelectorAll("[aria-invalid]")) input.removeAttribute("aria-invalid");
  if (!form.reportValidity()) return null;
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
    serverUrl: serverInput.value.trim(),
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
    const settings = readForm();
    if (!settings) return;
    setBusy(true, action);
    showMessage(action === "test" ? "Đang gửi yêu cầu thử tới API…" : "Đang lưu thiết lập và kết nối website…");
    if (action === "test") {
      await window.desktopSetup.testSettings(settings);
      showMessage("API đã trả lời thành công. Thiết lập chưa được lưu; bấm Lưu và kết nối để sử dụng.", "success");
    } else {
      await window.desktopSetup.saveSettings(settings);
      keyInput.value = "";
      showMessage("Đã lưu thiết lập.", "success");
    }
  } catch (error) {
    showMessage(error instanceof Error ? error.message : "Không hoàn tất được yêu cầu. Vui lòng thử lại.", "error");
  } finally {
    setBusy(false);
  }
}

window.desktopSetup.getSettings().then((settings) => {
  serverInput.value = settings.serverUrl || "";
  baseInput.value = settings.baseUrl || "";
  modelInput.value = settings.model || "";
  headersInput.value = JSON.stringify(settings.headers || {}, null, 2);
  timeoutInput.value = String(settings.timeoutMs / 1000);
  keyInput.required = !settings.hasApiKey;
  if (settings.hasApiKey) {
    keyInput.placeholder = "Đã lưu key — để trống để giữ nguyên";
    document.querySelector("#key-help").textContent = "Đã có key được mã hóa trên máy này. Nhập key mới nếu muốn thay đổi.";
  }
  setBusy(false);
  showMessage("Thiết lập chỉ được lưu khi bấm Lưu và kết nối.");
}).catch(() => {
  showMessage("Không đọc được thiết lập. Đóng và mở lại cửa sổ này để thử lại.", "error");
});

form.addEventListener("submit", (event) => {
  event.preventDefault();
  void perform("save");
});
testButton.addEventListener("click", () => { void perform("test"); });
