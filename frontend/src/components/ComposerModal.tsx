"use client";

import React, { useState } from "react";
import { Sparkles, Upload, X, Send, Save, Calendar, Clock } from "lucide-react";
import {
  BandPost,
  BandSettings,
  InstagramDraft,
  MediaItem,
  PlatformName,
  XDraft,
  YouTubeDraft,
} from "@/types/sns";
import { InstagramPreview, XPreview, YouTubePreview } from "./SnsPreviewMockups";

interface ComposerModalProps {
  open: boolean;
  onClose: () => void;
  settings: BandSettings;
  apiBaseUrl: string;
  getIdToken: () => Promise<string>;
  onSavePost: (
    payload: Omit<BandPost, "id" | "ownerId" | "ownerEmail" | "ownerName" | "createdAt" | "updatedAt">,
    requestApproval: boolean
  ) => Promise<void>;
}

export function ComposerModal({
  open,
  onClose,
  settings,
  apiBaseUrl,
  getIdToken,
  onSavePost,
}: ComposerModalProps) {
  const [memo, setMemo] = useState("");
  const [scheduleMode, setScheduleMode] = useState<"immediate" | "scheduled">("immediate");
  const [scheduledAt, setScheduledAt] = useState("");
  const [activeTab, setActiveTab] = useState<PlatformName>("instagram");
  const [media, setMedia] = useState<MediaItem[]>([]);
  const [generating, setGenerating] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [statusMsg, setStatusMsg] = useState("");

  const [instagram, setInstagram] = useState<InstagramDraft>({
    enabled: true,
    format: "feed",
    caption: "",
    hashtags: [],
  });
  const [xDraft, setXDraft] = useState<XDraft>({
    enabled: true,
    text: "",
  });
  const [youtube, setYoutube] = useState<YouTubeDraft>({
    enabled: true,
    format: "shorts",
    title: "",
    description: "",
    tags: [],
  });

  if (!open) return null;

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files) return;
    const added: MediaItem[] = [];
    for (const file of Array.from(files)) {
      const previewUrl = URL.createObjectURL(file);
      let uploadedUrl = "";
      try {
        const token = await getIdToken();
        const form = new FormData();
        form.append("file", file);
        const resp = await fetch(`${apiBaseUrl}/api/media/upload`, {
          method: "POST",
          headers: { Authorization: `Bearer ${token}` },
          body: form,
        });
        if (resp.ok) {
          const data = await resp.json();
          uploadedUrl = data.url || "";
        }
      } catch {
        // Fallback to local preview URL in browser session
      }
      added.push({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        name: file.name,
        contentType: file.type || "image/jpeg",
        size: file.size,
        url: uploadedUrl,
        previewUrl,
      });
    }
    setMedia((prev) => [...prev, ...added]);
  };

  const handleGenerateWithAdk = async () => {
    setGenerating(true);
    setStatusMsg("");
    try {
      const token = await getIdToken();
      const targetPlatforms = [
        ...(instagram.enabled ? ["instagram"] : []),
        ...(xDraft.enabled ? ["x"] : []),
        ...(youtube.enabled ? ["youtube"] : []),
      ];
      const resp = await fetch(`${apiBaseUrl}/api/adk/generate-drafts`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          memo,
          bandName: settings.bandName,
          bandHandle: settings.bandHandle,
          targetPlatforms,
          media: media.map((m) => ({ name: m.name, contentType: m.contentType, size: m.size })),
        }),
      });
      if (!resp.ok) throw new Error(await resp.text());
      const data = await resp.json();
      const drafts = data.drafts || {};
      if (drafts.instagram) {
        setInstagram((prev) => ({
          ...prev,
          format: drafts.instagram.format === "reel" ? "reel" : "feed",
          caption: drafts.instagram.caption || "",
          hashtags: Array.isArray(drafts.instagram.hashtags) ? drafts.instagram.hashtags : [],
        }));
      }
      if (drafts.x) {
        setXDraft((prev) => ({
          ...prev,
          text: drafts.x.text || "",
        }));
      }
      if (drafts.youtube) {
        setYoutube((prev) => ({
          ...prev,
          format: drafts.youtube.format === "video" ? "video" : "shorts",
          title: drafts.youtube.title || "",
          description: drafts.youtube.description || "",
          tags: Array.isArray(drafts.youtube.tags) ? drafts.youtube.tags : [],
        }));
      }
      setStatusMsg("AIが各SNS向けの下書きを生成しました。内容とプレビューを確認してください。");
    } catch (err) {
      setStatusMsg(`下書き生成に失敗しました: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setGenerating(false);
    }
  };

  const handleSubmit = async (requestApproval: boolean) => {
    if (scheduleMode === "scheduled" && !scheduledAt) {
      setStatusMsg("予約投稿の日時を指定してください。");
      return;
    }
    setSubmitting(true);
    try {
      const cleanMedia = media.map(({ previewUrl: _p, ...rest }) => rest);
      await onSavePost(
        {
          memo,
          status: requestApproval ? "pending_approval" : "draft",
          scheduleMode,
          scheduledAt: scheduleMode === "scheduled" ? new Date(scheduledAt).toISOString() : undefined,
          requiredApprovals: settings.requiredApprovals,
          approvals: [],
          rejections: [],
          platforms: { instagram, x: xDraft, youtube },
          media: cleanMedia,
        },
        requestApproval
      );
      onClose();
    } catch (err) {
      setStatusMsg(`保存に失敗しました: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="flex max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-slate-700 bg-[#141821] shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-6 py-4">
          <h2 className="text-lg font-bold text-white">新規SNS投稿を作成</h2>
          <button onClick={onClose} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="grid flex-1 grid-cols-1 gap-6 overflow-y-auto p-6 lg:grid-cols-2">
          {/* Left: Memo, Media, Schedule & Editor */}
          <div className="space-y-5">
            <div className="space-y-2">
              <label className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                1. ざっくりメモ（ライブ告知・新曲・リハ風景など）
              </label>
              <textarea
                rows={3}
                value={memo}
                onChange={(e) => setMemo(e.target.value)}
                placeholder="例：来週土曜 下北沢シェルターでレコ発ライブ！新曲のMVショートも公開します。チケ取り置きはDMで！"
                className="w-full rounded-xl border border-slate-700 bg-[#0b0d12] p-3 text-sm text-white placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-700 bg-slate-800/70 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700">
                  <Upload className="h-4 w-4" />
                  <span>画像・動画を添付 ({media.length}件)</span>
                  <input type="file" multiple accept="image/*,video/*" className="hidden" onChange={handleFileChange} />
                </label>

                <button
                  type="button"
                  onClick={handleGenerateWithAdk}
                  disabled={generating}
                  className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
                >
                  <Sparkles className="h-4 w-4" />
                  <span>{generating ? "生成中..." : "AIで各SNS向け下書きを生成"}</span>
                </button>
              </div>
            </div>

            {/* Schedule before approval */}
            <div className="rounded-xl border border-slate-800 bg-[#0b0d12] p-4 space-y-3">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                2. 投稿タイミング（承認前に指定）
              </span>
              <div className="flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={() => setScheduleMode("immediate")}
                  className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium ${
                    scheduleMode === "immediate"
                      ? "border-indigo-500 bg-indigo-500/20 text-indigo-200"
                      : "border-slate-700 text-slate-400"
                  }`}
                >
                  <Clock className="h-4 w-4" /> 承認完了後すぐに投稿
                </button>
                <button
                  type="button"
                  onClick={() => setScheduleMode("scheduled")}
                  className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium ${
                    scheduleMode === "scheduled"
                      ? "border-indigo-500 bg-indigo-500/20 text-indigo-200"
                      : "border-slate-700 text-slate-400"
                  }`}
                >
                  <Calendar className="h-4 w-4" /> 予約日時を指定
                </button>
              </div>
              {scheduleMode === "scheduled" && (
                <input
                  type="datetime-local"
                  value={scheduledAt}
                  onChange={(e) => setScheduledAt(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
                />
              )}
            </div>

            {/* Platform Tabs & Form */}
            <div className="space-y-3">
              <div className="flex gap-2 border-b border-slate-800 pb-2">
                {(["instagram", "x", "youtube"] as PlatformName[]).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setActiveTab(tab)}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold capitalize ${
                      activeTab === tab
                        ? "bg-slate-700 text-white"
                        : "text-slate-400 hover:text-white"
                    }`}
                  >
                    {tab === "x" ? "X (Twitter)" : tab}
                  </button>
                ))}
              </div>

              {activeTab === "instagram" && (
                <div className="space-y-3 rounded-xl border border-slate-800 bg-[#0b0d12] p-4">
                  <div className="flex items-center justify-between">
                    <label className="flex items-center gap-2 text-sm font-medium">
                      <input
                        type="checkbox"
                        checked={instagram.enabled}
                        onChange={(e) => setInstagram({ ...instagram, enabled: e.target.checked })}
                      />
                      Instagram に投稿する
                    </label>
                    <select
                      value={instagram.format}
                      onChange={(e) => setInstagram({ ...instagram, format: e.target.value as "feed" | "reel" })}
                      className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs text-white"
                    >
                      <option value="feed">フィード投稿</option>
                      <option value="reel">リール動画</option>
                    </select>
                  </div>
                  <textarea
                    rows={4}
                    value={instagram.caption}
                    onChange={(e) => setInstagram({ ...instagram, caption: e.target.value })}
                    placeholder="Instagram キャプション"
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 p-2.5 text-sm text-white"
                  />
                  <input
                    type="text"
                    value={instagram.hashtags.join(", ")}
                    onChange={(e) =>
                      setInstagram({
                        ...instagram,
                        hashtags: e.target.value.split(",").map((s) => s.trim()).filter(Boolean),
                      })
                    }
                    placeholder="ハッシュタグ（カンマ区切り）"
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 p-2.5 text-xs text-white"
                  />
                </div>
              )}

              {activeTab === "x" && (
                <div className="space-y-3 rounded-xl border border-slate-800 bg-[#0b0d12] p-4">
                  <label className="flex items-center gap-2 text-sm font-medium">
                    <input
                      type="checkbox"
                      checked={xDraft.enabled}
                      onChange={(e) => setXDraft({ ...xDraft, enabled: e.target.checked })}
                    />
                    X (Twitter) に投稿する
                  </label>
                  <textarea
                    rows={4}
                    value={xDraft.text}
                    onChange={(e) => setXDraft({ ...xDraft, text: e.target.value })}
                    placeholder="X ポスト本文（日本語140字目安）"
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 p-2.5 text-sm text-white"
                  />
                </div>
              )}

              {activeTab === "youtube" && (
                <div className="space-y-3 rounded-xl border border-slate-800 bg-[#0b0d12] p-4">
                  <div className="flex items-center justify-between">
                    <label className="flex items-center gap-2 text-sm font-medium">
                      <input
                        type="checkbox"
                        checked={youtube.enabled}
                        onChange={(e) => setYoutube({ ...youtube, enabled: e.target.checked })}
                      />
                      YouTube に投稿する
                    </label>
                    <select
                      value={youtube.format}
                      onChange={(e) => setYoutube({ ...youtube, format: e.target.value as "video" | "shorts" })}
                      className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs text-white"
                    >
                      <option value="shorts">ショート動画</option>
                      <option value="video">通常動画</option>
                    </select>
                  </div>
                  <input
                    type="text"
                    value={youtube.title}
                    onChange={(e) => setYoutube({ ...youtube, title: e.target.value })}
                    placeholder="YouTube タイトル（100文字以内）"
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 p-2.5 text-sm text-white"
                  />
                  <textarea
                    rows={4}
                    value={youtube.description}
                    onChange={(e) => setYoutube({ ...youtube, description: e.target.value })}
                    placeholder="概要欄"
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 p-2.5 text-sm text-white"
                  />
                </div>
              )}
            </div>

            {statusMsg && (
              <p className="rounded-lg bg-slate-800/80 px-3 py-2 text-xs text-indigo-200">{statusMsg}</p>
            )}
          </div>

          {/* Right: Live SNS Preview */}
          <div className="rounded-2xl border border-slate-800 bg-[#0b0d12] p-5">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-200">投稿前プレビュー</h3>
              <span className="text-xs text-slate-400">
                {activeTab === "instagram" ? "Instagram" : activeTab === "x" ? "X (Twitter)" : "YouTube"} の見え方
              </span>
            </div>
            {activeTab === "instagram" && (
              <InstagramPreview
                draft={instagram}
                bandName={settings.bandName}
                bandHandle={settings.bandHandle}
                media={media}
              />
            )}
            {activeTab === "x" && (
              <XPreview
                draft={xDraft}
                bandName={settings.bandName}
                bandHandle={settings.bandHandle}
                media={media}
              />
            )}
            {activeTab === "youtube" && (
              <YouTubePreview draft={youtube} bandName={settings.bandName} media={media} />
            )}
          </div>
        </div>

        <div className="flex items-center justify-end gap-3 border-t border-slate-800 px-6 py-4">
          <button
            type="button"
            disabled={submitting}
            onClick={() => handleSubmit(false)}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-700 px-4 py-2.5 text-sm font-medium text-slate-200 hover:bg-slate-800"
          >
            <Save className="h-4 w-4" /> 下書き保存
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => handleSubmit(true)}
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
          >
            <Send className="h-4 w-4" /> メンバーへ承認依頼を送る（LINE通知）
          </button>
        </div>
      </div>
    </div>
  );
}
