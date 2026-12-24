"use client";

import React, { useState } from "react";
import { UserPlus, Trash2, X, Save, ExternalLink } from "lucide-react";
import { BandMember, BandSettings } from "@/types/sns";

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  settings: BandSettings;
  members: BandMember[];
  apiBaseUrl: string;
  getIdToken: () => Promise<string>;
  onSaveSettings: (s: BandSettings) => Promise<void>;
  onAddMember: (m: Omit<BandMember, "id" | "createdAt">) => Promise<void>;
  onRemoveMember: (id: string) => Promise<void>;
}

export function SettingsModal({
  open,
  onClose,
  settings,
  members,
  apiBaseUrl,
  getIdToken,
  onSaveSettings,
  onAddMember,
  onRemoveMember,
}: SettingsModalProps) {
  const [bandName, setBandName] = useState(settings.bandName);
  const [bandHandle, setBandHandle] = useState(settings.bandHandle);
  const [requiredApprovals, setRequiredApprovals] = useState(settings.requiredApprovals);
  const [lineGroupEnabled, setLineGroupEnabled] = useState(settings.lineGroupEnabled);

  const [newEmail, setNewEmail] = useState("");
  const [newName, setNewName] = useState("");
  const [newInstrument, setNewInstrument] = useState("Gt/Vo");

  if (!open) return null;

  const handleSave = async () => {
    await onSaveSettings({
      bandName,
      bandHandle,
      requiredApprovals: Math.max(1, Number(requiredApprovals) || 2),
      lineGroupEnabled,
      updatedAt: new Date().toISOString(),
    });
    onClose();
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newEmail.trim() || !newName.trim()) return;
    await onAddMember({
      email: newEmail.trim().toLowerCase(),
      displayName: newName.trim(),
      role: members.length === 0 ? "admin" : "member",
      instrument: newInstrument.trim() || "Member",
    });
    setNewEmail("");
    setNewName("");
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-700 bg-[#141821] shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-6 py-4">
          <h2 className="text-lg font-bold text-white">バンド設定・メンバー管理</h2>
          <button onClick={onClose} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-6 overflow-y-auto p-6">
          <div className="space-y-4 rounded-xl border border-slate-800 bg-[#0b0d12] p-4">
            <h3 className="text-sm font-bold text-slate-200">基本設定</h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="text-xs text-slate-400">バンド名</label>
                <input
                  type="text"
                  value={bandName}
                  onChange={(e) => setBandName(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
                />
              </div>
              <div>
                <label className="text-xs text-slate-400">SNSアカウントID（プレビュー用）</label>
                <input
                  type="text"
                  value={bandHandle}
                  onChange={(e) => setBandHandle(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <label className="text-xs text-slate-400">公開に必要な承認人数</label>
                <input
                  type="number"
                  min={1}
                  max={10}
                  value={requiredApprovals}
                  onChange={(e) => setRequiredApprovals(Number(e.target.value))}
                  className="ml-3 w-20 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-sm text-white"
                />
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-300">
                <input
                  type="checkbox"
                  checked={lineGroupEnabled}
                  onChange={(e) => setLineGroupEnabled(e.target.checked)}
                />
                LINEグループ通知を有効にする
              </label>
            </div>
          </div>

          <div className="space-y-4 rounded-xl border border-slate-800 bg-[#0b0d12] p-4">
            <h3 className="text-sm font-bold text-slate-200">許可メンバー（事前登録メールアドレス）</h3>
            <form onSubmit={handleAdd} className="grid grid-cols-1 gap-2 sm:grid-cols-4">
              <input
                type="email"
                required
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                placeholder="member@gmail.com"
                className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white sm:col-span-2"
              />
              <input
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="名前"
                className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
              />
              <div className="flex gap-2">
                <input
                  type="text"
                  value={newInstrument}
                  onChange={(e) => setNewInstrument(e.target.value)}
                  placeholder="担当"
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2 py-2 text-xs text-white"
                />
                <button
                  type="submit"
                  className="inline-flex shrink-0 items-center justify-center rounded-lg bg-indigo-600 px-3 py-2 text-white hover:bg-indigo-500"
                >
                  <UserPlus className="h-4 w-4" />
                </button>
              </div>
            </form>

            <div className="divide-y divide-slate-800">
              {members.map((m) => (
                <div key={m.id} className="flex items-center justify-between py-2.5 text-xs">
                  <div>
                    <p className="font-semibold text-white">
                      {m.displayName} <span className="text-slate-400">({m.instrument})</span>
                    </p>
                    <p className="text-slate-400">{m.email}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onRemoveMember(m.id)}
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-500/20 hover:text-rose-300"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
              {members.length === 0 && (
                <p className="py-2 text-xs text-slate-500">まだメンバーが登録されていません。</p>
              )}
            </div>
          </div>

          <div className="space-y-3 rounded-xl border border-slate-800 bg-[#0b0d12] p-4">
            <h3 className="text-sm font-bold text-slate-200">SNSアカウント連携（トークン自動更新対応）</h3>
            <p className="text-xs text-slate-400">
              各SNSのバンドアカウントを1回認可すると、期限切れ前に自動でトークンを更新して投稿します。
            </p>
            <div className="flex flex-wrap gap-2">
              {(
                [
                  ["instagram", "Instagram を連携", "border-pink-500/40 bg-pink-500/15 text-pink-200 hover:bg-pink-500/25"],
                  ["x", "X (Twitter) を連携", "border-sky-500/40 bg-sky-500/15 text-sky-200 hover:bg-sky-500/25"],
                  ["youtube", "YouTube を連携", "border-red-500/40 bg-red-500/15 text-red-200 hover:bg-red-500/25"],
                ] as const
              ).map(([platform, label, cls]) => (
                <button
                  key={platform}
                  type="button"
                  onClick={async () => {
                    const token = await getIdToken();
                    const resp = await fetch(`${apiBaseUrl}/api/${platform}/auth-url`, {
                      headers: { Authorization: `Bearer ${token}` },
                    });
                    const data = await resp.json();
                    if (data.url) {
                      window.open(data.url, "_blank", "noopener,noreferrer");
                    } else {
                      alert(data.detail || `${platform} 連携URLの取得に失敗しました`);
                    }
                  }}
                  className={`inline-flex items-center gap-2 rounded-lg border px-4 py-2 text-xs font-semibold ${cls}`}
                >
                  <ExternalLink className="h-4 w-4" /> {label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="flex justify-end gap-3 border-t border-slate-800 px-6 py-4">
          <button
            type="button"
            onClick={handleSave}
            className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-indigo-500"
          >
            <Save className="h-4 w-4" /> 設定を保存
          </button>
        </div>
      </div>
    </div>
  );
}
