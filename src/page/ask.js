// Asking src/backend for something.

export const PLUGIN = "zerlaxv1.mihon-bridge"

const text = (value) => ({ kind: "text", text: value })

// Runs one operation of src/backend/panel.js. The settings page knows its connection, the window does not.
export async function ask(bridge, op, data = {}, connectionId = "") {
  const fields = { op: text(op), data: text(JSON.stringify(data)), ...(connectionId && { connectionId: text(connectionId) }) }
  const start = () => bridge.action(PLUGIN + ":panel", { kind: "object", object: fields })
  // Caye refuses a call when every place is taken. The call never started, so it is safe to ask again.
  const again = async (error) => {
    if (!/capacity/i.test(error?.message ?? "")) throw error
    await new Promise((done) => setTimeout(done, 1500))
    return start()
  }
  const result = await start().catch(again).catch(again)
  if (result?.value?.kind !== "text") throw new Error("Caye did not return an answer.")
  const answer = JSON.parse(result.value.text)
  if (answer.error) throw new Error(answer.error)
  return answer
}

// Background work goes one call at a time: Caye runs few calls at once for all plugins together.
let last = Promise.resolve()

export const inTurn = (job) => (last = last.then(job, job))
