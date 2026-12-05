import { VoiceResponseSchema } from "./conversation";

export async function readVoiceResponse(response: Response) {
  // Authentication middleware redirects expired sessions to an HTML login page.
  if (response.redirected || response.status === 401) {
    throw new Error("Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại rồi thử tiếp.");
  }
  let data: unknown;
  try { data = await response.json(); }
  catch { throw new Error("Máy chủ chưa trả được kết quả hội thoại. Vui lòng thử lại."); }
  if (!response.ok) {
    const message = data && typeof data === "object" && "error" in data && typeof data.error === "string"
      ? data.error : "Không gửi được lượt hội thoại.";
    throw new Error(message);
  }
  const parsed = VoiceResponseSchema.safeParse(data);
  if (!parsed.success) throw new Error("Kết quả hội thoại chưa hợp lệ. Vui lòng thử lại.");
  return parsed.data;
}
