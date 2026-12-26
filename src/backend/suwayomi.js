// Talking to Suwayomi: requests, login and readable errors.
import { RESERVE_MS, TOKEN_TTL, VERSION } from "./constants.js"
import { cacheGet, cacheSet, failure, host, messageOf, timeLeft } from "./runtime.js"
import { baseUrl, settings } from "./settings.js"

async function credentials(context) {
  var config = settings(context);
  if (!config.username || !config.password) return null;
  var password = await host(context, function () { return caye.secret(config.password); });
  return { username: config.username, password: password };
}

function basicHeader(login) {
  return "Basic " + caye.encoding.base64.encode(login.username + ":" + login.password);
}

export function allowed(context) {
  return "version " + VERSION + ", connection: " + (context.connectionId ? "yes" : "none")
    + ", allowed by Caye: " + (context.abilities.join(", ").replace(/:\/\//g, " ") || "nothing");
}

export async function send(context, request, timeoutMs) {
  var budget = Math.min(timeoutMs || 120000, timeLeft(context) - RESERVE_MS);
  if (budget < 500) throw failure("unavailable", "Suwayomi took too long to answer.");
  request.timeoutMs = Math.floor(budget);
  var started = Date.now();
  try {
    return await host(context, function () { return caye.http(request); });
  } catch (error) {
    if (error && error.code === "permission_denied") {
      // Caye gives this answer for a missing permission, and also for a name its DNS server does not know.
      throw failure("unavailable", "Caye does not let this connection reach Suwayomi. Check the permissions of the connection. If its address is a local name, also clear DNS-over-HTTPS server in Plugins > Settings.");
    }
    var problem = failure("unavailable", "Suwayomi did not answer. Check that it runs and that its address is right (" + messageOf(error) + ").");
    problem.timedOut = Date.now() - started > budget - 250;
    throw problem;
  }
}

function graphqlRequest(context, query, variables, authorization) {
  var headers = { "Content-Type": "application/json", Accept: "application/json" };
  if (authorization) headers.Authorization = authorization;
  return {
    url: baseUrl(context) + "/api/graphql",
    method: "POST",
    headers: headers,
    body: JSON.stringify({ query: query, variables: variables || {} }),
  };
}

// GraphQL reports a missing login as a normal answer with an "Unauthorized" error.
function readGraphql(response) {
  if (response.status === 401) return { unauthorized: true };
  var payload = null;
  try {
    payload = JSON.parse(response.body || "");
  } catch (error) {
    // Handled below with the status.
  }
  var errors = (payload && payload.errors) || [];
  if (errors.length > 0) {
    var message = String(errors[0].message || "Unknown error")
      .replace(/^Exception while fetching data \([^)]*\) : /, "")
      .split(/\r?\n/)[0] // The rest is a Java stack trace.
      .replace(/^(?:[\w.]+(?:Exception|Error): )+/, "")
      .trim();
    if (/^unauthorized$/i.test(message)) return { unauthorized: true };
    return { error: message };
  }
  if (response.status < 200 || response.status >= 300 || !payload || !payload.data) {
    return { error: "Suwayomi answered " + response.status + " instead of its API. Check the address." };
  }
  return { data: payload.data };
}

// ui_login wants a token from the login mutation; basic_auth wants the password every time.
async function signIn(context, login) {
  var query =
    "mutation($username: String!, $password: String!) {" +
    " login(input: { username: $username, password: $password }) { accessToken } }";
  var result = readGraphql(await send(context, graphqlRequest(context, query, login, "")));
  var token = result.data && result.data.login && result.data.login.accessToken;
  if (!token) throw failure("needs-auth", "Suwayomi refused this username and password.");
  var authorization = "Bearer " + token;
  await cacheSet(context, "auth", authorization, TOKEN_TTL);
  return authorization;
}

// Runs attempt(authorization) and signs in once if Suwayomi refuses it.
export async function withLogin(context, attempt) {
  var login = await credentials(context);
  var authorization = "";
  if (login) authorization = (await cacheGet(context, "auth")) || basicHeader(login);
  var result = await attempt(authorization);
  if (!result.unauthorized) return result;
  if (!login) {
    throw failure("needs-auth", "Suwayomi asks for a login. Add the username and password, and use basic_auth or ui_login.");
  }
  result = await attempt(await signIn(context, login));
  if (result.unauthorized) throw failure("needs-auth", "Suwayomi refused this username and password.");
  return result;
}

export async function graphql(context, query, variables, timeoutMs) {
  var result = await withLogin(context, async function (authorization) {
    return readGraphql(await send(context, graphqlRequest(context, query, variables, authorization), timeoutMs));
  });
  if (result.error) throw failure("unavailable", result.error.slice(0, 300));
  return result.data;
}

// Suwayomi can show its own browser to a person at /api/v1/webview. A check passed there counts for the extension,
// because it comes from the same address and leaves its cookies in Suwayomi. Caye offers to open HTTPS pages itself.
export function explain(context, error, site) {
  if (!error || error.code !== "unavailable" || !/cloudflare|flaresolverr|captcha|turnstile|webview/i.test(messageOf(error))) return error;
  var page = baseUrl(context) + "/api/v1/webview#" + encodeURIComponent(site || "");
  if (/^https:/i.test(page)) {
    var challenge = failure("challenge", "This site wants to check that you are a person.");
    challenge.url = page;
    return challenge;
  }
  return failure("unavailable", ("This site wants to check that you are a person (" + messageOf(error).slice(0, 120) + "). Open " + page + " and pass the check, then try again.").slice(0, 480));
}
