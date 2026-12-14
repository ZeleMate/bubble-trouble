import { describe, expect, it } from "vitest";
import { z } from "zod";

import {
  SIM_RULES_VERSION,
  SIM_TICK_RATE_HZ,
  getSimBootstrapInfo,
} from "../src/index.js";

describe("headless simulation bootstrap exports", () => {
  it("exports 60 Hz simulation metadata", () => {
    expect(SIM_TICK_RATE_HZ).toBe(60);
    expect(SIM_RULES_VERSION).toBe("0.2.4");
    expect(getSimBootstrapInfo()).toEqual({
      title: "Tide Poppers",
      tickRateHz: 60,
      rulesVersion: "0.2.4",
    });
  });

  it("supports Zod v4 JSON Schema generation", () => {
    const schema = z.object({
      action: z.enum(["move", "push", "wait"]),
      amount: z.number().int().min(1).max(30),
    });

    const jsonSchema = z.toJSONSchema(schema);
    expect(jsonSchema).toMatchObject({
      type: "object",
      required: ["action", "amount"],
    });
  });
});
