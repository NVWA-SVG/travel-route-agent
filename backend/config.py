"""Configuration management for travel-route-agent."""

from __future__ import annotations

import os
from pathlib import Path

from dotenv import load_dotenv

BACKEND_DIR = Path(__file__).resolve().parent
PROJECT_ROOT = BACKEND_DIR.parent
DATA_DIR = BACKEND_DIR / "data"
DATA_DIR.mkdir(parents=True, exist_ok=True)

load_dotenv(BACKEND_DIR / ".env")

AMAP_JS_KEY: str = os.environ.get("AMAP_JS_KEY", "").strip()
AMAP_SECURITY_CODE: str = os.environ.get("AMAP_SECURITY_CODE", "").strip()
AMAP_WEB_SERVICE_KEY: str = os.environ.get("AMAP_WEB_SERVICE_KEY", "").strip()

LLM_API_KEY: str = (
    os.environ.get("LLM_API_KEY", "").strip()
    or os.environ.get("DEEPSEEK_API_KEY", "").strip()
)
LLM_BASE_URL: str = os.environ.get("LLM_BASE_URL", "https://api.deepseek.com/v1").strip()
LLM_MODEL: str = os.environ.get("LLM_MODEL", "deepseek-chat").strip()

BOCHA_API_KEY: str = os.environ.get("BOCHA_API_KEY", "").strip()
TAVILY_API_KEY: str = os.environ.get("TAVILY_API_KEY", "").strip()

CACHE_FILE: Path = DATA_DIR / "research_cache.json"
DB_FILE: Path = DATA_DIR / "travel_agent.db"
