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

// Width and height from the first bytes of a JPEG, PNG or WebP image, or null.
export function imageSize(base64) {
  var data = atob(base64.slice(0, 400000));
  function byte(at) { return data.charCodeAt(at) || 0; }
  function big(at) { return byte(at) * 256 + byte(at + 1); }
  function little(at) { return byte(at) + byte(at + 1) * 256; }
  if (data.slice(1, 4) === "PNG") return { width: big(18), height: big(22) };
  if (data.slice(0, 4) === "RIFF") {
    var kind = data.slice(12, 16);
    if (kind === "VP8X") return { width: little(24) + 1, height: little(27) + 1 };
    if (kind === "VP8 ") return { width: little(26) % 16384, height: little(28) % 16384 };
    return { width: (little(21) % 16384) + 1, height: ((little(22) >> 6) + (byte(24) % 16) * 1024) + 1 };
  }
  if (byte(0) !== 255 || byte(1) !== 216) return null;
  for (var at = 2; at < data.length; at += 2 + big(at + 2)) {
    var marker = byte(at + 1);
    if (marker >= 192 && marker <= 207 && marker !== 196 && marker !== 200 && marker !== 204) {
      return { width: big(at + 7), height: big(at + 5) };
    }
  }
  return null;
}
