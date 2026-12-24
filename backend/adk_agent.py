import json
import os
from typing import Any, Optional

from google.adk.agents import Agent
from google.adk.runners import Runner
from google.adk.sessions import InMemorySessionService
from google.genai import types


SNS_DRAFT_INSTRUCTION = """You are the official social media copywriter and strategist for a music band.
Given a rough memo from a band member, band profile info, and attached media metadata, generate tailored, ready-to-publish drafts for the requested platforms: Instagram, X (Twitter), and YouTube.

Output STRICTLY valid JSON matching this schema (no markdown fences, no extra prose):
{
  "instagram": {
    "format": "feed" | "reel",
    "caption": "engaging Japanese/English caption with line breaks",
    "hashtags": ["tag1", "tag2"]
  },
  "x": {
    "text": "concise punchy post within 140 Japanese characters (280 weighted chars) including hashtags"
  },
  "youtube": {
    "format": "video" | "shorts",
    "title": "compelling title under 100 chars",
    "description": "detailed description with live/release info and timestamps/links placeholders",
    "tags": ["band", "music"]
  }
}

Guidelines:
- Match the band's energetic, authentic tone.
- Respect X's 140 Japanese character limit strictly (leave room for links if needed).
- Instagram captions should be readable with spacing and 5-10 relevant hashtags (without # prefix in the array).
- YouTube titles should be catchy and under 100 characters; Shorts should include #Shorts if format is shorts.
"""


REVISE_DRAFT_INSTRUCTION = """You are the social media editor for a music band.
A band member rejected a draft and provided a modification recommendation.
Revise ONLY the relevant platform draft(s) while preserving the rest of the post's intent and keeping within platform limits.

Output STRICTLY valid JSON with the same platform structure:
{
  "instagram": { "format": "feed" | "reel", "caption": "...", "hashtags": ["..."] },
  "x": { "text": "..." },
  "youtube": { "format": "video" | "shorts", "title": "...", "description": "...", "tags": ["..."] },
  "summary": "1-sentence Japanese summary of what was changed based on the recommendation"
}
"""


def _build_fallback_drafts(memo: str, band_name: str, media_types: list[str]) -> dict[str, Any]:
    has_video = any(m.startswith("video") for m in media_types)
    clean_memo = memo.strip() or f"{band_name}からの最新情報をお届けします！"
    x_text = f"{clean_memo[:110]}\n#{band_name.replace(' ', '')} #バンド"
    return {
        "instagram": {
            "format": "reel" if has_video else "feed",
            "caption": f"{clean_memo}\n\nぜひチェックしてください！🎸🔥",
            "hashtags": [band_name.replace(" ", ""), "バンド", "ライブ", "新曲", "音楽好きと繋がりたい"],
        },
        "x": {
            "text": x_text[:140],
        },
        "youtube": {
            "format": "shorts" if has_video else "video",
            "title": f"【{band_name}】{clean_memo[:60]}",
            "description": f"{clean_memo}\n\n▼ {band_name} 公式SNS\nX / Instagram もフォローよろしくお願いします！",
            "tags": [band_name, "バンド", "音楽"],
        },
    }


async def run_adk_agent(prompt: str, instruction: str, app_name: str = "bababand_sns") -> str:
    model_name = os.environ.get("ADK_MODEL", "gemini-2.5-flash")
    agent = Agent(
        name="bababand_sns_strategist",
        model=model_name,
        description="Generates and refines multi-SNS drafts for a music band.",
        instruction=instruction,
    )
    session_service = InMemorySessionService()
    session = await session_service.create_session(app_name=app_name, user_id="band_member")
    runner = Runner(agent=agent, app_name=app_name, session_service=session_service)
    content = types.Content(role="user", parts=[types.Part(text=prompt)])

    final_text = ""
    async for event in runner.run_async(user_id="band_member", session_id=session.id, new_message=content):
        if event.is_final_response() and event.content and event.content.parts:
            final_text = "".join(p.text for p in event.content.parts if getattr(p, "text", None))
    return final_text


def _parse_json_response(raw: str) -> dict[str, Any]:
    text = raw.strip()
    if text.startswith("```"):
        lines = text.splitlines()
        if lines[0].startswith("```"):
            lines = lines[1:]
        if lines and lines[-1].startswith("```"):
            lines = lines[:-1]
        text = "\n".join(lines).strip()
    return json.loads(text)


async def generate_sns_drafts(
    memo: str,
    band_name: str,
    band_handle: str,
    media_info: list[dict[str, Any]],
    target_platforms: list[str],
) -> dict[str, Any]:
    media_types = [m.get("contentType", "") for m in media_info]
    if not os.environ.get("GEMINI_API_KEY") and not os.environ.get("GOOGLE_GENAI_USE_VERTEXAI"):
        drafts = _build_fallback_drafts(memo, band_name, media_types)
        return {"drafts": drafts, "generator": "template_fallback"}

    prompt = json.dumps(
        {
            "bandName": band_name,
            "bandHandle": band_handle,
            "memo": memo,
            "targetPlatforms": target_platforms,
            "media": media_info,
        },
        ensure_ascii=False,
    )
    try:
        raw = await run_adk_agent(prompt, SNS_DRAFT_INSTRUCTION)
        parsed = _parse_json_response(raw)
        return {"drafts": parsed, "generator": "google_adk"}
    except Exception as exc:
        drafts = _build_fallback_drafts(memo, band_name, media_types)
        return {"drafts": drafts, "generator": "template_fallback", "warning": str(exc)}


async def revise_sns_drafts(
    current_platforms: dict[str, Any],
    recommendation: str,
    target_platform: Optional[str],
    band_name: str,
) -> dict[str, Any]:
    if not os.environ.get("GEMINI_API_KEY") and not os.environ.get("GOOGLE_GENAI_USE_VERTEXAI"):
        updated = json.loads(json.dumps(current_platforms))
        if target_platform == "x" and "x" in updated:
            updated["x"]["text"] = f"{updated['x'].get('text', '')}\n({recommendation[:30]})"[:140]
        elif target_platform == "instagram" and "instagram" in updated:
            updated["instagram"]["caption"] = f"{updated['instagram'].get('caption', '')}\n\n[修正反映: {recommendation}]"
        elif target_platform == "youtube" and "youtube" in updated:
            updated["youtube"]["description"] = f"{updated['youtube'].get('description', '')}\n\n[修正反映: {recommendation}]"
        return {
            "drafts": updated,
            "summary": f"「{recommendation}」を反映した修正案を作成しました（オフラインテンプレート）。",
            "generator": "template_fallback",
        }

    prompt = json.dumps(
        {
            "bandName": band_name,
            "targetPlatform": target_platform or "all",
            "recommendation": recommendation,
            "currentDrafts": current_platforms,
        },
        ensure_ascii=False,
    )
    try:
        raw = await run_adk_agent(prompt, REVISE_DRAFT_INSTRUCTION)
        parsed = _parse_json_response(raw)
        summary = parsed.pop("summary", "修正リコメンドを反映しました。")
        return {"drafts": parsed, "summary": summary, "generator": "google_adk"}
    except Exception as exc:
        return {
            "drafts": current_platforms,
            "summary": f"ADK修正生成エラー: {exc}",
            "generator": "error_fallback",
        }
