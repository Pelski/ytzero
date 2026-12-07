import { type FormEvent, type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Search } from "lucide-react";
import { api, type SearchSuggestionsResponse } from "../api";
import { useI18n } from "../i18n";
import { List, ListButton } from "./ui";
import "./AppSearchBox.css";

export default function AppSearchBox({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const id = useId();
  const root = useRef<HTMLFormElement>(null);
  const [focused, setFocused] = useState(false);
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState(-1);
  const [results, setResults] = useState<SearchSuggestionsResponse>({ channels: [], suggestions: [] });
  const options = [
    ...results.channels.map((channel) => ({ label: channel.title, path: `/channel/${encodeURIComponent(channel.channel_id)}`, kind: "channel" as const })),
    ...results.suggestions.map((suggestion) => ({ label: suggestion, path: `/search?q=${encodeURIComponent(suggestion)}`, kind: "suggestion" as const })),
  ];

  useEffect(() => {
    const query = value.trim();
    if (!focused || query.length < 2) {
      setResults({ channels: [], suggestions: [] });
      setOpen(false);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      api.searchSuggestions(query, controller.signal).then((response) => {
        if (controller.signal.aborted) return;
        setResults(response);
        setSelected(-1);
        setOpen(response.channels.length + response.suggestions.length > 0);
      }).catch((error) => {
        if (controller.signal.aborted) return;
        console.error(error);
        setResults({ channels: [], suggestions: [] });
        setOpen(false);
      });
    }, 220);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [value, focused]);

  useEffect(() => {
    if (!focused) return;
    const dismiss = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) { setFocused(false); setOpen(false); }
    };
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [focused]);

  const go = (path: string) => {
    setOpen(false);
    setFocused(false);
    setSelected(-1);
    navigate(path);
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    go(open && selected >= 0 && options[selected] ? options[selected].path : value.trim() ? `/search?q=${encodeURIComponent(value.trim())}` : "/");
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Escape") { if (open) event.preventDefault(); setOpen(false); setSelected(-1); return; }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (!options.length) return;
      event.preventDefault();
      setOpen(true);
      setSelected((current) => event.key === "ArrowDown" ? current >= options.length - 1 ? -1 : current + 1 : current <= -1 ? options.length - 1 : current - 1);
    }
  };

  return <form className="search-wrap app-search-box" ref={root} onSubmit={submit} role="search">
    <input
      placeholder={t("searchPlaceholder")}
      aria-label={t("search")}
      role="combobox"
      aria-autocomplete="list"
      aria-expanded={open}
      aria-controls={open ? id : undefined}
      aria-activedescendant={open && selected >= 0 ? `${id}-${selected}` : undefined}
      value={value}
      onFocus={() => { setFocused(true); if (options.length) setOpen(true); }}
      onChange={(event) => { onChange(event.target.value); setResults({ channels: [], suggestions: [] }); setOpen(false); setSelected(-1); }}
      onKeyDown={onKeyDown}
    />
    <button type="submit" className="search-btn" aria-label={t("search")}><Search /></button>
    {open && <List id={id} role="listbox" className="app-search-box__results" divided={false}>
      {options.map((option, index) => <ListButton
        key={`${option.kind}-${index}`}
        id={`${id}-${index}`}
        role="option"
        aria-selected={selected === index}
        className="app-search-box__option"
        title={option.label}
        description={option.kind === "channel" ? t("searchFollowedChannel") : undefined}
        onMouseEnter={() => setSelected(index)}
        onClick={() => go(option.path)}
      />)}
    </List>}
  </form>;
}
