import os
from urllib.parse import urlparse
import requests
from bs4 import BeautifulSoup
from langchain_core.tools import tool


def is_valid_key(value: str | None) -> bool:
    if not value:
        return False
    cleaned = value.strip()
    if not cleaned:
        return False
    placeholders = ("your_", "sk-...", "AIza...", "tvly-...", "changeme")
    return not any(cleaned.startswith(p) for p in placeholders)


def extract_domain(url: str) -> str:
    try:
        return urlparse(url).netloc.replace("www.", "") or "web"
    except Exception:
        return "web"


def run_tavily_search(
    query: str,
    max_results: int = 5,
    search_depth: str = "advanced",
    api_key: str | None = None,
) -> dict:
    """Execute a Tavily search and return structured results + metadata."""
    tavily_api_key = api_key if is_valid_key(api_key) else os.getenv("TAVILY_API_KEY")
    if not is_valid_key(tavily_api_key):
        return {
            "ok": False,
            "error": "TAVILY_API_KEY is not configured or uses a placeholder value.",
            "results": [],
        }

    try:
        from tavily import TavilyClient

        client = TavilyClient(api_key=tavily_api_key.strip())
        response = client.search(
            query=query,
            max_results=max(1, min(max_results, 10)),
            search_depth=search_depth,
        )
        raw_results = response.get("results", [])
        results = []
        for idx, item in enumerate(raw_results):
            url = item.get("url", "")
            results.append(
                {
                    "id": f"src-{idx + 1}",
                    "title": item.get("title") or extract_domain(url),
                    "url": url,
                    "domain": extract_domain(url),
                    "content": (item.get("content") or "").strip(),
                    "score": round(float(item.get("score", 0.85)), 3) if item.get("score") is not None else 0.85,
                    "status": "discovered",
                }
            )
        return {"ok": True, "query": query, "results": results}
    except Exception as exc:
        return {"ok": False, "error": f"Tavily search failed: {exc}", "results": []}


def run_scrape_webpage(url: str, max_chars: int = 5000) -> dict:
    """Scrape readable text and title from a webpage using BeautifulSoup."""
    try:
        headers = {
            "User-Agent": (
                "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
                "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
            )
        }
        res = requests.get(url, headers=headers, timeout=10)
        res.raise_for_status()
        soup = BeautifulSoup(res.text, "html.parser")

        page_title = soup.title.string.strip() if soup.title and soup.title.string else extract_domain(url)
        for tag in soup(["script", "style", "header", "footer", "nav", "aside", "noscript"]):
            tag.decompose()

        text = soup.get_text(separator="\n")
        lines = (line.strip() for line in text.splitlines())
        chunks = (phrase.strip() for line in lines for phrase in line.split("  "))
        text_content = "\n".join(chunk for chunk in chunks if chunk)
        trimmed = text_content[:max_chars]

        return {
            "ok": True,
            "url": url,
            "domain": extract_domain(url),
            "title": page_title,
            "content": trimmed,
            "chars": len(trimmed),
        }
    except Exception as exc:
        return {
            "ok": False,
            "url": url,
            "domain": extract_domain(url),
            "title": extract_domain(url),
            "content": "",
            "chars": 0,
            "error": f"Error scraping {url}: {exc}",
        }


@tool
def tavily_search(query: str) -> list:
    """Search the web for queries using Tavily. Returns a list of dictionaries with 'title', 'url', and 'content'."""
    res = run_tavily_search(query, max_results=5)
    if not res["ok"]:
        return [{"error": res["error"]}]
    return [{"title": r["title"], "url": r["url"], "content": r["content"]} for r in res["results"]]


@tool
def scrape_webpage(url: str) -> str:
    """Scrape a webpage given its URL using BeautifulSoup and extract readable text."""
    res = run_scrape_webpage(url)
    if not res["ok"]:
        return res.get("error", f"Error scraping {url}")
    return res["content"]
