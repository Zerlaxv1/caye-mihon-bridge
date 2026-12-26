// Errors, logs, time and cache, on top of what Caye offers.
export function failure(code, message) {
  var error = new Error(message);
  error.code = code;
  return error;
}

export function messageOf(error) {
  return String((error && error.message) || error);
}

// Waits for the line to be written: Caye drops console messages that are still pending when a call ends.
export async function note(message) {
  try {
    await caye.log(message.slice(0, 900));
  } catch (error) {
    // Logs are only a help.
  }
}

export function timeLeft(context) {
  var deadline = Date.parse((context && context.deadline) || "");
  return isFinite(deadline) ? deadline - Date.now() : 25000;
}

// Caye answers rate_limited when all host slots stay busy for a second, which happens
// when the reader loads many pages at once. The call never left, so it is safe to repeat.
export async function host(context, call) {
  for (;;) {
    try {
      return await call();
    } catch (error) {
      if (!error || error.code !== "rate_limited" || timeLeft(context) < 3000) throw error;
      await caye.sleep(200 + Math.floor(Math.random() * 400));
    }
  }
}

export async function cacheGet(context, key) {
  try {
    var value = await host(context, function () { return caye.cache.get({ key: key }); });
    return value && value.kind === "text" ? JSON.parse(value.text) : null;
  } catch (error) {
    return null;
  }
}

export async function cacheSet(context, key, data, ttlSeconds) {
  try {
    var value = { kind: "text", text: JSON.stringify(data) };
    await host(context, function () {
      return caye.cache.set({ key: key, value: value, ttlSeconds: ttlSeconds });
    });
  } catch (error) {
    // The cache only saves time.
  }
}
