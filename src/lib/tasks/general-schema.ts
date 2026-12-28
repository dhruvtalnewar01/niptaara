import { z } from "zod";

export const generalSchema = z.object({
  subKind: z.enum(["general", "appointment", "job_application", "meeting_agenda"]),
  desiredOutcome: z.string().max(12000),
  mainObstacle: z.string().max(12000),
  backgroundNotes: z.string().max(32000),
  availabilityQuestion: z.string().max(12000).optional(),
  steps: z.array(z.object({
    id: z.string().trim().min(1).max(160),
    text: z.string().max(12000),
    done: z.boolean()
  })).max(100).refine(steps => new Set(steps.map(step => step.id)).size === steps.length, "Each step needs its own ID")
});
