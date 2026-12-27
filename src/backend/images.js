// Pictures shown on the pages of the plugin.
import { SEARCH_TIMEOUT_MS } from "./constants.js"
import { baseUrl } from "./settings.js"
import { send, withLogin } from "./suwayomi.js"

// The pages cannot reach Suwayomi, so images travel inside the answer. Returns "" without a usable image.
export async function picture(context, path) {
  if (typeof path !== "string" || path.charAt(0) !== "/") return "";
  try {
    var response = await withLogin(context, async function (authorization) {
      var answer = await send(context, {
        url: baseUrl(context) + path,
        mode: "base64",
        headers: authorization ? { Authorization: authorization } : {},
      }, SEARCH_TIMEOUT_MS);
      return answer.status === 401 ? { unauthorized: true } : answer;
    });
    var type = String((response.headers && response.headers["content-type"]) || "").split(";")[0].trim();
    if (response.status !== 200 || !/^image\/(jpg|jpeg|png|webp|gif|avif)$/i.test(type)) return "";
    return "data:" + type.replace("image/jpg", "image/jpeg") + ";base64," + response.bodyBase64;
  } catch (error) {
    if (error && error.code === "needs-auth") throw error;
    return "";
  }
}
