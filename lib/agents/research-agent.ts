import type { CategoryKey } from "../types";
import { CATEGORY_KEYS } from "../categories";

/**
 * What a research answer looks like, and how it is read.
 *
 * NO API CALL (4 Dec 2026). This module used to hold the four paid calls:
 * researchCategory, researchVenueShard, verifyEventsBatch and findCorrectDates, each
 * Sonnet with web search. They are gone. The same prompts (lib/agents/prompts.ts,
 * lib/restore-check.ts) are now answered by subagents of the scheduled tasks on the
 * Claude subscription, and the scripts read those answers with the parsers that
 * remain. lib/__tests__/no-paid-api.test.ts keeps it that way.
 */

/** Raw event as returned by the agent, before geocoding/normalization. */
export interface AgentEvent {
  title: string;
  category: CategoryKey;
  venue: string;
  address: string;
  city: string;
  start: string;
  end: string;
  price: string;
  ticket_url: string;
  description: string;
  source_url: string;
  image?: string;
  /** True if the agent found this previously-listed event is now cancelled. */
  cancelled?: boolean;
}

/** Extract the JSON array from the model's reply and coerce to AgentEvent[]. */
export function parseAgentEvents(text: string, category: CategoryKey): AgentEvent[] {
  const fenced = text.match(/```json\s*([\s\S]*?)```/i);
  const raw = (fenced ? fenced[1] : text).trim();
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];

  const out: AgentEvent[] = [];
  for (const item of parsed) {
    const e = item as Record<string, unknown>;
    if (!e.title || !e.start) continue;
    const cat = (typeof e.category === "string" ? e.category : category) as CategoryKey;
    out.push({
      title: String(e.title),
      category: CATEGORY_KEYS.includes(cat) ? cat : category,
      venue: String(e.venue ?? ""),
      address: String(e.address ?? ""),
      city: String(e.city ?? ""),
      start: String(e.start),
      end: String(e.end ?? e.start),
      price: String(e.price ?? "See listing"),
      ticket_url: String(e.ticket_url ?? ""),
      description: String(e.description ?? ""),
      source_url: String(e.source_url ?? ""),
      image: e.image ? String(e.image) : undefined,
      cancelled: e.cancelled === true,
    });
  }
  return out;
}
