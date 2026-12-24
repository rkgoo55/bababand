"use client";

import React, { useState } from "react";
import {
  CheckCircle2,
  XCircle,
  Sparkles,
  RefreshCw,
  Send,
  X,
  AlertOctagon,
} from "lucide-react";
import { BandPost, BandSettings, PlatformName } from "@/types/sns";
import { InstagramPreview, XPreview, YouTubePreview } from "./SnsPreviewMockups";

interface PostDetailModalProps {
  post: BandPost | null;
  onClose: () => void;
  settings: BandSettings;
  currentUid: string;
  apiBaseUrl: string;
  getIdToken: () => Promise<string>;
  onUpdatePost: (postId: string, patch: Partial<BandPost>) => Promise<void>;
}

export function PostDetailModal({
  post,
  onClose,
  settings,
  currentUid,
  apiBaseUrl,
  getIdToken,
  onUpdatePost,
}: PostDetailModalProps) {
  const [activeTab, setActiveTab] = useState<PlatformName>("instagram");
  const [rejectPlatform, setRejectPlatform] = useState<string>("all");
  const [recommendation, setRecommendation] = useState("");
  const [busy, setBusy] = useState(false);
  const [feedbackMsg, setFeedbackMsg] = useState("");
  const [newScheduleAt, setNewScheduleAt] = useState("");

  if (!post) return null;

  const alreadyApproved = post.approvals.some((a) => a.uid === currentUid);

  const callApi = async (path: string, body?: Record<string, unknown>) => {
    setBusy(true);
    setFeedbackMsg("");
    try {
      const token = await getIdToken();
      const resp = await fetch(`${apiBaseUrl}${path}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: body ? JSON.stringify(body) : undefined,
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.detail || "API error");
      return data;
    } catch (err) {
      setFeedbackMsg(err instanceof Error ? err.message : String(err));
      return null;
    } finally {
      setBusy(false);
    }
  };

  const handleApprove = async () => {
    const res = await callApi(`/api/posts/${post.id}/approve`);
    if (res) setFeedbackMsg("承認を記録しました。");
  };

  const handleReject = async () => {
    if (!recommendation.trim()) {
      setFeedbackMsg("修正リコメンド内容を入力してください。");
      return;
    }
    const res = await callApi(`/api/posts/${post.id}/reject`, {
      targetPlatform: rejectPlatform,
      recommendation,
    });
    if (res) {
      setRecommendation("");
      setFeedbackMsg("否決（修正リコメンド）を送信し、LINEグループへ通知しました。");
    }
  };

  const handleReviseWithAdk = async (rec: string, target: string) => {
    const res = await callApi("/api/adk/revise-draft", {
      currentPlatforms: post.platforms,
      recommendation: rec,
      targetPlatform: target === "all" ? null : target,
      bandName: settings.bandName,
    });
    if (res?.drafts) {
      await onUpdatePost(post.id, {
        platforms: {
          instagram: { ...post.platforms.instagram, ...(res.drafts.instagram || {}) },
          x: { ...post.platforms.x, ...(res.drafts.x || {}) },
          youtube: { ...post.platforms.youtube, ...(res.drafts.youtube || {}) },
        },
      });
      setFeedbackMsg(res.summary || "ADKの修正案を反映しました。確認後、再度承認依頼を送ってください。");
    }
  };

  const handleRequestApprovalAgain = async () => {
    const res = await callApi(`/api/posts/${post.id}/request-approval`);
    if (res) setFeedbackMsg("再承認依頼を送信しました。");
  };

  const handleRetryFailed = async () => {
    const res = await callApi(`/api/posts/${post.id}/publish`, { onlyFailed: true });
    if (res) setFeedbackMsg("失敗したSNSの再投稿を実行しました。");
  };

  const handleReschedule = async () => {
    if (!newScheduleAt) return;
    await onUpdatePost(post.id, {
      scheduledAt: new Date(newScheduleAt).toISOString(),
      status: "pending_approval",
    });
    setFeedbackMsg("予約日時を更新し、承認待ちに戻しました。");
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="flex max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-slate-700 bg-[#141821] shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-6 py-4">
          <div>
            <h2 className="text-lg font-bold text-white">投稿詳細・承認・プレビュー</h2>
            <p className="text-xs text-slate-400">
              作成者: {post.ownerName} / 承認状況: {post.approvals.length} / {post.requiredApprovals} 人
            </p>
          </div>
          <button onClick={onClose} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="grid flex-1 grid-cols-1 gap-6 overflow-y-auto p-6 lg:grid-cols-2">
          {/* Left: Workflow, Rejections, Actions */}
          <div className="space-y-5">
            <div className="rounded-xl border border-slate-800 bg-[#0b0d12] p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-400">ステータス</span>
                <span className="rounded-full bg-slate-800 px-2.5 py-0.5 text-xs font-bold text-indigo-300">
                  {post.status}
                </span>
              </div>
              <p className="text-sm text-slate-200">{post.memo || "（メモなし）"}</p>
              <div className="flex flex-wrap gap-2 pt-2">
                {post.approvals.map((a) => (
                  <span key={a.uid} className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-1 text-xs text-emerald-300">
                    <CheckCircle2 className="h-3.5 w-3.5" /> {a.name}
                  </span>
                ))}
              </div>
            </div>

            {/* Rejections + ADK Auto-Revision */}
            {post.rejections.length > 0 && (
              <div className="space-y-2 rounded-xl border border-rose-500/40 bg-rose-500/10 p-4">
                <h3 className="flex items-center gap-1.5 text-xs font-bold text-rose-300">
                  <AlertOctagon className="h-4 w-4" /> 否決・修正リコメンド
                </h3>
                {post.rejections.map((r, idx) => (
                  <div key={idx} className="space-y-2 rounded-lg bg-black/40 p-3 text-xs text-slate-200">
                    <p className="font-semibold text-rose-200">
                      {r.name}（対象: {r.targetPlatform}）
                    </p>
                    <p>{r.recommendation}</p>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleReviseWithAdk(r.recommendation, r.targetPlatform)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500"
                    >
                      <Sparkles className="h-3.5 w-3.5" /> ADKでリコメンドを反映した修正案を生成
                    </button>
                  </div>
                ))}
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleRequestApprovalAgain}
                  className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500"
                >
                  <Send className="h-3.5 w-3.5" /> 修正完了・再度承認依頼を送る
                </button>
              </div>
            )}

            {/* Held (Missed Schedule) */}
            {post.status === "held" && (
              <div className="space-y-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-4">
                <p className="text-xs font-semibold text-amber-200">
                  予約時刻を過ぎたため保留中です。新しい予約日時を設定してください。
                </p>
                <div className="flex gap-2">
                  <input
                    type="datetime-local"
                    value={newScheduleAt}
                    onChange={(e) => setNewScheduleAt(e.target.value)}
                    className="flex-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-white"
                  />
                  <button
                    type="button"
                    onClick={handleReschedule}
                    className="rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-500"
                  >
                    日時を更新
                  </button>
                </div>
              </div>
            )}

            {/* Partial Failure Retry */}
            {post.status === "partial_failure" && (
              <div className="space-y-2 rounded-xl border border-rose-500/40 bg-rose-500/10 p-4">
                <p className="text-xs font-semibold text-rose-200">一部のSNSで投稿エラーが発生しました。</p>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleRetryFailed}
                  className="inline-flex items-center gap-2 rounded-lg bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-500"
                >
                  <RefreshCw className="h-4 w-4" /> 失敗したSNSのみ再投稿
                </button>
              </div>
            )}

            {/* Approve / Reject Controls */}
            {post.status === "pending_approval" && (
              <div className="space-y-4 rounded-xl border border-slate-800 bg-[#0b0d12] p-4">
                <button
                  type="button"
                  disabled={busy || alreadyApproved}
                  onClick={handleApprove}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 py-2.5 text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  {alreadyApproved ? "あなたは承認済みです" : "この内容で承認する"}
                </button>

                <div className="space-y-2 border-t border-slate-800 pt-3">
                  <p className="text-xs font-semibold text-slate-400">修正してほしい場合（否決＋リコメンド）</p>
                  <select
                    value={rejectPlatform}
                    onChange={(e) => setRejectPlatform(e.target.value)}
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-white"
                  >
                    <option value="all">全体</option>
                    <option value="instagram">Instagram</option>
                    <option value="x">X (Twitter)</option>
                    <option value="youtube">YouTube</option>
                  </select>
                  <textarea
                    rows={2}
                    value={recommendation}
                    onChange={(e) => setRecommendation(e.target.value)}
                    placeholder="例：Xの文章に開場時間18:30も入れてほしい"
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 p-2 text-xs text-white"
                  />
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleReject}
                    className="inline-flex items-center gap-2 rounded-lg border border-rose-500/50 bg-rose-500/20 px-4 py-2 text-xs font-semibold text-rose-200 hover:bg-rose-500/30"
                  >
                    <XCircle className="h-4 w-4" /> 否決（修正リコメンドを送る）
                  </button>
                </div>
              </div>
            )}

            {feedbackMsg && (
              <p className="rounded-lg bg-slate-800 px-3 py-2 text-xs text-indigo-200">{feedbackMsg}</p>
            )}
          </div>

          {/* Right: Live SNS Preview */}
          <div className="rounded-2xl border border-slate-800 bg-[#0b0d12] p-5">
            <div className="mb-4 flex gap-2 border-b border-slate-800 pb-2">
              {(["instagram", "x", "youtube"] as PlatformName[]).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setActiveTab(tab)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold capitalize ${
                    activeTab === tab ? "bg-slate-700 text-white" : "text-slate-400 hover:text-white"
                  }`}
                >
                  {tab === "x" ? "X (Twitter)" : tab}
                </button>
              ))}
            </div>
            {activeTab === "instagram" && (
              <InstagramPreview
                draft={post.platforms.instagram}
                bandName={settings.bandName}
                bandHandle={settings.bandHandle}
                media={post.media}
              />
            )}
            {activeTab === "x" && (
              <XPreview
                draft={post.platforms.x}
                bandName={settings.bandName}
                bandHandle={settings.bandHandle}
                media={post.media}
              />
            )}
            {activeTab === "youtube" && (
              <YouTubePreview draft={post.platforms.youtube} bandName={settings.bandName} media={post.media} />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
