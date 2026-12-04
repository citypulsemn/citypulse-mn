import { describe, it, expect, vi, beforeEach } from "vitest";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { askKey, cachedFetchJson, isNeedsAnswer, makeAnswerBox, NeedsAnswer } from "../answer-box";
import { makeScreenImages, screenImagesFromBox } from "../authenticity";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "answer-box-"));
});

const fakeImage = vi.fn(async (_url: string, dest: string) => writeFileSync(dest, "jpg"));

describe("askKey", () => {
  it("is stable for the same question and differs for any change", () => {
    const k = askKey("copy", "write it");
    expect(askKey("copy", "write it")).toBe(k);
    expect(k).toMatch(/^[0-9a-f]{16}$/);
    expect(askKey("screen", "write it")).not.toBe(k);
    expect(askKey("copy", "write it.")).not.toBe(k);
    expect(askKey("images", "p", ["a"])).not.toBe(askKey("images", "p", ["b"]));
    // The separator keeps "ab"+"c" apart from "a"+"bc".
    expect(askKey("images", "p", ["ab", "c"])).not.toBe(askKey("images", "p", ["a", "bc"]));
  });
});

describe("makeAnswerBox", () => {
  it("no answer: writes the ask, records it as waiting, throws NeedsAnswer", async () => {
    const box = makeAnswerBox(dir, fakeImage);
    const err = await box.ask("copy", "write it").catch((e) => e);
    expect(isNeedsAnswer(err)).toBe(true);
    const key = askKey("copy", "write it");
    expect(box.waiting).toEqual(new Set([key]));
    const ask = JSON.parse(readFileSync(path.join(dir, "asks", `${key}.json`), "utf8"));
    expect(ask).toEqual({
      key,
      kind: "copy",
      prompt: "write it",
      images: [],
      answerFile: path.join(dir, "answers", `${key}.md`),
    });
  });

  it("a saved answer is returned and nothing waits", async () => {
    const key = askKey("screen", "is it ok?");
    makeAnswerBox(dir, fakeImage); // creates the folders
    writeFileSync(path.join(dir, "answers", `${key}.md`), "[true]");
    const box = makeAnswerBox(dir, fakeImage);
    await expect(box.ask("screen", "is it ok?")).resolves.toBe("[true]");
    expect(box.waiting.size).toBe(0);
  });

  it("an empty answer file still waits (a subagent that wrote nothing)", async () => {
    const key = askKey("screen", "q");
    makeAnswerBox(dir, fakeImage);
    writeFileSync(path.join(dir, "answers", `${key}.md`), "  \n");
    const box = makeAnswerBox(dir, fakeImage);
    await expect(box.ask("screen", "q")).rejects.toBeInstanceOf(NeedsAnswer);
  });

  it("image asks save each picture once, in order, for the subagent to open", async () => {
    fakeImage.mockClear();
    const box = makeAnswerBox(dir, fakeImage);
    await box.ask("images", "screen these", ["u1", "u2"]).catch(() => {});
    await box.ask("images", "screen these", ["u1", "u2"]).catch(() => {});
    const key = askKey("images", "screen these", ["u1", "u2"]);
    const ask = JSON.parse(readFileSync(path.join(dir, "asks", `${key}.json`), "utf8"));
    expect(ask.images).toEqual([path.join(dir, "asks", key, "1.jpg"), path.join(dir, "asks", key, "2.jpg")]);
    expect(ask.images.every((f: string) => existsSync(f))).toBe(true);
    expect(fakeImage).toHaveBeenCalledTimes(2); // not again on the second ask
  });
});

describe("the image screen through the box", () => {
  it("waiting: accepts provisionally with no warning, and the box remembers it", async () => {
    const box = makeAnswerBox(dir, fakeImage);
    const warnings: string[] = [];
    const screen = makeScreenImages(warnings, "note", (urls, note) => screenImagesFromBox(box, urls, note));
    await expect(screen(["u1", "u2"])).resolves.toEqual([true, true]);
    expect(warnings).toEqual([]);
    expect(box.waiting.size).toBe(1);
  });

  it("answered: the real verdicts", async () => {
    const box = makeAnswerBox(dir, fakeImage);
    const warnings: string[] = [];
    const screen = makeScreenImages(warnings, "note", (urls, note) => screenImagesFromBox(box, urls, note));
    await screen(["u1", "u2"]);
    const [key] = [...box.waiting];
    writeFileSync(path.join(dir, "answers", `${key}.md`), "[false, true]");
    const again = makeAnswerBox(dir, fakeImage);
    const screen2 = makeScreenImages(warnings, "note", (urls, note) => screenImagesFromBox(again, urls, note));
    await expect(screen2(["u1", "u2"])).resolves.toEqual([false, true]);
    expect(warnings).toEqual([]);
  });

  it("an unreadable answer is a broken screen: accepted, with a warning", async () => {
    const box = makeAnswerBox(dir, fakeImage);
    const warnings: string[] = [];
    const screen = makeScreenImages(warnings, "note", (urls, note) => screenImagesFromBox(box, urls, note));
    await screen(["u1"]);
    const [key] = [...box.waiting];
    writeFileSync(path.join(dir, "answers", `${key}.md`), "looks fine to me");
    const again = makeAnswerBox(dir, fakeImage);
    const screen2 = makeScreenImages(warnings, "note", (urls, note) => screenImagesFromBox(again, urls, note));
    await expect(screen2(["u1"])).resolves.toEqual([true]);
    expect(warnings[0]).toMatch(/screen unavailable/);
  });
});

describe("cachedFetchJson", () => {
  it("fetches once per URL and keeps only good answers", async () => {
    const fetchJson = vi.fn(async (url: string) => ({ ok: !url.includes("bad"), status: 200, body: { url } }));
    const cached = cachedFetchJson(dir, fetchJson);
    expect(await cached("https://p/a", {})).toEqual({ ok: true, status: 200, body: { url: "https://p/a" } });
    expect(await cached("https://p/a", {})).toEqual({ ok: true, status: 200, body: { url: "https://p/a" } });
    await cached("https://p/bad", {});
    await cached("https://p/bad", {});
    expect(fetchJson.mock.calls.map((c) => c[0])).toEqual(["https://p/a", "https://p/bad", "https://p/bad"]);
  });
});
