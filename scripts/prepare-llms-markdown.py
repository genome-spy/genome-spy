"""Prepare example and documentation links for Markdown export."""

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
# Match the custom tag and double-quoted attributes emitted by EXAMPLE.
# Changes to that markup can leave inline specs or omit links in the export.
# Check a generated Markdown page when changing either side.
EXAMPLE_EMBED = re.compile(
    r"<genome-spy-doc-embed\b([^<>]*)>.*?</genome-spy-doc-embed>", re.DOTALL
)
EXAMPLE_ASSET = re.compile(r'\sdata-example-(spec|screenshot)="([^"]+)"')
SCHEMA_TYPE = re.compile(
    r'<div data-schema-kind="(Core|App)" data-schema-type="(\w+)"></div>'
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


def example_links(match: re.Match[str]) -> str:
    assets = dict(EXAMPLE_ASSET.findall(match[1]))
    if "spec" not in assets:
        return match.group()

    spec_url = urljoin(SITE_URL, assets["spec"])
    links = [f'<a href="{spec_url}">Example JSON</a>']
    if "screenshot" in assets:
        links.append(f'<a href="{assets["screenshot"]}">Example screenshot</a>')
    return "<p>" + " · ".join(links) + "</p>"


def preprocess(html: str, output: str) -> str:
    """Label schema blocks, link example assets, and keep unlisted links on HTML."""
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
    html = EXAMPLE_EMBED.sub(example_links, html)
    return SCHEMA_TYPE.sub(r"<p>\1 schema type <code>\2</code></p>", html)
