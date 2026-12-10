import { z } from "zod";
import { OPENAI_MODEL_KEY, OPENAI_PRICE_FIELDS, type PricingSnapshot } from "./snapshot";

const price = z.number().finite().min(0).max(1).optional();
const priced = (entry: Record<string, number | undefined>) =>
  Object.values(entry).some((value) => value !== undefined);
const claudeModel = z
  .object({
    input_cost_per_token: price,
    output_cost_per_token: price,
    cache_creation_input_token_cost: price,
    cache_read_input_token_cost: price,
    cache_creation_input_token_cost_above_1hr: price,
  })
  .strict()
  .refine(priced);
const openaiModel = z
  .object(Object.fromEntries(OPENAI_PRICE_FIELDS.map((field) => [field, price])))
  .strict()
  .refine(priced);
const schema = z
  .object({
    capturedAt: z.string().datetime({ offset: true }),
    models: z
      .record(z.string().regex(/claude/i), claudeModel)
      .refine((entries) => Object.keys(entries).length > 0),
    // A pricing cache an earlier release wrote has no Codex part. It reads as
    // an empty one, so its Claude prices still load; activating it carries the
    // bundled floor's Codex keys forward over it (ADR-0114), and the next
    // fetch writes both parts.
    openaiModels: z.record(z.string().regex(OPENAI_MODEL_KEY), openaiModel).default({}),
  })
  .strict();

// Cached and checked-in snapshots cross the same trust boundary. Reject a damaged
// file whole rather than quietly dropping the models whose prices were damaged.
export function parsePricingSnapshot(value: unknown): PricingSnapshot {
  return schema.parse(value) as PricingSnapshot;
}
