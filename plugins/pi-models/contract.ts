import { defineRpcContract } from "@get-bb/plugin-sdk";
import { z } from "zod";
import { requestShapes } from "./order.ts";

const id = z.string().min(1).max(400);
export const measurement = z.object({
  at: z.number(), ms: z.number(), outcome: z.enum(["ok", "error", "offline"]), detail: z.string(),
});
export const model = z.object({
  id, name: z.string(), group: id, available: z.boolean(), enabled: z.boolean(),
  input: z.number().nullable(), output: z.number().nullable(), recent: z.array(measurement),
});
const price = z.number().nullable();
const comparisonRow = z.object({
  id, name: z.string(), group: id, groupEnabled: z.boolean(), available: z.boolean(), enabled: z.boolean(),
  input: price, output: price, context: z.number().nullable(),
  lastMs: z.number().nullable(), lastOutcome: z.string().nullable(), lastAt: z.number().nullable(), cost: price,
});
const catalog = z.object({
  groups: z.array(z.object({ id, name: z.string(), enabled: z.boolean(), models: z.array(model) })),
  models: z.array(z.object({
    id, name: z.string(), sizes: z.array(z.object({ id, name: z.string() })),
  })),
  shapes: z.array(z.object({ id, name: z.string() })),
  pickerCount: z.number().int().nonnegative().nullable(),
  pending: z.boolean(), configured: z.boolean(), piEnabled: z.boolean(), conflict: z.boolean(),
});
const comparison = z.object({
  shape: z.object({ id, name: z.string() }), rows: z.array(comparisonRow),
  cheapest: id.nullable(), fastest: id.nullable(),
});

const directory = z.object({
  at: z.number(),
  tools: z.array(id),
  machines: z.array(z.object({ id, name: z.string() })),
  agents: z.array(z.object({
    id, name: z.string(), primary: z.boolean(),
    status: z.enum(["ready", "disabled", "missing", "unavailable", "auth", "failed", "empty", "enabled"]),
    models: z.array(z.object({
      id, name: z.string(), service: z.string(), family: z.string(), access: z.string(),
      efforts: z.array(z.string()),
    })),
  })),
});
export type Directory = z.infer<typeof directory>;

export const rpcContract = defineRpcContract({
  directory: { input: z.object({ hostId: id.optional(), projectId: id.optional(), threadId: id.optional() }), output: directory },
  catalog: { input: z.object({}), output: catalog },
  compare: { input: z.object({ shape: z.enum(requestShapes.map(shape => shape.id)).optional() }), output: comparison },
  applyOrder: { input: z.object({}), output: catalog },
  toggle: { input: z.object({ scope: z.enum(["group", "model"]), id, enabled: z.boolean() }), output: catalog },
  move: { input: z.object({ scope: z.enum(["group", "model"]), id, step: z.union([z.literal(-1), z.literal(1)]) }), output: catalog },
  setPi: { input: z.object({ enabled: z.boolean() }), output: catalog },
  probe: { input: z.object({ ids: z.array(id).min(1).max(100) }), output: catalog },
});

export type Catalog = z.infer<typeof catalog>;
export type Measurement = z.infer<typeof measurement>;
export type ComparisonResult = z.infer<typeof comparison>;
