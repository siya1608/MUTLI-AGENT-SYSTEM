import asyncio
import json
import os
import sys
import tempfile
import traceback
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

BASE_DIR = Path(__file__).resolve().parent.parent
if str(BASE_DIR) not in sys.path:
    sys.path.insert(0, str(BASE_DIR))

STARTUP_ERRORS: list[str] = []

try:
    from dotenv import load_dotenv
    load_dotenv()
except Exception as exc:
    STARTUP_ERRORS.append(f"dotenv: {exc}")

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

try:
    from app.agents import (
        DEFAULT_AGENT_PROMPTS,
        execute_research_pipeline,
        get_available_engines,
    )
    from app.tools import is_valid_key, run_scrape_webpage, run_tavily_search
except Exception as exc:
    STARTUP_ERRORS.append(f"agents/tools import: {traceback.format_exc()}")
    DEFAULT_AGENT_PROMPTS = {
        "Orchestrator-01": "Decompose query.",
        "Researcher-A": "Search web.",
        "Validator-X": "Synthesize report.",
    }
    def is_valid_key(v): return bool(v)
    def get_available_engines(k=None): return {"google_configured": False, "openai_configured": False, "tavily_configured": False, "live_ready": False, "default_engine": "demo"}
    async def execute_research_pipeline(*args, **kwargs): raise RuntimeError("; ".join(STARTUP_ERRORS))
    def run_scrape_webpage(*args, **kwargs): return {"ok": False, "error": "Module import failed"}
    def run_tavily_search(*args, **kwargs): return {"ok": False, "error": "Module import failed"}

PUBLIC_DIR = BASE_DIR / "public"
STATIC_DIR = PUBLIC_DIR / "static"

# On Vercel/serverless filesystems (/var/task is read-only), persist ephemeral data under /tmp
IS_SERVERLESS = bool(os.getenv("VERCEL") or os.getenv("AWS_LAMBDA_FUNCTION_NAME"))
DATA_DIR = Path(tempfile.gettempdir()) / "midnight-os-data" if IS_SERVERLESS else BASE_DIR / "data"
try:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
except OSError:
    DATA_DIR = Path(tempfile.gettempdir()) / "midnight-os-data"
    DATA_DIR.mkdir(parents=True, exist_ok=True)

MISSIONS_FILE = DATA_DIR / "missions.json"

app = FastAPI(title="Midnight OS Multi-Agent Research System", version="2026.2")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

if STATIC_DIR.exists():
    try:
        app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")
    except Exception as exc:
        STARTUP_ERRORS.append(f"static mount: {exc}")

# Runtime state
RUNTIME_PROMPTS: dict[str, str] = dict(DEFAULT_AGENT_PROMPTS)
RUNTIME_STATS = {
    "tasks_routed": 1248,
    "queries_executed": 3840,
    "verified_reports": 982,
}


def _mask_key(val: str | None) -> str:
    if not is_valid_key(val):
        return ""
    s = val.strip()
    if len(s) <= 8:
        return "••••"
    return f"{s[:4]}••••{s[-4:]}"


def _load_missions() -> list[dict[str, Any]]:
    if not MISSIONS_FILE.exists():
        return []
    try:
        with open(MISSIONS_FILE, "r", encoding="utf-8") as f:
            data = json.load(f)
            return data if isinstance(data, list) else []
    except Exception:
        return []


def _save_missions(missions: list[dict[str, Any]]) -> None:
    try:
        with open(MISSIONS_FILE, "w", encoding="utf-8") as f:
            json.dump(missions[:50], f, indent=2)
    except OSError:
        pass


MISSIONS_CACHE: list[dict[str, Any]] = _load_missions()


class ResearchRequest(BaseModel):
    query: str = Field(..., min_length=2, max_length=1200)
    engine: str = "auto"
    depth: str = "standard"
    enable_scraping: bool = True
    strict_citations: bool = True
    temperature: float = 0.2
    api_keys: dict[str, str] | None = None
    prompts: dict[str, str] | None = None


class SettingsUpdateRequest(BaseModel):
    google_api_key: str | None = None
    openai_api_key: str | None = None
    tavily_api_key: str | None = None
    persist_env: bool = False


class PromptsUpdateRequest(BaseModel):
    prompts: dict[str, str]


class ToolTestRequest(BaseModel):
    tool: str
    input: str
    tavily_api_key: str | None = None


@app.get("/")
def read_root():
    html_path = PUBLIC_DIR / "index.html"
    if not html_path.exists():
        raise HTTPException(status_code=404, detail="Dashboard HTML not found.")
    return FileResponse(str(html_path), media_type="text/html")


@app.get("/api/health")
def health():
    engines = get_available_engines()
    completed = [m for m in MISSIONS_CACHE if m.get("status") == "completed"]
    avg_ms = (
        int(sum(m.get("duration_ms", 0) for m in completed) / len(completed))
        if completed
        else 1420
    )
    total_sources = sum(len(m.get("sources", [])) for m in completed)
    return {
        "status": "online",
        "version": "2026.2",
        "serverless": IS_SERVERLESS,
        "startup_errors": STARTUP_ERRORS,
        "engines": engines,
        "masked_keys": {
            "google": _mask_key(os.getenv("GOOGLE_API_KEY")),
            "openai": _mask_key(os.getenv("OPENAI_API_KEY")),
            "tavily": _mask_key(os.getenv("TAVILY_API_KEY")),
        },
        "stats": {
            **RUNTIME_STATS,
            "missions_completed": len(completed),
            "total_sources_analyzed": total_sources,
            "avg_duration_ms": avg_ms,
        },
    }


@app.post("/api/settings")
def update_settings(payload: SettingsUpdateRequest):
    updates = {
        "GOOGLE_API_KEY": payload.google_api_key,
        "OPENAI_API_KEY": payload.openai_api_key,
        "TAVILY_API_KEY": payload.tavily_api_key,
    }
    for env_key, val in updates.items():
        if val is not None:
            cleaned = val.strip()
            if cleaned:
                os.environ[env_key] = cleaned
            else:
                os.environ.pop(env_key, None)

    env_persisted = False
    if payload.persist_env and not IS_SERVERLESS:
        try:
            env_path = BASE_DIR / ".env"
            existing: dict[str, str] = {}
            if env_path.exists():
                for line in env_path.read_text(encoding="utf-8").splitlines():
                    if "=" in line and not line.strip().startswith("#"):
                        k, v = line.split("=", 1)
                        existing[k.strip()] = v.strip()
            for env_key in ("GOOGLE_API_KEY", "OPENAI_API_KEY", "TAVILY_API_KEY"):
                val = os.getenv(env_key)
                if val:
                    existing[env_key] = val
                elif env_key in existing:
                    existing.pop(env_key, None)
            env_content = "\n".join(f"{k}={v}" for k, v in existing.items()) + "\n"
            env_path.write_text(env_content, encoding="utf-8")
            env_persisted = True
        except OSError:
            env_persisted = False

    res = health()
    res["env_persisted"] = env_persisted
    return res


@app.get("/api/agents")
def list_agents():
    return {
        "agents": [
            {
                "id": "Orchestrator-01",
                "role": "Core Scheduler & Query Planner",
                "status": "active",
                "metric_label": "Load Capacity",
                "metric_value": "94%",
                "metric_progress": 94,
                "secondary_label": "Tasks Routed",
                "secondary_value": f"{RUNTIME_STATS['tasks_routed']:,}",
                "prompt": RUNTIME_PROMPTS["Orchestrator-01"],
                "tools": ["Query Decomposition", "LCEL Routing", "Depth Budgeting"],
            },
            {
                "id": "Researcher-A",
                "role": "Semantic Discovery Engine",
                "status": "standby",
                "metric_label": "Data Throughput",
                "metric_value": "42 GB/s",
                "metric_progress": 64,
                "secondary_label": "Queries Executed",
                "secondary_value": f"{RUNTIME_STATS['queries_executed']:,}",
                "prompt": RUNTIME_PROMPTS["Researcher-A"],
                "tools": ["tavily_search", "scrape_webpage (BS4)"],
            },
            {
                "id": "Validator-X",
                "role": "Reasoning & Synthesis Engine",
                "status": "standby",
                "metric_label": "Accuracy Rate",
                "metric_value": "99.98%",
                "metric_progress": 99,
                "secondary_label": "Verified Reports",
                "secondary_value": f"{RUNTIME_STATS['verified_reports']:,}",
                "prompt": RUNTIME_PROMPTS["Validator-X"],
                "tools": ["Fact Triangulation", "Citation Grounding", "Markdown Compiler"],
            },
        ]
    }


@app.post("/api/agents/prompts")
def update_agent_prompts(payload: PromptsUpdateRequest):
    for agent_id, prompt_text in payload.prompts.items():
        if agent_id in RUNTIME_PROMPTS and prompt_text.strip():
            RUNTIME_PROMPTS[agent_id] = prompt_text.strip()
    return {"ok": True, "prompts": RUNTIME_PROMPTS}


@app.post("/api/agents/prompts/reset")
def reset_agent_prompts():
    RUNTIME_PROMPTS.clear()
    RUNTIME_PROMPTS.update(DEFAULT_AGENT_PROMPTS)
    return {"ok": True, "prompts": RUNTIME_PROMPTS}


@app.post("/api/tools/test")
async def test_tool(payload: ToolTestRequest):
    tool_name = payload.tool.strip().lower()
    inp = payload.input.strip()
    if not inp:
        raise HTTPException(status_code=400, detail="Tool input is required.")
    if tool_name == "tavily_search":
        res = await asyncio.to_thread(
            run_tavily_search, inp, 4, "advanced", payload.tavily_api_key
        )
        return res
    if tool_name == "scrape_webpage":
        res = await asyncio.to_thread(run_scrape_webpage, inp, 3500)
        return res
    raise HTTPException(status_code=400, detail=f"Unknown tool: {payload.tool}")


@app.get("/api/missions")
def get_missions():
    return {"missions": MISSIONS_CACHE}


@app.get("/api/missions/{mission_id}")
def get_mission(mission_id: str):
    for m in MISSIONS_CACHE:
        if m.get("id") == mission_id:
            return m
    raise HTTPException(status_code=404, detail="Mission not found")


@app.delete("/api/missions/{mission_id}")
def delete_mission(mission_id: str):
    global MISSIONS_CACHE
    MISSIONS_CACHE = [m for m in MISSIONS_CACHE if m.get("id") != mission_id]
    _save_missions(MISSIONS_CACHE)
    return {"ok": True}


@app.delete("/api/missions")
def clear_missions():
    global MISSIONS_CACHE
    MISSIONS_CACHE = []
    _save_missions(MISSIONS_CACHE)
    return {"ok": True}


@app.post("/api/research")
async def research(payload: ResearchRequest, request: Request):
    mission_id = f"msn-{uuid.uuid4().hex[:8]}"
    created_at = datetime.now(timezone.utc).isoformat()

    async def event_generator():
        event_queue: asyncio.Queue = asyncio.Queue()
        collected_logs: list[dict[str, Any]] = []
        collected_sources: list[dict[str, Any]] = []
        effective_prompts = {**RUNTIME_PROMPTS, **(payload.prompts or {})}

        async def run_pipeline():
            try:
                await event_queue.put(
                    {
                        "type": "mission_init",
                        "agent": "System",
                        "level": "info",
                        "message": f"Mission {mission_id} initialized.",
                        "data": {"mission_id": mission_id, "query": payload.query},
                        "timestamp": datetime.now(timezone.utc).strftime("%H:%M:%S"),
                    }
                )
                result = await execute_research_pipeline(
                    query=payload.query,
                    event_queue=event_queue,
                    engine=payload.engine,
                    depth=payload.depth,
                    enable_scraping=payload.enable_scraping,
                    strict_citations=payload.strict_citations,
                    temperature=payload.temperature,
                    custom_prompts=effective_prompts,
                    api_keys=payload.api_keys,
                )
                RUNTIME_STATS["tasks_routed"] += 1
                RUNTIME_STATS["queries_executed"] += len(result.get("sub_queries", [1]))
                RUNTIME_STATS["verified_reports"] += 1
            except Exception as exc:
                await event_queue.put(
                    {
                        "type": "error",
                        "agent": "System",
                        "level": "error",
                        "message": f"[ERROR] {exc}",
                        "data": {"error": str(exc)},
                        "timestamp": datetime.now(timezone.utc).strftime("%H:%M:%S"),
                    }
                )
            finally:
                await event_queue.put(None)

        task = asyncio.create_task(run_pipeline())

        try:
            while True:
                if await request.is_disconnected():
                    task.cancel()
                    break
                event = await event_queue.get()
                if event is None:
                    break

                etype = event.get("type")
                if etype in ("stage", "agent_status", "tool_call", "log", "error"):
                    collected_logs.append(
                        {
                            "timestamp": event.get("timestamp"),
                            "agent": event.get("agent"),
                            "level": event.get("level"),
                            "message": event.get("message"),
                        }
                    )
                elif etype == "source":
                    src = event.get("data", {}).get("source")
                    if src:
                        existing_idx = next(
                            (i for i, s in enumerate(collected_sources) if s.get("url") == src.get("url")),
                            None,
                        )
                        if existing_idx is not None:
                            collected_sources[existing_idx] = src
                        else:
                            collected_sources.append(src)
                elif etype == "final_result":
                    final_payload = {
                        "id": mission_id,
                        "query": payload.query,
                        "created_at": created_at,
                        "status": "completed",
                        "report": event.get("message", ""),
                        "provider": event.get("data", {}).get("provider", payload.engine),
                        "model": event.get("data", {}).get("model", ""),
                        "mode": event.get("data", {}).get("mode", "live"),
                        "depth": payload.depth,
                        "duration_ms": event.get("data", {}).get("duration_ms", 0),
                        "sources": event.get("data", {}).get("sources", collected_sources),
                        "sub_queries": event.get("data", {}).get("sub_queries", []),
                        "logs": collected_logs,
                    }
                    MISSIONS_CACHE.insert(0, final_payload)
                    _save_missions(MISSIONS_CACHE)
                    event["data"]["mission"] = final_payload

                yield f"data: {json.dumps(event)}\n\n"
        except asyncio.CancelledError:
            task.cancel()

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )
