"use client";

import React, { useEffect, useState } from "react";
import {
  GoogleAuthProvider,
  User,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
} from "firebase/auth";
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  updateDoc,
} from "firebase/firestore";
import {
  Music2,
  Plus,
  Settings,
  LogOut,
  CheckCircle2,
  Clock,
  AlertTriangle,
  ExternalLink,
} from "lucide-react";
import { OperationType, auth, db, handleFirestoreError } from "@/lib/firebase";
import { BandMember, BandPost, BandSettings } from "@/types/sns";
import { ComposerModal } from "@/components/ComposerModal";
import { PostDetailModal } from "@/components/PostDetailModal";
import { SettingsModal } from "@/components/SettingsModal";

const DEFAULT_SETTINGS: BandSettings = {
  bandName: "Bababand",
  bandHandle: "@bababand_official",
  requiredApprovals: 2,
  lineGroupEnabled: true,
  updatedAt: new Date().toISOString(),
};

const API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8000";

export default function HomePage() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState("");
  const [showOpenInBrowser, setShowOpenInBrowser] = useState(false);

  const [posts, setPosts] = useState<BandPost[]>([]);
  const [members, setMembers] = useState<BandMember[]>([]);
  const [settings, setSettings] = useState<BandSettings>(DEFAULT_SETTINGS);
  const [filterStatus, setFilterStatus] = useState<string>("all");

  const [composerOpen, setComposerOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [selectedPostId, setSelectedPostId] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      if (url.hostname === "127.0.0.1") {
        url.hostname = "localhost";
        window.location.replace(url.toString());
        return;
      }
      if (window.self !== window.top) {
        setShowOpenInBrowser(true);
      }
    }

    let unsubPosts: (() => void) | null = null;
    let unsubMembers: (() => void) | null = null;
    let unsubSettings: (() => void) | null = null;

    const unsubAuth = onAuthStateChanged(auth, (currentUser) => {
      unsubPosts?.();
      unsubMembers?.();
      unsubSettings?.();
      unsubPosts = null;
      unsubMembers = null;
      unsubSettings = null;

      setUser(currentUser);
      setAuthReady(true);
      if (!currentUser) {
        setPosts([]);
        setMembers([]);
        return;
      }

      const isAdminUser =
        (currentUser.email || "").toLowerCase() === "rkgo5522@gmail.com";

      const postsQ = query(collection(db, "posts"), orderBy("createdAt", "desc"));
      unsubPosts = onSnapshot(
        postsQ,
        (snap) => {
          setPosts(snap.docs.map((d) => ({ id: d.id, ...d.data() } as BandPost)));
        },
        (err) => handleFirestoreError(err, OperationType.LIST, "posts")
      );

      if (isAdminUser) {
        unsubMembers = onSnapshot(
          collection(db, "members"),
          (snap) => {
            setMembers(snap.docs.map((d) => ({ id: d.id, ...d.data() } as BandMember)));
          },
          (err) => handleFirestoreError(err, OperationType.LIST, "members")
        );
      }

      unsubSettings = onSnapshot(
        doc(db, "settings", "default"),
        (snap) => {
          if (snap.exists()) {
            setSettings(snap.data() as BandSettings);
          }
        },
        (err) => handleFirestoreError(err, OperationType.GET, "settings/default")
      );
    });

    return () => {
      unsubAuth();
      unsubPosts?.();
      unsubMembers?.();
      unsubSettings?.();
    };
  }, []);

  const handleSignIn = async () => {
    setAuthError("");
    try {
      await signInWithPopup(auth, new GoogleAuthProvider());
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || "";
      if (
        code === "auth/popup-blocked" ||
        code === "auth/popup-closed-by-user" ||
        code === "auth/cancelled-popup-request" ||
        code === "auth/unauthorized-domain"
      ) {
        setShowOpenInBrowser(true);
      }
      setAuthError(err instanceof Error ? err.message : String(err));
    }
  };

  const getIdToken = async () => {
    if (!auth.currentUser) {
      await signInWithPopup(auth, new GoogleAuthProvider());
    }
    return auth.currentUser!.getIdToken();
  };

  const handleSavePost = async (
    payload: Omit<BandPost, "id" | "ownerId" | "ownerEmail" | "ownerName" | "createdAt" | "updatedAt">,
    requestApproval: boolean
  ) => {
    if (!auth.currentUser) {
      await signInWithPopup(auth, new GoogleAuthProvider());
    }
    const u = auth.currentUser!;
    const now = new Date().toISOString();
    try {
      const docRef = await addDoc(collection(db, "posts"), {
        ...payload,
        ownerId: u.uid,
        ownerEmail: u.email || "",
        ownerName: u.displayName || u.email || "Member",
        createdAt: now,
        updatedAt: now,
      });
      if (requestApproval) {
        const token = await u.getIdToken();
        await fetch(`${API_BASE_URL}/api/posts/${docRef.id}/request-approval`, {
          method: "POST",
          headers: { Authorization: `Bearer ${token}` },
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, "posts");
    }
  };

  const handleUpdatePost = async (postId: string, patch: Partial<BandPost>) => {
    try {
      await updateDoc(doc(db, "posts", postId), {
        ...patch,
        updatedAt: new Date().toISOString(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `posts/${postId}`);
    }
  };

  const handleSaveSettings = async (next: BandSettings) => {
    try {
      await setDoc(doc(db, "settings", "default"), next, { merge: true });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, "settings/default");
    }
  };

  const handleAddMember = async (m: Omit<BandMember, "id" | "createdAt">) => {
    const cleanEmail = m.email.trim().toLowerCase();
    try {
      await setDoc(doc(db, "members", cleanEmail), {
        ...m,
        email: cleanEmail,
        createdAt: new Date().toISOString(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `members/${cleanEmail}`);
    }
  };

  const handleRemoveMember = async (id: string) => {
    try {
      await deleteDoc(doc(db, "members", id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `members/${id}`);
    }
  };

  const selectedPost = posts.find((p) => p.id === selectedPostId) || null;
  const filteredPosts =
    filterStatus === "all" ? posts : posts.filter((p) => p.status === filterStatus);

  return (
    <div className="min-h-screen bg-[#0b0d12] text-slate-100">
      <header className="sticky top-0 z-30 border-b border-slate-800 bg-[#0b0d12]/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600 text-white">
              <Music2 className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-bold tracking-tight text-white">
                {settings.bandName} SNS Studio
              </h1>
              <p className="text-xs text-slate-400">Instagram / X / YouTube 承認ワークフロー</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {user ? (
              <>
                <button
                  onClick={() => setComposerOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-500"
                >
                  <Plus className="h-4 w-4" /> 新規投稿
                </button>
                <button
                  onClick={() => setSettingsOpen(true)}
                  className="rounded-xl border border-slate-700 p-2 text-slate-300 hover:bg-slate-800"
                  title="設定・メンバー管理"
                >
                  <Settings className="h-4 w-4" />
                </button>
                <button
                  onClick={() => signOut(auth)}
                  className="rounded-xl border border-slate-700 p-2 text-slate-300 hover:bg-slate-800"
                  title="ログアウト"
                >
                  <LogOut className="h-4 w-4" />
                </button>
              </>
            ) : (
              <button
                onClick={handleSignIn}
                className="rounded-xl bg-white px-4 py-2 text-xs font-bold text-slate-900 hover:bg-slate-200"
              >
                Googleでログイン
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        {!authReady ? (
          <div className="py-20 text-center text-sm text-slate-400">読み込み中...</div>
        ) : !user ? (
          <div className="mx-auto max-w-lg rounded-2xl border border-slate-800 bg-[#141821] p-8 text-center space-y-4">
            <h2 className="text-xl font-bold text-white">バンドSNS投稿・承認スタジオ</h2>
            <p className="text-sm text-slate-400">
              Instagram・X・YouTube の下書き作成、投稿前プレビュー、バンドメンバーによる承認フローを一元管理できます。
            </p>
            <button
              onClick={handleSignIn}
              className="inline-flex items-center justify-center rounded-xl bg-indigo-600 px-6 py-3 text-sm font-semibold text-white hover:bg-indigo-500"
            >
              Google アカウントでログイン
            </button>
            {showOpenInBrowser && typeof window !== "undefined" && (
              <div>
                <a
                  href={window.location.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs text-sky-400 underline"
                >
                  Open in Browser to Sign In <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            )}
            {authError && <p className="text-xs text-rose-400">{authError}</p>}
          </div>
        ) : (
          <div className="space-y-6">
            {/* Filter bar */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap gap-2">
                {[
                  ["all", "すべて"],
                  ["pending_approval", "承認待ち"],
                  ["rejected", "否決・修正待ち"],
                  ["approved", "承認済み"],
                  ["held", "保留"],
                  ["published", "投稿済み"],
                  ["partial_failure", "一部失敗"],
                ].map(([val, label]) => (
                  <button
                    key={val}
                    onClick={() => setFilterStatus(val)}
                    className={`rounded-full px-3.5 py-1.5 text-xs font-medium ${
                      filterStatus === val
                        ? "bg-indigo-600 text-white"
                        : "border border-slate-800 bg-[#141821] text-slate-400 hover:text-white"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <span className="text-xs text-slate-400">
                ログイン中: {user.displayName || user.email}
              </span>
            </div>

            {/* Post Cards */}
            {filteredPosts.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-800 bg-[#141821]/50 p-12 text-center space-y-3">
                <p className="text-sm text-slate-400">該当する投稿がありません。</p>
                <button
                  onClick={() => setComposerOpen(true)}
                  className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500"
                >
                  <Plus className="h-4 w-4" /> 最初のSNS投稿を作成する
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
                {filteredPosts.map((post) => (
                  <div
                    key={post.id}
                    onClick={() => setSelectedPostId(post.id)}
                    className="cursor-pointer rounded-2xl border border-slate-800 bg-[#141821] p-5 transition hover:border-indigo-500/60"
                  >
                    <div className="mb-3 flex items-center justify-between">
                      <span className="rounded-full bg-slate-800 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-300">
                        {post.status}
                      </span>
                      <span className="text-xs text-slate-400">
                        承認 {post.approvals.length}/{post.requiredApprovals}
                      </span>
                    </div>
                    <p className="mb-3 line-clamp-2 text-sm font-medium text-white">
                      {post.memo || post.platforms.x?.text || post.platforms.instagram?.caption || "（無題の投稿）"}
                    </p>
                    <div className="flex flex-wrap gap-1.5 text-[11px]">
                      {post.platforms.instagram?.enabled && (
                        <span className="rounded bg-pink-500/15 px-2 py-0.5 text-pink-300">Instagram</span>
                      )}
                      {post.platforms.x?.enabled && (
                        <span className="rounded bg-sky-500/15 px-2 py-0.5 text-sky-300">X</span>
                      )}
                      {post.platforms.youtube?.enabled && (
                        <span className="rounded bg-red-500/15 px-2 py-0.5 text-red-300">YouTube</span>
                      )}
                    </div>
                    <div className="mt-4 flex items-center justify-between border-t border-slate-800 pt-3 text-xs text-slate-400">
                      <span className="flex items-center gap-1">
                        {post.scheduleMode === "scheduled" ? (
                          <>
                            <Clock className="h-3.5 w-3.5" /> 予約
                          </>
                        ) : (
                          <>
                            <CheckCircle2 className="h-3.5 w-3.5" /> 即時
                          </>
                        )}
                      </span>
                      {post.rejections.length > 0 && (
                        <span className="flex items-center gap-1 text-rose-400">
                          <AlertTriangle className="h-3.5 w-3.5" /> 修正リコメンドあり
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </main>

      <ComposerModal
        open={composerOpen}
        onClose={() => setComposerOpen(false)}
        settings={settings}
        apiBaseUrl={API_BASE_URL}
        getIdToken={getIdToken}
        onSavePost={handleSavePost}
      />

      <PostDetailModal
        post={selectedPost}
        onClose={() => setSelectedPostId(null)}
        settings={settings}
        currentUid={user?.uid || ""}
        apiBaseUrl={API_BASE_URL}
        getIdToken={getIdToken}
        onUpdatePost={handleUpdatePost}
      />

      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        settings={settings}
        members={members}
        apiBaseUrl={API_BASE_URL}
        getIdToken={getIdToken}
        onSaveSettings={handleSaveSettings}
        onAddMember={handleAddMember}
        onRemoveMember={handleRemoveMember}
      />
    </div>
  );
}
