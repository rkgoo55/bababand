import json
import os
import pathlib
import uuid
from datetime import datetime, timezone
from typing import Any, Optional

import firebase_admin
from fastapi import Depends, FastAPI, File, Header, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from firebase_admin import auth as fb_auth
from firebase_admin import credentials, firestore
from google.cloud import storage
from pydantic import BaseModel, Field

from adk_agent import generate_sns_drafts, revise_sns_drafts
from line_notifier import send_line_group_notification
from sns_publishers import publish_platform


def _load_firebase_config() -> dict[str, Any]:
    candidates = [
        pathlib.Path("firebase-applet-config.json"),
        pathlib.Path("../firebase-applet-config.json"),
    ]
    for p in candidates:
        if p.exists():
            return json.loads(p.read_text(encoding="utf-8"))
    return {}


FB_CFG = _load_firebase_config()
PROJECT_ID = os.environ.get("GOOGLE_CLOUD_PROJECT") or FB_CFG.get("projectId") or "storied-district-8f6vf"
DATABASE_ID = os.environ.get("FIRESTORE_DATABASE_ID") or FB_CFG.get("firestoreDatabaseId") or "bababand-db"
MEDIA_BUCKET = os.environ.get("MEDIA_BUCKET_NAME", "")

if not firebase_admin._apps:
    firebase_admin.initialize_app(options={"projectId": PROJECT_ID})

db = firestore.client(database_id=DATABASE_ID)

app = FastAPI(title="Bababand SNS Manager API", version="1.0.0")

cors_origins = os.environ.get("CORS_ORIGINS", "http://localhost:3000,http://localhost:8080").split(",")
app.add_middleware(
    CORSMiddleware,
    allow_origins=[o.strip() for o in cors_origins if o.strip()],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


async def get_current_member(authorization: Optional[str] = Header(default=None)) -> dict[str, Any]:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Missing Bearer token")
    id_token = authorization.split(" ", 1)[1].strip()
    try:
        decoded = fb_auth.verify_id_token(id_token)
    except Exception as exc:
        raise HTTPException(status_code=401, detail=f"Invalid ID token: {exc}")

    email = (decoded.get("email") or "").lower()
    if not email:
        raise HTTPException(status_code=403, detail="Email is required on Google account")

    # Allowlist check: if members collection has docs, verify caller email is registered
    members_ref = db.collection("members")
    existing = list(members_ref.limit(1).stream())
    if existing:
        matched = list(members_ref.where("email", "==", email).limit(1).stream())
        if not matched:
            raise HTTPException(status_code=403, detail=f"Access denied for {email}: not in band members list")
        member_data = matched[0].to_dict()
        return {
            "uid": decoded["uid"],
            "email": email,
            "name": member_data.get("displayName") or decoded.get("name") or email,
            "role": member_data.get("role", "member"),
        }

    # Bootstrap: first user before members allowlist is populated
    return {
        "uid": decoded["uid"],
        "email": email,
        "name": decoded.get("name") or email,
        "role": "admin",
    }


class GenerateDraftsRequest(BaseModel):
    memo: str = Field(default="", max_length=4000)
    bandName: str = Field(default="Bababand", max_length=100)
    bandHandle: str = Field(default="@bababand_official", max_length=50)
    targetPlatforms: list[str] = Field(default_factory=lambda: ["instagram", "x", "youtube"])
    media: list[dict[str, Any]] = Field(default_factory=list)


class ReviseDraftRequest(BaseModel):
    currentPlatforms: dict[str, Any]
    recommendation: str = Field(..., min_length=1, max_length=1000)
    targetPlatform: Optional[str] = None
    bandName: str = Field(default="Bababand", max_length=100)


class RejectRequest(BaseModel):
    targetPlatform: Optional[str] = None
    recommendation: str = Field(..., min_length=1, max_length=1000)


class PublishRequest(BaseModel):
    onlyFailed: bool = False


@app.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok", "projectId": PROJECT_ID, "databaseId": DATABASE_ID}


@app.post("/api/adk/generate-drafts")
async def api_generate_drafts(
    req: GenerateDraftsRequest,
    member: dict[str, Any] = Depends(get_current_member),
) -> dict[str, Any]:
    return await generate_sns_drafts(
        memo=req.memo,
        band_name=req.bandName,
        band_handle=req.bandHandle,
        media_info=req.media,
        target_platforms=req.targetPlatforms,
    )


@app.post("/api/adk/revise-draft")
async def api_revise_draft(
    req: ReviseDraftRequest,
    member: dict[str, Any] = Depends(get_current_member),
) -> dict[str, Any]:
    return await revise_sns_drafts(
        current_platforms=req.currentPlatforms,
        recommendation=req.recommendation,
        target_platform=req.targetPlatform,
        band_name=req.bandName,
    )


@app.post("/api/media/upload")
async def api_upload_media(
    file: UploadFile = File(...),
    member: dict[str, Any] = Depends(get_current_member),
) -> dict[str, Any]:
    content = await file.read()
    filename = file.filename or f"upload-{uuid.uuid4().hex[:8]}"
    content_type = file.content_type or "application/octet-stream"
    if not MEDIA_BUCKET:
        return {
            "id": uuid.uuid4().hex,
            "name": filename,
            "contentType": content_type,
            "size": len(content),
            "storageMode": "client_preview",
            "url": "",
        }

    client = storage.Client(project=PROJECT_ID)
    bucket = client.bucket(MEDIA_BUCKET)
    blob_name = f"uploads/{uuid.uuid4().hex}_{filename}"
    blob = bucket.blob(blob_name)
    blob.upload_from_string(content, content_type=content_type)
    return {
        "id": uuid.uuid4().hex,
        "name": filename,
        "contentType": content_type,
        "size": len(content),
        "storageMode": "gcs",
        "gcsPath": f"gs://{MEDIA_BUCKET}/{blob_name}",
        "url": blob.public_url,
    }


@app.post("/api/posts/{post_id}/request-approval")
async def api_request_approval(
    post_id: str,
    member: dict[str, Any] = Depends(get_current_member),
) -> dict[str, Any]:
    doc_ref = db.collection("posts").document(post_id)
    snap = doc_ref.get()
    if not snap.exists:
        raise HTTPException(status_code=404, detail="Post not found")
    post = snap.to_dict()

    doc_ref.update({"status": "pending_approval", "rejections": [], "updatedAt": _now_iso()})
    schedule_txt = (
        f"予約: {post.get('scheduledAt')}" if post.get("scheduleMode") == "scheduled" else "即時投稿"
    )
    msg = (
        f"🎸【承認依頼】{member['name']} がSNS投稿の下書きを作成しました！\n"
        f"必要承認数: {post.get('requiredApprovals', 2)}人 ({schedule_txt})\n"
        f"メモ: {post.get('memo', '')[:120]}"
    )
    line_res = await send_line_group_notification(msg)
    return {"status": "pending_approval", "lineNotification": line_res}


@app.post("/api/posts/{post_id}/approve")
async def api_approve_post(
    post_id: str,
    member: dict[str, Any] = Depends(get_current_member),
) -> dict[str, Any]:
    doc_ref = db.collection("posts").document(post_id)
    snap = doc_ref.get()
    if not snap.exists:
        raise HTTPException(status_code=404, detail="Post not found")
    post = snap.to_dict()

    if post.get("status") == "rejected":
        raise HTTPException(status_code=400, detail="否決された投稿は修正後に再度承認依頼を出してください。")

    approvals = list(post.get("approvals", []))
    if not any(a.get("uid") == member["uid"] for a in approvals):
        approvals.append(
            {
                "uid": member["uid"],
                "email": member["email"],
                "name": member["name"],
                "approvedAt": _now_iso(),
            }
        )

    required = int(post.get("requiredApprovals", 2))
    if len(approvals) >= required:
        if post.get("scheduleMode") == "immediate":
            doc_ref.update({"approvals": approvals, "status": "approved", "updatedAt": _now_iso()})
            return await _execute_publish(doc_ref, {**post, "approvals": approvals}, only_failed=False)
        else:
            doc_ref.update({"approvals": approvals, "status": "approved", "updatedAt": _now_iso()})
            await send_line_group_notification(
                f"✅【承認完了】必要承認数（{required}人）に達しました！予約時刻（{post.get('scheduledAt')}）に自動投稿されます。"
            )
            return {"status": "approved", "approvals": approvals}

    doc_ref.update({"approvals": approvals, "updatedAt": _now_iso()})
    return {"status": post.get("status"), "approvals": approvals}


@app.post("/api/posts/{post_id}/reject")
async def api_reject_post(
    post_id: str,
    req: RejectRequest,
    member: dict[str, Any] = Depends(get_current_member),
) -> dict[str, Any]:
    doc_ref = db.collection("posts").document(post_id)
    snap = doc_ref.get()
    if not snap.exists:
        raise HTTPException(status_code=404, detail="Post not found")
    post = snap.to_dict()

    rejections = list(post.get("rejections", []))
    rejections.append(
        {
            "uid": member["uid"],
            "email": member["email"],
            "name": member["name"],
            "targetPlatform": req.targetPlatform or "all",
            "recommendation": req.recommendation,
            "rejectedAt": _now_iso(),
        }
    )
    doc_ref.update({"status": "rejected", "rejections": rejections, "updatedAt": _now_iso()})
    target_label = req.targetPlatform or "全体"
    line_res = await send_line_group_notification(
        f"⚠️【否決・修正リコメンド】{member['name']} が投稿をブロックしました。\n"
        f"対象: {target_label}\n"
        f"修正提案: {req.recommendation}"
    )
    return {"status": "rejected", "rejections": rejections, "lineNotification": line_res}


async def _execute_publish(doc_ref: Any, post: dict[str, Any], only_failed: bool) -> dict[str, Any]:
    platforms = dict(post.get("platforms", {}))
    media = list(post.get("media", []))
    results: dict[str, Any] = {}
    any_failed = False

    for name in ("instagram", "x", "youtube"):
        cfg = platforms.get(name)
        if not cfg or not cfg.get("enabled"):
            continue
        if only_failed and cfg.get("publishStatus") == "published":
            results[name] = {"status": "published", "skipped": True}
            continue
        res = await publish_platform(name, cfg, media, db=db)
        results[name] = res
        cfg["publishStatus"] = res["status"]
        if res["status"] == "failed":
            any_failed = True
            cfg["publishError"] = res.get("error", "Unknown error")
        else:
            cfg["publishError"] = ""
            cfg["externalId"] = res.get("externalId", "")
        platforms[name] = cfg

    final_status = "partial_failure" if any_failed else "published"
    doc_ref.update({"platforms": platforms, "status": final_status, "updatedAt": _now_iso()})

    if any_failed:
        failed_names = [k for k, v in results.items() if v.get("status") == "failed"]
        await send_line_group_notification(
            f"🚨【一部投稿失敗】投稿は完了しましたが、次のSNSでエラーが発生しました: {', '.join(failed_names)}。アプリから再投稿してください。"
        )
    else:
        await send_line_group_notification("🚀【投稿完了】すべての対象SNSへの投稿が完了しました！")

    return {"status": final_status, "results": results}


@app.post("/api/posts/{post_id}/publish")
async def api_publish_post(
    post_id: str,
    req: PublishRequest,
    member: dict[str, Any] = Depends(get_current_member),
) -> dict[str, Any]:
    doc_ref = db.collection("posts").document(post_id)
    snap = doc_ref.get()
    if not snap.exists:
        raise HTTPException(status_code=404, detail="Post not found")
    post = snap.to_dict()
    if post.get("status") not in ("approved", "partial_failure"):
        raise HTTPException(status_code=400, detail="必要な承認数が揃っていません。")
    return await _execute_publish(doc_ref, post, only_failed=req.onlyFailed)


@app.post("/api/cron/check-scheduled")
async def api_check_scheduled() -> dict[str, Any]:
    now_iso = _now_iso()
    processed: list[dict[str, Any]] = []
    for status_target in ("pending_approval", "approved"):
        snaps = db.collection("posts").where("status", "==", status_target).stream()
        for snap in snaps:
            post = snap.to_dict()
            if post.get("scheduleMode") != "scheduled":
                continue
            scheduled_at = post.get("scheduledAt") or ""
            if not scheduled_at or scheduled_at > now_iso:
                continue
            if status_target == "pending_approval":
                snap.reference.update({"status": "held", "updatedAt": now_iso})
                await send_line_group_notification(
                    f"⏸️【予約時刻超過・保留】予約時刻（{scheduled_at}）になりましたが承認数が不足しているため保留しました。日時を再設定してください。"
                )
                processed.append({"id": snap.id, "action": "held"})
            else:
                res = await _execute_publish(snap.reference, post, only_failed=False)
                processed.append({"id": snap.id, "action": res["status"]})
    return {"processed": processed}


@app.get("/api/x/auth-url")
async def api_x_auth_url(member: dict[str, Any] = Depends(get_current_member)) -> dict[str, str]:
    import base64
    import hashlib
    import secrets
    import urllib.parse

    client_id = os.environ.get("X_CLIENT_ID", "").strip()
    if not client_id:
        raise HTTPException(status_code=400, detail="X_CLIENT_ID がまだ設定されていません。")

    api_base = os.environ.get("PUBLIC_API_URL", "https://bababand-api-1032360545126.asia-east1.run.app").rstrip("/")
    redirect_uri = f"{api_base}/api/x/callback"
    state = secrets.token_urlsafe(24)
    verifier = secrets.token_urlsafe(48)
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode("ascii")).digest()).rstrip(b"=").decode("ascii")

    db.collection("integrations").document("x_oauth_state").set(
        {"state": state, "verifier": verifier, "redirectUri": redirect_uri, "updatedAt": _now_iso()}
    )

    params = urllib.parse.urlencode(
        {
            "response_type": "code",
            "client_id": client_id,
            "redirect_uri": redirect_uri,
            "scope": "tweet.read tweet.write users.read offline.access",
            "state": state,
            "code_challenge": challenge,
            "code_challenge_method": "S256",
        }
    )
    return {"url": f"https://x.com/i/oauth2/authorize?{params}", "redirectUri": redirect_uri}


@app.get("/api/x/callback")
async def api_x_callback(code: str, state: str) -> Any:
    import time
    import httpx
    from fastapi.responses import RedirectResponse

    state_snap = db.collection("integrations").document("x_oauth_state").get()
    if not state_snap.exists:
        raise HTTPException(status_code=400, detail="OAuth state not found")
    state_data = state_snap.to_dict() or {}
    if state_data.get("state") != state:
        raise HTTPException(status_code=400, detail="Invalid OAuth state")

    client_id = os.environ.get("X_CLIENT_ID", "").strip()
    client_secret = os.environ.get("X_CLIENT_SECRET", "").strip()
    async with httpx.AsyncClient(timeout=20.0) as client:
        resp = await client.post(
            "https://api.x.com/2/oauth2/token",
            auth=(client_id, client_secret),
            data={
                "code": code,
                "grant_type": "authorization_code",
                "redirect_uri": state_data["redirectUri"],
                "code_verifier": state_data["verifier"],
            },
        )
        if resp.status_code >= 400:
            raise HTTPException(status_code=400, detail=f"X token exchange failed: {resp.text}")
        token_data = resp.json()

    db.collection("integrations").document("x").set(
        {
            "access_token": token_data.get("access_token", ""),
            "refresh_token": token_data.get("refresh_token", ""),
            "expires_at": time.time() + int(token_data.get("expires_in", 7200)),
            "updatedAt": _now_iso(),
        },
        merge=True,
    )
    web_url = os.environ.get("PUBLIC_WEB_URL", "https://bababand-web-1032360545126.asia-east1.run.app")
    return RedirectResponse(url=f"{web_url}?x_connected=1")


@app.get("/api/integrations/status")
async def api_integrations_status(member: dict[str, Any] = Depends(get_current_member)) -> dict[str, Any]:
    res: dict[str, bool] = {"x": False, "youtube": False, "instagram": False}
    for key in ("x", "youtube", "instagram"):
        snap = db.collection("integrations").document(key).get()
        if snap.exists and (snap.to_dict() or {}).get("access_token"):
            res[key] = True
    if os.environ.get("X_USER_ACCESS_TOKEN"):
        res["x"] = True
    if os.environ.get("YOUTUBE_ACCESS_TOKEN"):
        res["youtube"] = True
    if os.environ.get("IG_USER_ID") and os.environ.get("IG_ACCESS_TOKEN"):
        res["instagram"] = True
    return res


@app.get("/api/youtube/auth-url")
async def api_youtube_auth_url(member: dict[str, Any] = Depends(get_current_member)) -> dict[str, str]:
    import secrets
    import urllib.parse

    client_id = os.environ.get("YOUTUBE_CLIENT_ID", "").strip()
    if not client_id:
        raise HTTPException(status_code=400, detail="YOUTUBE_CLIENT_ID がまだ設定されていません。")

    api_base = os.environ.get("PUBLIC_API_URL", "https://bababand-api-1032360545126.asia-east1.run.app").rstrip("/")
    redirect_uri = f"{api_base}/api/youtube/callback"
    state = secrets.token_urlsafe(24)
    db.collection("integrations").document("yt_oauth_state").set(
        {"state": state, "redirectUri": redirect_uri, "updatedAt": _now_iso()}
    )

    params = urllib.parse.urlencode(
        {
            "response_type": "code",
            "client_id": client_id,
            "redirect_uri": redirect_uri,
            "scope": "https://www.googleapis.com/auth/youtube.upload",
            "access_type": "offline",
            "prompt": "consent",
            "state": state,
        }
    )
    return {"url": f"https://accounts.google.com/o/oauth2/v2/auth?{params}", "redirectUri": redirect_uri}


@app.get("/api/youtube/callback")
async def api_youtube_callback(code: str, state: str) -> Any:
    import time
    import httpx
    from fastapi.responses import RedirectResponse

    state_snap = db.collection("integrations").document("yt_oauth_state").get()
    if not state_snap.exists or (state_snap.to_dict() or {}).get("state") != state:
        raise HTTPException(status_code=400, detail="Invalid YouTube OAuth state")
    state_data = state_snap.to_dict() or {}

    client_id = os.environ.get("YOUTUBE_CLIENT_ID", "").strip()
    client_secret = os.environ.get("YOUTUBE_CLIENT_SECRET", "").strip()
    async with httpx.AsyncClient(timeout=20.0) as client:
        resp = await client.post(
            "https://oauth2.googleapis.com/token",
            data={
                "code": code,
                "client_id": client_id,
                "client_secret": client_secret,
                "redirect_uri": state_data["redirectUri"],
                "grant_type": "authorization_code",
            },
        )
        if resp.status_code >= 400:
            raise HTTPException(status_code=400, detail=f"YouTube token exchange failed: {resp.text}")
        td = resp.json()

    payload = {
        "access_token": td.get("access_token", ""),
        "expires_at": time.time() + int(td.get("expires_in", 3600)),
        "updatedAt": _now_iso(),
    }
    if td.get("refresh_token"):
        payload["refresh_token"] = td["refresh_token"]
    db.collection("integrations").document("youtube").set(payload, merge=True)

    web_url = os.environ.get("PUBLIC_WEB_URL", "https://bababand-web-1032360545126.asia-east1.run.app")
    return RedirectResponse(url=f"{web_url}?youtube_connected=1")


@app.get("/api/instagram/auth-url")
async def api_instagram_auth_url(member: dict[str, Any] = Depends(get_current_member)) -> dict[str, str]:
    import secrets
    import urllib.parse

    app_id = os.environ.get("META_APP_ID", "").strip()
    if not app_id:
        raise HTTPException(status_code=400, detail="META_APP_ID がまだ設定されていません。")

    api_base = os.environ.get("PUBLIC_API_URL", "https://bababand-api-1032360545126.asia-east1.run.app").rstrip("/")
    redirect_uri = f"{api_base}/api/instagram/callback"
    state = secrets.token_urlsafe(24)
    db.collection("integrations").document("ig_oauth_state").set(
        {"state": state, "redirectUri": redirect_uri, "updatedAt": _now_iso()}
    )

    params = urllib.parse.urlencode(
        {
            "client_id": app_id,
            "redirect_uri": redirect_uri,
            "scope": "instagram_basic,instagram_content_publish,pages_show_list,pages_read_engagement",
            "response_type": "code",
            "state": state,
        }
    )
    return {"url": f"https://www.facebook.com/v21.0/dialog/oauth?{params}", "redirectUri": redirect_uri}


@app.get("/api/instagram/callback")
async def api_instagram_callback(code: str, state: str) -> Any:
    import time
    import httpx
    from fastapi.responses import RedirectResponse

    state_snap = db.collection("integrations").document("ig_oauth_state").get()
    if not state_snap.exists or (state_snap.to_dict() or {}).get("state") != state:
        raise HTTPException(status_code=400, detail="Invalid Instagram OAuth state")
    state_data = state_snap.to_dict() or {}

    app_id = os.environ.get("META_APP_ID", "").strip()
    app_secret = os.environ.get("META_APP_SECRET", "").strip()
    async with httpx.AsyncClient(timeout=20.0) as client:
        short_resp = await client.get(
            "https://graph.facebook.com/v21.0/oauth/access_token",
            params={
                "client_id": app_id,
                "redirect_uri": state_data["redirectUri"],
                "client_secret": app_secret,
                "code": code,
            },
        )
        if short_resp.status_code >= 400:
            raise HTTPException(status_code=400, detail=f"IG token exchange failed: {short_resp.text}")
        short_token = short_resp.json().get("access_token", "")

        long_resp = await client.get(
            "https://graph.facebook.com/v21.0/oauth/access_token",
            params={
                "grant_type": "fb_exchange_token",
                "client_id": app_id,
                "client_secret": app_secret,
                "fb_exchange_token": short_token,
            },
        )
        long_data = long_resp.json() if long_resp.status_code < 400 else {}
        long_token = long_data.get("access_token", short_token)
        expires_in = int(long_data.get("expires_in", 5184000))

        pages_resp = await client.get(
            "https://graph.facebook.com/v21.0/me/accounts",
            params={"fields": "instagram_business_account", "access_token": long_token},
        )
        ig_user_id = ""
        if pages_resp.status_code < 400:
            for page in pages_resp.json().get("data", []):
                iba = page.get("instagram_business_account") or {}
                if iba.get("id"):
                    ig_user_id = iba["id"]
                    break

    db.collection("integrations").document("instagram").set(
        {
            "ig_user_id": ig_user_id,
            "access_token": long_token,
            "expires_at": time.time() + expires_in,
            "updatedAt": _now_iso(),
        },
        merge=True,
    )
    web_url = os.environ.get("PUBLIC_WEB_URL", "https://bababand-web-1032360545126.asia-east1.run.app")
    return RedirectResponse(url=f"{web_url}?instagram_connected=1")


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("main:app", host="0.0.0.0", port=int(os.environ.get("PORT", "8080")))

