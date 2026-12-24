import os
from typing import Any

import httpx


async def send_line_group_notification(message: str) -> dict[str, Any]:
    """Send a push message to the band's LINE group via LINE Messaging API."""
    token = os.environ.get("LINE_CHANNEL_ACCESS_TOKEN", "").strip()
    group_id = os.environ.get("LINE_GROUP_ID", "").strip()
    if not token or not group_id:
        return {
            "sent": False,
            "mode": "dry_run",
            "reason": "LINE_CHANNEL_ACCESS_TOKEN or LINE_GROUP_ID is not configured.",
            "preview": message,
        }

    url = "https://api.line.me/v2/bot/message/push"
    headers = {
        "Authorization": f"Bearer {token}",
        "Content-Type": "application/json",
    }
    payload = {
        "to": group_id,
        "messages": [{"type": "text", "text": message[:5000]}],
    }
    async with httpx.AsyncClient(timeout=15.0) as client:
        resp = await client.post(url, headers=headers, json=payload)
        if resp.status_code >= 400:
            return {
                "sent": False,
                "mode": "api",
                "status_code": resp.status_code,
                "error": resp.text,
            }
        return {"sent": True, "mode": "api"}
