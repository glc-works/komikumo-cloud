import { useEffect, useState } from "react";
import { Kbd } from "@glc-works/glui";
import { Dialog, DialogBackdrop, DialogContent, DialogTitle } from "@ui-sdk/react/dialog";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandGroupLabel,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
} from "@ui-sdk/react/command";
import { SUPPORTED_LANGUAGES, type Lang } from "../lib/i18n";
import { HELP_TOPICS, type HelpTopicId } from "../lib/helpTopics";
import type { PageRoute } from "../lib/routing";
import type { WorkSummary } from "./CommunityDetail";
import { WEB_READER_URL } from "../lib/releases";

interface CommandPaletteProps {
  lang: Lang;
  theme: "light" | "dark";
  works: WorkSummary[];
  onNavigate: (page: PageRoute, workId?: string | null) => void;
  onNavigateDoc?: (topic: HelpTopicId) => void;
  onToggleTheme: () => void;
  onToggleLang: () => void;
  onSelectLang?: (lang: Lang) => void;
}

export function CommandPalette({
  lang,
  theme,
  works,
  onNavigate,
  onNavigateDoc,
  onToggleTheme,
  onToggleLang,
  onSelectLang,
}: CommandPaletteProps) {
  const isId = lang === "id";
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const runAction = (value: string) => {
    setOpen(false);
    if (value.startsWith("doc:")) {
      const topic = value.slice(4) as HelpTopicId;
      if (onNavigateDoc) {
        onNavigateDoc(topic);
      } else {
        onNavigate("docs", null);
      }
      return;
    }
    if (value.startsWith("page:")) {
      const target = value.slice(5) as PageRoute;
      onNavigate(target, null);
      return;
    }
    if (value.startsWith("work:")) {
      const workId = value.slice(5);
      onNavigate("community", workId);
      return;
    }
    if (value === "action:reader") {
      window.open(WEB_READER_URL, "_blank", "noopener,noreferrer");
      return;
    }
    if (value === "action:theme") {
      onToggleTheme();
      return;
    }
    if (value.startsWith("lang:")) {
      const next = value.slice(5) as Lang;
      if (onSelectLang) onSelectLang(next);
      else onToggleLang();
      return;
    }
    if (value === "action:lang") {
      onToggleLang();
    }
  };

  return (
    <>
      <button
        type="button"
        className="cmd-trigger-btn glui-tactile"
        onClick={() => setOpen(true)}
        aria-label={isId ? "Buka pencarian cepat (Ctrl+K)" : "Open quick command (Cmd+K)"}
      >
        <svg
          className="cmd-trigger-icon"
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          aria-hidden="true"
        >
          <circle cx="11" cy="11" r="7.5" />
          <line x1="20.5" y1="20.5" x2="16.4" y2="16.4" />
        </svg>
        <span className="cmd-trigger-label">{isId ? "Cari…" : "Search…"}</span>
        <Kbd size="sm" unstyled className="cmd-kbd">
          ⌘K
        </Kbd>
      </button>

      <Dialog open={open} onOpenChange={(next) => setOpen(next)}>
        <DialogBackdrop className="cmd-backdrop glui-motion-backdrop" />
        <DialogContent className="cmd-dialog glui-motion-dialog">
          <DialogTitle className="sr-only">
            {isId ? "Pencarian Cepat & Navigasi" : "Quick Command Palette"}
          </DialogTitle>
          <Command className="cmd-root" onAction={runAction}>
            <div className="cmd-input-wrap">
              <CommandInput
                className="cmd-input"
                placeholder={
                  isId
                    ? "Ketik halaman, judul manga, panduan, atau troubleshooting…"
                    : "Jump to a page, manga title, guide, or troubleshooting…"
                }
              />
              <Kbd size="sm" unstyled className="cmd-kbd">
                ESC
              </Kbd>
            </div>

            <CommandList className="cmd-list">
              <CommandGroup className="cmd-group">
                <CommandGroupLabel className="cmd-group-label">
                  {isId ? "Navigasi" : "Navigation"}
                </CommandGroupLabel>
                <CommandItem
                  value="page:community"
                  keywords={["catalog", "katalog", "forum", "diskusi", "chapter"]}
                  className={(s) => (s.highlighted ? "cmd-item active" : "cmd-item")}
                >
                  <span>{isId ? "Komunitas & Daftar Chapter" : "Community & Chapter Index"}</span>
                  <CommandShortcut className="cmd-kbd">/</CommandShortcut>
                </CommandItem>
                <CommandItem
                  value="page:library"
                  keywords={[
                    "pustaka",
                    "pustakaku",
                    "library",
                    "daftar baca",
                    "reading list",
                    "bookmarks",
                    "favorit",
                  ]}
                  className={(s) => (s.highlighted ? "cmd-item active" : "cmd-item")}
                >
                  <span>{isId ? "Pustakaku (Daftar Bacaan)" : "My Library (Reading List)"}</span>
                  <CommandShortcut className="cmd-kbd">/library</CommandShortcut>
                </CommandItem>
                <CommandItem
                  value="page:creators"
                  keywords={["author", "komikus", "original", "upload", "studio"]}
                  className={(s) => (s.highlighted ? "cmd-item active" : "cmd-item")}
                >
                  <span>
                    {isId
                      ? "Komikumo Creators (Self-Publishing)"
                      : "Komikumo Creators (Self-Publishing)"}
                  </span>
                  <CommandShortcut className="cmd-kbd">/creators</CommandShortcut>
                </CommandItem>
                <CommandItem
                  value="page:download"
                  keywords={["apk", "android", "desktop", "windows", "macos", "linux", "ios"]}
                  className={(s) => (s.highlighted ? "cmd-item active" : "cmd-item")}
                >
                  <span>
                    {isId
                      ? "Unduh Aplikasi (Android · Desktop · Web)"
                      : "Download Apps (Android · Desktop · Web)"}
                  </span>
                  <CommandShortcut className="cmd-kbd">/download</CommandShortcut>
                </CommandItem>
                <CommandItem
                  value="page:plugin-builder"
                  keywords={["byor", "repo", "inspector", "json", "source", "cms"]}
                  className={(s) => (s.highlighted ? "cmd-item active" : "cmd-item")}
                >
                  <span>
                    {isId ? "Plugin Studio & Repo Inspector" : "Plugin Studio & Repo Inspector"}
                  </span>
                  <CommandShortcut className="cmd-kbd">/plugin-builder</CommandShortcut>
                </CommandItem>
                <CommandItem
                  value="page:docs"
                  keywords={["panduan", "guide", "sync", "setup", "help"]}
                  className={(s) => (s.highlighted ? "cmd-item active" : "cmd-item")}
                >
                  <span>{isId ? "Pusat Bantuan & Panduan" : "Help Center & Setup Guides"}</span>
                  <CommandShortcut className="cmd-kbd">/docs</CommandShortcut>
                </CommandItem>
                <CommandItem
                  value="page:faq"
                  keywords={["bantuan", "legal", "dmca", "vault"]}
                  className={(s) => (s.highlighted ? "cmd-item active" : "cmd-item")}
                >
                  <span>{isId ? "FAQ & Kebijakan Hak Cipta" : "FAQ & Copyright Policy"}</span>
                </CommandItem>
                <CommandItem
                  value="page:privacy"
                  keywords={["privasi", "privacy", "data", "tracking", "analytics"]}
                  className={(s) => (s.highlighted ? "cmd-item active" : "cmd-item")}
                >
                  <span>{isId ? "Kebijakan Privasi" : "Privacy Policy"}</span>
                </CommandItem>
                <CommandItem
                  value="page:changelogs"
                  keywords={["release", "rilis", "versi", "updates"]}
                  className={(s) => (s.highlighted ? "cmd-item active" : "cmd-item")}
                >
                  <span>{isId ? "Changelog Rilis" : "Release Changelogs"}</span>
                </CommandItem>
                <CommandItem
                  value="page:support"
                  keywords={[
                    "donate",
                    "donasi",
                    "saweria",
                    "trakteer",
                    "patreon",
                    "sponsor",
                    "dukung",
                  ]}
                  className={(s) => (s.highlighted ? "cmd-item active" : "cmd-item")}
                >
                  <span>
                    {isId
                      ? "Dukung Komikumo (Donasi & Sponsor)"
                      : "Support Komikumo (Donate & Sponsors)"}
                  </span>
                  <CommandShortcut className="cmd-kbd">/support</CommandShortcut>
                </CommandItem>
              </CommandGroup>

              <CommandSeparator className="cmd-sep" />
              <CommandGroup className="cmd-group">
                <CommandGroupLabel className="cmd-group-label">
                  {isId ? "Pusat Bantuan & Troubleshooting" : "Help Center & Troubleshooting"}
                </CommandGroupLabel>
                {HELP_TOPICS.map((topic) => (
                  <CommandItem
                    key={topic.id}
                    value={`doc:${topic.id}`}
                    label={isId ? topic.titleId : topic.titleEn}
                    keywords={[
                      topic.titleId,
                      topic.titleEn,
                      topic.summaryId,
                      topic.summaryEn,
                      ...topic.keywords,
                    ]}
                    className={(s) => (s.highlighted ? "cmd-item active" : "cmd-item")}
                  >
                    <span>{isId ? topic.titleId : topic.titleEn}</span>
                    <span className="cmd-meta">{isId ? topic.kickerId : topic.kickerEn}</span>
                  </CommandItem>
                ))}
              </CommandGroup>

              {works.length > 0 && (
                <>
                  <CommandSeparator className="cmd-sep" />
                  <CommandGroup className="cmd-group">
                    <CommandGroupLabel className="cmd-group-label">
                      {isId ? "Katalog Manga" : "Manga Catalog"}
                    </CommandGroupLabel>
                    {works.slice(0, 8).map((w) => (
                      <CommandItem
                        key={w.workId}
                        value={`work:${w.workId}`}
                        label={w.canonicalTitle}
                        keywords={[w.author || "", ...(w.tags || [])].filter(Boolean)}
                        className={(s) => (s.highlighted ? "cmd-item active" : "cmd-item")}
                      >
                        <span>{w.canonicalTitle}</span>
                        <span className="cmd-meta">
                          ★ {w.averageRating.toFixed(1)}
                          {w.latestChapter != null ? ` · Ch. ${w.latestChapter}` : ""}
                        </span>
                      </CommandItem>
                    ))}
                  </CommandGroup>
                </>
              )}

              <CommandSeparator className="cmd-sep" />
              <CommandGroup className="cmd-group">
                <CommandGroupLabel className="cmd-group-label">
                  {isId ? "Aksi Cepat" : "Quick Actions"}
                </CommandGroupLabel>
                <CommandItem
                  value="action:reader"
                  keywords={["pwa", "web", "baca", "read"]}
                  className={(s) => (s.highlighted ? "cmd-item active" : "cmd-item")}
                >
                  <span>{isId ? "Buka Komikumo Web Reader ↗" : "Open Komikumo Web Reader ↗"}</span>
                </CommandItem>
                <CommandItem
                  value="action:theme"
                  keywords={["dark", "light", "gelap", "terang", "mode"]}
                  className={(s) => (s.highlighted ? "cmd-item active" : "cmd-item")}
                >
                  <span>
                    {theme === "dark"
                      ? isId
                        ? "Ganti ke Mode Terang (Porcelain)"
                        : "Switch to Light Mode (Porcelain)"
                      : isId
                        ? "Ganti ke Mode Gelap (Obsidian)"
                        : "Switch to Dark Mode (Obsidian)"}
                  </span>
                </CommandItem>
                {SUPPORTED_LANGUAGES.filter((item) => item.code !== lang).map((item) => (
                  <CommandItem
                    key={item.code}
                    value={`lang:${item.code}`}
                    keywords={[
                      "language",
                      "bahasa",
                      "lang",
                      item.code,
                      item.shortLabel,
                      item.nativeLabel,
                    ]}
                    className={(s) => (s.highlighted ? "cmd-item active" : "cmd-item")}
                  >
                    <span>
                      {isId
                        ? `Ganti bahasa ke ${item.nativeLabel}`
                        : `Switch language to ${item.nativeLabel}`}
                    </span>
                    <CommandShortcut className="cmd-kbd">{item.shortLabel}</CommandShortcut>
                  </CommandItem>
                ))}
              </CommandGroup>

              <CommandEmpty className="cmd-empty">
                {isId ? "Tidak ada hasil yang cocok." : "No matching commands."}
              </CommandEmpty>
            </CommandList>
          </Command>
        </DialogContent>
      </Dialog>
    </>
  );
}
