// Does changing the structured-output schema between calls break the
// system-prompt cache? Three calls, same system prompt:
//   1. schema A            (expect cache write)
//   2. schema A, new text  (expect cache read)
//   3. schema B, new text  (read => schema is outside the cached prefix)
//   4. schema A again      (read => entry survived)
import "file:///C:/Users/ffarr/traitors_game/server/env.js";
import Anthropic from "@anthropic-ai/sdk";

const client = new Anthropic();
const system = "You are Agnes Mackay, a retired head teacher from Inverness, playing a parlour game of hidden traitors at Glenmorrow Castle. ".repeat(12)
  + "Answer every question in character, briefly.";
const A = { type: "object", properties: { answer: { type: "string" }, mood: { type: "string", enum: ["calm", "cross"] } }, required: ["answer", "mood"], additionalProperties: false };
const B = { type: "object", properties: { reply: { type: "string" }, suspicion: { type: "integer" } }, required: ["reply", "suspicion"], additionalProperties: false };

async function call(label, schema, text) {
  const r = await client.messages.create({
    model: "claude-opus-5-5", max_tokens: 300,
    system: [{ type: "text", text: system, cache_control: { type: "ephemeral", ttl: "1h" } }],
    messages: [{ role: "user", content: text }],
    output_config: { effort: "low", format: { type: "json_schema", schema } },
  });
  const u = r.usage;
  console.log(`${label.padEnd(22)} input ${u.input_tokens}  cacheRead ${u.cache_read_input_tokens}  cacheWrite ${u.cache_creation_input_tokens}`);
}
await call("1 schema A", A, "Good morning. How did you sleep?");
await call("2 schema A again", A, "What do you make of the weather?");
await call("3 schema B", B, "Who do you suspect today?");
await call("4 schema A again", A, "Will you take tea?");
