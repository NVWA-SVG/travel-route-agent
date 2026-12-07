"""Shared OpenAI-compatible async JSON LLM client."""

from __future__ import annotations

import json
import re
from typing import Any

from openai import AsyncOpenAI

from backend import config


def extract_json_object(raw: str) -> dict[str, Any]:
    """Parse JSON from raw LLM output, stripping markdown fences if present."""
    cleaned = raw.strip()
    fence_match = re.search(r"```(?:json)?\s*(\{.*\})\s*```", cleaned, re.DOTALL)
    if fence_match:
        cleaned = fence_match.group(1).strip()
    else:
        start = cleaned.find("{")
        end = cleaned.rfind("}")
        if start != -1 and end != -1 and end > start:
            cleaned = cleaned[start : end + 1]
    data = json.loads(cleaned)
    if not isinstance(data, dict):
        raise ValueError("LLM 返回的 JSON 根节点不是对象")
    return data


async def call_llm_json(
    system_prompt: str,
    user_prompt: str,
    temperature: float = 0.35,
    timeout: float = 60.0,
) -> dict[str, Any]:
    """Call configured LLM and parse a JSON object response."""
    if not config.LLM_API_KEY:
        raise RuntimeError(
            "未配置大模型 API Key（请设置环境变量 DEEPSEEK_API_KEY 或 backend/.env 中的 LLM_API_KEY）。"
        )

    messages = [
        {"role": "system", "content": system_prompt},
        {"role": "user", "content": user_prompt},
    ]

    async with AsyncOpenAI(
        api_key=config.LLM_API_KEY,
        base_url=config.LLM_BASE_URL,
        timeout=timeout,
    ) as client:
        try:
            response = await client.chat.completions.create(
                model=config.LLM_MODEL,
                messages=messages,
                temperature=temperature,
                response_format={"type": "json_object"},
            )
            content = response.choices[0].message.content or ""
            return extract_json_object(content)
        except Exception as first_exc:
            if "response_format" in str(first_exc).lower():
                response = await client.chat.completions.create(
                    model=config.LLM_MODEL,
                    messages=messages,
                    temperature=temperature,
                )
                content = response.choices[0].message.content or ""
                return extract_json_object(content)
            raise
