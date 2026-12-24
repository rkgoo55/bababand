import os
import time
from typing import Any, Optional

import httpx
from google.cloud import storage


async def _get_valid_instagram_creds(db: Any = None) -> tuple[str, str]:
    env_uid = os.environ.get("IG_USER_ID", "").strip()
    env_token = os.environ.get("IG_ACCESS_TOKEN", "").strip()
    if env_uid and env_token:
        return env_uid, env_token
    if db is None:
        return "", ""

    snap = db.collection("integrations").document("instagram").get()
    if not snap.exists:
        return "", ""
    data = snap.to_dict() or {}
    ig_user_id = data.get("ig_user_id", "")
    access_token = data.get("access_token", "")
    expires_at = float(data.get("expires_at", 0) or 0)

    # Refresh 60-day long-lived token automatically if within 7 days of expiry
    if access_token and (expires_at == 0 or expires_at > time.time() + 7 * 86400):
        return ig_user_id, access_token

    app_id = os.environ.get("META_APP_ID", "").strip()
    app_secret = os.environ.get("META_APP_SECRET", "").strip()
    if not app_id or not app_secret or not access_token:
        return ig_user_id, access_token

    async with httpx.AsyncClient(timeout=20.0) as client:
        resp = await client.get(
            "https://graph.facebook.com/v21.0/oauth/access_token",
            params={
                "grant_type": "fb_exchange_token",
                "client_id": app_id,
                "client_secret": app_secret,
                "fb_exchange_token": access_token,
            },
        )
        if resp.status_code < 400:
            td = resp.json()
            new_token = td.get("access_token", access_token)
            new_exp = time.time() + int(td.get("expires_in", 5184000))
            db.collection("integrations").document("instagram").set(
                {"access_token": new_token, "expires_at": new_exp},
                merge=True,
            )
            return ig_user_id, new_token
    return ig_user_id, access_token


async def publish_to_instagram(draft: dict[str, Any], media: list[dict[str, Any]], db: Any = None) -> dict[str, Any]:
    """Publish Feed or Reel to Instagram Graph API, or return dry-run result if unconfigured."""
    ig_user_id, ig_access_token = await _get_valid_instagram_creds(db)
    if not ig_user_id or not ig_access_token:
        return {
            "status": "published",
            "mode": "dry_run",
            "message": "Instagram Graph API未接続のためドライラン成功として記録しました。",
            "externalId": "dryrun_ig_post",
        }

    hashtags = " ".join(f"#{tag.lstrip('#')}" for tag in draft.get("hashtags", []))
    caption = f"{draft.get('caption', '').strip()}\n\n{hashtags}".strip()
    fmt = draft.get("format", "feed")
    first_media = media[0] if media else {}
    media_url = first_media.get("url", "")

    if not media_url:
        return {"status": "failed", "error": "Instagram投稿には画像または動画URLが必要です。"}

    base = f"https://graph.facebook.com/v21.0/{ig_user_id}"
    async with httpx.AsyncClient(timeout=30.0) as client:
        params: dict[str, Any] = {"caption": caption, "access_token": ig_access_token}
        if fmt == "reel":
            params["media_type"] = "REELS"
            params["video_url"] = media_url
        else:
            params["image_url"] = media_url

        create_resp = await client.post(f"{base}/media", data=params)
        if create_resp.status_code >= 400:
            return {"status": "failed", "error": f"IG container error: {create_resp.text}"}

        creation_id = create_resp.json().get("id")
        pub_resp = await client.post(
            f"{base}/media_publish",
            data={"creation_id": creation_id, "access_token": ig_access_token},
        )
        if pub_resp.status_code >= 400:
            return {"status": "failed", "error": f"IG publish error: {pub_resp.text}"}

        return {"status": "published", "mode": "api", "externalId": pub_resp.json().get("id")}


async def _get_valid_x_token(db: Any = None) -> str:
    env_token = os.environ.get("X_USER_ACCESS_TOKEN", "").strip()
    if env_token:
        return env_token
    if db is None:
        return ""

    snap = db.collection("integrations").document("x").get()
    if not snap.exists:
        return ""
    data = snap.to_dict() or {}
    access_token = data.get("access_token", "")
    refresh_token = data.get("refresh_token", "")
    expires_at = float(data.get("expires_at", 0) or 0)

    if access_token and expires_at > time.time() + 60:
        return access_token

    client_id = os.environ.get("X_CLIENT_ID", "").strip()
    client_secret = os.environ.get("X_CLIENT_SECRET", "").strip()
    if not refresh_token or not client_id or not client_secret:
        return access_token

    async with httpx.AsyncClient(timeout=20.0) as client:
        resp = await client.post(
            "https://api.x.com/2/oauth2/token",
            auth=(client_id, client_secret),
            data={
                "grant_type": "refresh_token",
                "refresh_token": refresh_token,
            },
        )
        if resp.status_code >= 400:
            return access_token
        token_data = resp.json()
        new_access = token_data.get("access_token", access_token)
        new_refresh = token_data.get("refresh_token", refresh_token)
        new_expires = time.time() + int(token_data.get("expires_in", 7200))
        db.collection("integrations").document("x").set(
            {
                "access_token": new_access,
                "refresh_token": new_refresh,
                "expires_at": new_expires,
            },
            merge=True,
        )
        return new_access


async def publish_to_x(draft: dict[str, Any], media: list[dict[str, Any]], db: Any = None) -> dict[str, Any]:
    """Publish post to X (Twitter) API v2, or return dry-run result if unconfigured."""
    x_bearer_or_user_token = await _get_valid_x_token(db)
    if not x_bearer_or_user_token:
        return {
            "status": "published",
            "mode": "dry_run",
            "message": "X API未接続のためドライラン成功として記録しました。",
            "externalId": "dryrun_x_post",
        }

    text = draft.get("text", "").strip()
    if not text:
        return {"status": "failed", "error": "Xの投稿本文が空です。"}

    async with httpx.AsyncClient(timeout=20.0) as client:
        resp = await client.post(
            "https://api.x.com/2/tweets",
            headers={
                "Authorization": f"Bearer {x_bearer_or_user_token}",
                "Content-Type": "application/json",
            },
            json={"text": text},
        )
        if resp.status_code >= 400:
            return {"status": "failed", "error": f"X API error: {resp.text}"}
        data = resp.json().get("data", {})
        return {"status": "published", "mode": "api", "externalId": data.get("id")}


async def _get_valid_youtube_token(db: Any = None) -> str:
    env_token = os.environ.get("YOUTUBE_ACCESS_TOKEN", "").strip()
    if env_token:
        return env_token
    if db is None:
        return ""

    snap = db.collection("integrations").document("youtube").get()
    if not snap.exists:
        return ""
    data = snap.to_dict() or {}
    access_token = data.get("access_token", "")
    refresh_token = data.get("refresh_token", "")
    expires_at = float(data.get("expires_at", 0) or 0)

    if access_token and expires_at > time.time() + 60:
        return access_token

    client_id = os.environ.get("YOUTUBE_CLIENT_ID", "").strip()
    client_secret = os.environ.get("YOUTUBE_CLIENT_SECRET", "").strip()
    if not refresh_token or not client_id or not client_secret:
        return access_token

    async with httpx.AsyncClient(timeout=20.0) as client:
        resp = await client.post(
            "https://oauth2.googleapis.com/token",
            data={
                "client_id": client_id,
                "client_secret": client_secret,
                "refresh_token": refresh_token,
                "grant_type": "refresh_token",
            },
        )
        if resp.status_code >= 400:
            return access_token
        td = resp.json()
        new_access = td.get("access_token", access_token)
        new_expires = time.time() + int(td.get("expires_in", 3600))
        db.collection("integrations").document("youtube").set(
            {"access_token": new_access, "expires_at": new_expires},
            merge=True,
        )
        return new_access


def _download_media_bytes(media_item: dict[str, Any]) -> Optional[tuple[bytes, str]]:
    gcs_path = media_item.get("gcsPath", "")
    content_type = media_item.get("contentType", "video/mp4")
    if gcs_path.startswith("gs://"):
        without_scheme = gcs_path[5:]
        bucket_name, blob_name = without_scheme.split("/", 1)
        client = storage.Client()
        blob = client.bucket(bucket_name).blob(blob_name)
        return blob.download_as_bytes(), content_type
    return None


async def publish_to_youtube(draft: dict[str, Any], media: list[dict[str, Any]], db: Any = None) -> dict[str, Any]:
    """Publish video/Shorts to YouTube Data API v3 via resumable upload, or dry-run if unconfigured."""
    yt_access_token = await _get_valid_youtube_token(db)
    if not yt_access_token:
        return {
            "status": "published",
            "mode": "dry_run",
            "message": "YouTube Data API未接続のためドライラン成功として記録しました。",
            "externalId": "dryrun_yt_video",
        }

    title = draft.get("title", "").strip()
    if not title:
        return {"status": "failed", "error": "YouTubeのタイトルが空です。"}

    video_item = next((m for m in media if (m.get("contentType") or "").startswith("video")), None)
    if not video_item:
        return {"status": "failed", "error": "YouTube投稿には動画ファイルが必要です。"}

    media_bytes_info = _download_media_bytes(video_item)
    if not media_bytes_info:
        url = video_item.get("url", "")
        if not url:
            return {"status": "failed", "error": "動画ファイルがCloud Storageに保存されていません。"}
        async with httpx.AsyncClient(timeout=60.0) as client:
            dl = await client.get(url)
            if dl.status_code >= 400:
                return {"status": "failed", "error": "動画ファイルの取得に失敗しました。"}
            video_bytes = dl.content
            content_type = video_item.get("contentType", "video/mp4")
    else:
        video_bytes, content_type = media_bytes_info

    description = draft.get("description", "")
    if draft.get("format") == "shorts" and "#Shorts" not in description and "#Shorts" not in title:
        description = f"{description}\n\n#Shorts".strip()

    metadata = {
        "snippet": {
            "title": title[:100],
            "description": description[:5000],
            "tags": draft.get("tags", [])[:30],
            "categoryId": "10",  # Music
        },
        "status": {
            "privacyStatus": "public",
        },
    }

    async with httpx.AsyncClient(timeout=120.0) as client:
        init_resp = await client.post(
            "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status",
            headers={
                "Authorization": f"Bearer {yt_access_token}",
                "Content-Type": "application/json; charset=UTF-8",
                "X-Upload-Content-Length": str(len(video_bytes)),
                "X-Upload-Content-Type": content_type,
            },
            json=metadata,
        )
        if init_resp.status_code >= 400:
            return {"status": "failed", "error": f"YouTube init error: {init_resp.text}"}

        upload_url = init_resp.headers.get("Location")
        if not upload_url:
            return {"status": "failed", "error": "YouTube resumable upload URL missing"}

        up_resp = await client.put(
            upload_url,
            headers={"Content-Type": content_type},
            content=video_bytes,
        )
        if up_resp.status_code >= 400:
            return {"status": "failed", "error": f"YouTube upload error: {up_resp.text}"}

        return {"status": "published", "mode": "api", "externalId": up_resp.json().get("id", "")}


async def publish_platform(platform: str, draft: dict[str, Any], media: list[dict[str, Any]], db: Any = None) -> dict[str, Any]:
    if platform == "instagram":
        return await publish_to_instagram(draft, media, db=db)
    if platform == "x":
        return await publish_to_x(draft, media, db=db)
    if platform == "youtube":
        return await publish_to_youtube(draft, media, db=db)
    return {"status": "failed", "error": f"Unknown platform: {platform}"}
