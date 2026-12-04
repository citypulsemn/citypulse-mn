/**
 * Reels pipeline — generates a posting day's 3 finished Instagram reels
 * (regular / family / weird) end to end: DB events → selection → web top-up →
 * copywriting → arch card render → Pexels b-roll (vision-screened) → ffmpeg
 * assembly → mp4 + caption + manifest.
 *
 *   npm run reels -- --answers=DIR      generate today's posting day (Mon–Thu → monday, Fri–Sun → friday)
 *   npm run reels -- --day=friday       generate a specific posting day
 *   npm run reels -- --date=2026-08-31  pretend today is another date (testing)
 *   npm run reels -- --variant=weird    only some variants (comma-separated)
 *   npm run reels -- --smoke            no-API dry run: regular card only, DB +
 *                                       card + ffmpeg are real, copy is canned,
 *                                       b-roll comes from --fixtures / defaults
 *
 * NO API CALL (Dec 2026). A real run needs --answers=DIR: every model question is
 * written to DIR/asks and the run exits 3 without building anything. The
 * citypulse-reels scheduled task answers them on the Claude subscription into
 * DIR/answers and runs the same command again, until it exits 0 or 1. See
 * lib/reels/answer-box.ts.
 *
 * Requires DATABASE_URL; real runs also need PEXELS_API_KEY. Output: <out>/<windowStart>_<day>/<variant>.mp4 (+
 * caption.txt per variant, manifest.md per day). Rotation memory lives in
 * <out>/history.json and is only saved on real runs.
 */
import { copyFile, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { hasDatabase } from "../../lib/db";
import { pickAudioFile } from "../../lib/reels/audio";
import { dayDirName, reelsOutRoot } from "../../lib/reels/paths";
import { makeScreenImages, screenImagesFromBox, seasonScreenNote } from "../../lib/reels/authenticity";
import { cachedFetchJson, isNeedsAnswer, makeAnswerBox } from "../../lib/reels/answer-box";
import { assembleReel } from "../../lib/reels/assemble";
import { renderCardToFile } from "../../lib/reels/card";
import { copywriterFromBox, writeReelContent } from "../../lib/reels/copywriter";
import { swallowedFlagsMessage } from "../../lib/reels/cli";
import { CTA_LINE, detailsLine, headerFor } from "../../lib/reels/format";
import {
  loadHistory,
  markAudioUsed,
  markClipUsed,
  markTermUsed,
  pruneHistory,
  saveHistory,
} from "../../lib/reels/history";
import { buildWeekWindow, defaultPostDay } from "../../lib/reels/keys";
import { loadWindowEvents } from "../../lib/reels/load-events";
import {
  chooseClipsForReel,
  type ChosenClip,
  defaultPexelsDeps,
  downloadChosenClips,
} from "../../lib/reels/pexels";
import { topUpFromBox, topUpVariant } from "../../lib/reels/research-topup";
import { finalistScreenFromBox, finalizeFinalists, screenFinalists } from "../../lib/reels/finalist-screen";
import {
  mergeTopUp,
  partitionEvents,
  selectFive,
} from "../../lib/reels/select-events";
import { buildTimeline } from "../../lib/reels/timeline";
import type {
  BrollLine,
  PickedClip,
  PostDay,
  ReelContent,
  Variant,
  VariantSelection,
  WeekWindow,
} from "../../lib/reels/types";
import { SHOT_TYPES, VARIANTS } from "../../lib/reels/types";
import { validateReelContent } from "../../lib/reels/validate";
import { recordRunSpend } from "../../lib/model-spend";

const argOf = (name: string): string | null => {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : null;
};

const docsDir = path.join(os.homedir(), "Documents", "CityPulseMN");
const OUT_ROOT = argOf("out") ?? reelsOutRoot();
const AUDIO_ROOT = process.env.REELS_AUDIO_DIR ?? path.join(docsDir, "Audio");
const FIXTURE_DIR =
  argOf("fixtures") ??
  process.env.REELS_FIXTURE_CLIPS ??
  path.join(docsDir, "Reels", "r75_monday_weird");

const WAITING = "waiting for answers — the citypulse-reels task answers them and runs again";

interface ReelOutcome {
  variant: Variant;
  status: "built" | "skipped";
  reason?: string;
  videoFile?: string;
  captionFile?: string;
  durationSec?: number;
  events: string[];
  excluded: { title: string; reason: string }[];
  warnings: string[];
  clips: { label: string; pexelsId: number | null; term: string; authenticity: string }[];
  audioNote?: string;
}

/** Canned, validator-clean content so --smoke runs without any API key. */
function smokeContent(day: PostDay, window: WeekWindow, selection: VariantSelection): ReelContent {
  const flavors = ["aerial", "handheld", "slow motion", "timelapse"];
  const subjects = [
    "Minneapolis skyline",
    "Minneapolis lakefront",
    "Stone Arch Bridge",
    "Minneapolis street",
    "Minneapolis farmers market",
    "Minneapolis downtown",
    "Mississippi river Minneapolis",
  ];
  const broll: BrollLine[] = subjects.map((subject, i) => {
    const shotType = ((window.shotTypeKey + i) % 4) as BrollLine["shotType"];
    return {
      label: i === 0 ? "HOOK" : i === subjects.length - 1 ? "CTA" : `event ${i}`,
      terms: [
        `${subject} ${flavors[shotType]}`,
        `${subject} summer`,
        "Minnesota city summer",
      ],
      shotType,
    };
  });
  return {
    day,
    variant: selection.variant,
    card: {
      variant: selection.variant,
      header: headerFor(day, selection.variant, window),
      events: selection.events.map((e) => ({
        name: e.title.split(/\s+/).slice(0, 5).join(" "),
        details: detailsLine(e, window),
      })),
      cta: CTA_LINE,
    },
    caption:
      "Smoke test caption. Five real events straight from the database, rendered end to end without a single model call. If you can read this on a finished reel, the template works.",
    broll,
  };
}

async function fixtureClips(dir: string): Promise<PickedClip[]> {
  const files = (await readdir(dir)).filter((f) => f.toLowerCase().endsWith(".mp4")).sort();
  if (files.length < 7) {
    throw new Error(`fixture dir ${dir} has ${files.length} mp4s — need 7 (use --fixtures=)`);
  }
  return files.slice(0, 7).map((f, i) => ({
    pexelsId: 0,
    file: path.join(dir, f),
    width: 1080,
    height: 1920,
    durationSec: 0,
    termUsed: `fixture:${f}`,
    authenticity: "passed" as const,
    creditName: "fixture",
    creditUrl: "",
  }));
}

async function main() {
  // `npm run reels --smoke` (no bare "--") would be a full paid run into the real folder.
  const kept = swallowedFlagsMessage("reels", ["smoke", "date", "day", "variant", "out", "fixtures", "answers"]);
  if (kept) {
    console.error(`[reels] ${kept}`);
    process.exit(2);
  }

  const smoke = process.argv.includes("--smoke");
  const dateArg = argOf("date");
  const now = dateArg ? new Date(`${dateArg}T09:00:00`) : new Date();
  const day = (argOf("day") as PostDay | null) ?? defaultPostDay(now);
  if (day !== "monday" && day !== "friday") throw new Error(`--day must be monday or friday`);
  const window = buildWeekWindow(now, day);
  const todayIso = now.toISOString().slice(0, 10);
  const variantFilter = argOf("variant")?.split(",") ?? (smoke ? ["regular"] : [...VARIANTS]);
  const variants = VARIANTS.filter((v) => variantFilter.includes(v));

  if (!hasDatabase) throw new Error("DATABASE_URL is required");
  const answersDir = argOf("answers");
  if (!smoke && !answersDir) {
    throw new Error("pass --answers=DIR (the citypulse-reels task does), or --smoke. Reels no longer call the API.");
  }
  if (smoke && answersDir) throw new Error("--smoke and --answers do different jobs; pass one.");
  const box = answersDir ? makeAnswerBox(answersDir) : null;
  if (!smoke && !process.env.PEXELS_API_KEY) throw new Error("PEXELS_API_KEY is required (or use --smoke)");

  const dayDir = path.join(OUT_ROOT, dayDirName(window.start, day));
  await mkdir(dayDir, { recursive: true });
  const historyPath = path.join(OUT_ROOT, "history.json");
  const history = loadHistory(historyPath);

  console.log(
    `[reels] ${day} window ${window.start}..${window.end} · ISO week ${window.isoWeek} · ` +
      `shot key ${window.shotTypeKey} (${SHOT_TYPES[window.shotTypeKey]}) · audio lane ${window.audioLane}` +
      `${smoke ? " · SMOKE" : ""}`,
  );

  const candidates = await loadWindowEvents(window);
  const { pools, excluded: poolExcluded } = partitionEvents(candidates, window);
  console.log(
    `[reels] DB: ${candidates.length} events → regular ${pools.regular.length} · ` +
      `family ${pools.family.length} · weird ${pools.weird.length} · excluded ${poolExcluded.length}`,
  );

  const outcomes: ReelOutcome[] = [];
  // Pass 1 asks every question (selection, copy, b-roll screen) for every reel.
  // Pass 2 downloads and assembles, and runs only once nothing is waiting, so a
  // round that still has open questions downloads nothing and saves no history.
  const prepared: { outcome: ReelOutcome; content: ReelContent; cardFile: string; variantDir: string; chosen: ChosenClip[] | null }[] = [];

  for (const variant of variants) {
    const outcome: ReelOutcome = {
      variant,
      status: "skipped",
      events: [],
      excluded: [],
      warnings: [],
      clips: [],
    };
    outcomes.push(outcome);
    const waitingBefore = box?.waiting.size ?? 0;
    try {
      // Select → web top-up → model brand screen, looped until the five
      // finalists are clean (lib/reels/finalist-screen.ts). The pattern screen
      // already ran in partitionEvents; the model catches what patterns can't
      // (a listing that names a performer or a cause, not a category). Smoke
      // runs skip both the search and the model.
      const { selection, warnings: finalistWarnings } = await finalizeFinalists({
        pool: pools[variant],
        variant,
        select: (p) => selectFive(p, variant),
        topUp: box
          ? (need, haveTitles) => {
              console.log(`[reels] ${variant}: pool short by ${need} — web top-up…`);
              return topUpVariant(variant, window, need, haveTitles, topUpFromBox(box));
            }
          : undefined,
        merge: mergeTopUp,
        screen: box ? (events) => screenFinalists(events, todayIso, finalistScreenFromBox(box)) : undefined,
      });
      outcome.warnings.push(...finalistWarnings);
      const modelFlags = selection.excluded.filter((x) => x.reason.startsWith("brand screen (model)"));
      for (const f of modelFlags) console.log(`[reels] ${variant}: swapped out "${f.title}" — ${f.reason}`);
      outcome.excluded = selection.excluded;
      if (selection.shortfall > 0) {
        outcome.reason = `only ${selection.events.length}/5 events after ${smoke ? "DB (smoke skips top-up)" : "top-up"} — reel not built (never pad, never invent)`;
        console.warn(`[reels] ${variant}: ${outcome.reason}`);
        continue;
      }

      const content = box
        ? await writeReelContent(day, variant, window, selection, copywriterFromBox(box))
        : smokeContent(day, window, selection);
      outcome.events = content.card.events.map((e) => `${e.name} — ${e.details}`);
      outcome.warnings.push(...validateReelContent(content, window).warnings);

      const variantDir = path.join(dayDir, variant);
      await mkdir(variantDir, { recursive: true });
      const cardFile = path.join(variantDir, "card.png");
      await renderCardToFile(content.card, cardFile);

      let chosen: ChosenClip[] | null = null;
      if (box) {
        const result = await chooseClipsForReel(
          content.broll,
          { apiKey: process.env.PEXELS_API_KEY!, todayIso, history },
          {
            ...defaultPexelsDeps,
            fetchJson: cachedFetchJson(box.dir, defaultPexelsDeps.fetchJson),
            screenImages: makeScreenImages(
              outcome.warnings,
              seasonScreenNote(Number(window.start.slice(5, 7))),
              (urls, note) => screenImagesFromBox(box, urls, note),
            ),
          },
        );
        outcome.warnings.push(...result.warnings);
        chosen = result.clips;
        // Held now, as the download would hold them, so the next reel in this
        // run does not choose the same clip.
        for (const c of chosen) {
          markTermUsed(history, c.termUsed, todayIso);
          markClipUsed(history, String(c.pexelsId), todayIso);
        }
      }
      if ((box?.waiting.size ?? 0) > waitingBefore) {
        outcome.reason = WAITING;
        console.log(`[reels] ${variant}: ${WAITING}`);
        continue;
      }
      prepared.push({ outcome, content, cardFile, variantDir, chosen });
    } catch (err) {
      if (isNeedsAnswer(err)) {
        outcome.reason = WAITING;
        console.log(`[reels] ${variant}: ${WAITING}`);
        continue;
      }
      outcome.reason = err instanceof Error ? err.message : String(err);
      console.error(`[reels] ${variant}: FAILED — ${outcome.reason}`);
    }
  }

  if (box && box.waiting.size > 0) {
    console.log(
      `[reels] ${box.waiting.size} question(s) waiting in ${path.join(box.dir, "asks")} — ` +
        `answer them into ${path.join(box.dir, "answers")} and run the same command again. Nothing was built or saved.`,
    );
    process.exitCode = 3;
    return;
  }

  for (const { outcome, content, cardFile, variantDir, chosen } of prepared) {
    const { variant } = outcome;
    try {
      const picked: PickedClip[] = chosen
        ? await downloadChosenClips(chosen, path.join(variantDir, "clips"), history, todayIso)
        : await fixtureClips(FIXTURE_DIR);
      outcome.clips = picked.map((c, i) => ({
        label: content.broll[i]?.label ?? `line ${i + 1}`,
        pexelsId: c.pexelsId || null,
        term: c.termUsed,
        authenticity: c.authenticity,
      }));

      const audio = pickAudioFile(variant, AUDIO_ROOT, history, todayIso, window.isoWeek);
      outcome.audioNote = audio.note;

      const outFile = path.join(dayDir, `${variant}.mp4`);
      const timeline = buildTimeline(picked.length);
      const { durationSec } = await assembleReel({
        clips: picked.map((c) => ({ file: c.file })),
        timeline,
        cardFile,
        audioFile: audio.file,
        outFile,
      });
      if (audio.file) markAudioUsed(history, path.basename(audio.file), todayIso);

      const captionFile = path.join(dayDir, `${variant}.caption.txt`);
      await writeFile(captionFile, content.caption + "\n");
      outcome.status = "built";
      outcome.videoFile = outFile;
      outcome.captionFile = captionFile;
      outcome.durationSec = durationSec;
      console.log(`[reels] ${variant}: built ${path.basename(outFile)} (${durationSec.toFixed(2)}s)`);
    } catch (err) {
      outcome.reason = err instanceof Error ? err.message : String(err);
      console.error(`[reels] ${variant}: FAILED — ${outcome.reason}`);
    }
  }

  if (!smoke) saveHistory(pruneHistory(history, todayIso), historyPath); // only reached with nothing waiting

  const manifest = [
    `# Reels — ${day} ${window.start}..${window.end}`,
    ``,
    `Generated ${now.toISOString()} · ISO week ${window.isoWeek} · shot key ${window.shotTypeKey} (${SHOT_TYPES[window.shotTypeKey]}) · audio lane ${window.audioLane}${smoke ? " · **SMOKE RUN**" : ""}`,
    ``,
    `DB events in window: ${candidates.length} (regular ${pools.regular.length} / family ${pools.family.length} / weird ${pools.weird.length}); pool exclusions: ${poolExcluded.length}`,
    ...poolExcluded.map((e) => `- excluded: ${e.title} — ${e.reason}`),
    ``,
    ...outcomes.flatMap((o) => [
      `## ${o.variant} — ${o.status.toUpperCase()}${o.reason ? ` (${o.reason})` : ""}`,
      ...(o.videoFile ? [`Video: ${o.videoFile} (${o.durationSec?.toFixed(2)}s)`] : []),
      ...(o.audioNote ? [o.audioNote] : []),
      ...(o.events.length ? ["", "Events:", ...o.events.map((e) => `- ${e}`)] : []),
      ...(o.clips.length
        ? [
            "",
            "Clips:",
            ...o.clips.map(
              (c) =>
                `- ${c.label}: ${c.pexelsId ? `pexels #${c.pexelsId}` : c.term} via "${c.term}"${c.authenticity === "waived" ? " ⚠ AUTHENTICITY WAIVED — review before posting" : ""}`,
            ),
          ]
        : []),
      ...(o.warnings.length ? ["", "Warnings:", ...o.warnings.map((w) => `- ⚠ ${w}`)] : []),
      ...(o.excluded.length
        ? ["", `Not on this card (${o.excluded.length}):`, ...o.excluded.map((e) => `- ${e.title} — ${e.reason}`)]
        : []),
      ``,
    ]),
  ].join("\n");
  await writeFile(path.join(dayDir, "manifest.md"), manifest + "\n");

  // Machine-readable twin of the manifest — the publish gate (phase 2)
  // consumes this, never the markdown. Shape: DayManifest in lib/reels/publish/types.ts.
  const toManifestOutcome = (o: ReelOutcome) => ({
    variant: o.variant,
    status: o.status,
    ...(o.reason ? { reason: o.reason } : {}),
    ...(o.videoFile ? { videoFile: o.videoFile } : {}),
    ...(o.captionFile ? { captionFile: o.captionFile } : {}),
    ...(o.durationSec !== undefined ? { durationSec: o.durationSec } : {}),
    warnings: o.warnings,
    waivedClips: o.clips.filter((c) => c.authenticity === "waived").length,
  });
  const manifestJsonPath = path.join(dayDir, "manifest.json");
  let existing: { smoke?: boolean; outcomes?: { variant: string }[] } | null = null;
  try {
    existing = JSON.parse(await readFile(manifestJsonPath, "utf8"));
  } catch {
    existing = null;
  }
  if (smoke && existing && existing.smoke === false) {
    // Never let a smoke rerun clobber a real day's publish gate — park it.
    await writeFile(
      path.join(dayDir, "manifest.smoke.json"),
      JSON.stringify({ day, window, generatedAt: now.toISOString(), smoke, outcomes: outcomes.map(toManifestOutcome) }, null, 2) + "\n",
    );
    console.warn("[reels] smoke run left the existing real manifest.json untouched (wrote manifest.smoke.json)");
  } else {
    // A partial (--variant) rerun merges into the existing manifest so
    // rebuilding one reel never erases its siblings' publishability.
    const merged = new Map<string, ReturnType<typeof toManifestOutcome>>();
    if (!smoke && existing && existing.smoke === false && Array.isArray(existing.outcomes)) {
      for (const o of existing.outcomes) merged.set(o.variant, o as ReturnType<typeof toManifestOutcome>);
    }
    for (const o of outcomes) merged.set(o.variant, toManifestOutcome(o));
    await writeFile(
      manifestJsonPath,
      JSON.stringify(
        { day, window, generatedAt: now.toISOString(), smoke, outcomes: [...merged.values()] },
        null,
        2,
      ) + "\n",
    );
  }

  const built = outcomes.filter((o) => o.status === "built").length;
  console.log(`[reels] done — ${built}/${variants.length} reels built · ${dayDir}`);
  if (built < variants.length) process.exitCode = 1;
}

// Awaited, not in a .finally(): process.exit() kills the process on the spot,
// so a pending ledger insert would simply never land.
main().then(
  async () => {
    await recordRunSpend("reels");
    process.exit(process.exitCode ?? 0);
  },
  async (err) => {
    console.error("[reels] fatal:", err);
    await recordRunSpend("reels", "run failed");
    process.exit(1);
  },
);
