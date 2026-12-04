import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

/**
 * THE ANSWER BOX (Dec 2026): how reels ask a model a question without calling the API.
 *
 * Until 4 Dec 2026 the four reels questions (finalist brand screen, web top-up,
 * copywriting, b-roll image screen) were paid Anthropic calls. Now each question is
 * written to <dir>/asks/<key>.json and the run stops short of building that reel. The
 * citypulse-reels scheduled task has subagents answer every open ask on the Claude
 * subscription, saves each answer as <dir>/answers/<key>.md, and reruns. A rerun
 * asks the same questions in the same words, so the key finds the saved answer and
 * the run gets one step further. It repeats until nothing is left to ask.
 *
 * The key is a hash of the question itself, so an answer can never be read back
 * against a different question, and a changed question (a retry that says what was
 * wrong) is a new ask, not a stale answer.
 */

export type AskKind = "screen" | "topup" | "copy" | "images";

export interface Ask {
  key: string;
  kind: AskKind;
  prompt: string;
  /** Image files the answer must look at, in order ("images" asks only). */
  images: string[];
  /** Where the answer goes. */
  answerFile: string;
}

/** Thrown when a question has no saved answer yet. The run treats that reel as waiting. */
export class NeedsAnswer extends Error {
  constructor(readonly key: string) {
    super(`waiting for an answer (${key})`);
    this.name = "NeedsAnswer";
  }
}

export const isNeedsAnswer = (err: unknown): err is NeedsAnswer => err instanceof NeedsAnswer;

export function askKey(kind: AskKind, prompt: string, imageUrls: string[] = []): string {
  return createHash("sha256")
    .update([kind, prompt, ...imageUrls].join("\u0000"))
    .digest("hex")
    .slice(0, 16);
}

export interface AnswerBox {
  dir: string;
  /** The saved answer, or writes the ask and throws NeedsAnswer. */
  ask(kind: AskKind, prompt: string, imageUrls?: string[]): Promise<string>;
  /** Keys asked this run that have no answer yet. */
  waiting: Set<string>;
}

export function makeAnswerBox(
  dir: string,
  /** Saves a picture for an "images" ask; tests inject a fake. */
  fetchImage: (url: string, dest: string) => Promise<void> = downloadImage,
): AnswerBox {
  const asks = path.join(dir, "asks");
  const answers = path.join(dir, "answers");
  mkdirSync(asks, { recursive: true });
  mkdirSync(answers, { recursive: true });
  const waiting = new Set<string>();

  return {
    dir,
    waiting,
    async ask(kind, prompt, imageUrls = []) {
      const key = askKey(kind, prompt, imageUrls);
      const answerFile = path.join(answers, `${key}.md`);
      if (existsSync(answerFile)) {
        const text = readFileSync(answerFile, "utf8");
        // An empty file is a subagent that wrote nothing: still unanswered.
        if (text.trim().length > 0) return text;
      }
      const askFile = path.join(asks, `${key}.json`);
      if (!existsSync(askFile)) {
        const images: string[] = [];
        for (const [i, url] of imageUrls.entries()) {
          const dest = path.join(asks, key, `${i + 1}.jpg`);
          mkdirSync(path.dirname(dest), { recursive: true });
          await fetchImage(url, dest);
          images.push(dest);
        }
        const record: Ask = { key, kind, prompt, images, answerFile };
        writeFileSync(askFile, JSON.stringify(record, null, 2));
      }
      waiting.add(key);
      throw new NeedsAnswer(key);
    },
  };
}

async function downloadImage(url: string, dest: string): Promise<void> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`image download failed (${res.status}) for ${url}`);
  writeFileSync(dest, Buffer.from(await res.arrayBuffer()));
}

/**
 * Pexels search results kept in <dir>/pexels, so each rerun searches exactly what
 * the first run did (same candidates, same image asks) and the free tier's 200
 * searches an hour are not spent again on every round.
 */
export function cachedFetchJson<R extends { ok: boolean }>(
  dir: string,
  fetchJson: (url: string, headers: Record<string, string>) => Promise<R>,
): (url: string, headers: Record<string, string>) => Promise<R> {
  const cache = path.join(dir, "pexels");
  mkdirSync(cache, { recursive: true });
  return async (url, headers) => {
    const file = path.join(cache, `${createHash("sha256").update(url).digest("hex").slice(0, 16)}.json`);
    if (existsSync(file)) return JSON.parse(readFileSync(file, "utf8")) as R;
    const res = await fetchJson(url, headers);
    if (res.ok) writeFileSync(file, JSON.stringify(res));
    return res;
  };
}
