"""Prepare example screenshots and documentation links for Markdown export."""

import re
import tomllib
from pathlib import Path
from urllib.parse import urljoin, urlsplit

ROOT = Path(__file__).resolve().parent.parent
with (ROOT / "zensical.toml").open("rb") as config_file:
    PROJECT = tomllib.load(config_file)["project"]

SITE_URL = PROJECT["site_url"]
DOCS_DIR = ROOT / PROJECT.get("docs_dir", "docs")
PAGE_LINK = re.compile(r'(<a\b[^<>]*?\shref=")([^"]+)(")')
# Match the opening tag and double-quoted attribute emitted by the EXAMPLE
# macro. A change to either can silently drop screenshot links from the
# Markdown export. Check a generated page when changing this markup.
EXAMPLE_EMBED = re.compile(
    r'(<genome-spy-doc-embed\b[^<>]*?\sdata-example-screenshot="([^"]+)"[^<>]*>)'
)


def page_url(path: Path) -> str:
    """Map a source page to its public directory URL."""
    relative = path.relative_to(DOCS_DIR)
    directory = (
        relative.parent if relative.name == "index.md" else relative.with_suffix("")
    )
    return urljoin(SITE_URL, directory.as_posix() + "/")


EXPORTED_PAGES = {
    page_url(path)
    for entries in PROJECT["plugins"]["llmstxt"]["sections"].values()
    for entry in entries
    for path in DOCS_DIR.glob(entry if isinstance(entry, str) else next(iter(entry)))
}


def preprocess(html: str, output: str) -> str:
    """Expose static example previews and keep unlisted page links on HTML."""
    current_url = urljoin(SITE_URL, output)

    def keep_html_link(match: re.Match[str]) -> str:
        prefix, href, suffix = match.groups()
        link = urlsplit(href)
        if link.scheme or link.netloc or not link.path.endswith("/"):
            return match.group()

        absolute = urljoin(current_url, href)
        target = urlsplit(absolute)._replace(query="", fragment="").geturl()
        if target.startswith(SITE_URL) and target not in EXPORTED_PAGES:
            return prefix + absolute + suffix
        return match.group()

    # Zensical rewrites relative page links to Markdown even for unlisted pages.
    html = PAGE_LINK.sub(keep_html_link, html)
    return EXAMPLE_EMBED.sub(r'<p><a href="\2">Example screenshot</a></p>\1', html)
