"use client";

import React from "react";
import { AlertTriangle, Heart, MessageCircle, Repeat2, Share, ThumbsUp, Eye } from "lucide-react";
import { InstagramDraft, MediaItem, XDraft, YouTubeDraft } from "@/types/sns";

function getWeightedXLength(text: string): number {
  let count = 0;
  for (const ch of text) {
    count += ch.charCodeAt(0) > 0x7f ? 2 : 1;
  }
  return count;
}

export function InstagramPreview({
  draft,
  bandName,
  bandHandle,
  media,
}: {
  draft: InstagramDraft;
  bandName: string;
  bandHandle: string;
  media: MediaItem[];
}) {
  const first = media[0];
  const mediaSrc = first?.previewUrl || first?.url;
  const fullText = `${draft.caption}\n\n${draft.hashtags.map((h) => `#${h.replace(/^#/, "")}`).join(" ")}`.trim();
  const warnings: string[] = [];
  if (!first) warnings.push("Instagram投稿には画像または動画の添付が必要です。");
  if (fullText.length > 2200) warnings.push(`キャプションが上限（2,200文字）を超えています（現在 ${fullText.length} 文字）。`);
  if (draft.hashtags.length > 30) warnings.push(`ハッシュタグは30個以内が推奨です（現在 ${draft.hashtags.length} 個）。`);

  return (
    <div className="space-y-3">
      {warnings.map((w, i) => (
        <div key={i} className="flex items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
          <span>{w}</span>
        </div>
      ))}
      <div className="mx-auto w-full max-w-[340px] overflow-hidden rounded-2xl border border-slate-700 bg-black text-white shadow-xl">
        <div className="flex items-center justify-between px-3 py-2.5">
          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-full bg-gradient-to-tr from-amber-500 via-pink-500 to-purple-600 text-xs font-bold">
              {bandName.slice(0, 1).toUpperCase()}
            </div>
            <div>
              <p className="text-xs font-semibold leading-none">{bandHandle.replace(/^@/, "")}</p>
              <p className="text-[10px] text-slate-400">{draft.format === "reel" ? "Reels" : "Feed"}</p>
            </div>
          </div>
          <span className="text-xs text-slate-400">•••</span>
        </div>

        <div className={`relative flex items-center justify-center bg-slate-900 ${draft.format === "reel" ? "aspect-[9/16] max-h-[360px]" : "aspect-square"}`}>
          {mediaSrc ? (
            first?.contentType.startsWith("video") ? (
              <video src={mediaSrc} controls className="h-full w-full object-cover" />
            ) : (
              <img src={mediaSrc} alt={first?.name || "Instagram media"} className="h-full w-full object-cover" />
            )
          ) : (
            <div className="px-4 text-center text-xs text-slate-500">メディア未添付（画像または動画を追加してください）</div>
          )}
        </div>

        <div className="space-y-1.5 px-3 py-2.5">
          <div className="flex items-center gap-3 text-slate-200">
            <Heart className="h-5 w-5" />
            <MessageCircle className="h-5 w-5" />
            <Share className="h-5 w-5" />
          </div>
          <p className="whitespace-pre-wrap text-xs leading-relaxed text-slate-100">
            <span className="mr-1.5 font-semibold">{bandHandle.replace(/^@/, "")}</span>
            {draft.caption || "キャプション未入力"}
          </p>
          {draft.hashtags.length > 0 && (
            <p className="text-xs text-sky-400">
              {draft.hashtags.map((h) => `#${h.replace(/^#/, "")}`).join(" ")}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

export function XPreview({
  draft,
  bandName,
  bandHandle,
  media,
}: {
  draft: XDraft;
  bandName: string;
  bandHandle: string;
  media: MediaItem[];
}) {
  const weightedLen = getWeightedXLength(draft.text || "");
  const isOver = weightedLen > 280;
  const first = media[0];
  const mediaSrc = first?.previewUrl || first?.url;

  return (
    <div className="space-y-3">
      {isOver && (
        <div className="flex items-center gap-2 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
          <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400" />
          <span>Xの文字数上限（280換算 / 日本語140字）を超えています（現在 {weightedLen} / 280）。</span>
        </div>
      )}
      <div className="mx-auto w-full max-w-[440px] rounded-2xl border border-slate-700 bg-black p-4 text-white shadow-xl">
        <div className="flex gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-slate-800 text-sm font-bold text-sky-400">
            {bandName.slice(0, 1).toUpperCase()}
          </div>
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex items-center gap-1.5 text-sm">
              <span className="truncate font-bold">{bandName}</span>
              <span className="truncate text-slate-400">@{bandHandle.replace(/^@/, "")}</span>
              <span className="text-slate-500">· 今</span>
            </div>
            <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-100">
              {draft.text || "ポスト本文が未入力です"}
            </p>
            {mediaSrc && (
              <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900">
                {first?.contentType.startsWith("video") ? (
                  <video src={mediaSrc} controls className="max-h-64 w-full object-cover" />
                ) : (
                  <img src={mediaSrc} alt={first?.name || "X media"} className="max-h-64 w-full object-cover" />
                )}
              </div>
            )}
            <div className="flex items-center justify-between pt-1 text-xs text-slate-500">
              <span className="flex items-center gap-1"><MessageCircle className="h-4 w-4" /> 0</span>
              <span className="flex items-center gap-1"><Repeat2 className="h-4 w-4" /> 0</span>
              <span className="flex items-center gap-1"><Heart className="h-4 w-4" /> 0</span>
              <span className={`font-mono ${isOver ? "text-rose-400 font-bold" : "text-slate-400"}`}>
                {weightedLen}/280
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function YouTubePreview({
  draft,
  bandName,
  media,
}: {
  draft: YouTubeDraft;
  bandName: string;
  media: MediaItem[];
}) {
  const firstVideo = media.find((m) => m.contentType.startsWith("video")) || media[0];
  const mediaSrc = firstVideo?.previewUrl || firstVideo?.url;
  const warnings: string[] = [];
  if ((draft.title || "").length > 100) warnings.push(`タイトルが100文字を超えています（現在 ${draft.title.length} 文字）。`);
  if (!firstVideo) warnings.push("YouTube投稿には動画ファイルの添付が必要です。");

  return (
    <div className="space-y-3">
      {warnings.map((w, i) => (
        <div key={i} className="flex items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
          <span>{w}</span>
        </div>
      ))}
      <div className="mx-auto w-full max-w-[440px] overflow-hidden rounded-2xl border border-slate-700 bg-[#0f0f0f] text-white shadow-xl">
        <div className={`relative flex items-center justify-center bg-black ${draft.format === "shorts" ? "aspect-[9/16] max-h-[340px]" : "aspect-video"}`}>
          {mediaSrc ? (
            firstVideo?.contentType.startsWith("video") ? (
              <video src={mediaSrc} controls className="h-full w-full object-contain" />
            ) : (
              <img src={mediaSrc} alt={draft.title} className="h-full w-full object-cover" />
            )
          ) : (
            <div className="px-4 text-center text-xs text-slate-500">動画プレビュー（動画未添付）</div>
          )}
          <span className="absolute right-2 top-2 rounded bg-red-600 px-2 py-0.5 text-[10px] font-bold uppercase">
            {draft.format === "shorts" ? "Shorts" : "Video"}
          </span>
        </div>
        <div className="space-y-2 p-3.5">
          <h4 className="line-clamp-2 text-sm font-bold leading-snug">
            {draft.title || "動画タイトル未入力"}
          </h4>
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span className="font-medium text-slate-200">{bandName}</span>
            <span className="flex items-center gap-3">
              <span className="flex items-center gap-1"><Eye className="h-3.5 w-3.5" /> 0回</span>
              <span className="flex items-center gap-1"><ThumbsUp className="h-3.5 w-3.5" /> 0</span>
            </span>
          </div>
          <div className="rounded-lg bg-slate-900 p-2.5 text-xs text-slate-300">
            <p className="whitespace-pre-wrap line-clamp-4">{draft.description || "概要欄未入力"}</p>
          </div>
        </div>
      </div>
    </div>
  );
}
