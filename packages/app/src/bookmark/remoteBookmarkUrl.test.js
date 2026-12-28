// @vitest-environment jsdom

import { expect, test } from "vitest";
import {
    getRemoteBookmarkBaseUrl,
    resolveRemoteBookmarkUrl,
} from "./remoteBookmarkUrl.js";

test("resolves paths against a directory and preserves relative directories", () => {
    const url = resolveRemoteBookmarkUrl("specs/", "../bookmarks.json");
    expect(getRemoteBookmarkBaseUrl(url)).toBe("specs/../");
    expect(
        resolveRemoteBookmarkUrl("https://example.org/a", "/notes.json")
    ).toBe("https://example.org/a/notes.json");
});

test("keeps the existing HTTP default for protocol-relative bookmark URLs", () => {
    expect(resolveRemoteBookmarkUrl("specs/", "//cdn.test/list.json")).toBe(
        "http://cdn.test/list.json"
    );
});

test("ignores query and fragment paths only when resolving assets", () => {
    const url = "https://cdn.test/list.json?path=a/b#c/d";
    expect(resolveRemoteBookmarkUrl("specs/", url)).toBe(url);
    expect(getRemoteBookmarkBaseUrl(url)).toBe("https://cdn.test/");
});

test("inline bookmark lists have no directory of their own", () => {
    const url = resolveRemoteBookmarkUrl("specs/", "data:application/json,[]");
    expect(getRemoteBookmarkBaseUrl(url)).toBeUndefined();
});
