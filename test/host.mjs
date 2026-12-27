// A small stand-in for Caye's plugin host, following the published plugin docs:
// a fresh VM per call, only declared permissions, and the documented limits.
import { readFileSync } from "node:fs"
import { createHash } from "node:crypto"
import vm from "node:vm"

const root = new URL("../", import.meta.url)
export const manifest = JSON.parse(readFileSync(new URL("manifest.json", root), "utf8"))
const code = readFileSync(new URL("backend.js", root), "utf8")

// The same code with shorter waits, so that the tests do not take minutes.
function withDelays(delays) {
  return Object.entries(delays).reduce((source, [name, value]) => {
    const line = new RegExp(`(var ${name} = )[\\d.e]+;`)
    check(line.test(source), name + " is missing from backend.js")
    return source.replace(line, `$1${value};`)
  }, code)
}

function hostError(codeName, message) {
  return Object.assign(new TypeError(message), { name: "HostError", code: codeName })
}

function check(condition, message) {
  if (!condition) throw new Error("Caye would reject this: " + message)
}

const text = (value, max, label) =>
  check(typeof value === "string" && value.length >= 1 && value.length <= max, `${label} (${value})`)

const validators = {
  search(result, query) {
    check(result.items.length <= query.limit, "more records than the limit")
    result.items.forEach((item) => validators.read(item))
    check(typeof result.nextCursor === "string", "nextCursor")
  },
  read(record) {
    text(record.ref.nativeId, 200, "nativeId")
    text(record.name, 1000, "record name")
  },
  list(result) {
    check(result.installments.length <= 20000, "too many chapters")
    for (const row of result.installments) {
      check(Number.isFinite(row.number) && row.number >= 0, `chapter number ${row.number}`)
      text(row.ref.nativeId, 200, "nativeId")
      if (row.language !== undefined) text(row.language, 35, "language")
      if (row.scanlator !== undefined) text(row.scanlator, 200, "scanlator")
    }
    check(result.choices && typeof result.choices === "object", "choices")
  },
  find(page) {
    page.items.forEach(source)
    for (const page_ of page.items[0].pages) text(page_.id, 200, "page id")
  },
  resolve(result, input) {
    source(result)
    check(result.id === input.sourceId, "resolve must keep the source ID")
    check(result.handle, "resolve returned no handle")
    check(Date.parse(result.expiresAt) <= Date.parse(result.handle.expiresAt), "expires after its handle")
  },
}

function source(item) {
  text(item.id, 200, "source id")
  const expires = Date.parse(item.expiresAt) - Date.now()
  check(expires > 0 && expires <= 24 * 3600e3, "expiresAt")
  check(Array.isArray(item.tracks) && Array.isArray(item.ranges), "tracks and ranges")
}

export function createHost({ config = {}, secrets = {}, permissions = manifest.permissions, deadlineMs = 30000, reach = {}, saved = null, searchTimeoutMs = 10000, patienceMs = 7000, titlePatienceMs = 2500, role = "owner" } = {}) {
  const requests = []
  let remembered = null
  const cache = new Map()
  const logs = []
  const stats = { http: 0, active: 0, peak: 0 }
  let busyAnswers = 0

  async function http(input) {
    check(Object.keys(input.headers ?? {}).length <= 32, "too many headers")
    check(input.timeoutMs === undefined || (Number.isInteger(input.timeoutMs) && input.timeoutMs >= 1 && input.timeoutMs <= 120000), "timeoutMs")
    const url = new URL(input.url)
    const allowed = new URL(config.url)
    if (!permissions.includes("http:connection") || url.origin !== allowed.origin || !permissions.includes("network.private")) {
      throw hostError("permission_denied", "Permission denied.")
    }
    if (busyAnswers > 0) {
      busyAnswers -= 1
      throw hostError("rate_limited", "host slots are busy")
    }
    stats.http += 1
    stats.active += 1
    stats.peak = Math.max(stats.peak, stats.active)
    try {
      const response = await fetch(url.href.replace(url.origin, reach[url.origin] ?? url.origin), {
        method: input.method ?? "GET",
        headers: input.headers,
        body: input.body,
        signal: AbortSignal.timeout(input.timeoutMs ?? 10000),
      })
      const bytes = Buffer.from(await response.arrayBuffer())
      const out = { status: response.status, headers: Object.fromEntries(response.headers) }
      if (input.mode === "base64") out.bodyBase64 = bytes.toString("base64")
      else if (input.mode !== "handle") out.body = bytes.toString("utf8")
      else if (response.ok) {
        out.handle = {
          id: "handle-" + createHash("sha256").update(bytes).digest("hex").slice(0, 8),
          size: bytes.length,
          mediaType: response.headers.get("content-type") ?? "",
          expiresAt: new Date(Date.now() + 5 * 60e3).toISOString(),
        }
      }
      return out
    } catch (error) {
      throw hostError("unavailable", error.name === "TimeoutError" ? "request timed out" : "connection failed")
    } finally {
      stats.active -= 1
    }
  }

  const need = (name) => {
    if (!permissions.includes(name)) throw hostError("permission_denied", "Permission denied.")
  }

  const helpers = {
    encoding: { base64: { encode: (data) => Buffer.from(data, "utf8").toString("base64") } },
    crypto: { digest: (algorithm, data, options) => createHash(algorithm).update(data, "utf8").digest(options.output) },
    unicode: {
      fold: (value) => value.toLowerCase(),
      stripDiacritics: (value) => value.normalize("NFD").replace(/\p{M}/gu, "").normalize("NFC"),
      widthFold: (value) => value.normalize("NFKC"),
    },
  }

  async function call(method, input, connectionId = "test", nested = false) {
    const [group, name] = method.split(".")
    const registered = {}
    const caye = { ...helpers, register: (id, value) => {
      check(manifest.providers.some((entry) => entry.id === id), "unknown provider " + id)
      registered[id] = value
    } }
    const sandbox = vm.createContext({ caye, atob, console: { warn: (line) => logs.push(line), log: (line) => logs.push(line), info: (line) => logs.push(line) } })
    vm.runInContext(withDelays({ SEARCH_TIMEOUT_MS: searchTimeoutMs, SEARCH_PATIENCE_MS: patienceMs, TITLE_PATIENCE_MS: titlePatienceMs }), sandbox)
    for (const entry of manifest.providers) {
      const made = Object.entries(registered[entry.id]).flatMap(([part, methods]) => Object.keys(methods).map((key) => part + "." + key)).sort()
      check(JSON.stringify(made) === JSON.stringify([...entry.methods].sort()), "methods differ from the manifest")
    }
    delete caye.register
    Object.assign(caye, {
      http,
      sleep: (ms) => new Promise((done) => setTimeout(done, ms).unref()),
      log: async (line) => logs.push(line),
      secret: async (handle) => { need("secrets.read"); return secrets[handle] },
      records: {
        get: async ({ key, scope }) => {
          need("records")
          if (key === "connection" && scope === "server" && remembered) return { key, revision: "1", value: remembered }
          if (key !== "settings" || scope !== "server" || !saved) throw hostError("not_found", "Not found.")
          const object = Object.fromEntries(Object.entries(saved).map(([id, value]) => [id, typeof value === "boolean" ? { kind: "boolean", boolean: value } : { kind: "text", text: value }]))
          return { key, revision: "1", value: { kind: "object", object } }
        },
        set: async ({ key, scope, value }) => {
          need("records")
          if (key === "connection") { check(scope === "server" && value.kind === "text", "record"); remembered = value; return }
          check(key === "settings" && scope === "server" && JSON.stringify(value).length < 65536, "record")
          saved = Object.fromEntries(Object.entries(value.object).map(([id, entry]) => [id, entry[entry.kind]]))
        },
      },
      request: async (operation, { path, body } = {}) => {
        requests.push(JSON.parse(JSON.stringify({ operation, path, body })))
        if (operation === "getMe") return { role }
        if (operation === "setTitleSource") return { entries: [] }
        if (operation === "runAction") {
          need("api.actions")
          check(!nested, "an action may only start another one level deep")
          return call("action.run", { actionId: path.actionId, input: body.input, targetIds: [] }, body.connectionId, true)
        }
        throw hostError("not_found", operation)
      },
      cache: {
        get: async ({ key }) => { need("cache"); return cache.get(key) ?? null },
        set: async ({ key, value }) => { need("cache"); check(value.kind === "text", "cache value"); cache.set(key, value) },
      },
    })
    const connected = Boolean(connectionId)
    const context = { config: connected ? config : {}, deadline: new Date(Date.now() + deadlineMs).toISOString(), connectionId: connected ? connectionId : undefined, abilities: permissions }
    const result = await registered[manifest.providers[0].id][group][name](context, input)
    const plain = JSON.parse(JSON.stringify(result))
    validators[name]?.(plain, input)
    return plain
  }

  return { call, cache, logs, stats, requests, saved: () => saved, deleteData: () => { saved = null; remembered = null }, makeBusy: (count) => { busyAnswers = count } }
}
